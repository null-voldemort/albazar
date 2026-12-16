import type {Request} from 'express';
import multer from 'multer';

const DECLARED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']);

export const evidenceUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {fileSize: 10 * 1024 * 1024, files: 1, fields: 0, parts: 1},
  fileFilter: (_req: Request, file, callback) => {
    // This is only an early rejection. The controller independently sniffs the
    // file signature and never trusts the browser-provided MIME type.
    if (!DECLARED_TYPES.has(file.mimetype)) {
      callback(new Error('Evidence must be a PDF, JPEG, PNG or WebP file.'));
      return;
    }
    callback(null, true);
  },
});
