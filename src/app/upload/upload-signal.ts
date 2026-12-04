import { HttpErrorResponse, HttpEventType, HttpResponse, HttpUploadProgressEvent } from '@angular/common/http';
import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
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
import { FilesApi } from '../api/files-api';
import { EncodedFilename, UploadFileResponse } from '../api/files-api.models';

export interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly encFilename: EncodedFilename;
  readonly filename: string;
}

export interface UploadFailure {
  readonly status: 'failed';
  readonly file: File;
  readonly error: unknown;
}

export type UploadOutcome = UploadSuccess | UploadFailure;

export interface UploadSignal {
  readonly uploading: Signal<boolean>;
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
  readonly destroyed: boolean;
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
  const filesApi = inject(FilesApi);
  const destroyRef = inject(DestroyRef);
  const queue = new Subject<Observable<unknown>>();

  const state = signal<UploadState>({
    deleting: false,
    destroyed: false,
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
    state.update((current) => ({ ...current, destroyed: true, deleting: false, transfers: [] }));
  });

  queue
    .pipe(
      concatMap((operation) => operation),
      takeUntilDestroyed(destroyRef),
    )
    .subscribe();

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
    const total = event.total && event.total > 0 ? event.total : transfer.file.size;
    const fraction = total > 0 ? Math.max(0, Math.min(1, event.loaded / total)) : 0;
    state.update((current) => ({
      ...current,
      transfers: current.transfers.map((item) =>
        item.id === transfer.id ? { ...item, fraction } : item,
      ),
    }));
  }

  function uploadFile(transfer: UploadTransfer): Observable<UploadOutcome> {

    return defer(() => {
      updateProgress(transfer, { type: HttpEventType.UploadProgress, loaded: 0 });
      return filesApi.uploadFileEvents(uuid, transfer.file);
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
          filename: response.body.filename,
        };
      }),
      retry(1),
      catchError((error: unknown) =>
        of<UploadOutcome>({ status: 'failed', file: transfer.file, error }),
      ),
      tap((outcome) => {
        state.update((current) => ({
          ...current,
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

      return enqueue(from(transfers).pipe(concatMap((transfer) => uploadFile(transfer))), () => {
        state.update((current) => ({
          ...current,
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
        defer(() => filesApi.deleteFile(uuid, result.encFilename)).pipe(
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

    if (state().destroyed || uploading()) {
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
    deleting,
    progress: computed(() => {
      const { transfers } = state();
      if (transfers.length === 0) {
        return 0;
      }

      let total = 0;
      let loaded = 0;
      let complete = true;
      for (const transfer of transfers) {
        const weight = Math.max(transfer.file.size, 1);
        total += weight;
        loaded += weight * transfer.fraction;
        complete &&= transfer.status === 'uploaded';
      }
      return complete ? 100 : Math.min(99, Math.floor((loaded * 100) / total));
    }),
    uploaded: computed(() => {
      const current = state();
      return (
        !current.destroyed &&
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
