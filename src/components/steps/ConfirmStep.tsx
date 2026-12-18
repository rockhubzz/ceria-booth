import { id as copy, t } from '../../i18n/id';
import type { FilterId, FrameDef, Shot } from '../../types';
import { FramePreview } from '../FramePreview';
import { Icon } from '../icons';
import { StepHeader } from '../StepHeader';

interface ConfirmStepProps {
  frame: FrameDef;
  shots: Shot[];
  filterId: FilterId;
  mirror: boolean;
  onToggleMirror: () => void;
  onEditFilter: () => void;
  onRetake: () => void;
  onConfirm: () => void;
}

export function ConfirmStep({
  frame,
  shots,
  filterId,
  mirror,
  onToggleMirror,
  onEditFilter,
  onRetake,
  onConfirm,
}: ConfirmStepProps) {
  const filterLabel = t(copy.filters[filterId]);
  const resolutionNote = frame.printLabel
    ? t(copy.confirmStep.resolutionNote, { print: frame.printLabel })
    : copy.confirmStep.resolutionNoteNoPrint;

  return (
    <section aria-labelledby="step-title">
      <StepHeader
        eyebrow={copy.confirmStep.eyebrow}
        eyebrowIcon="check"
        title={copy.confirmStep.title}
        subtitle={copy.confirmStep.subtitle}
        onBack={onEditFilter}
        backLabel={copy.confirmStep.editFilter}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)] lg:items-center lg:gap-7">
        <div className="bg-checker flex justify-center rounded-[1.75rem] border-2 border-ink p-4 shadow-pop sm:p-6">
          <FramePreview
            frame={frame}
            shots={shots}
            filterId={filterId}
            mirror={mirror}
            maxLongSide={1100}
            maxHeight="62dvh"
            alt={t(copy.confirmStep.previewAlt, {
              frame: frame.name,
              count: shots.length,
              filter: filterLabel,
            })}
          />
        </div>

        <div className="card p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 flex-none items-center justify-center rounded-2xl border-2 border-ink bg-teal text-white shadow-[2px_2px_0_#202433]">
              <Icon name="check" className="h-5 w-5" weight={3} />
            </span>
            <h2 className="font-display text-2xl font-semibold leading-tight">{copy.confirmStep.summaryTitle}</h2>
          </div>

          <dl className="mt-4 divide-y-2 divide-dashed divide-ink/10 text-sm">
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="font-semibold text-ink-soft">{copy.confirmStep.frameLabel}</dt>
              <dd className="text-right font-display text-base font-semibold leading-tight">{frame.name}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="font-semibold text-ink-soft">{copy.confirmStep.filterLabel}</dt>
              <dd>
                <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink/10 bg-sun-soft/70 px-2.5 py-1 font-display text-sm font-semibold">
                  <Icon name="sparkles" className="h-3.5 w-3.5" />
                  {filterLabel}
                </span>
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="font-semibold text-ink-soft">{copy.confirmStep.shotsLabel}</dt>
              <dd className="font-semibold">{t(copy.confirmStep.shotsValue, { count: shots.length })}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="font-semibold text-ink-soft">{copy.confirmStep.resolutionLabel}</dt>
              <dd className="text-right">
                <span className="block font-semibold">
                  {t(copy.confirmStep.resolutionValue, { width: frame.width, height: frame.height })}
                </span>
                <span className="mt-0.5 block text-xs text-ink-soft">{resolutionNote}</span>
              </dd>
            </div>
          </dl>

          <button
            type="button"
            role="switch"
            aria-checked={mirror}
            aria-label={`${copy.confirmStep.mirrorLabel}: ${mirror ? copy.confirmStep.mirrorOn : copy.confirmStep.mirrorOff}`}
            onClick={onToggleMirror}
            className="mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 border-ink/15 bg-cream/70 px-4 py-3 text-left transition hover:border-ink/40"
          >
            <span className="flex items-center gap-3">
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl border-2 border-ink/15 bg-white">
                <Icon name="mirror" className="h-5 w-5" />
              </span>
              <span>
                <span className="block font-display text-base font-semibold leading-tight">
                  {copy.confirmStep.mirrorLabel}
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-ink-soft">
                  {mirror ? copy.confirmStep.mirrorOn : copy.confirmStep.mirrorOff}
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`relative h-7 w-12 flex-none rounded-full border-2 border-ink transition-colors ${
                mirror ? 'bg-teal' : 'bg-white'
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full border-2 border-ink bg-white transition-all ${
                  mirror ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </span>
          </button>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">{copy.confirmStep.mirrorHint}</p>

          <div className="mt-5 flex flex-col gap-2.5">
            <button type="button" className="btn btn-primary btn-lg w-full" onClick={onConfirm}>
              <Icon name="download" className="h-5 w-5" />
              {copy.confirmStep.confirm}
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" className="btn btn-secondary w-full" onClick={onEditFilter}>
                <Icon name="sparkles" className="h-4 w-4" />
                {copy.confirmStep.editFilter}
              </button>
              <button type="button" className="btn btn-secondary w-full" onClick={onRetake}>
                <Icon name="retake" className="h-4 w-4" />
                {copy.confirmStep.retake}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
