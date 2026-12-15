import 'server-only';
import {
  MEDIA_MAX_BODY_BYTES,
  MEDIA_MAX_FILE_BYTES,
  mediaUploadFields,
  type MediaUploadFields,
} from '@/contracts/media-admin';
import { readBodyBytes, zodToFieldErrors } from '../http';
import { AppError } from '../shared';

export interface ParsedUpload {
  readonly fields: MediaUploadFields;
  readonly bytes: Uint8Array;
}

const malformed = (detail: string) => new AppError('malformed-request', detail);
const invalid = (pointer: string, code: string, detail: string) =>
  new AppError('validation', detail, [{ pointer, code, message: 'Dəyər düzgün deyil.' }]);

/**
 * Reads the upload body with the bounded reader first (never an unbounded `formData()` on the live
 * request) and only then parses the buffered bytes as multipart. Exactly one `file` part and the
 * declared text fields are accepted; unknown parts are a 422. The part's file name and content
 * type are ignored.
 */
export async function parseUpload(request: Request): Promise<ParsedUpload> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\s*;/i.test(contentType) || !/boundary=/i.test(contentType)) {
    throw new AppError('unsupported-media-type', 'Content-Type must be multipart/form-data.');
  }
  const raw = await readBodyBytes(request, MEDIA_MAX_BODY_BYTES);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(raw), { headers: { 'content-type': contentType } }).formData();
  } catch {
    throw malformed('The multipart body could not be parsed.');
  }

  const text: Record<string, string> = {};
  let file: Blob | undefined;
  for (const [name, value] of form.entries()) {
    if (name === 'file') {
      if (typeof value === 'string' || file !== undefined) {
        throw invalid('/body/file', 'invalid', 'Send exactly one file part named "file".');
      }
      file = value;
    } else if (name === 'altAz' || name === 'altEn') {
      if (typeof value !== 'string' || name in text) {
        throw invalid(`/body/${name}`, 'invalid', 'Invalid field.');
      }
      text[name] = value;
    } else {
      throw invalid('/body', 'unknown-field', 'Unknown field.');
    }
  }
  if (file === undefined) throw invalid('/body/file', 'required', 'The file part is required.');
  if (file.size > MEDIA_MAX_FILE_BYTES) {
    throw new AppError('payload-too-large', 'The image is larger than 10 MB.');
  }
  if (file.size === 0) throw invalid('/body/file', 'empty', 'The file is empty.');

  const parsed = mediaUploadFields.safeParse(text);
  if (!parsed.success) {
    throw new AppError(
      'validation',
      'Request validation failed.',
      zodToFieldErrors(parsed.error, '/body'),
    );
  }
  return { fields: parsed.data, bytes: new Uint8Array(await file.arrayBuffer()) };
}
