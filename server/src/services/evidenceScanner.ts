import net from 'node:net';
import {config} from '../config.ts';

import {EvidenceMalwareDetectedError, EvidenceScannerUnavailableError} from './evidenceScannerErrors.ts';
import {classifyClamdResponse} from './clamavProtocol.ts';

export {EvidenceMalwareDetectedError, EvidenceScannerUnavailableError} from './evidenceScannerErrors.ts';

/** Scan a bounded in-memory upload using ClamAV's clamd INSTREAM protocol. */
export async function scanEvidenceBuffer(buffer: Buffer): Promise<void> {
  if (!config.evidenceUploadsEnabled || !config.evidenceClamavHost) {
    throw new EvidenceScannerUnavailableError('Evidence uploads are not enabled on this server.');
  }
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 1 || buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error('Evidence file size is outside the permitted range.');
  }

  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({host: config.evidenceClamavHost, port: config.evidenceClamavPort});
    let response = '';
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else {
        try {
          classifyClamdResponse(response);
          resolve();
        } catch (scanError) {
          reject(scanError instanceof EvidenceMalwareDetectedError || scanError instanceof EvidenceScannerUnavailableError
            ? scanError
            : new EvidenceScannerUnavailableError('Evidence malware scanner returned an invalid response.'));
        }
      }
    };

    socket.setTimeout(config.evidenceClamavTimeoutMs, () => finish(new EvidenceScannerUnavailableError('Evidence malware scan timed out.')));
    socket.once('error', () => finish(new EvidenceScannerUnavailableError()));
    socket.on('data', (chunk) => {
      response += chunk.toString('utf8');
      if (response.length > 4096) finish(new EvidenceScannerUnavailableError('Evidence scanner response was too large.'));
    });
    socket.once('end', () => finish());
    socket.once('connect', () => {
      try {
        socket.write(Buffer.from('zINSTREAM\0', 'ascii'));
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const chunk = buffer.subarray(offset, Math.min(buffer.length, offset + chunkSize));
          const length = Buffer.allocUnsafe(4);
          length.writeUInt32BE(chunk.length, 0);
          socket.write(length);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
        socket.end();
      } catch {
        finish(new EvidenceScannerUnavailableError());
      }
    });
  });
}
