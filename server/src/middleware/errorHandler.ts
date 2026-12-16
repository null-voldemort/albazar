import type {NextFunction, Request, Response} from 'express';
import {ZodError} from 'zod';
import {OrderCalcError} from '../utils/orderCalc.ts';

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    const field = firstIssue?.path?.join('.') || 'input';
    res.status(400).json({
      error: firstIssue?.message || `Invalid ${field}.`,
      details: err.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    });
    return;
  }

  if (err instanceof OrderCalcError || err instanceof HttpError) {
    res.status(err.status).json({error: err.message});
    return;
  }

  if (err instanceof Error && typeof (err as Error & {status?: unknown}).status === 'number') {
    const status = (err as Error & {status: number}).status;
    if (status >= 400 && status <= 599) {
      res.status(status).json({error: err.message});
      return;
    }
  }

  if (err instanceof Error && (err as Error & {name?: string}).name === 'MulterError') {
    const multerError = err as Error & {code?: string};
    if (multerError.code === 'LIMIT_FILE_SIZE') {
      const isEvidence = /\/evidence\b/i.test(req.originalUrl || '');
      res.status(413).json({error: isEvidence ? 'Evidence file exceeds the 10MB size limit.' : 'Image exceeds the 5MB size limit.'});
      return;
    }
    res.status(400).json({error: 'Invalid upload request.'});
    return;
  }

  if (err instanceof Error) {
    if (err.message.includes('File too large')) {
      res.status(413).json({error: 'Uploaded file exceeds the permitted size limit.'});
      return;
    }
    if (err.message.includes('Evidence must be')) {
      res.status(415).json({error: err.message});
      return;
    }
    if (
      err.message.includes('Only JPEG, PNG') ||
      err.message.includes('not a valid image') ||
      err.message.includes('image dimensions exceed') ||
      err.message.includes('image is invalid or exceeds')
    ) {
      res.status(400).json({error: err.message});
      return;
    }
    const sqliteCode = (err as Error & {code?: unknown}).code;
    if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({error: 'A record with this unique value already exists.'});
      return;
    }
    if (sqliteCode === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      // Deleting a row that is still referenced (or referencing a missing row) is a client-visible
      // conflict, not a server fault. Still logged so genuine integrity bugs remain visible.
      console.error('[Constraint Error]', err);
      res.status(409).json({error: 'This record is linked to other data and cannot be changed or removed.'});
      return;
    }
    console.error('[Server Error]', err);
    res.status(500).json({error: 'An unexpected server error occurred.'});
    return;
  }

  res.status(500).json({error: 'An unexpected server error occurred.'});
}
