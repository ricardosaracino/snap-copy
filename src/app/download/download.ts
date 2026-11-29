import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { DataView } from '@openng/optimus-ui/dataview';
import { ProgressBar, ProgressBarPassThrough } from '@openng/optimus-ui/progressbar';
import { downloadSignal } from './download-signal';

const FILE_SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];

@Component({
  host: {
    class: 'block',
  },
  imports: [Button, Card, DataView, ProgressBar],
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {

  protected readonly uuid = inject(ActivatedRoute).snapshot.paramMap.get('uuid')!;

  protected readonly downloads = downloadSignal(this.uuid);

  protected readonly progressBarOptions: ProgressBarPassThrough = {
    value: { class: 'transition-none' },
  };

  protected formatSize(bytes: number): string {
    if (bytes === 0) {
      return '0 B';
    }

    const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), FILE_SIZE_UNITS.length - 1);
    return `${(bytes / 1024 ** unit).toFixed(3)} ${FILE_SIZE_UNITS[unit]}`;
  }
}
