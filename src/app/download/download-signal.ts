import { HttpResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, concatMap, EMPTY, from, Observable, retry, tap, timer } from 'rxjs';
import { Api } from '../api/api';
import { FileListItem } from '../api/api.models';
import { Transfer, transferProgress } from '../transfer-progress';

interface DownloadItem extends Omit<FileListItem, 'thumbnailUrl'> {
  readonly thumbnailSrc: string | null;
  readonly selected: boolean;
  readonly downloaded: boolean;

  /** Selected for download and waiting or running. */
  readonly queued: boolean;
  readonly downloading: boolean;
  readonly error: string | null;
}

export interface DownloadSignal {
  readonly files: Signal<DownloadItem[]>;
  readonly selectedCount: Signal<number>;
  readonly downloadedCount: Signal<number>;
  readonly savedCount: Signal<number>;
  readonly failedCount: Signal<number>;
  readonly loading: Signal<boolean>;
  readonly queuing: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly error: Signal<string | null>;

  setSelected(file: DownloadItem, selected: boolean): void;

  download(file: DownloadItem): void;

  downloadAll(): void;

  retryFailed(): void;

  thumbnailFailed(file: DownloadItem): void;
}

interface DownloadState {
  readonly files: DownloadItem[];
  readonly transfers: readonly Transfer<DownloadItem>[];
  readonly loading: boolean;
  readonly error: string | null;
}

/** Create in a component injection context. Loads once for the page's fixed UUID. */
export function downloadSignal(uuid: string): DownloadSignal {

  const api = inject(Api);

  const document = inject(DOCUMENT);

  const destroyRef = inject(DestroyRef);

  const state = signal<DownloadState>({
    files: [],
    transfers: [],
    loading: true,
    error: null,
  });

  const files = computed(() => state().files);

  const transfers = computed(() => state().transfers);

  const queuing = computed(() => files().some((file) => file.queued));

  const counts = computed(() => {

    let selected = 0;
    let downloaded = 0;
    let failed = 0;

    for (const file of files()) {
      if (file.selected) {
        selected++;
        downloaded += Number(file.downloaded);
        failed += Number(file.error !== null);
      }
    }

    return { selected, downloaded, failed };
  });

  const objectUrls = new Map<string, ReturnType<typeof setTimeout>>();

  destroyRef.onDestroy(() => {

    for (const [url, timer] of objectUrls) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }

    objectUrls.clear();

    state.update((current) => ({
      ...current,
      files: current.files.map((file) => ({ ...file, queued: false, downloading: false })),
      transfers: [],
    }));
  });

  api
    .listFiles(uuid)
    .pipe(takeUntilDestroyed(destroyRef))
    .subscribe({
      next: ({ files }) =>
        state.update((current) => ({
          ...current,
          files: files.map(({ thumbnailUrl, ...file }) => ({
            ...file,
            thumbnailSrc: thumbnailUrl ? api.thumbnailUrl(thumbnailUrl) : null,
            selected: true,
            downloaded: false,
            queued: false,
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

  function settleTransfer(transfer: Transfer<DownloadItem>, status: 'complete' | 'failed'): void {

    transfer.status.set(status);

    const filename = transfer.file.encFilename;

    const failed = status === 'failed';

    const error = failed ? 'Could not download this file. Select Download to try again.' : null;

    state.update((current) => {

      const files = [...current.files];

      const index = files.findIndex((file) => file.encFilename === filename);

      files[index] = {
        ...files[index],
        downloaded: !failed,
        queued: false,
        downloading: false,
        error,
      };

      if (failed && index > 0) {
        files.unshift(...files.splice(index, 1));
      }

      return { ...current, files };
    });
  }

  function saveFile(response: HttpResponse<Blob>, file: DownloadItem): void {

    if (response.body === null) {
      throw new Error('The download response has no body.');
    }

    const link = document.createElement('a');

    link.download = attachmentFilename(response.headers.get('Content-Disposition'), file.filename);
    link.hidden = true;

    const url = URL.createObjectURL(response.body);

    try {

      link.href = url;
      document.body.append(link);
      link.click();

    } catch (error) {

      URL.revokeObjectURL(url);

      throw error;

    } finally {

      link.remove();
    }

    // Give the browser time to consume the Blob before releasing the download URL.
    objectUrls.set(
      url,
      setTimeout(() => {

        URL.revokeObjectURL(url);

        objectUrls.delete(url);
      }, 60_000),
    );
  }

  function startDownloads(matches: (file: DownloadItem) => boolean): void {

    if (destroyRef.destroyed) {
      return;
    }

    const current = state();

    // Snapshot the displayed top-to-bottom order before failed rows can move.
    const batch = current.files
      .filter((file) => file.selected && !file.queued && matches(file))
      .map((file) => new Transfer(file));

    if (batch.length === 0) {
      return;
    }

    const accepted = new Set(batch.map((transfer) => transfer.file.encFilename));

    // Register the whole selection before any request can finish synchronously.
    state.set({
      ...current,
      files: current.files.map((file) =>
        accepted.has(file.encFilename)
          ? { ...file, downloaded: false, queued: true, downloading: false, error: null }
          : file,
      ),
      transfers: [
        ...(queuing()
          ? current.transfers.filter(
            (transfer) =>
              transfer.status() !== 'failed' || !accepted.has(transfer.file.encFilename),
          )
          : []),
        ...batch,
      ],
    });

    from(batch)
      .pipe(
        concatMap((transfer, index) =>
          index === 0
            ? downloadFile(transfer)
            : timer(250).pipe(concatMap(() => downloadFile(transfer))),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe();
  }

  function downloadFile(transfer: Transfer<DownloadItem>): Observable<HttpResponse<Blob>> {

    state.update((current) => ({
      ...current,
      files: current.files.map((file) =>
        file.encFilename === transfer.file.encFilename ? { ...file, downloading: true } : file,
      ),
    }));

    return transfer
      .request((file) => api.downloadFileEvents(uuid, file.encFilename))
      .pipe(
        tap((response) => {

          saveFile(response, transfer.file);

          settleTransfer(transfer, 'complete');
        }),
        retry(1),
        catchError(() => {

          settleTransfer(transfer, 'failed');

          return EMPTY;
        }),
      );
  }

  function setSelected(file: DownloadItem, selected: boolean): void {

    if (destroyRef.destroyed || queuing()) {
      return;
    }

    state.update((current) => ({
      ...current,
      files: current.files.map((entry) =>
        entry.encFilename === file.encFilename ? { ...entry, selected } : entry,
      ),
    }));
  }

  function download(file: DownloadItem): void {

    startDownloads((entry) => entry.encFilename === file.encFilename);
  }

  function downloadAll(): void {

    if (queuing()) {
      return;
    }

    startDownloads(() => true);
  }

  function retryFailed(): void {

    if (queuing()) {
      return;
    }

    startDownloads((file) => file.error !== null);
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
    files,
    selectedCount: computed(() => counts().selected),
    downloadedCount: computed(() => counts().downloaded),
    savedCount: computed(
      () => transfers().filter((transfer) => transfer.status() === 'complete').length,
    ),
    failedCount: computed(() => counts().failed),
    loading: computed(() => state().loading),
    queuing,
    progress: transferProgress(transfers),
    error: computed(() => state().error),
    setSelected,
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
