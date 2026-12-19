import crypto from 'crypto';
import type {Request} from 'express';
import fs from 'fs';
import multer from 'multer';
import sharp from 'sharp';
import {config} from '../config.ts';
import {objectStorage} from '../services/storage.ts';

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max
    files: 6,
  },
  fileFilter: (_req: Request, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      cb(new Error('Only JPEG, PNG, and WebP images are allowed.'));
      return;
    }
    cb(null, true);
  },
});

export async function saveOptimizedImage(
  buffer: Buffer,
  options: {maxWidth?: number; maxHeight?: number} = {}
): Promise<string> {
  if (!fs.existsSync(config.uploadsDir)) {
    fs.mkdirSync(config.uploadsDir, {recursive: true});
  }

  const maxWidth = options.maxWidth ?? 1200;
  const maxHeight = options.maxHeight ?? 1200;

  // Verify genuine image header & resize/compress to WebP
  const image = sharp(buffer, {limitInputPixels: 40_000_000, failOn: 'warning'});
  let metadata: Awaited<ReturnType<typeof image.metadata>>;
  try {
    metadata = await image.metadata();
  } catch {
    throw new Error('Uploaded image is invalid or exceeds the allowed dimensions.');
  }
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) {
    throw new Error('Uploaded image dimensions exceed the allowed limit.');
  }
  if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) {
    throw new Error('Uploaded file is not a valid image.');
  }

  const filename = `${Date.now()}-${crypto.randomUUID()}.webp`;
  const optimized = await image
    .rotate()
    .resize(maxWidth, maxHeight, {fit: 'inside', withoutEnlargement: true})
    .webp({quality: 82})
    .toBuffer();
  const stored = await objectStorage.putObject(filename, optimized, 'image/webp');
  return stored.url;
}
