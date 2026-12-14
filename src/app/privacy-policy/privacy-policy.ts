import { Component } from '@angular/core';
import { PrivacyPolicyContent } from './privacy-policy-content/privacy-policy-content';

@Component({
  host: {
    class: 'block',
  },
  imports: [PrivacyPolicyContent],
  selector: 'app-privacy-policy',
  styleUrl: './privacy-policy.scss',
  templateUrl: './privacy-policy.html',
})
export class PrivacyPolicy {
}
