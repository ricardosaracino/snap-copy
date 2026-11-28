import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';

@Component({
  host: {
    class: 'block',
  },
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {
  protected readonly uuid = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('uuid'))),
    { initialValue: null },
  );
}
