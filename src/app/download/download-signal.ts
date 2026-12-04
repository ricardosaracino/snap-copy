import { HttpDownloadProgressEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, concatMap, concatWith, defer, EMPTY, first, from, ignoreElements, retry, tap, timer } from 'rxjs';
import { API_BASE_URL } from '../api/api-base-url';
import { FilesApi } from '../api/files-api';
import { FileListItem } from '../api/files-api.models';

export interface DownloadItem extends FileListItem {
  readonly thumbnailSrc: string | null;
  readonly downloading: boolean;
  readonly error: string | null;
}

export interface DownloadSignal {
  readonly files: Signal<DownloadItem[]>;
  readonly savedCount: Signal<number>;
  readonly failedCount: Signal<number>;
  readonly loading: Signal<boolean>;
  readonly downloading: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly error: Signal<string | null>;

  download(file: DownloadItem): void;

  downloadAll(): void;

  retryFailed(): void;

  thumbnailFailed(file: DownloadItem): void;
}

interface DownloadState {
  readonly files: DownloadItem[];
  readonly transfers: readonly DownloadTransfer[];
  readonly loading: boolean;
  readonly error: string | null;
}

interface DownloadTransfer {
  readonly id: symbol;
  readonly file: DownloadItem;
  readonly fraction: number;
  readonly status: 'pending' | 'downloaded' | 'failed';
}

