import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  EMPTY,
  from,
  map,
  Observable,
  of,
  retry,
  Subject,
  Subscriber,
  takeUntil,
  tap,
} from 'rxjs';
import { Api } from '../api/api';
import { EncodedFilename } from '../api/api.models';
import { Transfer, transferProgress } from '../transfer-progress';

interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly encFilename: EncodedFilename;
}

interface UploadFailure {
  readonly status: 'failed';
  readonly file: File;
}

export type UploadOutcome = UploadSuccess | UploadFailure;

export interface UploadSignal {
  readonly uploading: Signal<boolean>;
  readonly uploadingFile: Signal<File | null>;
  readonly deleting: Signal<boolean>;
  readonly uploaded: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly results: Signal<readonly UploadSuccess[]>;
  readonly failures: Signal<readonly UploadFailure[]>;

  upload(files: FileList | readonly File[]): Observable<UploadOutcome>;

  deleteUploadedFile(file: File): Observable<void>;

  dismissFailure(file: File): void;
}

interface UploadState {
  readonly deleting: boolean;
  readonly transfers: readonly Transfer<File>[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid: string): UploadSignal {

  const api = inject(Api);

  const destroyRef = inject(DestroyRef);

  const queue = new Subject<() => Observable<unknown>>();

  const state = signal<UploadState>({
    deleting: false,
    transfers: [],
    results: [],
    failures: [],
  });

  const transfers = computed(() => state().transfers);

  const uploading = computed(() => transfers().some((transfer) => transfer.pending()));

  const deleting = computed(() => state().deleting);

  // Clear state before cancellation completes the callers' subscriptions.
  destroyRef.onDestroy(() => {

    state.update((current) => ({
      ...current,
      deleting: false,
      transfers: [],
    }));
  });

  queue
    .pipe(
      concatMap((start) => start()),
      takeUntilDestroyed(destroyRef),
    )
    .subscribe();

  function enqueue<T>(
    subscriber: Subscriber<T>,
    operation: Observable<T>,
    cleanup: () => void,
  ): void {

    const cancelled = new Subject<void>();

    subscriber.add(() => {

      cleanup();

      cancelled.next();
      cancelled.complete();
    });

    queue.next(() => {

      if (subscriber.closed) {
        return EMPTY;
      }

      return operation.pipe(
        takeUntil(cancelled),
        tap({
          next: (value) => subscriber.next(value),
          error: (error: unknown) => subscriber.error(error),
          complete: () => subscriber.complete(),
        }),
        // Errors belong to this caller; subsequent queued operations can still run.
        catchError(() => EMPTY),
      );
    });
  }

  function uploadFile(transfer: Transfer<File>): Observable<UploadOutcome> {

    return transfer
      .request((file) => api.uploadFileEvents(uuid, file))
      .pipe(
        map((response): UploadOutcome => {

          if (!response.body?.encFilename) {
            throw new Error('The upload response has no file token.');
          }

          return {
            status: 'uploaded',
            file: transfer.file,
            encFilename: response.body.encFilename,
          };
        }),
        retry(1),
        catchError(() => of<UploadOutcome>({ status: 'failed', file: transfer.file })),
        tap((outcome) => {

          transfer.status.set(outcome.status === 'uploaded' ? 'complete' : 'failed');

          state.update((current) => ({
            ...current,
            results:
              outcome.status === 'uploaded' ? [...current.results, outcome] : current.results,
            failures:
              outcome.status === 'failed' ? [...current.failures, outcome] : current.failures,
          }));
        }),
      );
  }

  function upload(files: FileList | readonly File[]): Observable<UploadOutcome> {

    const selection = Array.from(files);

    return new Observable<UploadOutcome>((subscriber) => {

      const accepted = new Set(selection);

      for (const transfer of transfers()) {
        if (transfer.pending()) {
          accepted.delete(transfer.file);
        }
      }

      if (accepted.size === 0) {
        subscriber.complete();

        return;
      }

      const batch = Array.from(accepted, (file) => new Transfer(file));

      const continuing = uploading();

      state.update((current) => ({
        ...current,
        failures: current.failures.filter((failure) => !accepted.has(failure.file)),
        transfers: [
          ...(continuing
            ? current.transfers.filter(
                  (transfer) => transfer.status() !== 'failed' || !accepted.has(transfer.file),
              )
            : []),
          ...batch,
        ],
      }));

      enqueue(subscriber, from(batch).pipe(concatMap(uploadFile)), () => {

        if (!batch.some((transfer) => transfer.pending())) {
          return;
        }

        const cancelled = new Set(batch);

        state.update((current) => ({
          ...current,
          transfers: current.transfers.filter(
            (transfer) => !transfer.pending() || !cancelled.has(transfer),
          ),
        }));
      });
    }).pipe(takeUntilDestroyed(destroyRef));
  }

  function deleteUploadedFile(file: File): Observable<void> {

    return new Observable<void>((subscriber) => {

      if (uploading() || deleting()) {
        throw new Error('Wait for the current upload or deletion to finish.');
      }

      const result = state().results.find((uploaded) => uploaded.file === file);

      if (!result?.encFilename) {
        throw new Error('The uploaded file could not be found.');
      }

      const deletion = api.deleteFile(uuid, result.encFilename);

      state.update((current) => ({ ...current, deleting: true }));

      enqueue(
        subscriber,
        deletion.pipe(
          catchError((error: unknown) => {

            if (error instanceof HttpErrorResponse && error.status === 404) {
              return of(undefined);
            }

            throw error;
          }),
          tap(() => {

            state.update((current) => {

              const deletedFiles = new Set(
                current.results
                  .filter((uploaded) => uploaded.encFilename === result.encFilename)
                  .map((uploaded) => uploaded.file),
              );

              return {
                ...current,
                results: current.results.filter(
                  (uploaded) => uploaded.encFilename !== result.encFilename,
                ),
                transfers: current.transfers.filter(
                  (transfer) =>
                    transfer.status() !== 'complete' || !deletedFiles.has(transfer.file),
                ),
              };
            });
          }),
        ),
        () => state.update((current) => ({ ...current, deleting: false })),
      );
    }).pipe(takeUntilDestroyed(destroyRef));
  }

  function dismissFailure(file: File): void {

    if (destroyRef.destroyed || uploading()) {
      return;
    }

    state.update((current) => ({
      ...current,
      failures: current.failures.filter((failure) => failure.file !== file),
      transfers: current.transfers.filter(
        (transfer) => transfer.status() !== 'failed' || transfer.file !== file,
      ),
    }));
  }

  return {
    uploading,
    uploadingFile: computed(
      () => transfers().find((transfer) => transfer.status() === 'active')?.file ?? null,
    ),
    deleting,
    progress: transferProgress(transfers),
    uploaded: computed(() => {

      const current = state();

      return (
        !destroyRef.destroyed &&
        !uploading() &&
        current.results.length > 0 &&
        current.failures.length === 0
      );
    }),
    results: computed(() => state().results),
    failures: computed(() => state().failures),
    upload,
    deleteUploadedFile,
    dismissFailure,
  };
}
