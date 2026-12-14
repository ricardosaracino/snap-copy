import { Component, computed, DOCUMENT, inject, input, model, output } from '@angular/core';
import { Dialog } from '@openng/optimus-ui/dialog';
import { QRCodeComponent } from 'angularx-qrcode';

@Component({
  imports: [Dialog, QRCodeComponent],
  selector: 'app-share-dialog',
  styleUrl: './share-dialog.scss',
  templateUrl: './share-dialog.html',
})
export class ShareDialog {

  readonly uuid = input.required<string>();

  readonly visible = model(false);

  readonly hidden = output<void>();

  private readonly document = inject(DOCUMENT);

  // Only evaluated when the browser opens the QR dialog, never during prerendering.
  protected readonly downloadUrl = computed(
    () => new URL(`download/${encodeURIComponent(this.uuid())}`, this.document.baseURI).href,
  );
}
