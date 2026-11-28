import { HttpErrorResponse, HttpEventType, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of, take } from 'rxjs';
import { FilesApi } from '../api/files-api';
import { UploadOutcome, UploadSignal, uploadSignal } from './upload-signal';

describe('uploadSignal', () => {
  let http: HttpTestingController;
  let uploads: UploadSignal;
  const first = new File(['a'], 'a.txt');
  const second = new File(['b'], 'b.txt');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    uploads = TestBed.runInInjectionContext(() => uploadSignal('group/one'));
  });

  afterEach(() => {
    http.verify();
  });

  function isUploadOf(name: string): (request: HttpRequest<unknown>) => boolean {
    return (request) => {
      const body = request.body;
      const file = body instanceof FormData ? body.get('file') : null;
      return (
        request.method === 'POST' &&
        request.url === '/api/upload/group%2Fone' &&
        file instanceof File &&
        file.name === name
      );
    };
  }

  function succeed(name: string): void {
    http.expectOne(isUploadOf(name), name).flush({ filename: btoa(name).replace(/=/g, '') });
  }

  it('starts idle without making a request', () => {
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.progress()).toBe(0);
    expect(uploads.results()).toEqual([]);
    expect(uploads.failures()).toEqual([]);
    http.expectNone(() => true);
  });

  it('uploads a readonly array and marks it uploaded only after every file succeeds', () => {
    const outcomes: UploadOutcome[] = [];
    const files = [first, second] as const;
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    succeed('b.txt');
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results()).toEqual([{ status: 'uploaded', file: second, filename: 'Yi50eHQ' }]);

    succeed('a.txt');
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(outcomes).toEqual([
      { status: 'uploaded', file: second, filename: 'Yi50eHQ' },
      { status: 'uploaded', file: first, filename: 'YS50eHQ' },
    ]);
  });

  it('accepts the FileList contract and snapshots it before subscription', () => {
    const files = [first, second];
    const fileList: FileList = Object.assign(files, {
      item: (index: number) => files[index] ?? null,
    });
    const attempt = uploads.upload(fileList);
    files.pop();

    expect(uploads.uploading()).toBe(false);
    http.expectNone(() => true);
    attempt.subscribe();
    succeed('a.txt');
    succeed('b.txt');

    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    expect(uploads.uploaded()).toBe(true);
  });

  it('weights transfer fractions by file size and waits for responses before reporting 100%', () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    const outcomes: UploadOutcome[] = [];
    const complete = vi.fn();
    uploads.upload([small, large]).subscribe({
      next: (outcome) => outcomes.push(outcome),
      complete,
    });
    const smallRequest = http.expectOne(isUploadOf(small.name));
    const largeRequest = http.expectOne(isUploadOf(large.name));
    smallRequest.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });

    expect(uploads.progress()).toBe(31);
    expect(outcomes).toEqual([]);
    expect(uploads.results()).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
    smallRequest.flush({ filename: 'small' });
    expect(uploads.progress()).toBe(43);
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 1200, total: 1200 });
    expect(uploads.progress()).toBe(99);
    expect(uploads.uploading()).toBe(true);
    expect(outcomes).toHaveLength(1);
    expect(largeRequest.cancelled).toBe(false);

    largeRequest.flush({ filename: 'large' });
    expect(uploads.progress()).toBe(100);
    expect(uploads.uploaded()).toBe(true);
    expect(outcomes).toHaveLength(2);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('keeps requests in their slots after all their bytes have been sent', () => {
    const files = Array.from({ length: 4 }, (_, index) => new File(['a'], `${index}.txt`));
    const outcomes: UploadOutcome[] = [];
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));
    const active = http.match(() => true);
    expect(active).toHaveLength(3);
    for (const request of active) {
      request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    }

    expect(uploads.progress()).toBe(75);
    expect(outcomes).toEqual([]);
    http.expectNone(() => true);
    expect(active.every((request) => !request.cancelled)).toBe(true);
    active[0].flush({ filename: 'first' });
    const last = http.expectOne(isUploadOf('3.txt'));
    active[1].flush({ filename: 'second' });
    active[2].flush({ filename: 'third' });
    last.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(uploads.progress()).toBe(99);
    last.flush({ filename: 'last' });
    expect(uploads.progress()).toBe(100);
    expect(outcomes).toHaveLength(4);
  });

  it('includes overlapping selections and resets only when new work is accepted while idle', () => {
    uploads.upload([first]).subscribe();
    const firstRequest = http.expectOne(isUploadOf(first.name));
    firstRequest.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(50);
    uploads.upload([second]).subscribe();
    expect(uploads.progress()).toBe(25);
    uploads.upload([first, second]).subscribe();
    uploads.upload([]).subscribe();
    expect(uploads.progress()).toBe(25);

    firstRequest.flush({ filename: 'first' });
    expect(uploads.progress()).toBe(50);
    succeed(second.name);
    expect(uploads.progress()).toBe(100);
    uploads.upload([]).subscribe();
    expect(uploads.progress()).toBe(100);

    const later = new File(['contents'], 'later.txt');
    uploads.upload([later]).subscribe();
    expect(uploads.progress()).toBe(0);
    expect(uploads.results()).toHaveLength(2);
    succeed(later.name);
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toHaveLength(3);
  });

  it('uses file size when a progress event has no usable total and clamps the result', () => {
    const file = new File(['a'.repeat(100)], 'file.txt');
    uploads.upload([file]).subscribe();
    const request = http.expectOne(isUploadOf(file.name));
    request.event({ type: HttpEventType.UploadProgress, loaded: 25 });
    expect(uploads.progress()).toBe(25);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 0 });
    expect(uploads.progress()).toBe(50);
    request.event({ type: HttpEventType.UploadProgress, loaded: 150 });
    expect(uploads.progress()).toBe(99);
    request.flush({ filename: 'file' });
    expect(uploads.progress()).toBe(100);
  });

  it('handles empty files with and without a computable transfer total', () => {
    uploads.upload([new File([], 'empty.txt')]).subscribe();
    const request = http.expectOne(isUploadOf('empty.txt'));
    request.event({ type: HttpEventType.UploadProgress, loaded: 50 });
    expect(uploads.progress()).toBe(0);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(50);
    request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(uploads.progress()).toBe(99);
    request.flush({ filename: 'empty' });
    expect(uploads.progress()).toBe(100);
  });

  it('replaces failed progress on retry without counting the file twice', () => {
    uploads.upload([first, second]).subscribe();
    const failed = http.expectOne(isUploadOf(first.name));
    const active = http.expectOne(isUploadOf(second.name));
    failed.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    active.event({ type: HttpEventType.UploadProgress, loaded: 20, total: 100 });
    expect(uploads.progress()).toBe(35);
    failed.error(new ProgressEvent('error'));
    expect(uploads.progress()).toBe(10);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(10);
    const retry = http.expectOne(isUploadOf(first.name));
    retry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    expect(uploads.progress()).toBe(50);
    retry.error(new ProgressEvent('error'));
    active.flush({ filename: 'second' });
    expect(uploads.progress()).toBe(50);
    expect(uploads.uploaded()).toBe(false);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(0);
    succeed(first.name);
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toHaveLength(2);
  });

  it('removes cancelled work from the progress total without affecting another selection', () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    const subscription = uploads.upload([small]).subscribe();
    uploads.upload([large]).subscribe();
    const cancelled = http.expectOne(isUploadOf(small.name));
    const active = http.expectOne(isUploadOf(large.name));
    cancelled.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    active.event({ type: HttpEventType.UploadProgress, loaded: 150, total: 300 });
    expect(uploads.progress()).toBe(62);

    subscription.unsubscribe();

    expect(cancelled.cancelled).toBe(true);
    expect(active.cancelled).toBe(false);
    expect(uploads.progress()).toBe(50);
    active.flush({ filename: 'large' });
    expect(uploads.progress()).toBe(100);
  });

  it('keeps at most three requests active and starts queued files as requests finish', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], `${index + 1}.txt`));
    uploads.upload(files).subscribe();
    const initial = http.match(() => true);

    expect(initial).toHaveLength(3);
    http.expectNone(isUploadOf('4.txt'));
    http.expectNone(isUploadOf('5.txt'));

    initial[0].flush({ filename: 'MS50eHQ' });
    const fourth = http.expectOne(isUploadOf('4.txt'));
    http.expectNone(isUploadOf('5.txt'));
    initial[1].flush({ filename: 'Mi50eHQ' });
    const fifth = http.expectOne(isUploadOf('5.txt'));

    initial[2].flush({ filename: 'My50eHQ' });
    fourth.flush({ filename: 'NC50eHQ' });
    expect(uploads.uploading()).toBe(true);
    fifth.flush({ filename: 'NS50eHQ' });

    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.results()).toHaveLength(5);
  });

  it('continues active and queued uploads after a failure and retains their outcomes', () => {
    const third = new File([], 'c.txt');
    const fourth = new File([], 'd.txt');
    const outcomes: UploadOutcome[] = [];
    const complete = vi.fn();
    const unexpectedError = vi.fn();
    uploads.upload([first, second, third, fourth]).subscribe({
      next: (outcome) => outcomes.push(outcome),
      complete,
      error: unexpectedError,
    });

    http
      .expectOne(isUploadOf('a.txt'))
      .flush(
        { statusCode: 500, message: 'Storage unavailable' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    expect(uploads.uploading()).toBe(true);
    expect(uploads.failures()).toHaveLength(1);
    expect(uploads.failures()[0].file).toBe(first);
    expect(uploads.failures()[0].error).toBeInstanceOf(HttpErrorResponse);

    succeed('d.txt');
    succeed('b.txt');
    succeed('c.txt');

    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([fourth, second, third]);
    expect(outcomes).toHaveLength(4);
    expect(complete).toHaveBeenCalledOnce();
    expect(unexpectedError).not.toHaveBeenCalled();
  });

  it('retains successes and unrelated failures when retrying a file with the same UUID', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    succeed('a.txt');
    http.expectOne(isUploadOf('b.txt')).error(new ProgressEvent('error'));
    http.expectOne(isUploadOf('c.txt')).error(new ProgressEvent('error'));

    expect(uploads.failures()).toHaveLength(2);
    expect(uploads.results()).toHaveLength(1);
    expect(uploads.uploaded()).toBe(false);

    uploads.upload([second]).subscribe();
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([third]);
    http.expectNone(isUploadOf('a.txt'));
    succeed('b.txt');

    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    uploads.upload([third]).subscribe();
    succeed('c.txt');
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results().map((result) => result.file)).toEqual([first, second, third]);
  });

  it('ignores empty selections without changing idle or completed state', () => {
    uploads.upload([]).subscribe();
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    http.expectNone(() => true);

    uploads.upload([first]).subscribe();
    succeed('a.txt');
    const results = uploads.results();
    uploads.upload([]).subscribe();

    expect(uploads.uploaded()).toBe(true);
    expect(uploads.results()).toBe(results);
    http.expectNone(() => true);
  });

  it('shares three slots across overlapping selections with separate outcome streams', () => {
    const files = Array.from({ length: 6 }, (_, index) => new File([], `${index + 1}.txt`));
    const firstOutcomes: UploadOutcome[] = [];
    const secondOutcomes: UploadOutcome[] = [];
    const firstComplete = vi.fn();
    const secondComplete = vi.fn();
    uploads.upload(files.slice(0, 4)).subscribe({
      next: (outcome) => firstOutcomes.push(outcome),
      complete: firstComplete,
    });
    const initial = http.match(() => true);
    expect(initial).toHaveLength(3);
    uploads.upload(files.slice(4)).subscribe({
      next: (outcome) => secondOutcomes.push(outcome),
      complete: secondComplete,
    });
    http.expectNone(() => true);

    initial[0].flush({ filename: 'MS50eHQ' });
    const fourth = http.expectOne(isUploadOf('4.txt'));
    http.expectNone(() => true);
    initial[1].flush({ filename: 'Mi50eHQ' });
    const fifth = http.expectOne(isUploadOf('5.txt'));
    http.expectNone(() => true);
    initial[2].flush({ filename: 'My50eHQ' });
    const sixth = http.expectOne(isUploadOf('6.txt'));
    fourth.flush({ filename: 'NC50eHQ' });

    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).not.toHaveBeenCalled();
    expect(firstOutcomes.map((outcome) => outcome.file)).toEqual(files.slice(0, 4));
    expect(secondOutcomes).toEqual([]);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    sixth.flush({ filename: 'Ni50eHQ' });
    fifth.flush({ filename: 'NS50eHQ' });

    expect(secondComplete).toHaveBeenCalledOnce();
    expect(secondOutcomes.map((outcome) => outcome.file)).toEqual([files[5], files[4]]);
    expect(uploads.results()).toHaveLength(6);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
  });

  it('retains previous outcomes when adding a later selection', () => {
    uploads.upload([first, second]).subscribe();
    succeed('a.txt');
    http.expectOne(isUploadOf('b.txt')).error(new ProgressEvent('error'));
    const third = new File([], 'c.txt');
    uploads.upload([third]).subscribe();

    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
    succeed('c.txt');
    expect(uploads.results().map((result) => result.file)).toEqual([first, third]);
    expect(uploads.uploaded()).toBe(false);
  });

  it('serializes replacements with the same filename while allowing unrelated files to proceed', () => {
    const replacement = new File(['new contents'], first.name);
    const lastReplacement = new File(['latest contents'], first.name);
    uploads.upload([first]).subscribe();
    const originalRequest = http.expectOne(isUploadOf('a.txt'));
    uploads.upload([replacement, second, lastReplacement]).subscribe();

    http.expectNone(isUploadOf('a.txt'));
    succeed('b.txt');
    http.expectNone(isUploadOf('a.txt'));
    originalRequest.flush({ filename: 'YS50eHQ' });
    succeed('a.txt');
    succeed('a.txt');

    expect(uploads.results().map((result) => result.file)).toEqual([
      second,
      first,
      replacement,
      lastReplacement,
    ]);
    expect(uploads.uploaded()).toBe(true);
  });

  it('deduplicates the same File object within a selection and while it is active or queued', () => {
    const files = [first, second, new File([], 'c.txt'), new File([], 'd.txt')];
    uploads.upload([...files, first, files[3]]).subscribe();
    const active = http.match(() => true);
    expect(active).toHaveLength(3);
    const duplicateOutcome = vi.fn();
    const duplicateComplete = vi.fn();
    uploads.upload([first, files[3]]).subscribe({
      next: duplicateOutcome,
      complete: duplicateComplete,
    });
    expect(duplicateComplete).toHaveBeenCalledOnce();
    expect(duplicateOutcome).not.toHaveBeenCalled();
    http.expectNone(() => true);

    active[0].flush({ filename: 'YS50eHQ' });
    succeed('d.txt');
    active[1].flush({ filename: 'Yi50eHQ' });
    active[2].flush({ filename: 'Yy50eHQ' });
    expect(uploads.results()).toHaveLength(4);
    expect(uploads.uploaded()).toBe(true);
  });

  it('cancels active requests and queued work when its injection context is destroyed', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], `${index + 1}.txt`));
    const firstComplete = vi.fn();
    const secondComplete = vi.fn();
    uploads.upload(files).subscribe({ complete: firstComplete });
    uploads.upload([first]).subscribe({ complete: secondComplete });
    const active = http.match(() => true);
    active[0].flush({ filename: 'MS50eHQ' });
    const fourth = http.expectOne(isUploadOf('4.txt'));

    TestBed.resetTestingModule();

    expect(active[1].cancelled).toBe(true);
    expect(active[2].cancelled).toBe(true);
    expect(fourth.cancelled).toBe(true);
    expect(uploads.progress()).toBe(0);
    http.expectNone(isUploadOf('5.txt'));
    http.expectNone(isUploadOf('a.txt'));
    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).toHaveBeenCalledOnce();
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results()).toHaveLength(1);

    uploads.upload([first]).subscribe();
    http.expectNone(() => true);
  });

  it('clears uploading on explicit unsubscribe and permits another attempt', () => {
    const subscription = uploads.upload([first]).subscribe();
    const request = http.expectOne(isUploadOf('a.txt'));
    subscription.unsubscribe();

    expect(request.cancelled).toBe(true);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    uploads.upload([second]).subscribe();
    succeed('b.txt');
    expect(uploads.uploaded()).toBe(true);
  });

  it('cancels only one subscription and immediately starts waiting work from other selections', () => {
    const cancelledFiles = Array.from({ length: 4 }, (_, index) => new File([], `${index}.txt`));
    const subscription = uploads.upload(cancelledFiles).subscribe();
    const cancelledRequests = http.match(() => true);
    uploads.upload([first, second]).subscribe();
    http.expectNone(() => true);

    subscription.unsubscribe();

    expect(cancelledRequests.every((request) => request.cancelled)).toBe(true);
    http.expectNone(isUploadOf('3.txt'));
    expect(uploads.uploading()).toBe(true);
    succeed('a.txt');
    succeed('b.txt');
    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    expect(uploads.uploaded()).toBe(true);
  });

  it('withdraws a queued selection without affecting active uploads', () => {
    const files = [first, second, new File([], 'c.txt')];
    uploads.upload(files).subscribe();
    const active = http.match(() => true);
    const subscription = uploads.upload([new File([], 'cancelled.txt')]).subscribe();
    subscription.unsubscribe();

    expect(active.every((request) => !request.cancelled)).toBe(true);
    expect(uploads.uploading()).toBe(true);
    for (const request of active) {
      request.flush({ filename: 'encoded' });
    }
    http.expectNone(() => true);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.results()).toHaveLength(3);
  });

  it('dismisses only the removed failure while idle and preserves completed results', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    http.expectOne(isUploadOf('a.txt')).error(new ProgressEvent('error'));
    http.expectOne(isUploadOf('b.txt')).error(new ProgressEvent('error'));
    uploads.dismissFailure(first);
    expect(uploads.failures()).toHaveLength(2);
    succeed('c.txt');

    uploads.dismissFailure(first);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
    expect(uploads.progress()).toBe(50);
    expect(uploads.uploaded()).toBe(false);
    uploads.dismissFailure(second);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results().map((result) => result.file)).toEqual([third]);
    expect(uploads.progress()).toBe(100);
    expect(uploads.uploaded()).toBe(true);
  });

  it('does not report completion when every failed file was removed without any success', () => {
    uploads.upload([first]).subscribe();
    http.expectOne(isUploadOf('a.txt')).error(new ProgressEvent('error'));
    uploads.dismissFailure(first);

    expect(uploads.failures()).toEqual([]);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
  });

  it('honors early unsubscribe even when a request completes synchronously', () => {
    const uploadFile = vi
      .spyOn(TestBed.inject(FilesApi), 'uploadFileEvents')
      .mockReturnValue(of(new HttpResponse({ body: { filename: 'YS50eHQ' } })));
    uploads.upload([first, second]).pipe(take(1)).subscribe();

    expect(uploadFile).toHaveBeenCalledExactlyOnceWith('group/one', first);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
  });

  it('preserves the uploading state of an attempt started in a completion callback', () => {
    uploads.upload([first]).subscribe({
      complete: () => uploads.upload([second]).subscribe(),
    });
    succeed('a.txt');

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    succeed('b.txt');
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
  });
});
