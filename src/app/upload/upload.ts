import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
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
import { v4 as uuidv4 } from 'uuid';
import { ShareDialog } from './share-dialog/share-dialog';
import { uploadSignal } from './upload-signal';

@Component({
  host: {
    class: 'block',
  },
  selector: 'app-upload',
  styleUrl: './upload.scss',
  templateUrl: './upload.html',
  imports: [Badge, Button, FileUpload, Message, NgTemplateOutlet, ProgressBar, ShareDialog, Toast],
  providers: [MessageService],
})
export class Upload {
  protected readonly uuid = uuidv4();

  protected readonly upload = uploadSignal(this.uuid);

  protected readonly completedFiles = computed(
    () => new Set(this.upload.results().map((result) => result.file)),
  );

  protected readonly failedFiles = computed(
    () => new Set(this.upload.failures().map((failure) => failure.file)),
  );

  protected readonly fileCount = computed(() =>
    this.batches().reduce((count, batch) => count + batch.length, 0),
  );

  protected uploadedCount = 0;

  protected shareDialogVisible = signal(false);

  protected readonly retryButtonOptions = computed(() => ({
    disabled: this.upload.deleting() || this.upload.failures().length === 0,
  }));

  private readonly messages = inject(MessageService);

  private readonly fileUpload = viewChild.required(FileUpload);

  // Newest batch first; file positions survive moves between the widget's source arrays.
  private readonly batches = signal<readonly (readonly File[])[]>([]);

  protected displayFiles(
    files: readonly File[],
    uploadedFiles: readonly File[],
  ): { file: File; index: number }[] {
    const indices = new Map([
      ...files.map((file, index) => [file, index] as const),
      ...uploadedFiles.map((file, index) => [file, index] as const),
    ]);

    return this.batches().flatMap((batch) =>
      batch.flatMap((file) => {
        const index = indices.get(file);
        return index === undefined ? [] : [{ file, index }];
      }),
    );
  }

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

    const known = new Set(this.batches().flat());

    const files = Array.from(new Set(event.files))
      .filter((file) => accepted.has(file) && !known.has(file))
      .sort((a, b) => a.lastModified - b.lastModified);

    if (files.length === 0) {
      return;
    }

    this.batches.update((batches) => [files, ...batches]);
    this.uploadFiles(files);
  }

  protected onRetry(event: FileUploadHandlerEvent): void {
    const failed = new Set(this.upload.failures().map((failure) => failure.file));
    const selected = new Set(event.files);
    const files = [...this.batches()]
      .reverse()
      .flatMap((batch) => batch.filter((file) => selected.has(file) && failed.has(file)));
    this.uploadFiles(files);
  }

  protected onRemoveFile(file: File): void {
    if (this.upload.uploading() || this.upload.deleting()) {
      return;
    }

    this.upload.dismissFailure(file);
    this.filterBatches((item) => item !== file);
  }

  protected onRemoveUploadedFile(event: RemoveUploadedFileEvent): void {
    if (this.upload.uploading() || this.upload.deleting()) {
      this.syncUploadedFiles();
      return;
    }

    this.upload.deleteUploadedFile(event.file).subscribe({
      next: () => {
        this.syncUploadedFiles();
        const uploader = this.fileUpload();
        const remaining = new Set([...uploader.files, ...uploader.uploadedFiles]);
        this.filterBatches((file) => remaining.has(file));
      },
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

  private filterBatches(predicate: (file: File) => boolean): void {
    this.batches.update((batches) =>
      batches.map((batch) => batch.filter(predicate)).filter((batch) => batch.length > 0),
    );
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
