import { Component, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { PrivacyPolicyContent } from '../privacy-policy/privacy-policy-content/privacy-policy-content';

@Component({
  imports: [Button, Dialog, PrivacyPolicyContent],
  selector: 'app-privacy-statement',
  styleUrl: './privacy-statement.scss',
  templateUrl: './privacy-statement.html',
})
export class PrivacyStatement {

  readonly visible = model(false);

  readonly hidden = output<void>();
}
