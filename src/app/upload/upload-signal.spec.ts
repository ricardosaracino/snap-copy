import { HttpErrorResponse, HttpEventType, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { EMPTY, Observable, of, take } from 'rxjs';
import { Api } from '../api/api';
import { UploadFileResponse } from '../api/api.models';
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
    succeedRequest(http.expectOne(isUploadOf(name), name));
  }

  function failUpload(name: string): void {
    http.expectOne(isUploadOf(name)).error(new ProgressEvent('error'));
    http.expectOne(isUploadOf(name)).error(new ProgressEvent('error'));
  }

  function succeedRequest(request: TestRequest): void {
    const file = (request.request.body as FormData).get('file') as File;
    request.flush({
      encFilename: btoa(file.name).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''),
      filename: file.name,
    });
  }

  it('starts idle without making a request', () => {
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.progress()).toBe(0);
    expect(uploads.results()).toEqual([]);
    expect(uploads.failures()).toEqual([]);
    http.expectNone(() => true);
  });

  it('uploads a readonly array and marks it uploaded only after every file succeeds', () => {
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first, second] as const).subscribe((outcome) => outcomes.push(outcome));

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    expect(uploads.uploaded()).toBe(false);
    http.expectNone(isUploadOf(second.name));
    succeed(first.name);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results()).toEqual([
      { status: 'uploaded', file: first, encFilename: 'YS50eHQ' },
    ]);

    succeed(second.name);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(outcomes).toEqual([
      { status: 'uploaded', file: first, encFilename: 'YS50eHQ' },
      { status: 'uploaded', file: second, encFilename: 'Yi50eHQ' },
    ]);
  });

  it('uploads from index zero forward without reordering or mutating the supplied array', () => {
    const files = Object.freeze([
      new File([], 'z.txt', { lastModified: 2000 }),
      new File([], 'a.txt', { lastModified: 3000 }),
      new File([], 'm.txt', { lastModified: 1000 }),
    ]);
    const outcomes: UploadOutcome[] = [];
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));

    for (const file of files) {
      expect(uploads.uploadingFile()).toBe(file);
      const request = http.expectOne(isUploadOf(file.name));
      http.expectNone(() => true);
      succeedRequest(request);
    }

    expect(outcomes.map((outcome) => outcome.file)).toEqual(files);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(true);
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
    http.expectNone(isUploadOf(large.name));
    smallRequest.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });

    expect(uploads.progress()).toBe(12);
    expect(outcomes).toEqual([]);
    expect(uploads.results()).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
    succeedRequest(smallRequest);
    expect(uploads.progress()).toBe(25);
    const largeRequest = http.expectOne(isUploadOf(large.name));
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });
    expect(uploads.progress()).toBe(43);
    largeRequest.event({ type: HttpEventType.UploadProgress, loaded: 1200, total: 1200 });
    expect(uploads.progress()).toBe(99);
    expect(uploads.uploading()).toBe(true);
    expect(outcomes).toHaveLength(1);
    expect(largeRequest.cancelled).toBe(false);

    succeedRequest(largeRequest);
    expect(uploads.progress()).toBe(100);
    expect(uploads.uploaded()).toBe(true);
    expect(outcomes).toHaveLength(2);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('waits for each response before starting the next file even after all bytes are sent', () => {
    const files = Array.from({ length: 4 }, (_, index) => new File(['a'], String(index) + '.txt'));
    const outcomes: UploadOutcome[] = [];
    uploads.upload(files).subscribe((outcome) => outcomes.push(outcome));

    for (const [index, file] of files.entries()) {
      const request = http.expectOne(isUploadOf(file.name));
      request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
      expect(uploads.uploadingFile()).toBe(file);
      expect(uploads.progress()).toBe(Math.min(99, (index + 1) * 25));
      expect(outcomes).toHaveLength(index);
      expect(request.cancelled).toBe(false);
      http.expectNone(() => true);
      succeedRequest(request);
    }

    expect(uploads.progress()).toBe(100);
    expect(outcomes).toHaveLength(4);
    expect(uploads.uploadingFile()).toBeNull();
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

    succeedRequest(firstRequest);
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
    succeedRequest(request);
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
    succeedRequest(request);
    expect(uploads.progress()).toBe(100);
  });

  it('retries immediately with reset progress and one outcome before starting the next file', () => {
    const outcomes: UploadOutcome[] = [];
    uploads.upload([first, second]).subscribe((outcome) => outcomes.push(outcome));
    const failed = http.expectOne(isUploadOf(first.name));
    failed.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(25);
    failed.error(new ProgressEvent('error'));

    const retry = http.expectOne(isUploadOf(first.name));
    http.expectNone(() => true);
    expect(uploads.uploadingFile()).toBe(first);
    expect(uploads.progress()).toBe(0);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(uploads.results()).toEqual([]);
    expect(outcomes).toEqual([]);

    retry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    expect(uploads.progress()).toBe(40);
    succeedRequest(retry);
    expect(outcomes).toHaveLength(1);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    succeed(second.name);

    expect(uploads.progress()).toBe(100);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.failures()).toEqual([]);
    expect(outcomes.map((outcome) => outcome.file)).toEqual([first, second]);
    expect(uploads.uploadingFile()).toBeNull();
    http.expectNone(() => true);
  });

  it('replaces failed progress on retry without counting the file twice', () => {
    uploads.upload([first, second]).subscribe();
    const failed = http.expectOne(isUploadOf(first.name));
    failed.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(uploads.progress()).toBe(25);
    failed.error(new ProgressEvent('error'));
    const automaticRetry = http.expectOne(isUploadOf(first.name));
    automaticRetry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    automaticRetry.error(new ProgressEvent('error'));
    http.expectNone(isUploadOf(first.name));
    const active = http.expectOne(isUploadOf(second.name));
    active.event({ type: HttpEventType.UploadProgress, loaded: 20, total: 100 });
    expect(uploads.progress()).toBe(10);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(10);
    expect(uploads.uploadingFile()).toBe(second);
    http.expectNone(isUploadOf(first.name));
    succeedRequest(active);
    expect(uploads.uploadingFile()).toBe(first);
    const retry = http.expectOne(isUploadOf(first.name));
    retry.event({ type: HttpEventType.UploadProgress, loaded: 80, total: 100 });
    expect(uploads.progress()).toBe(90);
    retry.error(new ProgressEvent('error'));
    http.expectOne(isUploadOf(first.name)).error(new ProgressEvent('error'));
    expect(uploads.progress()).toBe(50);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(false);

    uploads.upload([first]).subscribe();
    expect(uploads.progress()).toBe(0);
    expect(uploads.uploadingFile()).toBe(first);
    succeed(first.name);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.progress()).toBe(100);
    expect(uploads.results()).toHaveLength(2);
  });

  it('removes cancelled work from the progress total without affecting another selection', () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    const subscription = uploads.upload([small]).subscribe();
    uploads.upload([large]).subscribe();
    const cancelled = http.expectOne(isUploadOf(small.name));
    cancelled.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(uploads.progress()).toBe(25);
    http.expectNone(isUploadOf(large.name));

    subscription.unsubscribe();

    expect(cancelled.cancelled).toBe(true);
    expect(uploads.progress()).toBe(0);
    const active = http.expectOne(isUploadOf(large.name));
    active.event({ type: HttpEventType.UploadProgress, loaded: 150, total: 300 });
    expect(uploads.progress()).toBe(50);
    succeedRequest(active);
    expect(uploads.progress()).toBe(100);
  });

  it('keeps exactly one request active and uploads files in selection order', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const uploadingAtOutcome: boolean[] = [];
    uploads.upload(files).subscribe(() => uploadingAtOutcome.push(uploads.uploading()));

    for (const file of files) {
      const request = http.expectOne(isUploadOf(file.name));
      http.expectNone(() => true);
      expect(uploads.uploading()).toBe(true);
      succeedRequest(request);
    }

    expect(uploadingAtOutcome).toEqual([true, true, true, true, false]);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.results().map((result) => result.file)).toEqual(files);
  });

  it('continues queued uploads after a failure and retains their outcomes', () => {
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

    for (let attempt = 0; attempt < 2; attempt++) {
      http
        .expectOne(isUploadOf('a.txt'))
        .flush(
          { statusCode: 500, message: 'Storage unavailable' },
          { status: 500, statusText: 'Internal Server Error' },
        );
    }
    expect(uploads.uploading()).toBe(true);
    expect(uploads.failures()).toHaveLength(1);
    expect(uploads.failures()[0]).toEqual({ status: 'failed', file: first });

    succeed('b.txt');
    succeed('c.txt');
    succeed('d.txt');

    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([second, third, fourth]);
    expect(outcomes).toHaveLength(4);
    expect(complete).toHaveBeenCalledOnce();
    expect(unexpectedError).not.toHaveBeenCalled();
  });

  it.each(['empty body', 'empty token', 'no response', 'thrown error'] as const)(
    'continues uploading after an invalid response or request error (%s)',
    (failure) => {
      const uploadFile = vi.spyOn(TestBed.inject(Api), 'uploadFileEvents');
      for (let attempt = 0; attempt < 2; attempt++) {
        uploadFile.mockImplementationOnce(() => {
          if (failure === 'thrown error') {
            throw new Error('Could not start the upload.');
          }
          if (failure === 'empty token') {
            return of(new HttpResponse({ body: { encFilename: '', filename: first.name } }));
          }
          return failure === 'no response'
            ? EMPTY
            : of(new HttpResponse<UploadFileResponse>({ body: null }));
        });
      }
      const outcomes: UploadOutcome[] = [];
      uploads.upload([first, second]).subscribe((outcome) => outcomes.push(outcome));
      expect(uploads.failures().map((outcome) => outcome.file)).toEqual([first]);
      expect(uploads.uploading()).toBe(true);
      succeed(second.name);

      expect(uploadFile).toHaveBeenCalledTimes(3);
      expect(outcomes.map((outcome) => outcome.status)).toEqual(['failed', 'uploaded']);
      expect(uploads.results().map((outcome) => outcome.file)).toEqual([second]);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.uploaded()).toBe(false);
    },
  );

  it('retains successes and unrelated failures when retrying a file with the same UUID', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    succeed('a.txt');
    failUpload('b.txt');
    failUpload('c.txt');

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

  it('queues overlapping selections in order with separate outcome streams', () => {
    const files = Array.from({ length: 6 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const firstOutcomes: UploadOutcome[] = [];
    const secondOutcomes: UploadOutcome[] = [];
    const firstComplete = vi.fn();
    const secondComplete = vi.fn();
    uploads.upload(files.slice(0, 4)).subscribe({
      next: (outcome) => firstOutcomes.push(outcome),
      complete: firstComplete,
    });
    uploads.upload(files.slice(4)).subscribe({
      next: (outcome) => secondOutcomes.push(outcome),
      complete: secondComplete,
    });

    for (const file of files.slice(0, 4)) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      http.expectNone(() => true);
      expect(firstComplete).not.toHaveBeenCalled();
      succeedRequest(request);
    }

    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).not.toHaveBeenCalled();
    expect(firstOutcomes.map((outcome) => outcome.file)).toEqual(files.slice(0, 4));
    expect(secondOutcomes).toEqual([]);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploaded()).toBe(false);
    for (const file of files.slice(4)) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      http.expectNone(() => true);
      succeedRequest(request);
    }

    expect(secondComplete).toHaveBeenCalledOnce();
    expect(secondOutcomes.map((outcome) => outcome.file)).toEqual(files.slice(4));
    expect(uploads.results()).toHaveLength(6);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(true);
  });

  it('retains previous outcomes when adding a later selection', () => {
    uploads.upload([first, second]).subscribe();
    succeed('a.txt');
    failUpload('b.txt');
    const third = new File([], 'c.txt');
    uploads.upload([third]).subscribe();

    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(uploads.failures().map((failure) => failure.file)).toEqual([second]);
    succeed('c.txt');
    expect(uploads.results().map((result) => result.file)).toEqual([first, third]);
    expect(uploads.uploaded()).toBe(false);
  });

  it('preserves selection order for different files sharing a filename', () => {
    const replacement = new File(['new contents'], first.name);
    const lastReplacement = new File(['latest contents'], first.name);
    uploads.upload([first]).subscribe();
    uploads.upload([replacement, second, lastReplacement]).subscribe();

    for (const file of [first, replacement, second, lastReplacement]) {
      const request = http.expectOne(isUploadOf(file.name));
      expect(uploads.uploadingFile()).toBe(file);
      expect((request.request.body as FormData).get('file')).toMatchObject({ size: file.size });
      http.expectNone(() => true);
      succeedRequest(request);
    }

    expect(uploads.results().map((result) => result.file)).toEqual([
      first,
      replacement,
      second,
      lastReplacement,
    ]);
    expect(uploads.uploaded()).toBe(true);
  });

  it('deduplicates the same File object within a selection and while it is active or queued', () => {
    const files = [first, second, new File([], 'c.txt'), new File([], 'd.txt')];
    uploads.upload([...files, first, files[3]]).subscribe();
    const active = http.match(() => true);
    expect(active).toHaveLength(1);
    const duplicateOutcome = vi.fn();
    const duplicateComplete = vi.fn();
    uploads.upload([first, files[3]]).subscribe({
      next: duplicateOutcome,
      complete: duplicateComplete,
    });
    expect(duplicateComplete).toHaveBeenCalledOnce();
    expect(duplicateOutcome).not.toHaveBeenCalled();
    http.expectNone(() => true);

    succeedRequest(active[0]);
    succeed('b.txt');
    succeed('c.txt');
    succeed('d.txt');
    expect(uploads.results()).toHaveLength(4);
    expect(uploads.uploaded()).toBe(true);
  });

  it('cancels an automatic retry and queued work before completing callers on destruction', () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index + 1) + '.txt'));
    const firstComplete = vi.fn(completionState);
    const secondComplete = vi.fn(completionState);
    uploads.upload(files).subscribe({ complete: firstComplete });
    uploads.upload([first]).subscribe({ complete: secondComplete });
    succeed('1.txt');
    http.expectOne(isUploadOf('2.txt')).error(new ProgressEvent('error'));
    const active = http.expectOne(isUploadOf('2.txt'));
    http.expectNone(() => true);

    function completionState() {
      return {
        cancelled: active.cancelled,
        uploading: uploads.uploading(),
        uploadingFile: uploads.uploadingFile(),
        uploaded: uploads.uploaded(),
        progress: uploads.progress(),
      };
    }

    TestBed.resetTestingModule();

    expect(active.cancelled).toBe(true);
    expect(firstComplete).toHaveBeenCalledOnce();
    expect(secondComplete).toHaveBeenCalledOnce();
    const expectedCompletionState = {
      cancelled: true,
      uploading: false,
      uploadingFile: null,
      uploaded: false,
      progress: 0,
    };
    expect(firstComplete).toHaveReturnedWith(expectedCompletionState);
    expect(secondComplete).toHaveReturnedWith(expectedCompletionState);
    expect(uploads.results()).toHaveLength(1);
    uploads.upload([first]).subscribe();
    http.expectNone(() => true);
  });

  it('cancels an automatic retry on unsubscribe and permits another upload', () => {
    const subscription = uploads.upload([first]).subscribe();
    http.expectOne(isUploadOf('a.txt')).error(new ProgressEvent('error'));
    const request = http.expectOne(isUploadOf('a.txt'));
    subscription.unsubscribe();

    expect(request.cancelled).toBe(true);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(false);
    uploads.upload([second]).subscribe();
    expect(uploads.uploadingFile()).toBe(second);
    succeed('b.txt');
    expect(uploads.uploaded()).toBe(true);
  });

  it('cancels only one subscription and immediately starts waiting work from other selections', () => {
    const cancelledFiles = Array.from({ length: 4 }, (_, index) => new File([], `${index}.txt`));
    const subscription = uploads.upload(cancelledFiles).subscribe();
    const cancelledRequests = http.match(() => true);
    uploads.upload([first, second]).subscribe();
    http.expectNone(() => true);
    expect(uploads.uploadingFile()).toBe(cancelledFiles[0]);

    subscription.unsubscribe();

    expect(cancelledRequests.every((request) => request.cancelled)).toBe(true);
    http.expectNone(isUploadOf('3.txt'));
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    succeed('a.txt');
    expect(uploads.uploadingFile()).toBe(second);
    succeed('b.txt');
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
    expect(uploads.uploaded()).toBe(true);
  });

  it('withdraws a queued selection without affecting active uploads', () => {
    const files = [first, second, new File([], 'c.txt')];
    uploads.upload(files).subscribe();
    const active = http.expectOne(isUploadOf(first.name));
    const subscription = uploads.upload([new File([], 'cancelled.txt')]).subscribe();
    subscription.unsubscribe();

    expect(active.cancelled).toBe(false);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(first);
    succeedRequest(active);
    succeed(second.name);
    succeed('c.txt');
    http.expectNone(() => true);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.results()).toHaveLength(3);
  });

  it('dismisses only the removed failure while idle and preserves completed results', () => {
    const third = new File([], 'c.txt');
    uploads.upload([first, second, third]).subscribe();
    failUpload('a.txt');
    failUpload('b.txt');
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
    failUpload('a.txt');
    uploads.dismissFailure(first);

    expect(uploads.failures()).toEqual([]);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploaded()).toBe(false);
  });

  it.each([204, 404])('removes an uploaded file using its server token after HTTP %s', (status) => {
    const file = new File(['contents'], 'résumé.txt');
    const encFilename = 'csOpc3Vtw6kudHh0';
    uploads.upload([file]).subscribe();
    http.expectOne(isUploadOf(file.name)).flush({ encFilename, filename: file.name });
    expect(uploads.results()).toEqual([{ status: 'uploaded', file, encFilename }]);

    const next = vi.fn();
    const deletion = uploads.deleteUploadedFile(file);
    expect(uploads.deleting()).toBe(false);
    http.expectNone(() => true);
    deletion.subscribe(next);
    expect(uploads.deleting()).toBe(true);
    expect(uploads.results()).toHaveLength(1);
    const request = http.expectOne({
      method: 'DELETE',
      url: `/api/upload/group%2Fone/${encFilename}`,
    });
    expect(request.request.body).toBeNull();

    request.flush(null, { status, statusText: status === 204 ? 'No Content' : 'Not Found' });

    expect(next).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.results()).toEqual([]);
    expect(uploads.progress()).toBe(0);
    expect(uploads.uploaded()).toBe(false);
  });

  it('retains uploaded files after a delete error and permits retry', () => {
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    succeed(second.name);
    const results = uploads.results();
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ error });
    http
      .expectOne('/api/upload/group%2Fone/YS50eHQ')
      .flush(
        { statusCode: 500, message: 'Storage unavailable' },
        { status: 500, statusText: 'Internal Server Error' },
      );

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(HttpErrorResponse));
    expect(uploads.results()).toBe(results);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.progress()).toBe(100);

    uploads.deleteUploadedFile(first).subscribe();
    http.expectOne('/api/upload/group%2Fone/YS50eHQ').flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    expect(uploads.results().map((result) => result.file)).toEqual([second]);
  });

  it('removes every result sharing the deleted token and preserves unrelated files', () => {
    const replacement = new File(['replacement'], first.name);
    uploads.upload([first, second, replacement]).subscribe();
    succeed(first.name);
    succeed(second.name);
    succeed(replacement.name);

    uploads.deleteUploadedFile(first).subscribe();
    http.expectOne('/api/upload/group%2Fone/YS50eHQ').flush(null, {
      status: 204,
      statusText: 'No Content',
    });

    expect(uploads.results().map((result) => result.file)).toEqual([second]);
    expect(uploads.uploaded()).toBe(true);
    expect(uploads.progress()).toBe(100);
  });

  it('waits for deletion before starting a replacement queued during the request', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    uploads.deleteUploadedFile(first).subscribe();
    const deletion = http.expectOne('/api/upload/group%2Fone/YS50eHQ');
    const replacement = new File(['replacement'], first.name);
    uploads.upload([replacement]).subscribe();
    http.expectNone(isUploadOf(first.name));
    expect(uploads.uploadingFile()).toBeNull();

    deletion.flush(null, { status: 204, statusText: 'No Content' });
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(replacement);
    succeed(replacement.name);
    expect(uploads.uploadingFile()).toBeNull();

    expect(uploads.results().map((result) => result.file)).toEqual([replacement]);
    expect(uploads.uploaded()).toBe(true);
  });

  it.each(['failure', 'unsubscribe'] as const)(
    'starts waiting uploads after deletion ends with %s',
    (outcome) => {
      uploads.upload([first]).subscribe();
      succeed(first.name);
      const error = vi.fn();
      const subscription = uploads.deleteUploadedFile(first).subscribe({ error });
      const deletion = http.expectOne('/api/upload/group%2Fone/YS50eHQ');
      uploads.upload([second]).subscribe();
      http.expectNone(isUploadOf(second.name));

      if (outcome === 'failure') {
        deletion.error(new ProgressEvent('error'));
        expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(HttpErrorResponse));
      } else {
        subscription.unsubscribe();
        expect(deletion.cancelled).toBe(true);
        expect(error).not.toHaveBeenCalled();
      }

      expect(uploads.deleting()).toBe(false);
      expect(uploads.uploading()).toBe(true);
      succeed(second.name);
      expect(uploads.results().map((result) => result.file)).toEqual([first, second]);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.uploaded()).toBe(true);
    },
  );

  it('rejects deleting untracked files or overlapping upload and delete operations', () => {
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ error });
    http.expectNone(() => true);
    uploads.upload([first, second]).subscribe();
    succeed(first.name);
    uploads.deleteUploadedFile(first).subscribe({ error });
    http.expectNone((request) => request.method === 'DELETE');
    succeed(second.name);

    uploads.deleteUploadedFile(first).subscribe();
    const deletion = http.expectOne('/api/upload/group%2Fone/YS50eHQ');
    uploads.deleteUploadedFile(second).subscribe({ error });
    expect(error).toHaveBeenCalledTimes(3);
    expect(uploads.deleting()).toBe(true);
    http.expectNone(() => true);
    deletion.flush(null, { status: 204, statusText: 'No Content' });

    expect(uploads.results().map((result) => result.file)).toEqual([second]);
    expect(uploads.deleting()).toBe(false);
  });

  it('cancels deletion and queued uploads when its injection context is destroyed', () => {
    uploads.upload([first]).subscribe();
    succeed(first.name);
    const next = vi.fn();
    const error = vi.fn();
    uploads.deleteUploadedFile(first).subscribe({ next, error });
    const deletion = http.expectOne('/api/upload/group%2Fone/YS50eHQ');
    uploads.upload([second]).subscribe();
    http.expectNone(isUploadOf(second.name));

    TestBed.resetTestingModule();

    expect(deletion.cancelled).toBe(true);
    expect(uploads.deleting()).toBe(false);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
    expect(next).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    uploads.deleteUploadedFile(first).subscribe({ next, error });
    http.expectNone(() => true);
  });

  it.each(['upload', 'deletion'])(
    'ignores a deferred %s subscribed after destruction',
    (operation) => {
      uploads.upload([first]).subscribe();
      succeed(first.name);
      const attempt: Observable<UploadOutcome | void> =
        operation === 'upload' ? uploads.upload([second]) : uploads.deleteUploadedFile(first);
      TestBed.resetTestingModule();
      const results = uploads.results();
      const failures = uploads.failures();
      const next = vi.fn();
      const error = vi.fn();
      const complete = vi.fn();

      attempt.subscribe({ next, error, complete });

      expect(complete).toHaveBeenCalledOnce();
      expect(next).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(uploads.results()).toBe(results);
      expect(uploads.failures()).toBe(failures);
      expect(uploads.uploading()).toBe(false);
      expect(uploads.deleting()).toBe(false);
      expect(uploads.uploaded()).toBe(false);
      expect(uploads.progress()).toBe(0);
      http.expectNone(() => true);
    },
  );

  it('honors early unsubscribe even when a request completes synchronously', () => {
    const uploadFile = vi
      .spyOn(TestBed.inject(Api), 'uploadFileEvents')
      .mockReturnValue(
        of(new HttpResponse({ body: { encFilename: 'YS50eHQ', filename: 'a.txt' } })),
      );
    uploads.upload([first, second]).pipe(take(1)).subscribe();

    expect(uploadFile).toHaveBeenCalledExactlyOnceWith('group/one', first);
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.results().map((result) => result.file)).toEqual([first]);
  });

  it('preserves the uploading state of an attempt started in a completion callback', () => {
    uploads.upload([first]).subscribe({
      complete: () => uploads.upload([second]).subscribe(),
    });
    succeed('a.txt');

    expect(uploads.uploading()).toBe(true);
    expect(uploads.uploadingFile()).toBe(second);
    expect(uploads.uploaded()).toBe(false);
    succeed('b.txt');
    expect(uploads.uploading()).toBe(false);
    expect(uploads.uploadingFile()).toBeNull();
    expect(uploads.uploaded()).toBe(true);
  });
});
