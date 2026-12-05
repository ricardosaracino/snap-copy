import { Component, input, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';

@Component({
  imports: [Button, Dialog],
  selector: 'app-download-summary-dialog',
  styleUrl: './download-summary-dialog.scss',
  templateUrl: './download-summary-dialog.html',
})
export class DownloadSummaryDialog {
  readonly savedCount = input.required<number>();
  readonly failedCount = input.required<number>();
  readonly visible = model(false);
  readonly hidden = output<void>();
}
