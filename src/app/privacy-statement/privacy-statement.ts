import { Component } from '@angular/core';

@Component({
  host: {
    class: 'flex flex-col gap-5 text-sm leading-relaxed text-muted-color',
  },
  selector: 'app-privacy-statement',
  styleUrl: './privacy-statement.scss',
  templateUrl: './privacy-statement.html',
})
export class PrivacyStatement {
}
