import { Component, computed, DOCUMENT, inject, signal, viewChild } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';
import { Badge } from '@openng/optimus-ui/badge';
import { Button, ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import {
  FileRemoveEvent,
  FileSelectEvent,
  FileUpload,
  FileUploadHandlerEvent,
  FileUploadPassThrough,
  RemoveUploadedFileEvent,
} from '@openng/optimus-ui/fileupload';
import { ProgressBar, ProgressBarPassThrough } from '@openng/optimus-ui/progressbar';
import { Toast } from '@openng/optimus-ui/toast';
import { QRCodeComponent } from 'angularx-qrcode';
import { v4 as uuidv4 } from 'uuid';
import { uploadSignal } from './upload-signal';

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
    ButtonDirective,
    ButtonIcon,
    Dialog,
    FileUpload,
    ProgressBar,
    QRCodeComponent,
    Toast,
  ],
  providers: [MessageService],
})
export class Upload {

  protected readonly uuid = uuidv4();

  protected readonly upload = uploadSignal(this.uuid);

  protected readonly completedFiles = computed(
    () => new Set(this.upload.results().map((result) => result.file)),
  );

  protected readonly downloadUrl = new URL(
    `download/${encodeURIComponent(this.uuid)}`,
    inject(DOCUMENT).baseURI,
  ).href;

  protected uploadedCount = 0;

  protected downloadDialogVisible = signal(false);

  protected readonly progressBarOptions: ProgressBarPassThrough = {
    value: { class: 'transition-none' },
  };

  protected readonly fileUploadOptions: FileUploadPassThrough = {
    header: { class: 'px-8 pt-8' },
    pcProgressBar: {
      root: {
        style: { display: 'none' },
      },
    },
  };

  protected readonly retryButtonOptions = computed(() => ({
    disabled: this.upload.deleting() || this.upload.failures().length === 0,
  }));

  private readonly messages = inject(MessageService);

  private readonly fileUpload = viewChild.required(FileUpload);

  protected onSelect(event: FileSelectEvent): void {
    const names = new Set(this.upload.results().map((result) => result.file.name));
    const accepted = new Set<File>();

    for (let index = 0; index < event.currentFiles.length;) {
      const file = event.currentFiles[index];

      if (names.has(file.name)) {
        // The widget's file setter recreates image previews, so remove duplicates in place.
        event.currentFiles.splice(index, 1);
        continue;
      }

      names.add(file.name);
      accepted.add(file);
      index++;
    }

    this.fileUpload().cd.markForCheck();

    const failed = new Set(this.upload.failures().map((failure) => failure.file));
    const files = Array.from(event.files).filter((file) => accepted.has(file) && !failed.has(file));

    if (files.length === 0) {
      return;
    }

    this.uploadFiles(files);
  }

  protected onRetry(event: FileUploadHandlerEvent): void {
    const failed = new Set(this.upload.failures().map((failure) => failure.file));
    this.uploadFiles(event.files.filter((file) => failed.has(file)));
  }

  protected onRemove(event: FileRemoveEvent): void {
    this.upload.dismissFailure(event.file);
  }

  protected onRemoveUploadedFile(event: RemoveUploadedFileEvent): void {
    if (this.upload.uploading() || this.upload.deleting()) {
      this.syncUploadedFiles();
      return;
    }

    this.upload.deleteUploadedFile(event.file).subscribe({
      next: () => this.syncUploadedFiles(),
      error: () => {
        this.syncUploadedFiles();
        this.messages.add({
          severity: 'error',
          summary: 'Delete failed',
          detail: 'The file could not be deleted. Try removing it again.',
        });
      },
    });
  }

  private syncUploadedFiles(): void {
    const uploader = this.fileUpload();
    uploader.uploadedFiles = this.upload.results().map((result) => result.file);
    uploader.cd.markForCheck();
  }

  private uploadFiles(files: FileList | readonly File[]): void {
    if (!this.upload.uploading()) {
      this.uploadedCount = 0;
    }

    this.upload.upload(files).subscribe((outcome) => {
      if (outcome.status === 'uploaded') {
        this.uploadedCount++;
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
          detail: `${this.uploadedCount} files uploaded.`,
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
