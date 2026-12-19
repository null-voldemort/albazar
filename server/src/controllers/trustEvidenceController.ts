import crypto from 'node:crypto';
import path from 'node:path';
import type {Request, Response} from 'express';
import db from '../db/database.ts';
import {config} from '../config.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {privateEvidenceStorage} from '../services/privateEvidenceStorage.ts';
import {EvidenceMalwareDetectedError, EvidenceScannerUnavailableError, scanEvidenceBuffer} from '../services/evidenceScanner.ts';
import {logAdminAction} from './adminAuthController.ts';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES_PER_CASE = 8;
type CaseType = 'support_ticket' | 'order_dispute';
type ActorType = 'customer' | 'seller' | 'admin';

interface EvidenceRow {
  id: number;
  case_type: CaseType;
  case_id: number;
  uploader_type: ActorType;
  uploader_id: number;
  object_key: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  status: 'available' | 'expired';
  created_at: string;
  expires_at: string;
}

function actor(req: Request): {type: ActorType; id: number} {
  if (req.customerUser) return {type: 'customer', id: req.customerUser.id};
  if (req.sellerUser) return {type: 'seller', id: req.sellerUser.id};
  if (req.adminUser) return {type: 'admin', id: req.adminUser.id};
  throw new HttpError('Authentication is required.', 401);
}

function parseCaseId(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError('Invalid case ID.', 400);
  return id;
}

function assertCaseAccess(caseType: CaseType, caseId: number, who: {type: ActorType; id: number}, forUpload = false): void {
  if (caseType === 'support_ticket') {
    const ticket = db.prepare('SELECT id, user_id, status FROM support_tickets WHERE id = ?').get(caseId) as {id: number; user_id: number; status: string} | undefined;
    if (!ticket) throw new HttpError('Support ticket not found.', 404);
    if (who.type === 'customer' && ticket.user_id !== who.id) throw new HttpError('Support ticket not found.', 404);
    if (who.type === 'seller') throw new HttpError('Support ticket not found.', 404);
    if (forUpload && ticket.status === 'closed') throw new HttpError('Evidence cannot be added to a closed support ticket.', 409);
    return;
  }

  const dispute = db.prepare('SELECT id, customer_user_id, seller_id, status FROM order_disputes WHERE id = ?').get(caseId) as {id: number; customer_user_id: number; seller_id: number | null; status: string} | undefined;
  if (!dispute) throw new HttpError('Order dispute not found.', 404);
  if (who.type === 'customer' && dispute.customer_user_id !== who.id) throw new HttpError('Order dispute not found.', 404);
  if (who.type === 'seller' && dispute.seller_id !== who.id) throw new HttpError('Order dispute not found for this shop.', 404);
  if (forUpload && who.type === 'customer' && ['resolved_customer','resolved_seller','rejected','withdrawn'].includes(dispute.status)) {
    throw new HttpError('Evidence cannot be added to a closed dispute.', 409);
  }
  if (forUpload && who.type === 'seller' && !['open','under_review','awaiting_seller'].includes(dispute.status)) {
    throw new HttpError('This dispute is not accepting seller evidence.', 409);
  }
}

export function listEvidenceForCase(caseType: CaseType, caseId: number) {
  return db.prepare(
    `SELECT id, case_type, case_id, uploader_type, original_filename, content_type,
            size_bytes, created_at, expires_at
     FROM trust_evidence_files
     WHERE case_type = ? AND case_id = ? AND status = 'available' AND expires_at > datetime('now')
     ORDER BY created_at ASC, id ASC`
  ).all(caseType, caseId) as Array<Omit<EvidenceRow, 'uploader_id' | 'object_key' | 'status'>>;
}

function detectContentType(buffer: Buffer): string | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return 'image/png';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function safeOriginalFilename(value: string, contentType: string): string {
  const basename = path.basename(String(value || '').replace(/\\/g, '/'));
  const cleaned = basename
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^\p{L}\p{N} ._()\-]/gu, '_')
    .trim()
    .replace(/^\.+/, '');
  const extension = ({
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
  } as Record<string, string>)[contentType] || '.bin';
  const stem = cleaned.replace(/\.[^.]*$/, '').slice(0, 170).trim() || 'evidence-file';
  return `${stem}${extension}`;
}

function throwScannerError(error: unknown): never {
  if (error instanceof EvidenceMalwareDetectedError) throw new HttpError(error.message, 422);
  if (error instanceof EvidenceScannerUnavailableError) throw new HttpError(error.message, 503);
  if (error instanceof Error && error.message.includes('Evidence file size')) throw new HttpError(error.message, 400);
  throw error;
}

export function getEvidencePolicy(_req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    enabled: config.evidenceUploadsEnabled,
    maxFileBytes: MAX_FILE_BYTES,
    maxFilesPerCase: MAX_FILES_PER_CASE,
    allowedTypes: ['application/pdf','image/jpeg','image/png','image/webp'],
    retentionDays: config.evidenceRetentionDays,
    malwareScanning: 'clamav-required',
  });
}

