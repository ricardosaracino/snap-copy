import { afterRenderEffect, Component, computed, inject, viewChild } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';
import {
  FileRemoveEvent,
  FileSelectEvent,
  FileUpload,
  FileUploadHandlerEvent,
  FileUploadPassThrough,
} from '@openng/optimus-ui/fileupload';
import { Toast } from '@openng/optimus-ui/toast';
import { uploadSignal } from './upload-signal';

@Component({
  host: {
    class: 'block',
  },
  selector: 'app-upload',
  styleUrl: './upload.scss',
  templateUrl: './upload.html',
  imports: [FileUpload, Toast],
  providers: [MessageService],
})
export class Upload {

  private readonly messages = inject(MessageService);
  private readonly fileUpload = viewChild.required(FileUpload);

  protected readonly uuid = crypto.randomUUID();
  protected readonly upload = uploadSignal(this.uuid);

  protected readonly fileUploadOptions = computed<FileUploadPassThrough>(() => ({
    pcFileRemoveButton: {
      root: { disabled: this.upload.uploading(), 'aria-label': 'Remove file' },
    },
    pcProgressBar: {
      root: {
        'aria-label': 'Overall upload progress',
        style: { display: this.upload.uploading() ? '' : 'none' },
      },
    },
  }));

  protected readonly retryButtonOptions = computed(() => ({
    disabled: this.upload.failures().length === 0,
  }));

  constructor() {
    afterRenderEffect({
      // required for pcProgressBar
      write: () => {
        const uploader = this.fileUpload();
        const progress = this.upload.progress();
        if (uploader.progress !== progress) {
          uploader.progress = progress;
          uploader.cd.markForCheck();
        }
      },
    });
  }

  protected onSelect(event: FileSelectEvent): void {
    const accepted = new Set(event.currentFiles);
    this.uploadFiles(Array.from(event.files).filter((file) => accepted.has(file)));
  }

  protected onRetry(event: FileUploadHandlerEvent): void {
    const failed = new Set(this.upload.failures().map((failure) => failure.file));
    this.uploadFiles(event.files.filter((file) => failed.has(file)));
  }

  protected onRemove(event: FileRemoveEvent): void {
    this.upload.dismissFailure(event.file);
  }

  private uploadFiles(files: FileList | readonly File[]): void {

    this.upload.upload(files).subscribe((outcome) => {

      if (outcome.status === 'uploaded') {
        const uploader = this.fileUpload();
        uploader.uploadedFiles = [...uploader.uploadedFiles, outcome.file];
        uploader.files = uploader.files.filter((file) => file !== outcome.file);
        uploader.cd.markForCheck();
      }

      if (this.upload.uploading()) {
        return;
      }

      if (this.upload.uploaded()) {
        this.messages.add({
          severity: 'success',
          summary: 'Upload complete',
          detail: 'All queued files uploaded.',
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
