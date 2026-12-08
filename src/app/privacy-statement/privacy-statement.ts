import { Component, input, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';

@Component({
  imports: [Button, Dialog],
  selector: 'app-privacy-statement',
  styleUrl: './privacy-statement.scss',
  templateUrl: './privacy-statement.html',
})
export class PrivacyStatement {
  readonly year = input.required<number>();
  readonly visible = model(false);
  readonly hidden = output<void>();
}
