import { HttpClient, HttpEvent, HttpResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from './api-base-url';
import { EncodedFilename, ListFilesResponse, UploadFileResponse } from './files-api.models';

/** Client for the Snap Copy File API. Pass the original, nonempty grouping identifier as uuid. */
@Service()
export class FilesApi {
  private readonly http = inject(HttpClient);

  private readonly baseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

  uploadFile(uuid: string, file: File): Observable<UploadFileResponse> {
    return this.http.post<UploadFileResponse>(this.url('upload', uuid), this.uploadBody(file));
  }

  /** Requires an HttpClient configured with withXhr() to report upload progress. */
  uploadFileEvents(uuid: string, file: File): Observable<HttpEvent<UploadFileResponse>> {
    return this.http.post<UploadFileResponse>(this.url('upload', uuid), this.uploadBody(file), {
      observe: 'events',
      reportUploadProgress: true,
    });
  }

  listFiles(uuid: string): Observable<ListFilesResponse> {
    return this.http.get<ListFilesResponse>(this.url('download', uuid));
  }

  /** Returns the file bytes and attachment headers. HTTP error bodies may also be Blobs. */
  downloadFile(uuid: string, filename: EncodedFilename): Observable<HttpResponse<Blob>> {
    return this.http.get(this.url('download', uuid, filename), {
      observe: 'response',
      responseType: 'blob',
    });
  }

  private url(...segments: string[]): string {
    return `${this.baseUrl}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
  }

  private uploadBody(file: File): FormData {
    const body = new FormData();
    body.append('file', file, file.name);
    return body;
  }
}
