import { HttpEventType, HttpResponse, HttpUploadProgressEvent } from '@angular/common/http';
import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, defer, filter, first, map, Observable, of, Subscriber, Subscription, tap } from 'rxjs';
import { FilesApi } from '../api/files-api';
import { EncodedFilename, UploadFileResponse } from '../api/files-api.models';

export interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly filename: EncodedFilename;
}

export interface UploadFailure {
  readonly status: 'failed';
  readonly file: File;
  readonly error: unknown;
}

export type UploadOutcome = UploadSuccess | UploadFailure;

export interface UploadSignal {
  readonly uploading: Signal<boolean>;
  readonly uploaded: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly results: Signal<readonly UploadSuccess[]>;
  readonly failures: Signal<readonly UploadFailure[]>;

  upload(files: FileList | readonly File[]): Observable<UploadOutcome>;

  dismissFailure(file: File): void;
}

interface UploadState {
  readonly pending: number;
  readonly destroyed: boolean;
  readonly transfers: readonly UploadTransfer[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

interface UploadBatch {
  readonly subscriber: Subscriber<UploadOutcome>;
  readonly jobs: Set<UploadJob>;
}

interface UploadJob {
  readonly id: symbol;
  readonly file: File;
  readonly batch: UploadBatch;
  readonly request: Subscription;
}

interface UploadTransfer {
  readonly id: symbol;
  readonly file: File;
  readonly fraction: number;
  readonly status: 'pending' | 'uploaded' | 'failed';
}

/** Create in a component injection context. Each upload subscription adds to the shared queue. */
export function uploadSignal(uuid: string): UploadSignal {

  const filesApi = inject(FilesApi);
  const destroyRef = inject(DestroyRef);

  const state = signal<UploadState>({
    pending: 0,
    destroyed: false,
    transfers: [],
    results: [],
    failures: [],
  });

  const uploading = computed(() => state().pending > 0);

  const batches = new Set<UploadBatch>();
  const pendingFiles = new Set<File>();
  const active = new Map<string, UploadJob>();

  let waiting: UploadJob[] = [];

  let scheduling = false;
  let destroyed = false;

  function schedule(): void {

    if (destroyed || scheduling) {
      return;
    }

    scheduling = true;

    try {
      while (!destroyed && active.size < 3) {
        // A filename is a storage path within the UUID. Serialize replacements of that path.
        const index = waiting.findIndex((job) => !active.has(job.file.name));
        if (index === -1) {
          break;
        }

        const [job] = waiting.splice(index, 1);
        active.set(job.file.name, job);
        job.request.add(
          defer(() => filesApi.uploadFileEvents(uuid, job.file))
            .pipe(
              tap((event) => {
                if (event.type === HttpEventType.UploadProgress) {
                  updateProgress(job, event);
                }
              }),
              filter(
                (event): event is HttpResponse<UploadFileResponse> =>
                  event.type === HttpEventType.Response,
              ),
              first(),
              map((response): UploadOutcome => {
                if (!response.body) {
                  throw new Error('The upload response has no body.');
                }
                return { status: 'uploaded', file: job.file, filename: response.body.filename };
              }),
              catchError((error: unknown) =>
                of<UploadOutcome>({ status: 'failed', file: job.file, error }),
              ),
            )
            .subscribe((outcome) => settle(job, outcome)),
        );
      }
    } finally {
      scheduling = false;
    }
  }

  function updateProgress(job: UploadJob, event: HttpUploadProgressEvent): void {

    if (destroyed || !job.batch.jobs.has(job)) {
      return;
    }

    // Normalize multipart transfer progress to the original file's weight in the queue.
    const total = event.total && event.total > 0 ? event.total : job.file.size;

    const fraction = total > 0 ? Math.max(0, Math.min(1, event.loaded / total)) : 0;

    state.update((current) => ({
      ...current,
      transfers: current.transfers.map((transfer) =>
        transfer.id === job.id ? { ...transfer, fraction } : transfer,
      ),
    }));
  }

  function settle(job: UploadJob, outcome: UploadOutcome): void {

    if (destroyed || !job.batch.jobs.delete(job)) {
      return;
    }

    active.delete(job.file.name);

    pendingFiles.delete(job.file);

    state.update((current) => ({
      ...current,
      pending: pendingFiles.size,
      transfers: current.transfers.map((transfer) =>
        transfer.id === job.id
          ? { ...transfer, fraction: outcome.status === 'uploaded' ? 1 : 0, status: outcome.status }
          : transfer,
      ),
      results: outcome.status === 'uploaded' ? [...current.results, outcome] : current.results,
      failures: outcome.status === 'failed' ? [...current.failures, outcome] : current.failures,
    }));

    job.batch.subscriber.next(outcome);

    if (job.batch.jobs.size === 0) {
      batches.delete(job.batch);
      job.batch.subscriber.complete();
    }

    schedule();
  }

  function cancel(batch: UploadBatch): void {

    batches.delete(batch);

    if (batch.jobs.size === 0) {
      return;
    }

    const jobs = [...batch.jobs];
    const cancelledIds = new Set(jobs.map((job) => job.id));
    const wasScheduling = scheduling;

    scheduling = true;

    try {

      // Withdraw the entire batch before aborting requests, so cancellation cannot start its queue.
      waiting = waiting.filter((job) => job.batch !== batch);
      batch.jobs.clear();

      for (const job of jobs) {
        pendingFiles.delete(job.file);
        if (active.get(job.file.name) === job) {
          active.delete(job.file.name);
        }
      }

      for (const job of jobs) {
        job.request.unsubscribe();
      }

      state.update((current) => ({
        ...current,
        pending: pendingFiles.size,
        transfers: current.transfers.filter((transfer) => !cancelledIds.has(transfer.id)),
      }));
    } finally {
      scheduling = wasScheduling;
    }

    schedule();
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    state.update((current) => ({ ...current, destroyed: true, transfers: [] }));
    for (const batch of [...batches]) {
      cancel(batch);
    }
  });

  function upload(files: FileList | readonly File[]): Observable<UploadOutcome> {
    const selection = Array.from(files);

    return new Observable<UploadOutcome>((subscriber) => {
      if (destroyed) {
        subscriber.complete();
        return;
      }

      const batch: UploadBatch = { subscriber, jobs: new Set() };
      const accepted = new Set<File>();
      for (const file of selection) {
        if (pendingFiles.has(file)) {
          continue;
        }
        const job: UploadJob = { id: Symbol(), file, batch, request: new Subscription() };
        pendingFiles.add(file);
        accepted.add(file);
        batch.jobs.add(job);
        waiting.push(job);
      }

      if (batch.jobs.size === 0) {
        subscriber.complete();
        return;
      }

      batches.add(batch);
      subscriber.add(() => cancel(batch));
      state.update((current) => ({
        ...current,
        pending: pendingFiles.size,
        failures: current.failures.filter((failure) => !accepted.has(failure.file)),
        transfers: [
          ...(current.pending === 0
            ? []
            : current.transfers.filter(
              (transfer) => transfer.status !== 'failed' || !accepted.has(transfer.file),
            )),
          ...Array.from(batch.jobs, (job): UploadTransfer => ({
            id: job.id,
            file: job.file,
            fraction: 0,
            status: 'pending',
          })),
        ],
      }));
      schedule();
    }).pipe(takeUntilDestroyed(destroyRef));
  }

  function dismissFailure(file: File): void {
    if (destroyed || uploading()) {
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
    progress: computed(() => {
      const { destroyed, transfers } = state();
      if (destroyed || transfers.length === 0) {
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
        current.pending === 0 &&
        current.results.length > 0 &&
        current.failures.length === 0
      );
    }),
    results: computed(() => state().results),
    failures: computed(() => state().failures),
    upload,
    dismissFailure,
  };
}
