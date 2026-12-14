import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ConfirmationService, MessageService } from '@openng/optimus-ui/api';
import { Badge } from '@openng/optimus-ui/badge';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { DataView } from '@openng/optimus-ui/dataview';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Toast } from '@openng/optimus-ui/toast';
import NoSleepApp from 'no-sleep-app';
import { DownloadConfirmationDialog } from './download-confirmation-dialog/download-confirmation-dialog';
import { downloadSignal } from './download-signal';

const FILE_SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];

@Component({
  host: {
    class: 'block',
  },
  imports: [Badge, Button, Card, DataView, DownloadConfirmationDialog, Message, ProgressBar, Toast],
  providers: [ConfirmationService, MessageService],
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {
  protected readonly uuid = inject(ActivatedRoute).snapshot.paramMap.get('uuid')!;

  protected readonly downloads = downloadSignal(this.uuid);

  protected readonly downloadedCount = computed(
    () => this.downloads.files().filter((file) => file.selected && file.downloaded).length,
  );

  protected readonly hasDownloadedAll = signal(false);

  private readonly confirmation = inject(ConfirmationService);

  private readonly messages = inject(MessageService);

  private readonly destroyRef = inject(DestroyRef);

  private readonly bulkActive = signal(false);

  private noSleep: NoSleepApp | undefined;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopNoSleep());

    effect(() => {
      if (this.bulkActive() && !this.downloads.queuing()) {
        this.bulkActive.set(false);
        this.stopNoSleep();
        this.messages.add({
          severity: this.downloads.failedCount() === 0 ? 'success' : 'error',
          summary: 'Downloads finished',
          detail: `${this.downloads.savedCount()} downloaded · ${this.downloads.failedCount()} failed`,
        });
      }
    });
  }

  protected onDownloadAll(): void {
    if (
      this.downloads.loading() ||
      this.downloads.queuing() ||
      this.downloads.selectedCount() === 0
    ) {
      return;
    }

    if (!this.hasDownloadedAll()) {
      this.hasDownloadedAll.set(true);
      this.startDownloadBatch();
      return;
    }

    const count = this.downloads.selectedCount();
    this.confirmation.confirm({
      header: 'Download selected files again?',
      message: `This will download ${count} selected ${count === 1 ? 'file' : 'files'} again, including files already downloaded.`,
      acceptLabel: 'Download again',
      rejectLabel: 'Cancel',
      rejectButtonProps: { autofocus: true },
      accept: () => this.startDownloadBatch(),
    });
  }

  protected startDownloadBatch(retryFailed = false): void {
    if (
      this.destroyRef.destroyed ||
      this.downloads.loading() ||
      this.downloads.queuing() ||
      (retryFailed ? this.downloads.failedCount() === 0 : this.downloads.selectedCount() === 0)
    ) {
      return;
    }

    this.bulkActive.set(true);

    this.stopNoSleep();
    const noSleep = new NoSleepApp({ strategy: 'wakeLock' in navigator ? 'wakeLock' : 'video' });
    this.noSleep = noSleep;
    void noSleep
      .enable()
      .catch(() => {
        // Sleep prevention is best effort; downloads can continue if the browser refuses it.
      })
      .finally(() => {
        if (this.noSleep !== noSleep) {
          noSleep.disable();
        }
      });

    if (retryFailed) {
      this.downloads.retryFailed();
    } else {
      this.downloads.downloadAll();
    }
  }

  protected formatSize(bytes: number): string {
    if (bytes === 0) {
      return '0 B';
    }

    const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), FILE_SIZE_UNITS.length - 1);
    return `${(bytes / 1024 ** unit).toFixed(3)} ${FILE_SIZE_UNITS[unit]}`;
  }

  private stopNoSleep(): void {
    this.noSleep?.disable();
    this.noSleep = undefined;
  }
}
