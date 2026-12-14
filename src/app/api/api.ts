import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import {
  EncodedFilename,
  ListFilesResponse,
  SendSupportEmailRequest,
  SendSupportEmailResponse,
  UploadFileResponse,
} from './api.models';

/** Client for Snap Copy files and support email. File operations take the original grouping ID. */
@Service()
export class Api {

  private readonly http = inject(HttpClient);

  private readonly baseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

  /** Requires an HttpClient configured with withXhr() to report upload progress. */
  uploadFileEvents(uuid: string, file: File): Observable<HttpEvent<UploadFileResponse>> {

    const body = new FormData();

    body.append('file', file, file.name);

    return this.http.post<UploadFileResponse>(this.url('upload', uuid), body, {
      observe: 'events',
      reportUploadProgress: true,
    });
  }

  listFiles(uuid: string): Observable<ListFilesResponse> {

    return this.http.get<ListFilesResponse>(this.url('download', uuid));
  }

  /** Thumbnail paths from a listing already contain URL-encoded segments. */
  thumbnailUrl(path: string): string {

    return `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
  }

  /** Reports download progress and the final file bytes with attachment headers. */
  downloadFileEvents(uuid: string, encFilename: EncodedFilename): Observable<HttpEvent<Blob>> {

    return this.http.get(this.url('download', uuid, encFilename), {
      observe: 'events',
      responseType: 'blob',
      reportDownloadProgress: true,
    });
  }

  /** Emits undefined after deletion succeeds. Missing files, including repeat deletions, error. */
  deleteFile(uuid: string, encFilename: EncodedFilename): Observable<void> {

    return this.http.delete<void>(this.url('upload', uuid, encFilename)).pipe(map(() => undefined));
  }

  sendSupportEmail(request: SendSupportEmailRequest): Observable<SendSupportEmailResponse> {

    return this.http.post<SendSupportEmailResponse>(this.url('mail'), request);
  }

  private url(...segments: string[]): string {

    return `${this.baseUrl}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
  }
}
