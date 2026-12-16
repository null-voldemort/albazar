import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {config} from '../config.ts';

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function ensurePrivateDirectory(): string {
  fs.mkdirSync(config.evidenceDir, {recursive: true, mode: 0o700});
  const real = fs.realpathSync(config.evidenceDir);
  try { fs.chmodSync(real, 0o700); } catch { /* Some managed hosts do not support POSIX modes. */ }
  return real;
}

function resolveKey(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid private evidence object key.');
  const directory = ensurePrivateDirectory();
  const target = path.resolve(directory, key);
  if (!target.startsWith(directory + path.sep)) throw new Error('Invalid private evidence storage path.');
  return target;
}

export const privateEvidenceStorage = {
  createKey(): string { return crypto.randomUUID(); },
  async putObject(key: string, body: Buffer): Promise<void> {
    const target = resolveKey(key);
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
    try { fs.chmodSync(target, 0o600); } catch { /* Best effort. */ }
  },
  async readObject(key: string): Promise<Buffer> {
    const target = resolveKey(key);
    const stat = await fs.promises.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Private evidence object is not a regular file.');
    return fs.promises.readFile(target);
  },
  async deleteObject(key: string): Promise<void> {
    const target = resolveKey(key);
    try {
      const stat = await fs.promises.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Refusing to delete a non-regular evidence object.');
      await fs.promises.unlink(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  },
  async listObjects(): Promise<Array<{key: string; modifiedAtMs: number}>> {
    const directory = ensurePrivateDirectory();
    const entries = await fs.promises.readdir(directory, {withFileTypes: true});
    const objects: Array<{key: string; modifiedAtMs: number}> = [];
    for (const entry of entries) {
      if (!entry.isFile() || !KEY_PATTERN.test(entry.name)) continue;
      const target = path.resolve(directory, entry.name);
      if (!target.startsWith(directory + path.sep)) continue;
      try {
        const stat = await fs.promises.lstat(target);
        if (stat.isFile() && !stat.isSymbolicLink()) objects.push({key: entry.name, modifiedAtMs: stat.mtimeMs});
      } catch { /* An object may disappear during a concurrent retention sweep. */ }
    }
    return objects;
  },
};
