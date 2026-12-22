/** Checks for the "Photo to 3D" upload card (type and size only; nothing is processed or sent). */
import { LIMITS } from '../contracts/types';

export const UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
const EXT_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export type UploadCheck = { ok: true; type: string } | { ok: false; message: string };

export function validateUpload(file: { name: string; type: string; size: number }): UploadCheck {
  const ext = file.name.includes('.') ? (file.name.split('.').pop() ?? '').toLowerCase() : '';
  const type = (file.type || EXT_TYPES[ext] || '').toLowerCase();
  if (!(UPLOAD_TYPES as readonly string[]).includes(type)) {
    return { ok: false, message: `"${file.name}" is not a PNG, JPEG or WebP image.` };
  }
  if (file.size <= 0) return { ok: false, message: `"${file.name}" is empty.` };
  if (file.size > LIMITS.maxUploadBytes) {
    return {
      ok: false,
      message: `"${file.name}" is ${formatBytes(file.size)}; the limit is ${formatBytes(LIMITS.maxUploadBytes)}.`,
    };
  }
  return { ok: true, type };
}
