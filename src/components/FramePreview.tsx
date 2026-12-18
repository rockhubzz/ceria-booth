import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { id as copy, t } from '../i18n/id';
import { composeFrame } from '../lib/compositor';
import { loadImage, loadOverlay } from '../lib/image';
import type { FilterId, FrameDef, Shot } from '../types';

interface FramePreviewProps {
  frame: FrameDef;
  /** Shots in slot order. Empty slots are drawn as neutral placeholders. */
  shots: (Shot | null)[];
  filterId: FilterId;
  mirror: boolean;
  /** Longest internal canvas side in CSS pixels. Final export is always full size. */
  maxLongSide?: number;
  /** CSS max-height for the displayed print, for example "62dvh". */
  maxHeight?: string;
  alt: string;
  className?: string;
}

/**
 * Live framed preview. It calls the exact same composeFrame() and pixel filter
 * code as the download step, only at preview resolution.
 */
export function FramePreview({
  frame,
  shots,
  filterId,
  mirror,
  maxLongSide = 840,
  maxHeight = '62dvh',
  alt,
  className,
}: FramePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [updating, setUpdating] = useState(true);
  const [failed, setFailed] = useState(false);
  const shotKey = shots.map((shot) => shot?.previewUrl ?? 'empty').join('|');

  useEffect(() => {
    let cancelled = false;
    setUpdating(true);
    setFailed(false);

    (async () => {
      try {
        const [overlay, ...images] = await Promise.all([
          loadOverlay(frame.overlay),
          ...shots.map((shot) => (shot ? loadImage(shot.previewUrl) : Promise.resolve(null))),
        ]);
        if (cancelled) return;
        const composed = composeFrame({
          frame,
          shots: images,
          filterId,
          mirror,
          overlay,
          maxLongSide,
        });
        const target = canvasRef.current;
        if (!target) return;
        target.width = composed.width;
        target.height = composed.height;
        const ctx = target.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
        ctx.clearRect(0, 0, target.width, target.height);
        ctx.drawImage(composed, 0, 0);
        if (cancelled) return;
        setReady(true);
        setUpdating(false);
      } catch (error) {
        if (cancelled) return;
        console.error('Gagal membuat pratinjau:', error);
        setFailed(true);
        setUpdating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // shotKey captures the identity of the shot URLs without depending on the array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, shotKey, filterId, mirror, maxLongSide]);

  const placeholderStyle: CSSProperties = {
    aspectRatio: `${frame.width} / ${frame.height}`,
    height: `min(${maxHeight}, 620px)`,
    maxWidth: '100%',
  };

  const canvasStyle: CSSProperties = { maxHeight, maxWidth: '100%' };

  return (
    <div className={`relative inline-flex max-w-full flex-col items-center ${className ?? ''}`} aria-busy={updating}>
      {failed ? (
        <div
          className="flex max-w-xs flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-ink/20 bg-white/70 px-6 py-10 text-center text-sm font-semibold text-ink-soft"
        >
          <span className="spinner text-coral" aria-hidden="true" />
          {t(copy.common.previewError)}
        </div>
      ) : (
        <div className="relative inline-flex max-w-full items-center justify-center rounded-[1.35rem] border-2 border-ink bg-white p-2 shadow-pop sm:p-2.5">
          {!ready && (
            <div
              className="skeleton rounded-xl"
              style={placeholderStyle}
              role="status"
              aria-label={t(copy.common.loading)}
            />
          )}
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={alt}
            className={`block h-auto w-auto rounded-lg ${ready ? 'opacity-100' : 'hidden'}`}
            style={canvasStyle}
          />
        </div>
      )}

      {ready && updating && !failed && (
        <span className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full border-2 border-ink/10 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-ink shadow-sm">
          <span className="spinner text-coral" aria-hidden="true" />
          {t(copy.common.processing)}
        </span>
      )}
    </div>
  );
}
