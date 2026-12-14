import { Component, output } from '@angular/core';
import { ConfirmDialog } from '@openng/optimus-ui/confirmdialog';

@Component({
  imports: [ConfirmDialog],
  selector: 'app-download-confirmation-dialog',
  styleUrl: './download-confirmation-dialog.scss',
  templateUrl: './download-confirmation-dialog.html',
})
export class DownloadConfirmationDialog {

  readonly hidden = output<void>();
}
