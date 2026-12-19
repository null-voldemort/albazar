import {EvidenceMalwareDetectedError, EvidenceScannerUnavailableError} from './evidenceScannerErrors.ts';

/**
 * clamd returns a NUL-terminated response (for example `stream: OK\\0`).
 * Normalize the wire framing before classifying the scan result.
 */
export function classifyClamdResponse(response: string): 'clean' {
  const normalized = response.replace(/\0/g, '').trim();
  if (/\bFOUND$/.test(normalized)) throw new EvidenceMalwareDetectedError();
  if (/\bOK$/.test(normalized)) return 'clean';
  throw new EvidenceScannerUnavailableError('Evidence malware scanner returned an invalid response.');
}
