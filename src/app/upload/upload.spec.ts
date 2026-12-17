import { HttpEventType, HttpRequest } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MessageService } from '@openng/optimus-ui/api';
import { FileUpload } from '@openng/optimus-ui/fileupload';
import { of, throwError } from 'rxjs';
import { Api } from '../api/api';
import { appConfig } from '../app.config';
import { Upload } from './upload';

const { uuidv4 } = vi.hoisted(() => ({ uuidv4: vi.fn<() => string>() }));

vi.mock('uuid', () => ({ v4: uuidv4 }));

describe('Upload', () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const nextUuid = '00000000-0000-4000-8000-000000000002';
  const successToast = (count: number) => ({
    severity: 'success',
    summary: 'Upload complete',
    detail: `${count} ${count === 1 ? 'file' : 'files'} uploaded.`,
  });
  const failureToast = {
    severity: 'error',
    summary: 'Upload failed',
    detail: 'Some files could not be uploaded. Select Retry to try again.',
  };
  let fixture: ComponentFixture<Upload>;
  let element: HTMLElement;
  let uploader: FileUpload;
  let http: HttpTestingController;
  let messages: MessageService;

  beforeEach(async () => {
    uuidv4.mockReset().mockReturnValue(uuid);
    await TestBed.configureTestingModule({
      imports: [Upload],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Api), 'listFiles').mockReturnValue(of({ files: [] }));
    await createUpload();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  async function createUpload(): Promise<void> {
    fixture = TestBed.createComponent(Upload);
    messages = fixture.debugElement.injector.get(MessageService);
    vi.spyOn(messages, 'add');
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
    uploader = fixture.debugElement.query(By.directive(FileUpload)).componentInstance as FileUpload;
  }

  function select(...files: File[]): void {
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    const fileList: FileList = Object.assign([...files], {
      item: (index: number) => files[index] ?? null,
    });
    Object.defineProperty(input, 'files', { configurable: true, value: fileList });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function drop(...files: File[]): void {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(event);
  }

  function shareButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  }

  function statusMessage(): HTMLElement | null {
    return element.querySelector('p-message[role="status"]');
  }

  function expectStatus(text: string, severity?: 'success' | 'error'): void {
    const status = statusMessage();
    expect(status?.textContent?.replace(/\s+/g, ' ').trim()).toBe(text);
    if (severity) {
      expect(status?.classList.contains(`p-message-${severity}`)).toBe(true);
    }
  }

  it('keeps the Share label fixed and shows transfer totals while files remain', async () => {
    const content = element.querySelector('.p-fileupload-content')!;
    const emptyMessage = 'Drag and drop your files here to upload them.';
    expect(shareButton().textContent?.trim()).toBe('Share');
    expect(shareButton().disabled).toBe(true);
    expect(content.textContent).toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();

    const file = new File(['contents'], 'a.txt');
    select(file);
    await fixture.whenStable();
    expectStatus('0 of 1 file uploaded · 0 failed');
    const status = statusMessage()!;
    expect(status.classList.contains('p-message-success')).toBe(true);
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.querySelector('button')).toBeNull();
    expect(
      shareButton().compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      status.compareDocumentPosition(fileRow(file.name)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    succeedRequest(http.expectOne({ method: 'POST', url: `/api/upload/${uuid}` }));
    await fixture.whenStable();
    expect(shareButton().textContent?.trim()).toBe('Share');
    expect(shareButton().disabled).toBe(false);
    expect(content.textContent).not.toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([['a.txt']]);
    expectStatus('1 of 1 file uploaded · 0 failed');

    fileRow(file.name).querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    http
      .expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/YS50eHQ` })
      .error(new ProgressEvent('error'));
    await fixture.whenStable();
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(fileRow(file.name)).not.toBeNull();
    fileRow(file.name).querySelector<HTMLButtonElement>('button')!.click();
    http.expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/YS50eHQ` }).flush(null);
    await fixture.whenStable();
    expect(shareButton().textContent?.trim()).toBe('Share');
    expect(shareButton().disabled).toBe(true);
    expect(content.textContent).toContain(emptyMessage);
    expect(displayedFileGroups()).toEqual([]);
    expect(statusMessage()).toBeNull();
  });

  it('keeps the upload status after the completion toast expires', async () => {
    vi.useFakeTimers();
    const file = new File([], 'a.txt');
    select(file);
    succeed(file);
    fixture.detectChanges();
    expect(element.querySelector('.p-toast-message-success')).not.toBeNull();
    expectStatus('1 of 1 file uploaded · 0 failed');
    const status = statusMessage();

    await vi.advanceTimersByTimeAsync(3000);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(1000);
    fixture.detectChanges();

    expect(element.querySelector('.p-toast-message')).toBeNull();
    expect(statusMessage()).toBe(status);
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(messages.add).toHaveBeenCalledOnce();
  });

  it.each(['Close', 'Escape'] as const)(
    'opens the share dialog, restores focus after %s, and supports reopening',
    async (action) => {
      const file = new File(['contents'], 'a.txt');
      select(file);
      succeedRequest(http.expectOne({ method: 'POST', url: `/api/upload/${uuid}` }));
      await fixture.whenStable();

      const trigger = shareButton();
      trigger.focus();
      trigger.click();
      await fixture.whenStable();
      const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
      const url = new URL(`download/${uuid}`, document.baseURI).href;
      expect(dialog.querySelector<HTMLAnchorElement>('a')?.href).toBe(url);

      if (action === 'Close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close share dialog"]')!.click();
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      await fixture.whenStable();

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      trigger.click();
      await fixture.whenStable();
      expect(document.querySelector<HTMLAnchorElement>('[role="dialog"] a')?.href).toBe(url);
      document.querySelector<HTMLButtonElement>('[aria-label="Close share dialog"]')!.click();
      await fixture.whenStable();
    },
  );

  function uploadedName(request: HttpRequest<unknown>): string | undefined {
    const file = request.body instanceof FormData ? request.body.get('file') : null;
    return file instanceof File ? file.name : undefined;
  }

  function succeedRequest(request: TestRequest): void {
    const file = (request.request.body as FormData).get('file') as File;
    request.flush({
      encFilename: btoa(file.name).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''),
      filename: file.name,
    });
  }

  function uploadRequest(name: string): TestRequest {
    return http.expectOne(
      (request) =>
        request.method === 'POST' &&
        request.url === '/api/upload/' + uuid &&
        uploadedName(request) === name,
    );
  }

  function succeed(...files: File[]): void {
    for (const file of files) {
      succeedRequest(uploadRequest(file.name));
    }
  }

  function failUpload(name: string): void {
    uploadRequest(name).error(new ProgressEvent('error'));
    uploadRequest(name).error(new ProgressEvent('error'));
  }

  function expectUploadFile(request: TestRequest, file: File): void {
    expect((request.request.body as FormData).get('file')).toMatchObject({
      name: file.name,
      size: file.size,
      type: file.type,
    });
  }

  function retryButton(): HTMLButtonElement {
    const button = Array.from(element.querySelectorAll<HTMLButtonElement>('button')).find(
      (candidate) => candidate.textContent?.trim() === 'Retry',
    );
    expect(button).toBeDefined();
    return button!;
  }

  function chooseButton(): HTMLButtonElement {
    const button = Array.from(element.querySelectorAll<HTMLButtonElement>('button')).find(
      (candidate) => candidate.textContent?.trim() === 'Choose',
    );
    expect(button).toBeDefined();
    return button!;
  }

  function fileRow(name: string): HTMLElement {
    const row = Array.from(element.querySelectorAll<HTMLElement>('.p-fileupload-file')).find(
      (candidate) => candidate.textContent?.includes(name),
    );
    expect(row).toBeDefined();
    return row!;
  }

  function expectBadge(name: string, label: string, severity: 'danger' | 'success' | 'warn'): void {
    const badge = fileRow(name).querySelector('.p-badge');
    expect(badge?.textContent?.trim()).toBe(label);
    expect(badge?.classList.contains(`p-badge-${severity}`)).toBe(true);
  }

  function displayedFileGroups(): string[][] {
    return Array.from(element.querySelectorAll('.p-fileupload-file-list'), (list) =>
      Array.from(list.querySelectorAll('.p-fileupload-file'), (row) =>
        row.querySelector('p')!.textContent!.trim(),
      ),
    );
  }

  function removeButton(name: string): HTMLButtonElement {
    return fileRow(name).querySelector<HTMLButtonElement>('button[aria-label^="Remove "]')!;
  }

  function expectRemoveButton(name: string, state: { loading: boolean; disabled: boolean }): void {
    const button = removeButton(name);
    expect(button.getAttribute('aria-label')).toBe(`Remove ${name}`);
    expect(button.disabled).toBe(state.disabled);
    expect(button.querySelector('.p-button-loading-icon') !== null).toBe(state.loading);
    expect(button.querySelector('.pi-times') !== null).toBe(!state.loading);
    expect(
      button.querySelector('.p-button-loading-icon, .pi-times')?.getAttribute('aria-hidden'),
    ).toBe('true');
  }

  function progressBar(): HTMLElement {
    const bar = element.querySelector<HTMLElement>(
      '[role="progressbar"][aria-label="Overall upload progress"]',
    );
    expect(bar).not.toBeNull();
    return bar!;
  }

  it.each(['picker', 'drop'] as const)(
    'prepends batches from the %s and uploads them in arrival and selection order',
    async (source) => {
      const firstBatch = [
        new File([], 'z.txt', { lastModified: 2000 }),
        new File([], 'a.txt', { lastModified: 4000 }),
        new File([], 'm.txt', { lastModified: 1000 }),
      ];
      const secondBatch = [
        new File([], 'b.txt', { lastModified: 3000 }),
        new File([], 'c.txt', { lastModified: 500 }),
      ];
      const thirdBatch = [
        new File([], 'y.txt', { lastModified: 8000 }),
        new File([], 'x.txt', { lastModified: 7000 }),
      ];
      const addFiles = source === 'picker' ? select : drop;
      addFiles(...firstBatch);
      const first = uploadRequest('z.txt');
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'm.txt']]);
      const firstRow = fileRow('z.txt');
      expectRemoveButton('z.txt', { loading: true, disabled: true });

      fixture.detectChanges();
      fixture.detectChanges();
      expect(uploader.files).toEqual(firstBatch);
      expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'm.txt']]);

      addFiles(...secondBatch);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['b.txt', 'c.txt', 'z.txt', 'a.txt', 'm.txt']]);
      addFiles(...thirdBatch);
      await fixture.whenStable();
      const displayed = ['y.txt', 'x.txt', 'b.txt', 'c.txt', 'z.txt', 'a.txt', 'm.txt'];
      expect(uploader.files).toEqual([...firstBatch, ...secondBatch, ...thirdBatch]);
      expect(displayedFileGroups()).toEqual([displayed]);
      expect(fileRow('z.txt')).toBe(firstRow);
      expectRemoveButton('z.txt', { loading: true, disabled: true });
      http.expectNone(() => true);

      succeedRequest(first);
      const remaining = [firstBatch[1], firstBatch[2], ...secondBatch, ...thirdBatch];
      for (const file of remaining) {
        const request = uploadRequest(file.name);
        http.expectNone(() => true);
        await fixture.whenStable();
        expect(displayedFileGroups()).toEqual([displayed]);
        expectRemoveButton(file.name, { loading: true, disabled: true });
        expect(fileRow('z.txt')).toBe(firstRow);
        expect(firstRow.textContent).toContain('Completed');
        succeedRequest(request);
      }

      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([...firstBatch, ...secondBatch, ...thirdBatch]);
      expect(displayedFileGroups()).toEqual([displayed]);
      expect(fileRow('z.txt')).toBe(firstRow);
      expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(7));
    },
  );

  it('preserves selection order through upload failures and retries', async () => {
    const first = new File([], 'z.txt', { lastModified: 1000 });
    const second = new File([], 'a.txt', { lastModified: 1000 });
    const oldest = new File([], 'oldest.txt', { lastModified: 0 });
    select(first, second, oldest);
    await fixture.whenStable();
    expect(uploader.files).toEqual([first, second, oldest]);
    expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'oldest.txt']]);

    failUpload(first.name);
    succeed(second, oldest);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'oldest.txt']]);
    const failedRow = fileRow(first.name);

    retryButton().click();
    succeed(first);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'oldest.txt']]);
    expect(fileRow(first.name)).toBe(failedRow);
    expect(failedRow.textContent).toContain('Completed');

    fixture.detectChanges();
    fixture.detectChanges();
    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([second, oldest, first]);
    expect(displayedFileGroups()).toEqual([['z.txt', 'a.txt', 'oldest.txt']]);
  });

  it('retries failures in original batch and file order after queued work without moving rows', async () => {
    const firstBatch = [
      new File([], 'a-newer.txt', { lastModified: 3000 }),
      new File([], 'a-older.txt', { lastModified: 2000 }),
    ];
    const secondBatch = [
      new File([], 'b-newer.txt', { lastModified: 1000 }),
      new File([], 'b-older.txt', { lastModified: 0 }),
    ];
    select(...firstBatch);
    drop(...secondBatch);
    const retryOrder = [...firstBatch, ...secondBatch];
    for (const file of retryOrder) {
      failUpload(file.name);
    }
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([
      ['b-newer.txt', 'b-older.txt', 'a-newer.txt', 'a-older.txt'],
    ]);

    const waiting = new File([], 'waiting.txt');
    select(waiting);
    const active = uploadRequest(waiting.name);
    await fixture.whenStable();
    const displayed = ['waiting.txt', 'b-newer.txt', 'b-older.txt', 'a-newer.txt', 'a-older.txt'];
    retryButton().click();
    uploader.uploadHandler.emit({ files: uploader.files });
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(displayedFileGroups()).toEqual([displayed]);
    expectRemoveButton(waiting.name, { loading: true, disabled: true });
    expect(retryButton().disabled).toBe(true);

    succeedRequest(active);
    for (const file of retryOrder) {
      const request = uploadRequest(file.name);
      http.expectNone(() => true);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([displayed]);
      expectRemoveButton(file.name, { loading: true, disabled: true });
      succeedRequest(request);
    }
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([waiting, ...retryOrder]);
    expect(displayedFileGroups()).toEqual([displayed]);
    expect(messages.add).toHaveBeenLastCalledWith(successToast(5));
  });

  it.each([
    { name: 'report.pdf', type: 'application/pdf' },
    { name: 'notes.txt', type: 'text/plain' },
    { name: 'unknown.bin', type: '' },
  ])('shows a file icon for $name before and after upload', async ({ name, type }) => {
    const file = new File(['contents'], name, { type });
    select(file);
    const request = http.expectOne(`/api/upload/${uuid}`);
    await fixture.whenStable();

    expect(fileRow(name).querySelector('img')).toBeNull();
    expect(fileRow(name).querySelector('.pi-file')?.getAttribute('aria-hidden')).toBe('true');
    expect(fileRow(name).textContent).toContain('Pending');
    expect(fileRow(name).textContent).toContain('8 B');

    succeedRequest(request);
    await fixture.whenStable();

    expect(fileRow(name).querySelector('img')).toBeNull();
    expect(fileRow(name).querySelector('.pi-file')).not.toBeNull();
    expect(fileRow(name).textContent).toContain('Completed');
    expect(fileRow(name).querySelector('button')?.getAttribute('aria-label')).toBe(
      `Remove ${name}`,
    );
  });

  it('keeps uploaded files available when expiry times cannot be loaded', async () => {
    vi.mocked(TestBed.inject(Api).listFiles).mockReturnValueOnce(throwError(() => new Error()));
    const file = new File([], 'empty.txt');
    select(file);
    succeed(file);
    await fixture.whenStable();

    expect(fileRow(file.name).querySelector('app-file-metadata')?.textContent?.trim()).toBe('0 B');
    expectBadge(file.name, 'Completed', 'success');
    expect(shareButton().disabled).toBe(false);
  });

  it('keeps image previews alongside file icons as a mixed selection completes', async () => {
    const createObjectUrl = vi.fn(() => 'blob:image-preview');
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createObjectUrl;
      },
    );
    const image = new File(['image'], 'photo.png', { type: 'image/png' });
    const document = new File(['document'], 'report.pdf', { type: 'application/pdf' });
    select(image, document);
    const request = uploadRequest(image.name);
    http.expectNone(() => true);
    await fixture.whenStable();

    expect(createObjectUrl).toHaveBeenCalledExactlyOnceWith(image);
    const imagePreview = fileRow(image.name).querySelector('app-file-preview')!;
    const thumbnail = imagePreview.querySelector('img')!;
    expect(thumbnail.getAttribute('src')).toBe('blob:image-preview');
    expect(thumbnail.alt).toBe('Preview of photo.png');
    expect(fileRow(image.name).querySelector('.pi-file')).toBeNull();
    expect(fileRow(document.name).querySelector('img')).toBeNull();
    expect(fileRow(document.name).querySelector('.pi-file')).not.toBeNull();
    expect(removeButton(image.name).disabled).toBe(true);
    expect(removeButton(document.name).disabled).toBe(true);
    expect(imagePreview.querySelector('button')).toBeNull();
    expect(fileRow(image.name).textContent).toContain('5 B');
    vi.useFakeTimers();
    thumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    vi.useRealTimers();
    const preview = imagePreview.querySelector('figure')!;
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('blob:image-preview');
    const caption = preview.querySelector('figcaption')!;
    expect(caption.textContent).toContain(image.name);
    expect(caption.querySelector('app-file-metadata')?.textContent?.trim()).toBe('5 B');
    thumbnail.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    succeedRequest(request);
    await fixture.whenStable();

    expect(imagePreview.querySelector('figure')).toBeNull();
    expect(fileRow(image.name).textContent).toContain('Completed');
    expect(fileRow(document.name).textContent).toContain('Pending');
    expect(removeButton(image.name).disabled).toBe(true);
    expect(removeButton(document.name).disabled).toBe(true);

    const listFiles = vi.mocked(TestBed.inject(Api).listFiles);
    expect(listFiles).not.toHaveBeenCalled();
    const expiresAt = new Date(2026, 11, 17, 16, 34).toISOString();
    listFiles.mockReturnValueOnce(
      of({
        files: [
          {
            encFilename: 'cGhvdG8ucG5n',
            filename: image.name,
            size: image.size,
            expiresAt,
            thumbnailUrl: null,
            thumbnailLargeUrl: null,
          },
        ],
      }),
    );
    succeed(document);
    await fixture.whenStable();

    expect(listFiles).toHaveBeenCalledExactlyOnceWith(uuid);
    const details = /5 B\s+· Expires Dec 17, 4:34 PM/;
    expect(fileRow(image.name).textContent).toMatch(details);
    expect(fileRow(document.name).querySelector('time')).toBeNull();
    vi.useFakeTimers();
    thumbnail.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    vi.useRealTimers();
    expect(imagePreview.querySelector('figcaption')?.textContent).toMatch(details);
    expect(imagePreview.querySelector('time')?.dateTime).toBe(expiresAt);
    expect(fileRow(image.name).querySelector('img')?.getAttribute('src')).toBe(
      'blob:image-preview',
    );
    expect(fileRow(document.name).querySelector('.pi-file')).not.toBeNull();
    expect(fileRow(document.name).textContent).toContain('Completed');
    expect(removeButton(image.name).disabled).toBe(false);
    expect(removeButton(document.name).disabled).toBe(false);
    expect(createObjectUrl).toHaveBeenCalledOnce();
  });

  it('releases duplicate, replaced, removed and remaining previews without regenerating them on upload', async () => {
    let nextUrl = 0;
    const create = vi.fn(() => `blob:preview-${++nextUrl}`);
    const revoke = vi.fn<(url: string) => void>();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = create;
        static override revokeObjectURL = revoke;
      },
    );

    const image = (name: string, contents = 'image') =>
      new File([contents], name, { type: 'image/png' });
    const first = image('a.png');
    const second = image('b.png');
    const third = image('c.png');
    select(first, image(first.name, 'duplicate'));
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-2');

    select(second, third);
    expect(revoke).toHaveBeenNthCalledWith(2, 'blob:preview-1');
    succeed(first);
    failUpload(second.name);
    succeed(third);
    await fixture.whenStable();
    expect(create).toHaveBeenCalledTimes(5);
    expect(fileRow(first.name).querySelector('img')?.src).toBe('blob:preview-3');

    removeButton(second.name).click();
    await fixture.whenStable();
    expect(revoke).toHaveBeenNthCalledWith(3, 'blob:preview-4');
    removeButton(first.name).click();
    http.expectOne(`/api/upload/${uuid}/YS5wbmc`).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(revoke).toHaveBeenCalledTimes(3);
    expect(fileRow(first.name).querySelector('img')?.src).toBe('blob:preview-3');

    removeButton(first.name).click();
    http.expectOne(`/api/upload/${uuid}/YS5wbmc`).flush(null);
    expect(revoke).toHaveBeenNthCalledWith(4, 'blob:preview-3');
    fixture.destroy();
    expect(revoke).toHaveBeenNthCalledWith(5, 'blob:preview-5');
    expect(revoke).toHaveBeenCalledTimes(5);
  });

  it('counts successful uploads across overlapping selections and resets for the next run', async () => {
    select(new File([], 'first.txt'), new File([], 'second.txt'));
    succeedRequest(uploadRequest('first.txt'));
    select(new File([], 'third.txt'));
    succeedRequest(uploadRequest('second.txt'));
    expect(messages.add).not.toHaveBeenCalled();
    await fixture.whenStable();
    expectStatus('2 of 3 files uploaded · 0 failed');

    succeedRequest(uploadRequest('third.txt'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(3));
    expectStatus('3 of 3 files uploaded · 0 failed');
    expect(element.querySelector('.p-toast-message-success[role="alert"]')?.textContent).toContain(
      '3 files uploaded.',
    );

    select(new File([], 'fourth.txt'), new File([], 'fifth.txt'));
    await fixture.whenStable();
    expectStatus('3 of 5 files uploaded · 0 failed');
    succeedRequest(uploadRequest('fourth.txt'));
    succeedRequest(uploadRequest('fifth.txt'));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toHaveLength(5);
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast(2));
    expectStatus('5 of 5 files uploaded · 0 failed');
  });

  it.each([true, false])(
    'counts only successful uploads when retrying (queue still active: %s)',
    async (queueActive) => {
      select(new File([], 'failed.txt'), new File([], 'completed.txt'));
      failUpload('failed.txt');
      const active = uploadRequest('completed.txt');
      if (!queueActive) {
        succeedRequest(active);
      }
      await fixture.whenStable();

      if (!queueActive) {
        expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);
      }
      retryButton().click();
      if (queueActive) {
        http.expectNone(() => true);
        succeedRequest(active);
        expect(messages.add).not.toHaveBeenCalled();
      }
      succeedRequest(uploadRequest('failed.txt'));
      await fixture.whenStable();

      expect(messages.add).toHaveBeenCalledTimes(queueActive ? 1 : 2);
      expect(messages.add).toHaveBeenLastCalledWith(successToast(queueActive ? 2 : 1));
    },
  );

  it('renders blended progress while uploading and resets for a new run', async () => {
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    select(small, large);
    const first = uploadRequest(small.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(element.querySelector('p-fileupload [role="progressbar"]')).toBeNull();
    first.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });
    await fixture.whenStable();

    expect(progressBar().getAttribute('aria-valuenow')).toBe('19');
    expect(progressBar().querySelector<HTMLElement>('.p-progressbar-value')?.style.width).toBe(
      '19%',
    );
    expect(uploader.uploadedFiles).toEqual([]);
    expect(chooseButton().disabled).toBe(false);
    expect(fileRow(small.name).querySelector('button')?.disabled).toBe(true);

    const added = new File(['c'.repeat(100)], 'added.txt');
    select(added);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('13');
    succeedRequest(first);
    const second = uploadRequest(large.name);
    second.event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('38');
    succeedRequest(second);
    const last = uploadRequest(added.name);
    last.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('99');
    expect(uploader.uploadedFiles).toEqual([small, large]);
    expect(messages.add).not.toHaveBeenCalled();

    succeedRequest(last);
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(3));

    const later = new File(['d'], 'later.txt');
    select(later);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    succeed(later);
    await fixture.whenStable();
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast(1));
  });

  it('moves the remove-button spinner as individual uploads complete', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first, second);
    const request = uploadRequest(first.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(uploader.disabled).toBeFalsy();
    expect(element.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(false);
    expect(chooseButton().matches(':disabled')).toBe(false);
    expectRemoveButton(first.name, { loading: true, disabled: true });
    expectRemoveButton(second.name, { loading: false, disabled: true });

    request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await fixture.whenStable();
    expectRemoveButton(first.name, { loading: true, disabled: true });
    expectRemoveButton(second.name, { loading: false, disabled: true });

    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(uploader.files).toEqual([second]);
    expect(fileRow('a.txt').textContent).toContain('Completed');
    expect(fileRow('b.txt').textContent).toContain('Pending');
    expectRemoveButton(first.name, { loading: false, disabled: true });
    expectRemoveButton(second.name, { loading: true, disabled: true });
    expect(retryButton().matches(':disabled')).toBe(true);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(messages.add).not.toHaveBeenCalled();

    succeed(second);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(uploader.files).toEqual([]);
    expect(fileRow('b.txt').textContent).toContain('Completed');
    expect(uploader.disabled).toBeFalsy();
    expect(retryButton().disabled).toBe(true);
    expectRemoveButton(first.name, { loading: false, disabled: false });
    expectRemoveButton(second.name, { loading: false, disabled: false });
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(2));
    expect(element.querySelector('.p-toast-message-success[role="alert"]')?.textContent).toContain(
      successToast(2).detail,
    );
    http.expectNone(() => true);
  });

  it('completes an automatic retry without a failure toast or duplicate uploaded files', async () => {
    const file = new File(['contents'], 'retry.txt');
    select(file);
    const request = uploadRequest(file.name);
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    request.error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(messages.add).not.toHaveBeenCalled();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(retryButton().disabled).toBe(true);
    expect(uploader.uploadedFiles).toEqual([]);
    expect(uploader.files).toEqual([file]);
    expectRemoveButton(file.name, { loading: true, disabled: true });
    expectBadge(file.name, 'Pending', 'warn');
    expectStatus('0 of 1 file uploaded · 0 failed', 'success');

    succeed(file);
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([file]);
    expect(shareButton().textContent?.trim()).toBe('Share');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));
    expectStatus('1 of 1 file uploaded · 0 failed');
    expectBadge(file.name, 'Completed', 'success');
    expectRemoveButton(file.name, { loading: false, disabled: false });
    http.expectNone(() => true);
  });

  it('reports mixed results after the queue finishes and retries only failed files', async () => {
    const failed = new File(['a'], 'failed.txt');
    const completed = new File(['b'], 'completed.txt');
    select(failed, completed);
    for (let attempt = 0; attempt < 2; attempt++) {
      uploadRequest(failed.name).flush(
        { statusCode: 500, message: 'Storage unavailable' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    }
    await fixture.whenStable();
    expect(messages.add).not.toHaveBeenCalled();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectRemoveButton(failed.name, { loading: false, disabled: true });
    expectRemoveButton(completed.name, { loading: true, disabled: true });
    expectBadge(failed.name, 'Failed', 'danger');
    expectBadge(completed.name, 'Pending', 'warn');
    expectStatus('0 of 2 files uploaded · 1 failed', 'error');

    succeed(completed);
    await fixture.whenStable();

    expect(uploader.files).toEqual([failed]);
    expect(uploader.uploadedFiles).toEqual([completed]);
    expectBadge(failed.name, 'Failed', 'danger');
    expectBadge(completed.name, 'Completed', 'success');
    expectRemoveButton(failed.name, { loading: false, disabled: false });
    expectRemoveButton(completed.name, { loading: false, disabled: false });
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expectStatus('1 of 2 files uploaded · 1 failed', 'error');
    expect(element.querySelector('.p-toast-message-error[role="alert"]')?.textContent).toContain(
      failureToast.detail,
    );
    expect(retryButton().matches(':disabled')).toBe(false);
    expect(element.querySelector('p-fileupload [role="progressbar"]')).toBeNull();

    retryButton().click();
    const retry = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(retry.request)).toBe('failed.txt');
    await fixture.whenStable();
    expect(retryButton().matches(':disabled')).toBe(true);
    expect(progressBar().style.display).not.toBe('none');
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expectRemoveButton(failed.name, { loading: true, disabled: true });
    expectRemoveButton(completed.name, { loading: false, disabled: true });
    expectBadge(failed.name, 'Pending', 'warn');
    expectBadge(completed.name, 'Completed', 'success');
    expectStatus('1 of 2 files uploaded · 0 failed', 'success');
    succeedRequest(retry);
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([completed, failed]);
    expectBadge(failed.name, 'Completed', 'success');
    expectBadge(completed.name, 'Completed', 'success');
    expectRemoveButton(failed.name, { loading: false, disabled: false });
    expectRemoveButton(completed.name, { loading: false, disabled: false });
    expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast(1));
    expect(uuidv4).toHaveBeenCalledOnce();
    expectStatus('2 of 2 files uploaded · 0 failed', 'success');
    http.expectNone(() => true);
  });

  it('summarizes multiple failures once and reports another error if retry fails', async () => {
    select(new File([], 'first.txt'), new File([], 'second.txt'));
    failUpload('first.txt');
    await fixture.whenStable();
    expect(messages.add).not.toHaveBeenCalled();
    expectBadge('first.txt', 'Failed', 'danger');
    expectBadge('second.txt', 'Pending', 'warn');

    failUpload('second.txt');
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);
    expectRemoveButton('first.txt', { loading: false, disabled: false });
    expectRemoveButton('second.txt', { loading: false, disabled: false });
    expectBadge('first.txt', 'Failed', 'danger');
    expectBadge('second.txt', 'Failed', 'danger');
    expectStatus('0 of 2 files uploaded · 2 failed', 'error');

    retryButton().click();
    await fixture.whenStable();
    expectBadge('first.txt', 'Pending', 'warn');
    expectBadge('second.txt', 'Pending', 'warn');
    failUpload('first.txt');
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledOnce();
    expectBadge('first.txt', 'Failed', 'danger');
    expectBadge('second.txt', 'Pending', 'warn');

    failUpload('second.txt');
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, failureToast);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectRemoveButton('first.txt', { loading: false, disabled: false });
    expectRemoveButton('second.txt', { loading: false, disabled: false });
    expectBadge('first.txt', 'Failed', 'danger');
    expectBadge('second.txt', 'Failed', 'danger');
    expectStatus('0 of 2 files uploaded · 2 failed', 'error');
  });

  it('appends selections to the shared queue while selection stays available', async () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], String(index) + '.txt'));
    select(...files.slice(0, 3));
    const first = uploadRequest(files[0].name);
    http.expectNone(() => true);
    await fixture.whenStable();

    expect(chooseButton().disabled).toBe(false);
    select(files[3]);
    drop(files[4]);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(uploader.files).toEqual(files);
    expectRemoveButton(files[0].name, { loading: true, disabled: true });
    expectRemoveButton(files[3].name, { loading: false, disabled: true });
    expectRemoveButton(files[4].name, { loading: false, disabled: true });
    expect(fileRow('3.txt').querySelector('button')?.disabled).toBe(true);
    expect(fileRow('4.txt').querySelector('button')?.disabled).toBe(true);
    fileRow('4.txt').querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual(files);

    succeedRequest(first);
    for (const file of files.slice(1, 4)) {
      const request = uploadRequest(file.name);
      http.expectNone(() => true);
      succeedRequest(request);
    }
    await fixture.whenStable();
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(fileRow('0.txt').querySelector('button')?.disabled).toBe(true);
    expectRemoveButton(files[0].name, { loading: false, disabled: true });
    expectRemoveButton(files[4].name, { loading: true, disabled: true });
    expect(messages.add).not.toHaveBeenCalled();

    succeed(files[4]);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual(files);
    expect(uploader.files).toEqual([]);
    expect(fileRow('0.txt').querySelector('button')?.disabled).toBe(false);
    expect(fileRow('4.txt').querySelector('button')?.disabled).toBe(false);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(5));
    expect(uuidv4).toHaveBeenCalledOnce();
  });

  it('queues retries after waiting files without resubmitting active files', async () => {
    const failed = new File([], 'failed.txt');
    const active = new File([], 'active.txt');
    const waiting = new File([], 'waiting.txt');
    select(failed, active, waiting);
    failUpload(failed.name);
    const request = uploadRequest(active.name);
    await fixture.whenStable();

    expect(retryButton().disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(fileRow(failed.name).querySelector('button')?.disabled).toBe(true);
    fileRow(failed.name).querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual([failed, active, waiting]);
    retryButton().click();
    // A second event before rendering must not duplicate active or queued files.
    uploader.uploadHandler.emit({ files: uploader.files });
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(retryButton().disabled).toBe(true);

    succeedRequest(request);
    succeed(waiting);
    const retry = uploadRequest(failed.name);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([active, waiting]);
    expect(uploader.files).toEqual([failed]);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(messages.add).not.toHaveBeenCalled();
    succeedRequest(retry);
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([active, waiting, failed]);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(3));
  });

  it('reuses the UUID for later selections and creates a new one for another page visit', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first);
    succeedRequest(http.expectOne(`/api/upload/${uuid}`));
    await fixture.whenStable();

    select(second);
    succeedRequest(http.expectOne(`/api/upload/${uuid}`));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(uuidv4).toHaveBeenCalledOnce();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(1, successToast(1));
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast(1));

    fixture.destroy();
    uuidv4.mockReturnValue(nextUuid);
    await createUpload();
    expect(messages.add).not.toHaveBeenCalled();
    select(first);
    succeedRequest(http.expectOne(`/api/upload/${nextUuid}`));
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(uuidv4).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));
  });

  it('does not upload files rejected by the size limit or duplicate check', async () => {
    const accepted = new File(['a'], 'accepted.txt');
    const duplicate = new File(['a'], 'accepted.txt');
    const tooLarge = new File([], 'too-large.bin');
    Object.defineProperty(tooLarge, 'size', { value: 100_000_001 });

    select(tooLarge);
    await fixture.whenStable();
    http.expectNone(() => true);
    expect(messages.add).not.toHaveBeenCalled();
    expect(statusMessage()).toBeNull();

    select(tooLarge, accepted, duplicate);
    const request = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(request.request)).toBe('accepted.txt');
    expect(uploader.files).toEqual([accepted]);
    expect(messages.add).not.toHaveBeenCalled();
    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([accepted]);
    expect(element.textContent).toContain('too-large.bin');
    expectStatus('1 of 1 file uploaded · 0 failed');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));
    http.expectNone(() => true);
  });

  describe('filename deduplication', () => {
    it.each(['picker', 'drop'] as const)(
      'keeps the first valid file per exact filename from the %s',
      async (source) => {
        const tooLarge = new File([], 'report.txt');
        Object.defineProperty(tooLarge, 'size', { value: 100_000_001 });
        const first = new File(['original'], 'report.txt', {
          type: 'text/plain',
          lastModified: 1,
        });
        const duplicate = new File(['different contents'], first.name, {
          type: 'application/pdf',
          lastModified: 2,
        });
        const other = new File(['original'], 'REPORT.txt');

        (source === 'picker' ? select : drop)(tooLarge, first, duplicate, other);
        const request = uploadRequest(first.name);
        expectUploadFile(request, first);
        http.expectNone(() => true);
        await fixture.whenStable();
        expect(uploader.files).toEqual([first, other]);
        expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(2);

        succeedRequest(request);
        const next = uploadRequest(other.name);
        expectUploadFile(next, other);
        succeedRequest(next);
        await fixture.whenStable();
        expect(uploader.uploadedFiles).toEqual([first, other]);
        expect(shareButton().textContent?.trim()).toBe('Share');
        expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(2));
      },
    );

    it('ignores active and queued filenames across selections while accepting new files', async () => {
      const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => new File(['first'], name));
      select(...files);
      const active = uploadRequest(files[0].name);
      http.expectNone(() => true);
      active.event({ type: HttpEventType.UploadProgress, loaded: 1, total: 2 });
      await fixture.whenStable();
      const progress = progressBar().getAttribute('aria-valuenow');

      select(
        new File(['duplicate active'], files[0].name),
        new File(['duplicate queued'], files[3].name),
      );
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual(files);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(4);
      expectStatus('0 of 4 files uploaded · 0 failed');
      expect(progressBar().getAttribute('aria-valuenow')).toBe(progress);
      expect(messages.add).not.toHaveBeenCalled();

      const added = new File(['new'], 'e.txt');
      drop(new File(['another duplicate'], files[3].name), added);
      expect(uploader.files).toEqual([...files, added]);
      http.expectNone(() => true);

      succeedRequest(active);
      for (const file of [...files.slice(1), added]) {
        const request = uploadRequest(file.name);
        expectUploadFile(request, file);
        http.expectNone(() => true);
        succeedRequest(request);
      }
      await fixture.whenStable();

      expect(uploader.uploadedFiles).toEqual([...files, added]);
      expect(uploader.files).toEqual([]);
      expect(shareButton().textContent?.trim()).toBe('Share');
      expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(5));
      expectStatus('5 of 5 files uploaded · 0 failed');
    });

    it('ignores completed filenames without another row, upload, or notification', async () => {
      const original = new File(['original'], 'a.txt');
      select(original);
      succeedRequest(http.expectOne(`/api/upload/${uuid}`));
      await fixture.whenStable();
      vi.mocked(messages.add).mockClear();

      select(original, new File(['different contents'], original.name));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([original]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
      expect(element.querySelector('[aria-label="Overall upload progress"]')).toBeNull();
      expect(shareButton().textContent?.trim()).toBe('Share');
      expect(messages.add).not.toHaveBeenCalled();

      const added = new File(['new'], 'b.txt');
      drop(new File(['another duplicate'], original.name), added);
      const request = http.expectOne(`/api/upload/${uuid}`);
      expectUploadFile(request, added);
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([original, added]);
      expect(shareButton().textContent?.trim()).toBe('Share');
      expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));
    });

    it.each(['retry', 'remove'] as const)(
      'keeps a failed filename until the user chooses to %s it',
      async (action) => {
        const failed = new File(['original'], 'failed.txt');
        const duplicate = new File(['different contents'], failed.name);
        select(failed);
        failUpload(failed.name);
        await fixture.whenStable();
        vi.mocked(messages.add).mockClear();

        select(failed, duplicate);
        await fixture.whenStable();
        http.expectNone(() => true);
        expect(uploader.files).toEqual([failed]);
        expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
        expect(retryButton().disabled).toBe(false);
        expect(messages.add).not.toHaveBeenCalled();

        if (action === 'retry') {
          retryButton().click();
        } else {
          fileRow(failed.name).querySelector<HTMLButtonElement>('button')!.click();
          await fixture.whenStable();
          expect(uploader.files).toEqual([]);
          expect(retryButton().disabled).toBe(true);
          select(duplicate);
        }
        const expected = action === 'retry' ? failed : duplicate;
        const request = http.expectOne(`/api/upload/${uuid}`);
        expectUploadFile(request, expected);
        succeedRequest(request);
        await fixture.whenStable();
        expect(uploader.files).toEqual([]);
        expect(uploader.uploadedFiles).toEqual([expected]);
        expect(shareButton().textContent?.trim()).toBe('Share');
        expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));
      },
    );

    it('preserves the original image preview when removing a duplicate selection', async () => {
      const createObjectUrl = vi.fn(() => 'blob:original-preview');
      vi.stubGlobal(
        'URL',
        class extends URL {
          static override createObjectURL = createObjectUrl;
        },
      );
      const image = new File(['image'], 'photo.png', { type: 'image/png' });
      select(image);
      const request = http.expectOne(`/api/upload/${uuid}`);
      await fixture.whenStable();
      createObjectUrl.mockClear();

      select(new File(['different contents'], image.name, { type: 'text/plain' }));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([image]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(1);
      expect(fileRow(image.name).querySelector('img')?.getAttribute('src')).toBe(
        'blob:original-preview',
      );
      // The widget refreshes existing previews once before emitting each selection event.
      expect(createObjectUrl).toHaveBeenCalledExactlyOnceWith(image);

      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([image]);
    });
  });

  it('reports earlier failures after a later selection succeeds without notifying on removal', async () => {
    select(new File([], 'failed.txt'));
    failUpload('failed.txt');
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    const later = new File([], 'later.txt');
    select(later);
    succeedRequest(http.expectOne(`/api/upload/${uuid}`));
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([later]);
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, failureToast);
    expectStatus('1 of 2 files uploaded · 1 failed', 'error');

    fileRow('failed.txt').querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(retryButton().disabled).toBe(true);
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expectStatus('1 of 1 file uploaded · 0 failed', 'success');
  });

  it.each([
    { removed: 'first.txt', remaining: 'second.txt' },
    { removed: 'second.txt', remaining: 'first.txt' },
  ])(
    'removes $removed from the pending list and retries $remaining',
    async ({ removed, remaining }) => {
      select(
        new File(['a'], 'first.txt', { lastModified: 2000 }),
        new File(['b'], 'second.txt', { lastModified: 1000 }),
      );
      failUpload('first.txt');
      failUpload('second.txt');
      await fixture.whenStable();
      expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);
      expect(displayedFileGroups()).toEqual([['first.txt', 'second.txt']]);

      fileRow(removed).querySelector<HTMLButtonElement>('button')!.click();
      await fixture.whenStable();
      expect(uploader.files.map((file) => file.name)).toEqual([remaining]);
      expect(displayedFileGroups()).toEqual([[remaining]]);
      expect(messages.add).toHaveBeenCalledOnce();
      retryButton().click();
      const retry = http.expectOne(`/api/upload/${uuid}`);
      expect(uploadedName(retry.request)).toBe(remaining);
      succeedRequest(retry);
      await fixture.whenStable();

      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles.map((file) => file.name)).toEqual([remaining]);
      expect(displayedFileGroups()).toEqual([[remaining]]);
      expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
      expect(messages.add).toHaveBeenCalledTimes(2);
      expect(messages.add).toHaveBeenNthCalledWith(2, successToast(1));
    },
  );

  it('clears a removed failure without showing completion when no file succeeded', async () => {
    select(new File([], 'failed.txt'));
    failUpload('failed.txt');
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    fileRow('failed.txt').querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([]);
    expect(retryButton().disabled).toBe(true);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(messages.add).toHaveBeenCalledOnce();
    http.expectNone(() => true);
    expect(statusMessage()).toBeNull();
  });

  it.each([204, 404])('unlocks controls after remote deletion (%s)', async (status) => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    const failed = new File(['c'], 'failed.txt');
    select(first, second, failed);
    succeed(first, second);
    failUpload(failed.name);
    await fixture.whenStable();
    vi.mocked(messages.add).mockClear();

    fileRow(first.name).querySelector<HTMLButtonElement>('button')!.click();
    const deletion = http.expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/YS50eHQ` });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([second]);
    expect(uploader.disabled).toBe(true);
    expect(chooseButton().disabled).toBe(true);
    expect(retryButton().disabled).toBe(true);
    expect(element.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(true);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expectRemoveButton(second.name, { loading: false, disabled: true });
    expectRemoveButton(failed.name, { loading: false, disabled: true });
    expectStatus('2 of 3 files uploaded · 1 failed');
    fileRow(second.name).querySelector<HTMLButtonElement>('button')!.click();
    retryButton().click();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File([], 'dropped.txt')], types: ['Files'] },
    });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(uploader.files).toEqual([failed]);
    http.expectNone(() => true);

    deletion.flush(null, { status, statusText: status === 204 ? 'No Content' : 'Not Found' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([second]);
    expect(uploader.disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(retryButton().disabled).toBe(false);
    expect(fileRow(second.name).querySelector('button')?.disabled).toBe(false);
    expect(element.querySelector('section')?.getAttribute('aria-busy')).toBe('false');
    expect(messages.add).not.toHaveBeenCalled();
    expectStatus('1 of 2 files uploaded · 1 failed');
  });

  it.each([
    { name: 'a.txt', encoded: 'YS50eHQ', remaining: ['b.txt', 'c.txt'] },
    { name: 'b.txt', encoded: 'Yi50eHQ', remaining: ['a.txt', 'c.txt'] },
    { name: 'c.txt', encoded: 'Yy50eHQ', remaining: ['a.txt', 'b.txt'] },
  ])(
    'restores batch row order after deleting $name fails and allows retry',
    async ({ name, encoded, remaining }) => {
      const earlier = new File([], 'earlier.txt', { lastModified: 0 });
      select(earlier);
      succeed(earlier);
      const files = [
        new File(['contents'], 'a.txt', { lastModified: 2000 }),
        new File(['contents'], 'b.txt', { lastModified: 0 }),
        new File(['contents'], 'c.txt', { lastModified: 1000 }),
      ];
      const completed = [earlier, ...files];
      const remainingFiles = completed.filter((file) => file.name !== name);
      select(...files);
      succeed(...files);
      await fixture.whenStable();
      vi.mocked(messages.add).mockClear();
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt', 'c.txt', 'earlier.txt']]);
      expectStatus('4 of 4 files uploaded · 0 failed');

      fileRow(name).querySelector<HTMLButtonElement>('button')!.click();
      expect(uploader.uploadedFiles).toEqual(remainingFiles);
      const deletion = http.expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/${encoded}` });
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([[...remaining, 'earlier.txt']]);
      expectStatus('4 of 4 files uploaded · 0 failed');
      deletion.error(new ProgressEvent('error'));
      await fixture.whenStable();

      expect(uploader.uploadedFiles).toEqual(completed);
      expectStatus('4 of 4 files uploaded · 0 failed');
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt', 'c.txt', 'earlier.txt']]);
      expect(fileRow(name).querySelector('button')?.disabled).toBe(false);
      expect(chooseButton().disabled).toBe(false);
      expect(messages.add).toHaveBeenCalledExactlyOnceWith({
        severity: 'error',
        summary: 'Delete failed',
        detail: 'The file could not be deleted. Try removing it again.',
      });

      select(new File(['duplicate'], name));
      await fixture.whenStable();
      http.expectNone(() => true);
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual(completed);
      expect(messages.add).toHaveBeenCalledOnce();

      fileRow(name).querySelector<HTMLButtonElement>('button')!.click();
      http.expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/${encoded}` }).flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual(remainingFiles);
      expect(displayedFileGroups()).toEqual([[...remaining, 'earlier.txt']]);
      expectStatus('3 of 3 files uploaded · 0 failed');
      expect(messages.add).toHaveBeenCalledOnce();
    },
  );

  it.each([204, 404])(
    'allows a filename to be selected again after confirmed deletion (%s)',
    async (status) => {
      const original = new File(['original'], 'a.txt');
      const replacement = new File(['replacement'], original.name);
      const other = new File(['other'], 'b.txt');
      select(original, other);
      succeed(original, other);
      await fixture.whenStable();

      fileRow(original.name).querySelector<HTMLButtonElement>('button')!.click();
      http.expectOne(`/api/upload/${uuid}/YS50eHQ`).flush(null, {
        status,
        statusText: status === 204 ? 'No Content' : 'Not Found',
      });
      await fixture.whenStable();
      expect(uploader.uploadedFiles).toEqual([other]);
      expect(shareButton().textContent?.trim()).toBe('Share');

      select(replacement, original);
      const request = http.expectOne(`/api/upload/${uuid}`);
      expectUploadFile(request, replacement);
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([other, replacement]);
      expect(element.querySelectorAll('.p-fileupload-file')).toHaveLength(2);
      expect(shareButton().textContent?.trim()).toBe('Share');
    },
  );

  it.each(['uploaded', 'failed'] as const)(
    'adds the same File object to a new top batch after its %s row is removed',
    async (status) => {
      const original = new File([], 'a.txt', { lastModified: 0 });
      const other = new File([], 'b.txt', { lastModified: 1000 });
      select(original);
      if (status === 'uploaded') {
        succeed(original);
      } else {
        failUpload(original.name);
      }
      select(other);
      succeed(other);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['b.txt', 'a.txt']]);

      fileRow(original.name).querySelector<HTMLButtonElement>('button')!.click();
      if (status === 'uploaded') {
        http.expectOne({ method: 'DELETE', url: `/api/upload/${uuid}/YS50eHQ` }).flush(null);
      }
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['b.txt']]);

      select(original);
      const request = uploadRequest(original.name);
      await fixture.whenStable();
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt']]);
      expectRemoveButton(original.name, { loading: true, disabled: true });
      succeedRequest(request);
      await fixture.whenStable();
      expect(uploader.files).toEqual([]);
      expect(uploader.uploadedFiles).toEqual([other, original]);
      expect(displayedFileGroups()).toEqual([['a.txt', 'b.txt']]);
    },
  );

  it('ignores an empty selection and uploads dropped files through onSelect', async () => {
    expect(element.querySelector('section')?.getAttribute('aria-label')).toBe('Uploads');
    expect(messages.add).not.toHaveBeenCalled();
    select();
    await fixture.whenStable();
    http.expectNone(() => true);
    expect(messages.add).not.toHaveBeenCalled();

    const file = new File([], 'dropped.txt');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(drop);
    const request = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(request.request)).toBe('dropped.txt');
    succeedRequest(request);
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([file]);
    expect(fileRow('dropped.txt').textContent).toContain('Completed');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast(1));

    select();
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledOnce();
    http.expectNone(() => true);
  });

  it.each(['pending', 'retrying', 'uploaded', 'failed'] as const)(
    'cancels uploads on destruction without starting queued files or notifying (%s)',
    async (outcome) => {
      select(...Array.from({ length: 5 }, (_, index) => new File([], `${index}.txt`)));
      const active = http.match(`/api/upload/${uuid}`);
      expect(active).toHaveLength(1);
      if (outcome !== 'pending') {
        const first = active.shift()!;
        if (outcome === 'uploaded') {
          succeedRequest(first);
        } else {
          first.error(new ProgressEvent('error'));
          if (outcome === 'failed') {
            uploadRequest('0.txt').error(new ProgressEvent('error'));
          }
        }
        active.push(http.expectOne(`/api/upload/${uuid}`));
      }
      await fixture.whenStable();
      expect(messages.add).not.toHaveBeenCalled();

      fixture.destroy();

      expect(active.every((request) => request.cancelled)).toBe(true);
      expect(messages.add).not.toHaveBeenCalled();
      http.expectNone(() => true);
    },
  );
});
