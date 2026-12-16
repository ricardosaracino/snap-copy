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

  /** ISO 8601 UTC timestamp when the file becomes eligible for cleanup. */
  expiresAt: string;
  thumbnailUrl: string | null;
  thumbnailLargeUrl: string | null;
}

export interface ListFilesResponse {
  files: FileListItem[];
}

export interface SendSupportEmailRequest {
  /** The user's reply address; the server controls the sender and recipient. */
  from: string;
  subject: string;

  /** Raw text, including its original whitespace and line breaks. */
  body: string;
}

export interface SendSupportEmailResponse {
  /** SMTP acceptance, rather than confirmation of inbox delivery. */
  sent: true;
}
