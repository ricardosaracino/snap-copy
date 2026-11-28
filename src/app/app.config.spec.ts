import { XhrFactory } from '@angular/common';
import { HttpEvent, HttpEventType } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FilesApi } from './api/files-api';
import { UploadFileResponse } from './api/files-api.models';
import { appConfig } from './app.config';

describe('HTTP configuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delivers browser upload progress through the application HTTP backend', () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });
    const xhr = new XMLHttpRequest();
    const send = vi.spyOn(xhr, 'send').mockImplementation(() => {
    });
    vi.spyOn(TestBed.inject(XhrFactory), 'build').mockReturnValue(xhr);
    const events: HttpEvent<UploadFileResponse>[] = [];
    const subscription = TestBed.inject(FilesApi)
      .uploadFileEvents('group', new File(['contents'], 'file.txt'))
      .subscribe((event) => events.push(event));

    try {
      expect(send).toHaveBeenCalledOnce();
      xhr.upload.dispatchEvent(
        new ProgressEvent('progress', { lengthComputable: true, loaded: 25, total: 100 }),
      );
      expect(events).toContainEqual({ type: HttpEventType.UploadProgress, loaded: 25, total: 100 });
    } finally {
      subscription.unsubscribe();
    }
  });
});
