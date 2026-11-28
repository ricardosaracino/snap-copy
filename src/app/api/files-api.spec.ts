import { HttpErrorResponse, HttpEvent, HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import { FilesApi } from './files-api';
import { ApiError, UploadFileResponse } from './files-api.models';

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('FilesApi', () => {
  const uuid = 'team/北 100%?#';
  const encodedUuid = 'team%2F%E5%8C%97%20100%25%3F%23';
  const filename = 'cmVwb3J0LnBkZg';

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
    expect(TestBed.inject(FilesApi)).toBe(TestBed.inject(FilesApi));
  });

  it.each([
    { name: 'résumé 北.pdf', bytes: [0, 1, 128, 255] },
    { name: 'empty.txt', bytes: [] },
  ])('uploads $name with its original name and bytes', async ({ name, bytes }) => {
    const api = TestBed.inject(FilesApi);
    const http = TestBed.inject(HttpTestingController);
    const file = new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' });
    const result = firstValueFrom(api.uploadFile(uuid, file));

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

    request.flush({ filename });
    await expect(result).resolves.toEqual({ filename });
  });

  it.each([{ files: [filename, '8J-YgC50eHQ'] }, { files: [] }])(
    'returns the server file list unchanged: $files',
    async (response) => {
      const result = firstValueFrom(TestBed.inject(FilesApi).listFiles(uuid));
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
    TestBed.inject(FilesApi)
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
    request.flush({ filename });
    expect(events.at(-1)).toMatchObject({ type: HttpEventType.Response, body: { filename } });
    expect(complete).toHaveBeenCalledOnce();
  });

  it('encodes a literal percent sequence in the original identifier exactly once', async () => {
    const result = firstValueFrom(TestBed.inject(FilesApi).listFiles('group%2Fname'));
    TestBed.inject(HttpTestingController)
      .expectOne('/api/download/group%252Fname')
      .flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });
  });

  it.each([
    { label: 'binary', bytes: [0, 128, 255, 10] },
    { label: 'empty', bytes: [] },
  ])('downloads a $label file with its attachment headers', async ({ bytes }) => {
    const token = '8J-YgC50eHQ';
    const result = firstValueFrom(TestBed.inject(FilesApi).downloadFile(uuid, token));
    const request = TestBed.inject(HttpTestingController).expectOne(
      `/api/download/${encodedUuid}/${token}`,
    );
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    const disposition = 'attachment; filename=report.pdf; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.pdf';

    expect(request.request.method).toBe('GET');
    expect(request.request.responseType).toBe('blob');
    request.flush(blob, {
      headers: {
        'Content-Disposition': disposition,
        'Content-Length': String(bytes.length),
        'Content-Type': 'application/octet-stream',
      },
    });

    const response = await result;
    expect(response.status).toBe(200);
    expect(response.body).toBe(blob);
    expect(Array.from(await readBytes(response.body!))).toEqual(bytes);
    expect(response.headers.get('Content-Disposition')).toBe(disposition);
    expect(response.headers.get('Content-Length')).toBe(String(bytes.length));
  });

  it.each([
    { statusCode: 400, message: 'File is required', error: 'Bad Request' },
    { statusCode: 500, message: 'Internal server error' },
  ] satisfies ApiError[])('propagates upload errors with status $statusCode', async (error) => {
    const result = firstValueFrom(
      TestBed.inject(FilesApi).uploadFile(uuid, new File([], 'file.txt')),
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
    const result = firstValueFrom(TestBed.inject(FilesApi).listFiles(uuid));
    const error: ApiError = { statusCode: 500, message: 'Internal server error' };
    const rejected = expect(result).rejects.toMatchObject({ status: 500, error });
    TestBed.inject(HttpTestingController)
      .expectOne(`/api/download/${encodedUuid}`)
      .flush(error, { status: 500, statusText: 'Internal Server Error' });

    await rejected;
  });

  it.each([
    { statusCode: 400, message: 'Invalid Base64URL filename', error: 'Bad Request' },
    { statusCode: 404, message: 'File not found', error: 'Not Found' },
    { statusCode: 500, message: 'Internal server error' },
  ] satisfies ApiError[])(
    'preserves a download error Blob with status $statusCode',
    async (error) => {
      const result = firstValueFrom(TestBed.inject(FilesApi).downloadFile(uuid, filename));
      const blob = new Blob([JSON.stringify(error)], { type: 'application/json' });
      const rejected = expect(result).rejects.toMatchObject({
        status: error.statusCode,
        error: blob,
      });
      TestBed.inject(HttpTestingController)
        .expectOne(`/api/download/${encodedUuid}/${filename}`)
        .flush(blob, {
          status: error.statusCode,
          statusText: error.error ?? 'Internal Server Error',
          headers: { 'Content-Type': 'application/json' },
        });

      await rejected;
    },
  );

  it('propagates a network failure as an HttpErrorResponse', async () => {
    const result = firstValueFrom(TestBed.inject(FilesApi).listFiles(uuid));
    const error = new ProgressEvent('error');
    const rejected = expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    const networkFailure = expect(result).rejects.toMatchObject({ status: 0, error });
    TestBed.inject(HttpTestingController).expectOne(`/api/download/${encodedUuid}`).error(error);

    await rejected;
    await networkFailure;
  });

  it.each([
    { baseUrl: '', expected: '/download/group' },
    { baseUrl: '/', expected: '/download/group' },
    { baseUrl: '/api/', expected: '/api/download/group' },
    { baseUrl: '/gateway///', expected: '/gateway/download/group' },
    {
      baseUrl: 'https://files.example.test/',
      expected: 'https://files.example.test/download/group',
    },
    {
      baseUrl: 'https://files.example.test/api///',
      expected: 'https://files.example.test/api/download/group',
    },
  ])('supports the configured base URL "$baseUrl"', async ({ baseUrl, expected }) => {
    TestBed.overrideProvider(API_BASE_URL, { useValue: baseUrl });
    const result = firstValueFrom(TestBed.inject(FilesApi).listFiles('group'));
    TestBed.inject(HttpTestingController).expectOne(expected).flush({ files: [] });

    await expect(result).resolves.toEqual({ files: [] });
  });
});
