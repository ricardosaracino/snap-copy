import { HttpErrorResponse, HttpEventType, HttpResponse, HttpUploadProgressEvent } from '@angular/common/http';
import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatAll,
  concatMap,
  defer,
  EMPTY,
  first,
  from,
  map,
  Observable,
  of,
  retry,
  Subject,
  takeUntil,
  tap,
} from 'rxjs';
import { Api } from '../api/api';
import { EncodedFilename, UploadFileResponse } from '../api/api.models';
import { progressFraction, transferProgress } from '../transfer-progress';

export interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly encFilename: EncodedFilename;
}

export interface UploadFailure {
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
  readonly activeTransferId: symbol | null;
  readonly deleting: boolean;
  readonly transfers: readonly UploadTransfer[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

interface UploadTransfer {
  readonly id: symbol;
  readonly file: File;
  readonly fraction: number;
  readonly status: 'pending' | 'uploaded' | 'failed';
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid: string): UploadSignal {

  const api = inject(Api);

  const destroyRef = inject(DestroyRef);

  const queue = new Subject<Observable<unknown>>();

  const state = signal<UploadState>({
    activeTransferId: null,
    deleting: false,
    transfers: [],
    results: [],
    failures: [],
  });

  const uploading = computed(() =>
    state().transfers.some((transfer) => transfer.status === 'pending'),
  );

  const deleting = computed(() => state().deleting);

  // Clear state before cancellation completes the callers' subscriptions.
  destroyRef.onDestroy(() => {
    state.update((current) => ({
      ...current,
      activeTransferId: null,
      deleting: false,
      transfers: [],
    }));
  });

  queue.pipe(concatAll(), takeUntilDestroyed(destroyRef)).subscribe();

  function enqueue<T>(operation: Observable<T>, cleanup: () => void): Observable<T> {
    return new Observable<T>((subscriber) => {
      const cancelled = new Subject<void>();

      subscriber.add(() => {
        cleanup();
        cancelled.next();
        cancelled.complete();
      });

      queue.next(
        defer(() => (subscriber.closed ? EMPTY : operation)).pipe(
          takeUntil(cancelled),
          tap({
            next: (value) => subscriber.next(value),
            error: (error: unknown) => subscriber.error(error),
            complete: () => subscriber.complete(),
          }),
          // Errors belong to this caller; subsequent queued operations can still run.
          catchError(() => EMPTY),
        ),
      );
    });
  }

  function updateProgress(transfer: UploadTransfer, event: HttpUploadProgressEvent): void {
    // Normalize multipart transfer progress to the original file's weight in the queue.
    const fraction = progressFraction(event.loaded, event.total, transfer.file.size);
    state.update((current) => ({
      ...current,
      transfers: current.transfers.map((item) =>
        item.id === transfer.id ? { ...item, fraction } : item,
      ),
    }));
  }

  function uploadFile(transfer: UploadTransfer): Observable<UploadOutcome> {
    return defer(() => {
      state.update((current) => ({ ...current, activeTransferId: transfer.id }));
      updateProgress(transfer, { type: HttpEventType.UploadProgress, loaded: 0 });
      return api.uploadFileEvents(uuid, transfer.file);
    }).pipe(
      tap((event) => {
        if (event.type === HttpEventType.UploadProgress) {
          updateProgress(transfer, event);
        }
      }),
      first(
        (event): event is HttpResponse<UploadFileResponse> => event.type === HttpEventType.Response,
      ),
      map((response): UploadOutcome => {
        if (!response.body) {
          throw new Error('The upload response has no body.');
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
        state.update((current) => ({
          ...current,
          activeTransferId:
            current.activeTransferId === transfer.id ? null : current.activeTransferId,
          transfers: current.transfers.map((item) =>
            item.id === transfer.id
              ? { ...item, fraction: outcome.status === 'uploaded' ? 1 : 0, status: outcome.status }
              : item,
          ),
          results: outcome.status === 'uploaded' ? [...current.results, outcome] : current.results,
          failures: outcome.status === 'failed' ? [...current.failures, outcome] : current.failures,
        }));
      }),
    );
  }

  function upload(files: FileList | readonly File[]): Observable<UploadOutcome> {

    const selection = Array.from(files);

    return defer(() => {
      const pending = new Set(
        state()
          .transfers.filter((transfer) => transfer.status === 'pending')
          .map(({ file }) => file),
      );

      const accepted = new Set(selection.filter((file) => !pending.has(file)));

      if (accepted.size === 0) {
        return EMPTY;
      }

      const transfers = Array.from(accepted, (file): UploadTransfer => ({
        id: Symbol(),
        file,
        fraction: 0,
        status: 'pending',
      }));

      const ids = new Set(transfers.map((transfer) => transfer.id));

      const continuing = uploading();

      state.update((current) => ({
        ...current,
        failures: current.failures.filter((failure) => !accepted.has(failure.file)),
        transfers: [
          ...(continuing
            ? current.transfers.filter(
              (transfer) => transfer.status !== 'failed' || !accepted.has(transfer.file),
            )
            : []),
          ...transfers,
        ],
      }));

      return enqueue(from(transfers).pipe(concatMap(uploadFile)), () => {
        state.update((current) => ({
          ...current,
          activeTransferId:
            current.activeTransferId !== null && ids.has(current.activeTransferId)
              ? null
              : current.activeTransferId,
          transfers: current.transfers.filter(
            (transfer) => transfer.status !== 'pending' || !ids.has(transfer.id),
          ),
        }));
      });
    }).pipe(takeUntilDestroyed(destroyRef));
  }

  function deleteUploadedFile(file: File): Observable<void> {
    return defer(() => {
      if (uploading() || deleting()) {
        throw new Error('Wait for the current upload or deletion to finish.');
      }

      const result = state().results.find((uploaded) => uploaded.file === file);

      if (!result?.encFilename) {
        throw new Error('The uploaded file could not be found.');
      }

      state.update((current) => ({ ...current, deleting: true }));

      return enqueue(
        defer(() => api.deleteFile(uuid, result.encFilename)).pipe(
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
                  (transfer) => transfer.status !== 'uploaded' || !deletedFiles.has(transfer.file),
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
        (transfer) => transfer.status !== 'failed' || transfer.file !== file,
      ),
    }));
  }

  return {
    uploading,
    uploadingFile: computed(() => {
      const current = state();
      return (
        current.transfers.find((transfer) => transfer.id === current.activeTransferId)?.file ?? null
      );
    }),
    deleting,
    progress: computed(() => transferProgress(state().transfers)),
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
