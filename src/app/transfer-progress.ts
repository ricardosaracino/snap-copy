import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { computed, Signal, signal } from '@angular/core';
import { concatMap, first, Observable, of, tap } from 'rxjs';

interface SizedFile {
  readonly size: number;
}

/** A single queue entry. Retries restart its progress without adding another file. */
export class Transfer<T extends SizedFile> {

  readonly status = signal<'queued' | 'active' | 'complete' | 'failed'>('queued');

  readonly fraction = signal(0);

  readonly weight: number;

  constructor(readonly file: T) {

    this.weight = Math.max(file.size, 1);
  }

  pending(): boolean {

    return this.status() === 'queued' || this.status() === 'active';
  }

  request<R>(send: (file: T) => Observable<HttpEvent<R>>): Observable<HttpResponse<R>> {

    return of(this.file).pipe(
      concatMap((file) => {

        this.fraction.set(0);

        this.status.set('active');

        return send(file);
      }),
      tap((event) => {

        if (
          event.type === HttpEventType.UploadProgress ||
          event.type === HttpEventType.DownloadProgress
        ) {
          // Multipart overhead can make the request total larger than the original file.
          const size = event.total && event.total > 0 ? event.total : this.file.size;

          this.fraction.set(size > 0 ? Math.max(0, Math.min(1, event.loaded / size)) : 0);
        }
      }),
      first((event): event is HttpResponse<R> => event.type === HttpEventType.Response),
    );
  }
}

export function transferProgress<T extends SizedFile>(
  transfers: () => readonly Transfer<T>[],
): Signal<number> {

  // Recalculate queue weights only when membership or status changes. Byte events
  // only invalidate the calculation below for the requests currently in flight.
  const weights = computed(() => {

    const queue = transfers();

    let totalBytes = 0;
    let completedBytes = 0;
    let completedFiles = 0;

    const active: Transfer<T>[] = [];

    for (const transfer of queue) {
      totalBytes += transfer.weight;

      const status = transfer.status();

      if (status === 'complete') {
        completedBytes += transfer.weight;
        completedFiles++;
      } else if (status === 'active') {
        active.push(transfer);
      }
    }

    return { totalBytes, totalFiles: queue.length, completedBytes, completedFiles, active };
  });

  return computed(() => {

    const { totalBytes, totalFiles, completedBytes, completedFiles, active } = weights();

    if (totalFiles === 0) {
      return 0;
    }

    if (completedFiles === totalFiles) {
      return 100;
    }

    let bytes = completedBytes;
    let files = completedFiles;

    // A half-transferred file contributes half its bytes and half a file.
    for (const transfer of active) {
      const fraction = transfer.fraction();

      bytes += transfer.weight * fraction;
      files += fraction;
    }

    const sizePercent = (bytes * 100) / totalBytes;

    const countPercent = (files * 100) / totalFiles;

    return Math.min(99, Math.round((sizePercent + countPercent) / 2));
  });
}
