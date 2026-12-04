import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ConfirmationService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { ConfirmDialog } from '@openng/optimus-ui/confirmdialog';
import { DataView } from '@openng/optimus-ui/dataview';
import { ProgressBar, ProgressBarPassThrough } from '@openng/optimus-ui/progressbar';
import { downloadSignal } from './download-signal';

const FILE_SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];

@Component({
  host: {
    class: 'block',
  },
  imports: [Button, Card, ConfirmDialog, DataView, ProgressBar],
  providers: [ConfirmationService],
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {

  private readonly confirmation = inject(ConfirmationService);

  protected readonly uuid = inject(ActivatedRoute).snapshot.paramMap.get('uuid')!;

  protected readonly downloads = downloadSignal(this.uuid);

  protected readonly hasDownloadedAll = signal(false);

  protected readonly progressBarOptions: ProgressBarPassThrough = {
    value: { class: 'transition-none' },
  };

  protected onDownloadAll(): void {
    if (
      this.downloads.loading() ||
      this.downloads.downloading() ||
      this.downloads.files().length === 0
    ) {
      return;
    }

    if (!this.hasDownloadedAll()) {
      this.hasDownloadedAll.set(true);
      this.downloads.downloadAll();
      return;
    }

    this.confirmation.confirm({
      header: 'Download all files again?',
      message: `This will download all ${this.downloads.files().length} files again, including files already downloaded.`,
      acceptLabel: 'Download again',
      rejectLabel: 'Cancel',
      rejectButtonProps: { autofocus: true },
      accept: () => this.downloads.downloadAll(),
    });
  }

  protected formatSize(bytes: number): string {
    if (bytes === 0) {
      return '0 B';
    }

    const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), FILE_SIZE_UNITS.length - 1);
    return `${(bytes / 1024 ** unit).toFixed(3)} ${FILE_SIZE_UNITS[unit]}`;
  }
}
