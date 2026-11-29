/** An opaque, unpadded Base64URL filename token returned by the API. */
export type EncodedFilename = string;

export interface UploadFileResponse {
  encFilename: EncodedFilename;
  filename: string;
}

export interface FileListItem {
  encFilename: EncodedFilename;
  filename: string;
  /** Current original file size in bytes, including zero for an empty file. */
  size: number;
  thumbnailUrl: string | null;
}

export interface ListFilesResponse {
  files: FileListItem[];
}

export interface ApiError {
  statusCode: number;
  message: string;
  error?: string;
}
