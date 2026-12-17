import {
  Component,
  computed,
  DestroyRef,
  inject,
  SecurityContext,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { MessageService } from '@openng/optimus-ui/api';
import { Badge } from '@openng/optimus-ui/badge';
import { Button } from '@openng/optimus-ui/button';
import {
  FileSelectEvent,
  FileUpload,
  FileUploadHandlerEvent,
  RemoveUploadedFileEvent,
} from '@openng/optimus-ui/fileupload';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Toast } from '@openng/optimus-ui/toast';
import { catchError, EMPTY, map, Subject, switchMap } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { Api } from '../api/api';
import { FileMetadata } from '../file-metadata/file-metadata';
import { FilePreview } from '../file-preview/file-preview';
import { ShareDialog } from './share-dialog/share-dialog';
import { uploadSignal } from './upload-signal';

interface PreviewFile extends File {
  readonly objectURL?: SafeUrl;
}

@Component({
  host: {
    class: 'block',
  },
  selector: 'app-upload',
  styleUrl: './upload.scss',
  templateUrl: './upload.html',
  imports: [
    Badge,
    Button,
    FileMetadata,
    FilePreview,
    FileUpload,
    Message,
    ProgressBar,
    ShareDialog,
    Toast,
  ],
  providers: [MessageService],
})
export class Upload {

  protected readonly uuid = uuidv4();

  protected readonly upload = uploadSignal(this.uuid);

  private readonly api = inject(Api);

  private readonly refreshExpiries = new Subject<void>();

  // Only the listing includes expiry times. Match each one to the upload that requested it.
  private readonly expiries = toSignal(
    this.refreshExpiries.pipe(
      switchMap(() => {

        const results = this.upload.results();

        return this.api.listFiles(this.uuid).pipe(
          map(({ files }) => {

            const byToken = new Map(files.map((file) => [file.encFilename, file.expiresAt]));

            return new WeakMap(results.map((result) => [result, byToken.get(result.encFilename)]));
          }),
          catchError(() => EMPTY),
        );
      }),
    ),
  );

  protected readonly completedFiles = computed(
    () =>
      new Map(this.upload.results().map((result) => [result.file, this.expiries()?.get(result)])),
  );

  protected readonly failedFiles = computed(
    () => new Set(this.upload.failures().map((failure) => failure.file)),
  );

  // The widget keeps pending files in arrival order. Display newer selections first.
  protected readonly displayFiles = signal<readonly PreviewFile[]>([]);

  protected readonly shareDialogVisible = signal(false);

  protected readonly retryButtonOptions = computed(() => ({
    disabled: this.upload.deleting() || this.upload.failures().length === 0,
  }));

  private readonly messages = inject(MessageService);

  private readonly sanitizer = inject(DomSanitizer);

  private readonly previews = new Map<File, string>();

  private uploadedCount = 0;

  private readonly fileUpload = viewChild.required(FileUpload);

  constructor() {

    inject(DestroyRef).onDestroy(() => {

      for (const url of this.previews.values()) {
        URL.revokeObjectURL(url);
      }

      this.previews.clear();
    });
  }

  protected onSelect({ currentFiles }: FileSelectEvent): void {

    const names = new Set(this.upload.results().map((result) => result.file.name));

    const known = new Set(this.displayFiles());

    const added: File[] = [];

    // Compact in place because assigning to FileUpload.files recreates all image previews.
    let count = 0;

    for (const file of currentFiles) {
      this.trackPreview(file);

      if (names.has(file.name)) {
        if (!known.has(file)) {
          this.releasePreview(file);
        }

        continue;
      }

      names.add(file.name);
      currentFiles[count++] = file;

      if (!known.has(file)) {
        added.push(file);
      }
    }

    currentFiles.length = count;

    this.fileUpload().cd.markForCheck();

    if (added.length > 0) {
      this.displayFiles.update((files) => [...added, ...files]);
      this.uploadFiles(added);
    }
  }

  protected onRetry(event: FileUploadHandlerEvent): void {

    const failed = this.failedFiles();

    this.uploadFiles(event.files.filter((file) => failed.has(file)));
  }

  protected remove(event: Event, file: File): void {

    if (this.upload.uploading() || this.upload.deleting()) {
      return;
    }

    const uploader = this.fileUpload();

    const completed = this.completedFiles().has(file);

    const index = (completed ? uploader.uploadedFiles : uploader.files).indexOf(file);

    if (index < 0) {
      return;
    }

    if (completed) {
      uploader.removeUploadedFile(index);
    } else {
      uploader.remove(event, index);
    }
  }

  protected onRemoveFile(file: File): void {

    this.upload.dismissFailure(file);

    this.displayFiles.update((files) => files.filter((item) => item !== file));

    this.releasePreview(file);
  }

  protected onRemoveUploadedFile(event: RemoveUploadedFileEvent): void {

    const previous = this.displayFiles();

    this.displayFiles.set(previous.filter((file) => file !== event.file));

    this.upload.deleteUploadedFile(event.file).subscribe({
      next: () => {

        this.syncUploadedFiles();

        const uploader = this.fileUpload();

        const remaining = new Set([...uploader.files, ...uploader.uploadedFiles]);

        this.displayFiles.set(previous.filter((file) => remaining.has(file)));

        for (const file of this.previews.keys()) {
          if (!remaining.has(file)) {
            this.releasePreview(file);
          }
        }
      },

      error: () => {

        this.displayFiles.set(previous);

        this.syncUploadedFiles();

        this.messages.add({
          severity: 'error',
          summary: 'Delete failed',
          detail: 'The file could not be deleted. Try removing it again.',
        });
      },
    });
  }

  private trackPreview(file: PreviewFile): void {

    if (!file.objectURL) {
      return;
    }

    // Optimus replaces pending previews on each selection, even for previously queued files.
    const url = this.sanitizer.sanitize(SecurityContext.URL, file.objectURL);

    if (url && url !== this.previews.get(file)) {
      this.releasePreview(file);
      this.previews.set(file, url);
    }
  }

  private releasePreview(file: File): void {

    const url = this.previews.get(file);

    if (url) {
      URL.revokeObjectURL(url);
      this.previews.delete(file);
    }
  }

  private syncUploadedFiles(): void {

    const uploader = this.fileUpload();

    uploader.uploadedFiles = this.upload.results().map((result) => result.file);

    uploader.cd.markForCheck();
  }

  private uploadFiles(files: readonly File[]): void {

    if (!this.upload.uploading()) {
      this.uploadedCount = 0;
    }

    this.upload.upload(files).subscribe((outcome) => {

      if (outcome.status === 'uploaded') {
        this.uploadedCount++;

        const uploader = this.fileUpload();

        uploader.uploadedFiles.push(outcome.file);

        const index = uploader.files.indexOf(outcome.file);

        if (index !== -1) {
          uploader.files.splice(index, 1);
        }

        uploader.cd.markForCheck();
      }

      if (this.upload.uploading()) {
        return;
      }

      if (this.uploadedCount > 0) {
        this.refreshExpiries.next();
      }

      if (this.upload.uploaded()) {
        this.messages.add({
          severity: 'success',
          summary: 'Upload complete',
          detail: `${this.uploadedCount} ${this.uploadedCount === 1 ? 'file' : 'files'} uploaded.`,
        });
      } else if (this.upload.failures().length > 0) {
        this.messages.add({
          severity: 'error',
          summary: 'Upload failed',
          detail: 'Some files could not be uploaded. Select Retry to try again.',
        });
      }
    });
  }
}