async function uploadEvidence(req: Request, res: Response, caseType: CaseType): Promise<void> {
  if (!config.evidenceUploadsEnabled) throw new HttpError('Evidence uploads are not enabled on this server.', 503);
  const file = req.file;
  if (!file?.buffer?.length) throw new HttpError('Choose an evidence file to upload.', 400);
  if (file.size > MAX_FILE_BYTES) throw new HttpError('Evidence file exceeds the 10MB size limit.', 413);
  const caseId = parseCaseId(req);
  const who = actor(req);
  assertCaseAccess(caseType, caseId, who, true);
  const contentType = detectContentType(file.buffer);
  if (!contentType) throw new HttpError('File signature is not a supported PDF, JPEG, PNG or WebP document.', 415);

  try { await scanEvidenceBuffer(file.buffer); } catch (error) { throwScannerError(error); }

  const objectKey = privateEvidenceStorage.createKey();
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const originalFilename = safeOriginalFilename(file.originalname, contentType);
  await privateEvidenceStorage.putObject(objectKey, file.buffer);
  try {
    const result = db.transaction(() => {
      const inserted = db.prepare(
        `INSERT INTO trust_evidence_files (
          case_type, case_id, uploader_type, uploader_id, object_key, original_filename,
          content_type, size_bytes, sha256, scan_engine, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'clamav', datetime('now', ?))`
      ).run(caseType, caseId, who.type, who.id, objectKey, originalFilename,
        contentType, file.buffer.byteLength, sha256, `+${config.evidenceRetentionDays} days`);
      if (who.type === 'admin') {
        const caseLabel = caseType === 'support_ticket' ? 'support_ticket' : 'order_dispute';
        logAdminAction(req.adminUser, 'TRUST_EVIDENCE_UPLOADED', caseLabel, caseId, `Evidence file #${Number(inserted.lastInsertRowid)} uploaded after ClamAV scan.`);
      }
      return inserted;
    }).immediate();
    const row = db.prepare(
      `SELECT id, case_type, case_id, uploader_type, original_filename, content_type,
              size_bytes, created_at, expires_at
       FROM trust_evidence_files WHERE id = ?`
    ).get(Number(result.lastInsertRowid));
    res.status(201).json({file: row});
  } catch (error) {
    await privateEvidenceStorage.deleteObject(objectKey).catch(() => undefined);
    const message = String(error instanceof Error ? error.message : error);
    if (message.includes('eight evidence files')) throw new HttpError('A case can contain at most eight evidence files.', 409);
    if (message.includes('not authorized')) throw new HttpError('You are not authorized to attach evidence to this case.', 404);
    throw error;
  }
}

async function listCaseFiles(req: Request, res: Response, caseType: CaseType): Promise<void> {
  const caseId = parseCaseId(req);
  assertCaseAccess(caseType, caseId, actor(req));
  res.setHeader('Cache-Control', 'no-store');
  res.json({items: listEvidenceForCase(caseType, caseId)});
}

async function downloadEvidence(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError('Invalid evidence file ID.', 400);
  const who = actor(req);
  const row = db.prepare(
    `SELECT id, case_type, case_id, uploader_type, uploader_id, object_key,
            original_filename, content_type, size_bytes, sha256, status, created_at, expires_at
     FROM trust_evidence_files WHERE id = ?`
  ).get(id) as EvidenceRow | undefined;
  if (!row || row.status !== 'available' || new Date(`${row.expires_at.replace(' ', 'T')}Z`).getTime() <= Date.now()) {
    throw new HttpError('Evidence file not found or expired.', 404);
  }
  assertCaseAccess(row.case_type, row.case_id, who);
  let buffer: Buffer;
  try { buffer = await privateEvidenceStorage.readObject(row.object_key); }
  catch { throw new HttpError('Evidence file is temporarily unavailable.', 503); }
  const actualHash = crypto.createHash('sha256').update(buffer).digest('hex');
  if (buffer.byteLength !== row.size_bytes || actualHash !== row.sha256) {
    if (who.type === 'admin') {
      const caseLabel = row.case_type === 'support_ticket' ? 'support_ticket' : 'order_dispute';
      logAdminAction(req.adminUser, 'TRUST_EVIDENCE_INTEGRITY_FAILURE', caseLabel, row.case_id, `Evidence file #${row.id} failed stored size/SHA-256 verification and was not served.`);
    }
    throw new HttpError('Evidence file integrity verification failed. Contact support.', 503);
  }
  if (who.type === 'admin') {
    const caseLabel = row.case_type === 'support_ticket' ? 'support_ticket' : 'order_dispute';
    logAdminAction(req.adminUser, 'TRUST_EVIDENCE_DOWNLOADED', caseLabel, row.case_id, `Evidence file #${row.id} downloaded after access verification.`);
  }

  const filename = safeOriginalFilename(row.original_filename, row.content_type);
  const asciiFilename = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  res.status(200);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(buffer.byteLength));
  res.setHeader('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.end(buffer);
}

export const listCustomerTicketEvidence = (req: Request, res: Response) => listCaseFiles(req, res, 'support_ticket');
export const uploadCustomerTicketEvidence = (req: Request, res: Response) => uploadEvidence(req, res, 'support_ticket');
export const listCustomerDisputeEvidence = (req: Request, res: Response) => listCaseFiles(req, res, 'order_dispute');
export const uploadCustomerDisputeEvidence = (req: Request, res: Response) => uploadEvidence(req, res, 'order_dispute');
export const listSellerDisputeEvidence = (req: Request, res: Response) => listCaseFiles(req, res, 'order_dispute');
export const uploadSellerDisputeEvidence = (req: Request, res: Response) => uploadEvidence(req, res, 'order_dispute');
export const listAdminTicketEvidence = (req: Request, res: Response) => listCaseFiles(req, res, 'support_ticket');
export const uploadAdminTicketEvidence = (req: Request, res: Response) => uploadEvidence(req, res, 'support_ticket');
export const listAdminDisputeEvidence = (req: Request, res: Response) => listCaseFiles(req, res, 'order_dispute');
export const uploadAdminDisputeEvidence = (req: Request, res: Response) => uploadEvidence(req, res, 'order_dispute');
export {downloadEvidence};
