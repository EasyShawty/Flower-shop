import { describe, expect, it } from 'vitest';
import { formatBytes, validateUpload } from '../../src/controls/upload';
import { LIMITS } from '../../src/contracts/types';

describe('upload validation', () => {
  it('accepts small PNG, JPEG and WebP files', () => {
    expect(validateUpload({ name: 'a.png', type: 'image/png', size: 1234 })).toEqual({ ok: true, type: 'image/png' });
    expect(validateUpload({ name: 'a.jpg', type: 'image/jpeg', size: 1234 }).ok).toBe(true);
    expect(validateUpload({ name: 'a.webp', type: 'image/webp', size: 1234 }).ok).toBe(true);
  });
  it('falls back to the extension when the browser gives no type', () => {
    expect(validateUpload({ name: 'Photo.JPEG', type: '', size: 10 })).toEqual({ ok: true, type: 'image/jpeg' });
  });
  it('rejects other types with a clear message', () => {
    for (const [name, type] of [['notes.txt', 'text/plain'], ['a.gif', 'image/gif'], ['a.svg', 'image/svg+xml'], ['a.pdf', 'application/pdf'], ['noext', '']] as const) {
      const r = validateUpload({ name, type, size: 100 });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/PNG, JPEG or WebP/);
    }
  });
  it('size limit is LIMITS.maxUploadBytes: exactly the limit is fine, one byte more is rejected', () => {
    expect(validateUpload({ name: 'a.png', type: 'image/png', size: LIMITS.maxUploadBytes }).ok).toBe(true);
    const r = validateUpload({ name: 'big.png', type: 'image/png', size: LIMITS.maxUploadBytes + 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/limit is 10\.0 MB/);
    expect(validateUpload({ name: 'eleven.png', type: 'image/png', size: 11 * 1024 * 1024 }).ok).toBe(false);
  });
  it('rejects empty files and formats sizes', () => {
    expect(validateUpload({ name: 'e.png', type: 'image/png', size: 0 }).ok).toBe(false);
    expect([formatBytes(10), formatBytes(2048), formatBytes(5 * 1024 * 1024)]).toEqual(['10 B', '2.0 KB', '5.0 MB']);
  });
});
