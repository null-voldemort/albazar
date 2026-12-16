import fs from 'fs';
import path from 'path';
import {config} from '../config.ts';

export interface StoredObject {
  key: string;
  url: string;
  sizeBytes: number;
}

/**
 * Storage contract used by image upload flows. A remote object-store adapter can
 * implement this interface without changing controllers or database records.
 */
export interface ObjectStorageAdapter {
  putObject(key: string, body: Buffer, contentType: string): Promise<StoredObject>;
}

function safeObjectKey(key: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(key) || key === '.' || key === '..') {
    throw new Error('Invalid storage object key.');
  }
  return key;
}

class LocalStorageAdapter implements ObjectStorageAdapter {
  async putObject(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const safeKey = safeObjectKey(key);
    if (contentType !== 'image/webp') throw new Error('Unsupported stored object content type.');
    fs.mkdirSync(config.uploadsDir, {recursive: true, mode: 0o700});
    const directory = fs.realpathSync(config.uploadsDir);
    const target = path.resolve(directory, safeKey);
    if (!target.startsWith(directory + path.sep)) throw new Error('Invalid storage destination.');

    // wx prevents accidental overwrite and symlink following at the final path.
    const handle = await fs.promises.open(target, 'wx', 0o600);
    try {
      await handle.writeFile(body);
      await handle.sync();
    } catch (error) {
      await handle.close();
      await fs.promises.unlink(target).catch(() => undefined);
      throw error;
    }
    await handle.close();
    try { fs.chmodSync(target, 0o600); } catch { /* Hosting platform may not support POSIX modes. */ }

    const base = config.assetPublicBaseUrl;
    return {
      key: safeKey,
      url: base ? `${base}/uploads/${encodeURIComponent(safeKey)}` : `/uploads/${encodeURIComponent(safeKey)}`,
      sizeBytes: body.byteLength,
    };
  }
}

// Keep the provider selection explicit. Unknown drivers fail at startup rather
// than silently writing customer assets to an unexpected local directory.
const driver = process.env.STORAGE_DRIVER?.trim().toLowerCase() || 'local';
if (driver !== 'local') {
  throw new Error(`STORAGE_DRIVER '${driver}' is not installed. Configure 'local' or add a reviewed ObjectStorageAdapter.`);
}

export const objectStorage: ObjectStorageAdapter = new LocalStorageAdapter();
