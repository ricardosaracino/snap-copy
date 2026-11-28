import { HttpEventType, HttpRequest } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MessageService } from '@openng/optimus-ui/api';
import { FileUpload } from '@openng/optimus-ui/fileupload';
import { appConfig } from '../app.config';
import { Upload } from './upload';

describe('Upload', () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const nextUuid = '00000000-0000-4000-8000-000000000002';
  const successToast = {
    severity: 'success',
    summary: 'Upload complete',
    detail: 'All queued files uploaded.',
  };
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
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(uuid);
    await TestBed.configureTestingModule({
      imports: [Upload],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    await createUpload();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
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

  function uploadedName(request: HttpRequest<unknown>): string | undefined {
    const file = request.body instanceof FormData ? request.body.get('file') : null;
    return file instanceof File ? file.name : undefined;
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

  function progressBar(): HTMLElement {
    const bar = element.querySelector<HTMLElement>('[role="progressbar"]');
    expect(bar).not.toBeNull();
    return bar!;
  }

  it('renders overall progress during transfer and resets for a new run', async () => {
    const small = new File(['a'.repeat(100)], 'small.txt');
    const large = new File(['b'.repeat(300)], 'large.txt');
    select(small, large);
    const requests = http.match(`/api/upload/${uuid}`);
    requests[0].event({ type: HttpEventType.UploadProgress, loaded: 100, total: 200 });
    requests[1].event({ type: HttpEventType.UploadProgress, loaded: 300, total: 1200 });
    await fixture.whenStable();

    expect(uploader.progress).toBe(31);
    expect(progressBar().getAttribute('aria-label')).toBe('Overall upload progress');
    expect(progressBar().getAttribute('aria-valuenow')).toBe('31');
    expect(progressBar().style.display).not.toBe('none');
    expect(progressBar().querySelector<HTMLElement>('.p-progressbar-value')?.style.width).toBe(
      '31%',
    );
    const status = element.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Uploading files');
    expect(status.textContent).not.toContain('%');
    expect(status.parentElement?.querySelector('[aria-hidden="true"]')?.textContent).toContain(
      '31%',
    );
    expect(uploader.uploadedFiles).toEqual([]);
    expect(chooseButton().disabled).toBe(false);
    expect(fileRow('small.txt').querySelector('button')?.disabled).toBe(true);

    select(new File(['c'.repeat(100)], 'added.txt'));
    const added = http.expectOne(`/api/upload/${uuid}`);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('25');
    requests[0].flush({ filename: 'small' });
    requests[1].flush({ filename: 'large' });
    added.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('99');
    expect(uploader.uploadedFiles).toEqual([small, large]);
    expect(messages.add).not.toHaveBeenCalled();

    added.flush({ filename: 'added' });
    await fixture.whenStable();
    expect(uploader.progress).toBe(100);
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
    expect(status.textContent?.trim()).toBe('');
    expect(status.parentElement?.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);

    select(new File(['d'], 'later.txt'));
    const later = http.expectOne(`/api/upload/${uuid}`);
    await fixture.whenStable();
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    expect(progressBar().style.display).not.toBe('none');
    later.flush({ filename: 'later' });
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast);
  });

  it('uploads on selection and shows completed badges as individual files succeed', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first, second);
    const requests = http.match(`/api/upload/${uuid}`);

    expect(requests).toHaveLength(2);
    expect(requests.map((request) => uploadedName(request.request))).toEqual(['a.txt', 'b.txt']);
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Uploading files');
    expect(element.querySelector('[role="status"]')?.closest('fieldset')).toBeNull();
    expect(element.querySelector('fieldset')?.disabled).toBe(false);
    expect(element.querySelector('fieldset')?.getAttribute('aria-busy')).toBe('true');
    expect(uploader.disabled).toBeFalsy();
    expect(element.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(false);
    expect(chooseButton().matches(':disabled')).toBe(false);
    expect(fileRow('a.txt').querySelector('button')?.disabled).toBe(true);
    expect(fileRow('b.txt').querySelector('button')?.disabled).toBe(true);

    requests[0].flush({ filename: 'YS50eHQ' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(uploader.files).toEqual([second]);
    expect(fileRow('a.txt').textContent).toContain('Completed');
    expect(fileRow('b.txt').textContent).toContain('Pending');
    expect(fileRow('a.txt').querySelector('button')?.disabled).toBe(true);
    expect(fileRow('b.txt').querySelector('button')?.disabled).toBe(true);
    expect(retryButton().matches(':disabled')).toBe(true);
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Uploading files');
    expect(messages.add).not.toHaveBeenCalled();

    requests[1].flush({ filename: 'Yi50eHQ' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(uploader.files).toEqual([]);
    expect(fileRow('b.txt').textContent).toContain('Completed');
    expect(element.querySelector('fieldset')?.disabled).toBe(false);
    expect(uploader.disabled).toBeFalsy();
    expect(retryButton().disabled).toBe(true);
    expect(fileRow('a.txt').querySelector('button')?.disabled).toBe(false);
    expect(fileRow('b.txt').querySelector('button')?.disabled).toBe(false);
    expect(element.querySelector('fieldset')?.getAttribute('aria-busy')).toBe('false');
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);
    expect(element.querySelector('.p-toast-message-success[role="alert"]')?.textContent).toContain(
      successToast.detail,
    );
    http.expectNone(() => true);
  });

  it('reports mixed results after the queue finishes and retries only failed files', async () => {
    const failed = new File(['a'], 'failed.txt');
    const completed = new File(['b'], 'completed.txt');
    select(failed, completed);
    const requests = http.match(`/api/upload/${uuid}`);
    requests[0].flush(
      { statusCode: 500, message: 'Storage unavailable' },
      { status: 500, statusText: 'Internal Server Error' },
    );
    await fixture.whenStable();
    expect(messages.add).not.toHaveBeenCalled();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Uploading files');

    requests[1].flush({ filename: 'Y29tcGxldGVkLnR4dA' });
    await fixture.whenStable();

    expect(uploader.files).toEqual([failed]);
    expect(uploader.uploadedFiles).toEqual([completed]);
    expect(fileRow('failed.txt').textContent).toContain('Pending');
    expect(fileRow('completed.txt').textContent).toContain('Completed');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(element.querySelector('.p-toast-message-error[role="alert"]')?.textContent).toContain(
      failureToast.detail,
    );
    expect(retryButton().matches(':disabled')).toBe(false);
    expect(progressBar().style.display).toBe('none');

    retryButton().click();
    const retry = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(retry.request)).toBe('failed.txt');
    await fixture.whenStable();
    expect(retryButton().matches(':disabled')).toBe(true);
    expect(progressBar().style.display).not.toBe('none');
    expect(progressBar().getAttribute('aria-valuenow')).toBe('0');
    retry.flush({ filename: 'ZmFpbGVkLnR4dA' });
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([completed, failed]);
    expect(fileRow('failed.txt').textContent).toContain('Completed');
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    http.expectNone(() => true);
  });

  it('summarizes multiple failures once and reports another error if retry fails', async () => {
    select(new File([], 'first.txt'), new File([], 'second.txt'));
    const requests = http.match(`/api/upload/${uuid}`);
    requests[0].error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).not.toHaveBeenCalled();

    requests[1].error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    retryButton().click();
    const retries = http.match(`/api/upload/${uuid}`);
    expect(retries).toHaveLength(2);
    retries[0].error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledOnce();

    retries[1].error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, failureToast);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
  });

  it('appends selections to the shared queue while selection stays available', async () => {
    const files = Array.from({ length: 5 }, (_, index) => new File([], `${index}.txt`));
    select(...files.slice(0, 3));
    const active = http.match(`/api/upload/${uuid}`);
    expect(active).toHaveLength(3);
    await fixture.whenStable();

    expect(chooseButton().disabled).toBe(false);
    select(files[3]);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [files[4]], types: ['Files'] } });
    element.querySelector('.p-fileupload-content')!.dispatchEvent(drop);
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(uploader.files).toEqual(files);
    expect(fileRow('3.txt').querySelector('button')?.disabled).toBe(true);
    expect(fileRow('4.txt').querySelector('button')?.disabled).toBe(true);
    fileRow('4.txt').querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual(files);

    active[0].flush({ filename: 'MC50eHQ' });
    const fourth = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(fourth.request)).toBe('3.txt');
    active[1].flush({ filename: 'MS50eHQ' });
    const fifth = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(fifth.request)).toBe('4.txt');
    active[2].flush({ filename: 'Mi50eHQ' });
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Uploading files');
    expect(fileRow('0.txt').querySelector('button')?.disabled).toBe(true);
    expect(messages.add).not.toHaveBeenCalled();

    fourth.flush({ filename: 'My50eHQ' });
    expect(messages.add).not.toHaveBeenCalled();
    fifth.flush({ filename: 'NC50eHQ' });
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual(files);
    expect(uploader.files).toEqual([]);
    expect(fileRow('0.txt').querySelector('button')?.disabled).toBe(false);
    expect(fileRow('4.txt').querySelector('button')?.disabled).toBe(false);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it('allows retry during another upload without resubmitting active files', async () => {
    const failed = new File([], 'failed.txt');
    const active = new File([], 'active.txt');
    select(failed, active);
    const requests = http.match(`/api/upload/${uuid}`);
    requests[0].error(new ProgressEvent('error'));
    await fixture.whenStable();

    expect(retryButton().disabled).toBe(false);
    expect(chooseButton().disabled).toBe(false);
    expect(fileRow('failed.txt').querySelector('button')?.disabled).toBe(true);
    fileRow('failed.txt').querySelector<HTMLButtonElement>('button')!.click();
    expect(uploader.files).toEqual([failed, active]);
    retryButton().click();
    const retry = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(retry.request)).toBe('failed.txt');
    // A second event before rendering must not duplicate either pending request.
    uploader.uploadHandler.emit({ files: uploader.files });
    http.expectNone(() => true);
    await fixture.whenStable();
    expect(retryButton().disabled).toBe(true);

    retry.flush({ filename: 'ZmFpbGVkLnR4dA' });
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([failed]);
    expect(uploader.files).toEqual([active]);
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Uploading files');
    expect(messages.add).not.toHaveBeenCalled();
    requests[1].flush({ filename: 'YWN0aXZlLnR4dA' });
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([failed, active]);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);
  });

  it('reuses the UUID for later selections and creates a new one for another page visit', async () => {
    const first = new File(['a'], 'a.txt');
    const second = new File(['b'], 'b.txt');
    select(first);
    http.expectOne(`/api/upload/${uuid}`).flush({ filename: 'YS50eHQ' });
    await fixture.whenStable();

    select(second);
    http.expectOne(`/api/upload/${uuid}`).flush({ filename: 'Yi50eHQ' });
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([first, second]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(1, successToast);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast);

    fixture.destroy();
    vi.mocked(crypto.randomUUID).mockReturnValue(nextUuid);
    await createUpload();
    expect(messages.add).not.toHaveBeenCalled();
    select(first);
    http.expectOne(`/api/upload/${nextUuid}`).flush({ filename: 'YS50eHQ' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([first]);
    expect(crypto.randomUUID).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);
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

    select(tooLarge, accepted, duplicate);
    const request = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(request.request)).toBe('accepted.txt');
    expect(uploader.files).toEqual([accepted]);
    expect(messages.add).not.toHaveBeenCalled();
    request.flush({ filename: 'YWNjZXB0ZWQudHh0' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([accepted]);
    expect(element.textContent).toContain('too-large.bin');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);
    http.expectNone(() => true);
  });

  it('reports earlier failures after a later selection succeeds without notifying on removal', async () => {
    select(new File([], 'failed.txt'));
    http.expectOne(`/api/upload/${uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    const later = new File([], 'later.txt');
    select(later);
    http.expectOne(`/api/upload/${uuid}`).flush({ filename: 'later' });
    await fixture.whenStable();
    expect(uploader.uploadedFiles).toEqual([later]);
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, failureToast);

    fileRow('failed.txt').querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(uploader.files).toEqual([]);
    expect(retryButton().disabled).toBe(true);
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
  });

  it('allows removing a failed file before retrying the remaining pending file', async () => {
    select(new File(['a'], 'remove.txt'), new File(['b'], 'retry.txt'));
    for (const request of http.match(`/api/upload/${uuid}`)) {
      request.error(new ProgressEvent('error'));
    }
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    fileRow('remove.txt').querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(uploader.files.map((file) => file.name)).toEqual(['retry.txt']);
    expect(messages.add).toHaveBeenCalledOnce();
    retryButton().click();
    const retry = http.expectOne(`/api/upload/${uuid}`);
    expect(uploadedName(retry.request)).toBe('retry.txt');
    retry.flush({ filename: 'cmV0cnkudHh0' });
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles.map((file) => file.name)).toEqual(['retry.txt']);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledTimes(2);
    expect(messages.add).toHaveBeenNthCalledWith(2, successToast);
  });

  it('clears a removed failure without showing completion when no file succeeded', async () => {
    select(new File([], 'failed.txt'));
    http.expectOne(`/api/upload/${uuid}`).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(failureToast);

    fileRow('failed.txt').querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();

    expect(uploader.files).toEqual([]);
    expect(uploader.uploadedFiles).toEqual([]);
    expect(retryButton().disabled).toBe(true);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(messages.add).toHaveBeenCalledOnce();
    http.expectNone(() => true);
  });

  it('ignores an empty selection and uploads dropped files through onSelect', async () => {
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
    request.flush({ filename: 'ZHJvcHBlZC50eHQ' });
    await fixture.whenStable();

    expect(uploader.uploadedFiles).toEqual([file]);
    expect(fileRow('dropped.txt').textContent).toContain('Completed');
    expect(messages.add).toHaveBeenCalledExactlyOnceWith(successToast);

    select();
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledOnce();
    http.expectNone(() => true);
  });

  it.each(['pending', 'uploaded', 'failed'] as const)(
    'cancels uploads on destruction without starting queued files or notifying (%s)',
    async (outcome) => {
      select(...Array.from({ length: 5 }, (_, index) => new File([], `${index}.txt`)));
      const active = http.match(`/api/upload/${uuid}`);
      expect(active).toHaveLength(3);
      if (outcome !== 'pending') {
        const first = active.shift()!;
        if (outcome === 'uploaded') {
          first.flush({ filename: 'first' });
        } else {
          first.error(new ProgressEvent('error'));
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
