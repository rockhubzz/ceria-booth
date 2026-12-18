import { useEffect, useState } from 'react';
import { id as copy, t } from '../../i18n/id';
import { composeFrame } from '../../lib/compositor';
import { loadOverlay } from '../../lib/image';
import { getSampleShots } from '../../lib/samples';
import type { FrameDef, ShotsState } from '../../types';
import { Icon } from '../icons';
import { StepHeader } from '../StepHeader';

interface FrameStepProps {
  frames: FrameDef[];
  selectedFrame: FrameDef;
  shots: ShotsState;
  onSelectFrame: (frame: FrameDef) => void;
  onContinue: () => void;
}

/** Renders a gallery preview from sample photos + the real compositor. */
function useGalleryPreview(frame: FrameDef): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    (async () => {
      try {
        const overlay = await loadOverlay(frame.overlay);
        if (cancelled) return;
        const canvas = composeFrame({
          frame,
          shots: getSampleShots(frame.slots.length),
          filterId: 'original',
          mirror: false,
          overlay,
          maxLongSide: 620,
        });
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        if (!cancelled) setSrc(dataUrl);
      } catch (error) {
        console.error('Gagal membuat pratinjau galeri:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [frame]);

  return src;
}

interface FrameCardProps {
  frame: FrameDef;
  selected: boolean;
  onSelect: (frame: FrameDef) => void;
}

function FrameCard({ frame, selected, onSelect }: FrameCardProps) {
  const preview = useGalleryPreview(frame);
  const shotCount = frame.slots.length;

  return (
    <button
      type="button"
      onClick={() => onSelect(frame)}
      aria-pressed={selected}
      aria-label={t(copy.frameStep.selectAria, { name: frame.name, count: shotCount })}
      className={`group relative flex flex-col overflow-hidden rounded-[1.5rem] border-2 bg-paper text-left transition-all duration-150 ${
        selected
          ? '-translate-y-0.5 border-ink shadow-pop ring-4 ring-coral/80 ring-offset-2 ring-offset-cream'
          : 'border-ink/15 shadow-none hover:-translate-y-0.5 hover:border-ink/60 hover:shadow-pop-sm'
      }`}
    >
      <div className="bg-checker relative flex h-52 w-full items-center justify-center p-3 sm:h-72 sm:p-4">
        {preview ? (
          <img
            src={preview}
            alt={t(copy.frameStep.previewAlt, { name: frame.name, count: shotCount })}
            className="max-h-full max-w-full rounded-md object-contain drop-shadow-[3px_4px_0_rgba(32,36,51,0.22)]"
            draggable={false}
          />
        ) : (
          <div
            className="skeleton h-full rounded-xl"
            style={{ aspectRatio: `${frame.width} / ${frame.height}`, maxWidth: '100%' }}
            role="status"
            aria-label={copy.frameStep.previewPreparing}
          />
        )}

        <span className="chip absolute right-2 top-2 border-ink bg-white px-2.5 py-1 shadow-[1.5px_1.5px_0_#202433] sm:right-3 sm:top-3">
          <Icon name="image" className="h-3.5 w-3.5 text-coral-dark" />
          {t(copy.frameStep.shots, { count: shotCount })}
        </span>

        {selected && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border-2 border-ink bg-coral px-2.5 py-1 font-display text-[11px] font-semibold text-white shadow-[1.5px_1.5px_0_#202433] sm:left-3 sm:top-3 sm:text-xs">
            <Icon name="check" className="h-3.5 w-3.5" weight={3} />
            {copy.frameStep.selected}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h3 className="font-display text-base font-semibold leading-tight sm:text-xl">{frame.name}</h3>
        {frame.description && (
          <p className="mt-1 line-clamp-3 text-[11px] leading-snug text-ink-soft sm:mt-1.5 sm:line-clamp-none sm:text-sm">
            {frame.description}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-[10px] font-bold sm:text-xs">
          {frame.printLabel && (
            <span className="rounded-full border-2 border-ink/10 bg-sun-soft/70 px-2 py-0.5">
              {t(copy.frameStep.printInfo, { print: frame.printLabel })}
            </span>
          )}
          <span className="rounded-full border-2 border-ink/10 bg-white px-2 py-0.5 text-ink-soft">
            {t(copy.frameStep.dimensions, { width: frame.width, height: frame.height })}
          </span>
        </div>
      </div>
    </button>
  );
}

export function FrameStep({ frames, selectedFrame, shots, onSelectFrame, onContinue }: FrameStepProps) {
  const total = selectedFrame.slots.length;
  const done = shots.filter(Boolean).length;
  const shotNote =
    done === total && total > 0
      ? t(copy.frameStep.shotsKeptNote, { count: done })
      : done > 0
        ? t(copy.frameStep.shotsPartialNote, { done, count: total })
        : null;

  return (
    <section aria-labelledby="step-title">
      <StepHeader
        eyebrow={copy.frameStep.eyebrow}
        eyebrowIcon="image"
        title={copy.frameStep.title}
        subtitle={copy.frameStep.subtitle}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
        {frames.map((frame) => (
          <FrameCard
            key={frame.id}
            frame={frame}
            selected={frame.id === selectedFrame.id}
            onSelect={onSelectFrame}
          />
        ))}
      </div>

      <div className="mt-6 flex flex-col gap-3 rounded-[1.5rem] border-2 border-ink bg-white/90 p-4 shadow-pop-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl border-2 border-ink bg-sun shadow-[2px_2px_0_#202433]">
            <Icon name="image" className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-coral-dark">
              {copy.frameStep.selectedSummary}
            </p>
            <p className="font-display text-lg font-semibold leading-tight">
              {selectedFrame.name} · {t(copy.frameStep.shots, { count: total })}
            </p>
            {shotNote && (
              <p className="mt-1 flex items-start gap-1.5 text-xs font-semibold leading-snug text-teal-dark">
                <Icon name="check" className="mt-0.5 h-3.5 w-3.5 flex-none" weight={3} />
                {shotNote}
              </p>
            )}
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-lg w-full sm:w-auto sm:flex-none" onClick={onContinue}>
          {copy.frameStep.continue}
          <Icon name="chevronRight" className="h-5 w-5" weight={2.6} />
        </button>
      </div>
    </section>
  );
}
