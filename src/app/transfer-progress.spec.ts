import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import { Transfer, transferProgress } from './transfer-progress';

describe('transferProgress', () => {
  it('reuses the queue weights between byte events and waits for the final response', () => {
    const first = new Transfer({ size: 300 });
    const last = new Transfer({ size: 100 });
    const queue = vi.fn(() => [first, last]);
    const progress = transferProgress(queue);
    const events = new Subject<HttpEvent<Blob>>();
    first.status.set('complete');
    last.request(() => events).subscribe(() => last.status.set('complete'));

    expect(progress()).toBe(75);
    events.next({ type: HttpEventType.DownloadProgress, loaded: 40 });
    expect(progress()).toBe(85);
    events.next({ type: HttpEventType.DownloadProgress, loaded: 100 });
    expect(progress()).toBe(99);
    expect(queue).toHaveBeenCalledOnce();

    events.next(new HttpResponse({ body: new Blob() }));
    expect(progress()).toBe(100);
  });
});
