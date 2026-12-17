import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { policy } from '../policy-document';

@Component({
  host: {
    class: 'flex flex-col gap-5 text-sm leading-relaxed text-muted-color',
  },
  imports: [DatePipe],
  selector: 'app-privacy-policy-content',
  styleUrl: './privacy-policy-content.scss',
  templateUrl: './privacy-policy-content.html',
})
export class PrivacyPolicyContent {

  readonly idPrefix = input.required<string>();

  protected readonly policy = policy;
}
