/** An opaque, unpadded Base64URL filename token returned by the API. */
export type EncodedFilename = string;

export interface UploadFileResponse {
  filename: EncodedFilename;
}

export interface ListFilesResponse {
  files: EncodedFilename[];
}

export interface ApiError {
  statusCode: number;
  message: string;
  error?: string;
}