/** Create in a component injection context. Loads once for the page's fixed UUID. */
export function downloadSignal(uuid: string): DownloadSignal {
  const filesApi = inject(FilesApi);
  const baseUrl = inject(API_BASE_URL).replace(/\/+$/, '');
  const document = inject(DOCUMENT);
  const destroyRef = inject(DestroyRef);

  const state = signal<DownloadState>({
    files: [],
    transfers: [],
    loading: true,
    error: null,
  });

  const downloading = computed(() => state().files.some((file) => file.downloading));

  const objectUrls = new Map<string, ReturnType<typeof setTimeout>>();

  destroyRef.onDestroy(() => {
    for (const [url, timer] of objectUrls) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    objectUrls.clear();
    state.update((current) => ({
      ...current,
      files: current.files.map((file) => ({ ...file, downloading: false })),
      transfers: [],
    }));
  });

  filesApi
    .listFiles(uuid)
    .pipe(takeUntilDestroyed(destroyRef))
    .subscribe({
      next: ({ files }) =>
        state.update((current) => ({
          ...current,
          files: files.map((file) => ({
            ...file,
            thumbnailSrc: file.thumbnailUrl
              ? `${baseUrl}/${file.thumbnailUrl.replace(/^\/+/, '')}`
              : null,
            downloading: false,
            error: null,
          })),
          loading: false,
        })),
      error: () =>
        state.update((current) => ({
          ...current,
          loading: false,
          error: 'Could not load files. Reload this page to try again.',
        })),
    });

  function updateProgress(transfer: DownloadTransfer, event: HttpDownloadProgressEvent): void {
    const total = event.total && event.total > 0 ? event.total : transfer.file.size;
    const fraction = total > 0 ? Math.max(0, Math.min(1, event.loaded / total)) : 0;

    state.update((current) => ({
      ...current,
      transfers: current.transfers.map((entry) =>
        entry.id === transfer.id ? { ...entry, fraction } : entry,
      ),
    }));
  }

  function settleTransfer(transfer: DownloadTransfer, status: 'downloaded' | 'failed'): void {
    state.update((current) => ({
      ...current,
      files: (status === 'failed'
          ? [
            ...current.files.filter((file) => file.encFilename === transfer.file.encFilename),
            ...current.files.filter((file) => file.encFilename !== transfer.file.encFilename),
          ]
          : current.files
      ).map((file) =>
        file.encFilename === transfer.file.encFilename
          ? {
            ...file,
            downloading: false,
            error:
              status === 'failed'
                ? 'Could not download this file. Select Download to try again.'
                : null,
          }
          : file,
      ),
      transfers: current.transfers.map((entry) =>
        entry.id === transfer.id
          ? { ...entry, fraction: status === 'downloaded' ? 1 : 0, status }
          : entry,
      ),
    }));
  }

  function saveFile(response: HttpResponse<Blob>, file: DownloadItem): void {
    if (response.body === null) {
      throw new Error('The download response has no body.');
    }

    const url = URL.createObjectURL(response.body);
    const link = document.createElement('a');

    link.href = url;
    link.download = attachmentFilename(response.headers.get('Content-Disposition'), file.filename);
    link.hidden = true;
    document.body.append(link);

    try {
      link.click();
    } finally {
      link.remove();
      // Give the browser time to consume the Blob before releasing the download URL.
      objectUrls.set(
        url,
        setTimeout(() => {
          URL.revokeObjectURL(url);
          objectUrls.delete(url);
        }, 60_000),
      );
    }
  }

  function startDownloads(selection: readonly DownloadItem[]): void {
    if (destroyRef.destroyed) {
      return;
    }

    const current = state();
    const selected = new Set(selection.map((file) => file.encFilename));
    // Download from the bottom up without changing the displayed file order.
    const transfers = current.files
      .filter((file) => selected.has(file.encFilename) && !file.downloading)
      .reverse()
      .map((file): DownloadTransfer => ({ id: Symbol(), file, fraction: 0, status: 'pending' }));

    if (transfers.length === 0) {
      return;
    }

    const accepted = new Set(transfers.map((transfer) => transfer.file.encFilename));

    // Register the whole selection before any request can finish synchronously.
    state.set({
      ...current,
      files: current.files.map((file) =>
        accepted.has(file.encFilename) ? { ...file, downloading: true, error: null } : file,
      ),
      transfers: [
        ...(downloading()
          ? current.transfers.filter(
            (transfer) =>
              transfer.status !== 'failed' || !accepted.has(transfer.file.encFilename),
          )
          : []),
        ...transfers,
      ],
    });

    from(transfers)
      .pipe(
        concatMap((transfer) =>
          defer(() => {
            updateProgress(transfer, { type: HttpEventType.DownloadProgress, loaded: 0 });
            return filesApi.downloadFileEvents(uuid, transfer.file.encFilename);
          }).pipe(
            tap((event) => {
              if (event.type === HttpEventType.DownloadProgress) {
                updateProgress(transfer, event);
              }
            }),
            first((event): event is HttpResponse<Blob> => event.type === HttpEventType.Response),
            tap((response) => {
              saveFile(response, transfer.file);
              settleTransfer(transfer, 'downloaded');
            }),
            retry(1),
            catchError(() => {
              settleTransfer(transfer, 'failed');
              return EMPTY;
            }),
            concatWith(timer(250).pipe(ignoreElements())),
          ),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe();
  }

  function download(file: DownloadItem): void {
    startDownloads([file]);
  }

  function downloadAll(): void {
    if (downloading()) {
      return;
    }

    startDownloads(state().files);
  }

  function retryFailed(): void {
    if (downloading()) {
      return;
    }

    startDownloads(state().files.filter((file) => file.error !== null));
  }

  function thumbnailFailed(file: DownloadItem): void {
    if (destroyRef.destroyed) {
      return;
    }

    state.update((current) => ({
      ...current,
      files: current.files.map((entry) =>
        entry.encFilename === file.encFilename ? { ...entry, thumbnailSrc: null } : entry,
      ),
    }));
  }

  return {
    files: computed(() => state().files),
    savedCount: computed(
      () => state().transfers.filter((transfer) => transfer.status === 'downloaded').length,
    ),
    failedCount: computed(() => state().files.filter((file) => file.error !== null).length),
    loading: computed(() => state().loading),
    downloading,
    progress: computed(() => {
      const current = state();
      if (current.transfers.length === 0) {
        return 0;
      }

      let total = 0;
      let loaded = 0;
      let complete = true;
      for (const transfer of current.transfers) {
        const weight = Math.max(transfer.file.size, 1);
        total += weight;
        loaded += weight * transfer.fraction;
        complete &&= transfer.status === 'downloaded';
      }
      return complete ? 100 : Math.min(99, Math.floor((loaded * 100) / total));
    }),
    error: computed(() => state().error),
    download,
    downloadAll,
    retryFailed,
    thumbnailFailed,
  };
}

function attachmentFilename(disposition: string | null, fallback: string): string {
  if (!disposition) {
    return fallback;
  }

  let plain: string | undefined;
  let encoded: string | undefined;

  const parameters = disposition.matchAll(
    /(?:^|;)\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g,
  );

  for (const parameter of parameters) {
    const name = parameter[1].toLowerCase();
    const value =
      parameter[2] !== undefined ? parameter[2].replace(/\\(.)/g, '$1') : parameter[3].trim();
    if (name === 'filename') {
      plain = value;
    } else if (name === 'filename*') {
      encoded = /^UTF-8'[^']*'(.*)$/i.exec(value)?.[1];
    }
  }

  if (encoded) {
    try {
      const filename = decodeURIComponent(encoded);
      if (filename) {
        return filename;
      }
    } catch {
      // A malformed extended filename can still have a usable plain filename.
    }
  }

  return plain || fallback;
}
