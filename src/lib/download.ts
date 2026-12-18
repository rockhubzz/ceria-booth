import type { ExportAsset } from '../types';

/** Triggers a browser download for a Blob without sending it anywhere. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the browser time to start the download before releasing the URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

/**
 * Packs the export assets into a ZIP with the folders raw/, filtered/ and
 * framed/. JSZip is loaded on demand so the first paint stays light.
 * Images are already compressed, so STORE keeps zipping fast on phones.
 */
export async function buildZip(assets: ExportAsset[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const raw = zip.folder('raw');
  const filtered = zip.folder('filtered');
  const framed = zip.folder('framed');
  if (!raw || !filtered || !framed) throw new Error('Folder ZIP tidak bisa dibuat.');

  for (const asset of assets) {
    const target = asset.folder === 'raw' ? raw : asset.folder === 'filtered' ? filtered : framed;
    target.file(asset.fileName, asset.blob);
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });
}

export function zipFileName(frameId: string): string {
  const safe = frameId.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'bingkai';
  return `ceria-booth-${safe}.zip`;
}
