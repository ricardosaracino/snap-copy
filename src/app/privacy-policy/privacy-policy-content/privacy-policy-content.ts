import { Component, input } from '@angular/core';

@Component({
  host: {
    class: 'flex flex-col gap-5 text-sm leading-relaxed text-muted-color',
  },
  selector: 'app-privacy-policy-content',
  styleUrl: './privacy-policy-content.scss',
  templateUrl: './privacy-policy-content.html',
})
export class PrivacyPolicyContent {

  readonly idPrefix = input.required<string>();
}
