import { useEffect, useRef } from 'react';
import { id as copy, t } from '../../i18n/id';
import { FILTER_ORDER, applyFilter } from '../../lib/filters';
import { drawImageCover, loadImage } from '../../lib/image';
import type { FilterId, FrameDef, Shot } from '../../types';
import { FramePreview } from '../FramePreview';
import { Icon } from '../icons';
import { StepHeader } from '../StepHeader';

const THUMB_WIDTH = 168;
const THUMB_HEIGHT = 210;

interface FilterThumbProps {
  shot: Shot;
  filterId: FilterId;
  mirror: boolean;
}

/** Small live thumbnail for a filter option. Uses the same applyFilter() as the preview and export. */
function FilterThumb({ shot, filterId, mirror }: FilterThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const image = await loadImage(shot.previewUrl);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d', { willReadFrequently: filterId !== 'original' });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#F4EBDD';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawImageCover(ctx, image, 0, 0, canvas.width, canvas.height, mirror);
        if (filterId !== 'original') {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          applyFilter(imageData, filterId);
          ctx.putImageData(imageData, 0, 0);
        }
      } catch (error) {
        console.error('Gagal membuat thumbnail filter:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shot.previewUrl, filterId, mirror]);

  return (
    <canvas
      ref={canvasRef}
      width={THUMB_WIDTH}
      height={THUMB_HEIGHT}
      className="h-full w-full object-cover"
      role="img"
      aria-hidden="true"
    />
  );
}

interface FilterStepProps {
  frame: FrameDef;
  shots: Shot[];
  filterId: FilterId;
  mirror: boolean;
  onSelectFilter: (filterId: FilterId) => void;
  onBack: () => void;
  onNext: () => void;
}

export function FilterStep({ frame, shots, filterId, mirror, onSelectFilter, onBack, onNext }: FilterStepProps) {
  const firstShot = shots[0];
  const activeLabel = t(copy.filters[filterId]);

  return (
    <section aria-labelledby="step-title">
      <StepHeader
        eyebrow={copy.filterStep.eyebrow}
        eyebrowIcon="sparkles"
        title={copy.filterStep.title}
        subtitle={copy.filterStep.subtitle}
        onBack={onBack}
        backLabel={copy.filterStep.back}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)] lg:items-start lg:gap-6">
        {/* Live framed preview */}
        <div className="card order-1 flex flex-col items-center gap-4 bg-paper p-4 sm:p-6">
          <div className="flex w-full flex-wrap items-center justify-center gap-2 text-center">
            <span className="chip border-ink/10 bg-cream">
              <Icon name="image" className="h-3.5 w-3.5 text-coral-dark" />
              {frame.name} · {t(copy.frameStep.shots, { count: frame.slots.length })}
            </span>
            <span className="chip border-ink/10 bg-sun-soft/80">
              <Icon name="sparkles" className="h-3.5 w-3.5" />
              {activeLabel}
            </span>
          </div>

          <FramePreview
            frame={frame}
            shots={shots}
            filterId={filterId}
            mirror={mirror}
            maxLongSide={860}
            maxHeight="56dvh"
            alt={t(copy.filterStep.previewAlt, { frame: frame.name, count: shots.length, filter: activeLabel })}
          />

          <p className="flex items-start gap-2 rounded-2xl bg-cream/80 px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-ink-soft">
            <Icon name="info" className="mt-0.5 h-4 w-4 flex-none text-teal-dark" />
            {copy.filterStep.filterOnlyNote}
          </p>
        </div>

        {/* Filter picker + actions */}
        <div className="card order-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{copy.filterStep.chooseLabel}</h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-dark">
              <span className="h-2 w-2 rounded-full bg-teal" aria-hidden="true" />
              {t(copy.filterStep.activeNote, { filter: activeLabel })}
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-4 gap-2 sm:gap-3" role="group" aria-label={copy.filterStep.chooseLabel}>
            {FILTER_ORDER.map((option) => {
              const selected = option === filterId;
              const label = t(copy.filters[option]);
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => onSelectFilter(option)}
                  aria-pressed={selected}
                  aria-label={t(copy.filterStep.thumbAria, { filter: label })}
                  className={`group flex flex-col items-center gap-1.5 rounded-2xl border-2 p-1.5 pb-2 text-center transition-all duration-150 ${
                    selected
                      ? '-translate-y-0.5 border-ink bg-sun/60 shadow-pop-sm'
                      : 'border-ink/10 bg-white hover:-translate-y-0.5 hover:border-ink/45 hover:shadow-pop-sm'
                  }`}
                >
                  <span
                    className={`relative aspect-[4/5] w-full overflow-hidden rounded-xl border-2 ${
                      selected ? 'border-ink' : 'border-ink/10'
                    }`}
                  >
                    {firstShot && <FilterThumb shot={firstShot} filterId={option} mirror={mirror} />}
                    {selected && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-ink bg-coral text-white shadow-[1px_1px_0_#202433]">
                        <Icon name="check" className="h-3 w-3" weight={3.2} />
                      </span>
                    )}
                  </span>
                  <span
                    className={`font-display text-[11px] font-semibold leading-tight sm:text-sm ${
                      selected ? 'text-ink' : 'text-ink-soft'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-col gap-2.5 border-t-2 border-dashed border-ink/10 pt-5">
            <button type="button" className="btn btn-primary btn-lg w-full" onClick={onNext}>
              {copy.filterStep.next}
              <Icon name="chevronRight" className="h-5 w-5" weight={2.6} />
            </button>
            <button type="button" className="btn btn-secondary w-full" onClick={onBack}>
              <Icon name="chevronLeft" className="h-4 w-4" weight={2.6} />
              {copy.filterStep.back}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
