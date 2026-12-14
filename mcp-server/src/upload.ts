import { open, realpath, stat } from "node:fs/promises";
import { basename, extname, relative, isAbsolute, resolve } from "node:path";
import { openAsBlob } from "node:fs";

export class UploadValidationError extends Error {}

/**
 * Validates a local file path and returns it as a Blob.
 * Checks: inside QP_UPLOAD_DIR (if set), regular file, .pdf extension, size cap, %PDF magic bytes.
 */
export const loadPdf = async (
  filePath: string,
  opts: { uploadDir?: string; maxBytes: number },
): Promise<{ blob: Blob; filename: string; size: number }> => {
  let real: string;
  try {
    real = await realpath(resolve(filePath));
  } catch {
    throw new UploadValidationError(`File not found: ${filePath}`);
  }

  if (opts.uploadDir) {
    let root: string;
    try {
      root = await realpath(resolve(opts.uploadDir));
    } catch {
      throw new UploadValidationError("Configured QP_UPLOAD_DIR does not exist.");
    }
    const rel = relative(root, real);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      throw new UploadValidationError("file_path must be inside the configured upload directory (QP_UPLOAD_DIR).");
    }
  }

  const info = await stat(real);
  if (!info.isFile()) throw new UploadValidationError("file_path is not a regular file.");
  if (extname(real).toLowerCase() !== ".pdf") throw new UploadValidationError("Only .pdf files are accepted.");
  if (info.size === 0) throw new UploadValidationError("File is empty.");
  if (info.size > opts.maxBytes) {
    throw new UploadValidationError(`File is ${info.size} bytes; the limit is ${opts.maxBytes} bytes (QP_MAX_UPLOAD_MB).`);
  }

  const fh = await open(real, "r");
  try {
    const head = Buffer.alloc(5);
    await fh.read(head, 0, 5, 0);
    if (head.toString("latin1") !== "%PDF-") throw new UploadValidationError("File does not look like a PDF (missing %PDF- header).");
  } finally {
    await fh.close();
  }

  const blob = await openAsBlob(real, { type: "application/pdf" });
  return { blob, filename: basename(real), size: info.size };
};
