import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { computed, Signal, signal } from '@angular/core';
import { concatMap, first, Observable, of, tap } from 'rxjs';

interface SizedFile {
  readonly size: number;
}

/** A single queue entry. Retries restart its progress without adding another file. */
export class Transfer<T extends SizedFile> {

  readonly status = signal<'queued' | 'active' | 'complete' | 'failed'>('queued');

  readonly loaded = signal(0);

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

        this.loaded.set(0);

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

          const fraction = size > 0 ? Math.max(0, Math.min(1, event.loaded / size)) : 0;

          this.loaded.set(this.weight * fraction);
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

    let total = 0;
    let completed = 0;

    const active: Transfer<T>[] = [];

    for (const transfer of transfers()) {
      total += transfer.weight;

      const status = transfer.status();

      if (status === 'complete') {
        completed += transfer.weight;
      } else if (status === 'active') {
        active.push(transfer);
      }
    }

    return { total, completed, active };
  });

  return computed(() => {

    const { total, completed, active } = weights();

    if (total === 0) {
      return 0;
    }

    if (completed === total) {
      return 100;
    }

    const loaded = active.reduce((sum, transfer) => sum + transfer.loaded(), completed);

    return Math.min(99, Math.floor((loaded * 100) / total));
  });
}
