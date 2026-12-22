/** Save PNG options and the file download helper. */
import type { ExportImageOptions } from '../contracts/types';
import { EXPORT_SIZES, type ExportSizeId } from './constants';

export function buildExportOptions(sizeId: ExportSizeId, transparent: boolean): ExportImageOptions {
  const size = EXPORT_SIZES.find((s) => s.id === sizeId);
  const options: ExportImageOptions = {};
  if (size && 'width' in size) {
    options.width = size.width;
    options.height = size.height;
  }
  if (transparent) options.transparent = true;
  return options;
}

/** Download a blob as a file (browser only). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
