import { HttpErrorResponse, HttpEvent, HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, lastValueFrom } from 'rxjs';
import { Api } from './api';
import { API_BASE_URL } from './api-base-url';
import { ListFilesResponse, SendSupportEmailRequest, UploadFileResponse } from './api.models';

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('Api', () => {
  const uuid = 'team/北 100%?#';
  const encodedUuid = 'team%2F%E5%8C%97%20100%25%3F%23';
  const encFilename = 'cmVwb3J0LnBkZg';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('provides the build-time base URL and a singleton client', () => {
    expect(TestBed.inject(API_BASE_URL)).toBe('/api');
    expect(TestBed.inject(Api)).toBe(TestBed.inject(Api));
  });

  it.each([
    { name: 'résumé 北.pdf', token: 'csOpc3Vtw6kg5YyXLnBkZg', bytes: [0, 1, 128, 255] },
    { name: 'empty.txt', token: 'ZW1wdHkudHh0', bytes: [] },
  ])('uploads $name with its original name and bytes', async ({ name, token, bytes }) => {
    const api = TestBed.inject(Api);
    const http = TestBed.inject(HttpTestingController);
    const file = new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' });
    const result = lastValueFrom(api.uploadFileEvents(uuid, file));

    const request = http.expectOne(`/api/upload/${encodedUuid}`);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Content-Type')).toBe(false);
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.withCredentials).toBe(false);

    const body = request.request.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(Array.from(body.keys())).toEqual(['file']);
    const uploadedFile = body.get('file') as File;
    expect(uploadedFile).toBeInstanceOf(File);
    expect(uploadedFile.name).toBe(name);
    expect(Array.from(await readBytes(uploadedFile))).toEqual(bytes);

    const response: UploadFileResponse = { encFilename: token, filename: name };
    request.flush(response);
    await expect(result).resolves.toMatchObject({ type: HttpEventType.Response, body: response });
  });

  it.each([
    {
      files: [
        {
          encFilename: '8J-YgC50eHQ',
          filename: '😀.txt',
          size: 0,
          expiresAt: '2026-12-15T14:30:00.000Z',
          thumbnailUrl: null,
          thumbnailLargeUrl: null,
        },
        {
          encFilename: 'cGhvdG8ucG5n',
          filename: 'photo.png',
          size: 16384,
          expiresAt: '2026-12-15T14:45:12.345Z',
          thumbnailUrl: `/thumbnail/${encodedUuid}/cGhvdG8ucG5n`,
          thumbnailLargeUrl: `/thumbnail/large/${encodedUuid}/cGhvdG8ucG5n`,
        },
        {
          encFilename,
          filename: 'report.pdf',
          size: 5 * 1024 ** 3,
          expiresAt: '2026-12-15T15:00:00.000Z',
          thumbnailUrl: null,
          thumbnailLargeUrl: null,
        },
      ],
    },
    { files: [] },
  ] satisfies ListFilesResponse[])(
    'returns the server file list unchanged: $files',
    async (response) => {
      const result = firstValueFrom(TestBed.inject(Api).listFiles(uuid));
      const request = TestBed.inject(HttpTestingController).expectOne(
        `/api/download/${encodedUuid}`,
      );

      expect(request.request.method).toBe('GET');
      expect(request.request.responseType).toBe('json');
      request.flush(response);

      await expect(result).resolves.toEqual(response);
    },
  );

  it('reports upload events and the final response for the same multipart endpoint', async () => {
    const file = new File(['contents'], 'résumé 北.txt');
    const events: HttpEvent<UploadFileResponse>[] = [];
    const complete = vi.fn();
    TestBed.inject(Api)
      .uploadFileEvents(uuid, file)
      .subscribe({
        next: (event) => events.push(event),
        complete,
      });
    const request = TestBed.inject(HttpTestingController).expectOne(`/api/upload/${encodedUuid}`);

    expect(request.request.method).toBe('POST');
    expect(request.request.reportUploadProgress).toBe(true);
    expect(request.request.reportDownloadProgress).toBe(false);
    expect(request.request.headers.has('Content-Type')).toBe(false);
    const body = request.request.body as FormData;
    const uploaded = body.get('file') as File;
    expect(Array.from(body.keys())).toEqual(['file']);
    expect(uploaded.name).toBe(file.name);
    expect(await readBytes(uploaded)).toEqual(await readBytes(file));

    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(events).toEqual([
      { type: HttpEventType.Sent },
      { type: HttpEventType.UploadProgress, loaded: 50, total: 100 },
    ]);
    expect(complete).not.toHaveBeenCalled();
    const response: UploadFileResponse = {
      encFilename: 'csOpc3Vtw6kg5YyXLnR4dA',
      filename: file.name,
    };
    request.flush(response);
    expect(events.at(-1)).toMatchObject({ type: HttpEventType.Response, body: response });
    expect(complete).toHaveBeenCalledOnce();
  });

  it('encodes a literal percent sequence in the original identifier exactly once', async () => {
    const api = TestBed.inject(Api);
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(api.listFiles('group%2Fname'));
    http.expectOne('/api/download/group%252Fname').flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });

    const download = lastValueFrom(api.downloadFileEvents('group%2Fname', encFilename));
    http.expectOne(`/api/download/group%252Fname/${encFilename}`).flush(new Blob([]));
    await expect(download).resolves.toMatchObject({ type: HttpEventType.Response, status: 200 });

    const deleted = firstValueFrom(api.deleteFile('group%2Fname', encFilename));
    http
      .expectOne(`/api/upload/group%252Fname/${encFilename}`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await expect(deleted).resolves.toBeUndefined();
  });

  it.each([
    { label: 'binary', bytes: [0, 128, 255, 10] },
    { label: 'empty', bytes: [] },
  ])('reports progress and the final $label download with headers', async ({ bytes }) => {
    const events: HttpEvent<Blob>[] = [];
    const complete = vi.fn();
    TestBed.inject(Api)
      .downloadFileEvents(uuid, encFilename)
      .subscribe({ next: (event) => events.push(event), complete });
    const request = TestBed.inject(HttpTestingController).expectOne(
      `/api/download/${encodedUuid}/${encFilename}`,
    );

    expect(request.request.method).toBe('GET');
    expect(request.request.responseType).toBe('blob');
    expect(request.request.reportDownloadProgress).toBe(true);
    expect(request.request.reportUploadProgress).toBe(false);
    const progress: HttpEvent<Blob> = {
      type: HttpEventType.DownloadProgress,
      loaded: bytes.length,
      total: bytes.length,
    };
    request.event(progress);
    expect(events).toEqual([{ type: HttpEventType.Sent }, progress]);
    expect(complete).not.toHaveBeenCalled();

    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    const disposition = 'attachment; filename=report.pdf; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.pdf';
    request.flush(blob, {
      headers: { 'Content-Disposition': disposition, 'Content-Length': String(bytes.length) },
    });
    const response = events.at(-1);
    if (response?.type !== HttpEventType.Response) {
      throw new Error('Expected a final HTTP response.');
    }
    expect(response.status).toBe(200);
    expect(response.body).toBe(blob);
    expect(Array.from(await readBytes(response.body!))).toEqual(bytes);
    expect(response.headers.get('Content-Disposition')).toBe(disposition);
    expect(response.headers.get('Content-Length')).toBe(String(bytes.length));
    expect(complete).toHaveBeenCalledOnce();
  });

  it.each([
    { statusCode: 400, message: 'Invalid Base64URL encFilename', error: 'Bad Request' },
    { statusCode: 404, message: 'File not found', error: 'Not Found' },
    { statusCode: 500, message: 'Internal server error' },
  ])('preserves download event error Blobs with status $statusCode', async (error) => {
    const result = lastValueFrom(TestBed.inject(Api).downloadFileEvents(uuid, encFilename));
    const blob = new Blob([JSON.stringify(error)], { type: 'application/json' });
    const rejected = expect(result).rejects.toMatchObject({
      status: error.statusCode,
      error: blob,
    });
    TestBed.inject(HttpTestingController)
      .expectOne(`/api/download/${encodedUuid}/${encFilename}`)
      .flush(blob, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('propagates download event network failures', async () => {
    const result = lastValueFrom(TestBed.inject(Api).downloadFileEvents(uuid, encFilename));
    const error = new ProgressEvent('error');
    const rejected = expect(result).rejects.toMatchObject({ status: 0, error });
    TestBed.inject(HttpTestingController)
      .expectOne(`/api/download/${encodedUuid}/${encFilename}`)
      .error(error);

    await rejected;
  });

  it('deletes a file with no request body and emits undefined after HTTP 204', () => {
    const next = vi.fn();
    const complete = vi.fn();
    TestBed.inject(Api).deleteFile(uuid, encFilename).subscribe({ next, complete });
    const request = TestBed.inject(HttpTestingController).expectOne(
      `/api/upload/${encodedUuid}/${encFilename}`,
    );

    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    expect(request.request.headers.has('Content-Type')).toBe(false);
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.withCredentials).toBe(false);
    expect(next).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(next).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(complete).toHaveBeenCalledOnce();
  });

  it.each([
    { statusCode: 400, message: 'Invalid Base64URL encFilename', error: 'Bad Request' },
    { statusCode: 404, message: 'File not found', error: 'Not Found' },
    { statusCode: 500, message: 'Internal server error' },
  ])('propagates delete errors with status $statusCode', async (error) => {
    const result = firstValueFrom(TestBed.inject(Api).deleteFile(uuid, encFilename));
    const url = `/api/upload/${encodedUuid}/${encFilename}`;
    const rejected = expect(result).rejects.toMatchObject({ status: error.statusCode, error, url });
    TestBed.inject(HttpTestingController)
      .expectOne(url)
      .flush(error, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('preserves HTTP 404 when the same file is deleted again', async () => {
    const api = TestBed.inject(Api);
    const http = TestBed.inject(HttpTestingController);
    const url = `/api/upload/${encodedUuid}/${encFilename}`;
    const first = firstValueFrom(api.deleteFile(uuid, encFilename));
    http.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    await expect(first).resolves.toBeUndefined();

    const repeated = firstValueFrom(api.deleteFile(uuid, encFilename));
    const error = { statusCode: 404, message: 'File not found', error: 'Not Found' };
    const rejected = expect(repeated).rejects.toMatchObject({ status: 404, error });
    http.expectOne(url).flush(error, { status: 404, statusText: 'Not Found' });

    await rejected;
  });

  it.each([
    { statusCode: 400, message: 'File is required', error: 'Bad Request' },
    { statusCode: 500, message: 'Internal server error' },
  ])('propagates upload errors with status $statusCode', async (error) => {
    const result = lastValueFrom(
      TestBed.inject(Api).uploadFileEvents(uuid, new File([], 'file.txt')),
    );
    const rejected = expect(result).rejects.toMatchObject({
      status: error.statusCode,
      error,
      url: `/api/upload/${encodedUuid}`,
    });
    TestBed.inject(HttpTestingController)
      .expectOne(`/api/upload/${encodedUuid}`)
      .flush(error, {
        status: error.statusCode,
        statusText: error.error ?? 'Internal Server Error',
      });

    await rejected;
  });

  it('propagates list errors instead of returning an empty list', async () => {
    const result = firstValueFrom(TestBed.inject(Api).listFiles(uuid));
    const error = { statusCode: 500, message: 'Internal server error' };
    const rejected = expect(result).rejects.toMatchObject({ status: 500, error });
    TestBed.inject(HttpTestingController)
      .expectOne(`/api/download/${encodedUuid}`)
      .flush(error, { status: 500, statusText: 'Internal Server Error' });

    await rejected;
  });

  it('propagates a network failure as an HttpErrorResponse', async () => {
    const result = firstValueFrom(TestBed.inject(Api).listFiles(uuid));
    const error = new ProgressEvent('error');
    const rejected = expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    const networkFailure = expect(result).rejects.toMatchObject({ status: 0, error });
    TestBed.inject(HttpTestingController).expectOne(`/api/download/${encodedUuid}`).error(error);

    await rejected;
    await networkFailure;
  });

  it.each([
    { baseUrl: '', expected: '' },
    { baseUrl: '/', expected: '' },
    { baseUrl: '/api/', expected: '/api' },
    { baseUrl: '/gateway///', expected: '/gateway' },
    {
      baseUrl: 'https://files.example.test/',
      expected: 'https://files.example.test',
    },
    {
      baseUrl: 'https://files.example.test/api///',
      expected: 'https://files.example.test/api',
    },
  ])('supports the configured base URL "$baseUrl"', async ({ baseUrl, expected }) => {
    TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
    const api = TestBed.inject(Api);
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(api.listFiles('group'));
    http.expectOne(`${expected}/download/group`).flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });

    expect(api.thumbnailUrl(`//thumbnail/${encodedUuid}/${encFilename}`)).toBe(
      `${expected}/thumbnail/${encodedUuid}/${encFilename}`,
    );

    const download = lastValueFrom(api.downloadFileEvents('group', encFilename));
    http.expectOne(`${expected}/download/group/${encFilename}`).flush(new Blob([]));
    await expect(download).resolves.toMatchObject({ type: HttpEventType.Response, status: 200 });

    const deleted = firstValueFrom(api.deleteFile('group', encFilename));
    http
      .expectOne(`${expected}/upload/group/${encFilename}`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await expect(deleted).resolves.toBeUndefined();
  });

  describe('support email', () => {
    const message: SendSupportEmailRequest = {
      from: 'user+support@example.com',
      subject: 'Upload & download + café? #1',
      body: '  Hello <support> & thanks.\r\nSecond line: café ☕\n\tLast line.  ',
    };

    it('sends raw JSON only after subscription', async () => {
      const api = TestBed.inject(Api);
      const http = TestBed.inject(HttpTestingController);
      const send = api.sendSupportEmail(message);
      http.expectNone(() => true);
      const result = firstValueFrom(send);
      const request = http.expectOne('/api/mail');

      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(message);
      expect(request.request.serializeBody()).toBe(JSON.stringify(message));
      expect(request.request.detectContentTypeHeader()).toBe('application/json');
      expect(request.request.headers.has('Authorization')).toBe(false);
      expect(request.request.withCredentials).toBe(false);
      request.flush({ sent: true });
      await expect(result).resolves.toEqual({ sent: true });
    });

    it.each([
      ['/support-api/', '/support-api/mail'],
      ['https://example.com/api///', 'https://example.com/api/mail'],
      ['', '/mail'],
      ['/', '/mail'],
    ])('uses the configured base URL %j', async (baseUrl, url) => {
      TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
      const result = firstValueFrom(TestBed.inject(Api).sendSupportEmail(message));
      TestBed.inject(HttpTestingController).expectOne(url).flush({ sent: true });
      await expect(result).resolves.toEqual({ sent: true });
    });

    it.each([400, 500, 502])('propagates HTTP %i without retrying', async (status) => {
      const http = TestBed.inject(HttpTestingController);
      const result = firstValueFrom(TestBed.inject(Api).sendSupportEmail(message));
      const error = { statusCode: status, message: 'Unable to send support email' };
      const rejected = expect(result).rejects.toMatchObject({ status, error });

      http.expectOne('/api/mail').flush(error, { status, statusText: 'Failure' });
      await rejected;
      http.expectNone('/api/mail');
    });

    it('propagates a network failure', async () => {
      const result = firstValueFrom(TestBed.inject(Api).sendSupportEmail(message));
      const rejected = expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
      TestBed.inject(HttpTestingController)
        .expectOne('/api/mail')
        .error(new ProgressEvent('error'));
      await rejected;
    });
  });
});
