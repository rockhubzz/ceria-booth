import { useEffect, useState } from 'react';
import { id as copy, t } from '../../i18n/id';
import { buildZip, downloadBlob, zipFileName } from '../../lib/download';
import { buildExportAssets, revokeAssets, type ExportProgress } from '../../lib/export';
import { formatBytes } from '../../lib/image';
import type { ExportAsset, FilterId, FrameDef, Shot } from '../../types';
import { Icon } from '../icons';
import { Modal } from '../Modal';
import { StepHeader } from '../StepHeader';

interface DownloadStepProps {
  frame: FrameDef;
  shots: Shot[];
  filterId: FilterId;
  mirror: boolean;
  onBack: () => void;
  onStartOver: () => void;
}

interface AssetCardProps {
  asset: ExportAsset;
}

function AssetCard({ asset }: AssetCardProps) {
  return (
    <article
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border-2 border-ink/15 bg-white transition hover:border-ink/40 hover:shadow-pop-sm"
      title={t(copy.downloadStep.filePathLabel, { path: asset.zipPath })}
    >
      <div className="bg-checker flex h-28 items-center justify-center p-2.5 sm:h-36">
        <img
          src={asset.thumbUrl}
          alt={asset.zipPath}
          className="max-h-full max-w-full rounded-md object-contain shadow-[2px_2px_0_rgba(32,36,51,0.18)]"
          draggable={false}
        />
      </div>
      <div className="flex flex-1 flex-col p-2.5 sm:p-3">
        <p className="truncate font-mono text-[11px] font-bold leading-tight text-ink sm:text-xs">{asset.zipPath}</p>
        <p className="mt-1 text-[11px] font-semibold text-ink-soft">
          {t(copy.downloadStep.dimensions, { width: asset.width, height: asset.height })} ·{' '}
          {formatBytes(asset.blob.size)}
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-sm mt-2.5 w-full"
          onClick={() => downloadBlob(asset.blob, asset.downloadName)}
          aria-label={t(copy.downloadStep.downloadOneAria, { name: asset.zipPath })}
        >
          <Icon name="download" className="h-4 w-4" />
          {copy.downloadStep.downloadOne}
        </button>
      </div>
    </article>
  );
}

export function DownloadStep({ frame, shots, filterId, mirror, onBack, onStartOver }: DownloadStepProps) {
  const [assets, setAssets] = useState<ExportAsset[]>([]);
  const [phase, setPhase] = useState<'building' | 'ready' | 'error'>('building');
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [zipBuilding, setZipBuilding] = useState(false);
  const [zipError, setZipError] = useState(false);
  const [startOverOpen, setStartOverOpen] = useState(false);

  const totalFiles = shots.length * 2 + 1;

  // Build the full-resolution files in the browser whenever this step opens
  // or when the export inputs change. All object URLs are revoked on cleanup.
  useEffect(() => {
    const controller = new AbortController();
    let localAssets: ExportAsset[] = [];

    setPhase('building');
    setProgress(null);
    setZipError(false);
    setZipBuilding(false);
    setAssets([]);

    (async () => {
      try {
        const built = await buildExportAssets({
          frame,
          shots,
          filterId,
          mirror,
          signal: controller.signal,
          onProgress: (next) => {
            if (!controller.signal.aborted) setProgress(next);
          },
        });
        localAssets = built;
        if (controller.signal.aborted) {
          revokeAssets(built);
          return;
        }
        setAssets(built);
        setPhase('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        console.error('Gagal menyiapkan file unduhan:', error);
        setPhase('error');
      }
    })();

    return () => {
      controller.abort();
      if (localAssets.length > 0) revokeAssets(localAssets);
    };
  }, [frame, shots, filterId, mirror, attempt]);

  const framedAsset = assets.find((asset) => asset.kind === 'framed') ?? null;
  const rawAssets = assets.filter((asset) => asset.kind === 'raw');
  const filteredAssets = assets.filter((asset) => asset.kind === 'filtered');

  async function handleZipDownload(): Promise<void> {
    if (zipBuilding || assets.length === 0) return;
    setZipBuilding(true);
    setZipError(false);
    try {
      const zipBlob = await buildZip(assets);
      downloadBlob(zipBlob, zipFileName(frame.id));
    } catch (error) {
      console.error('Gagal membuat ZIP:', error);
      setZipError(true);
    } finally {
      setZipBuilding(false);
    }
  }

  const framedPrintInfo = frame.printLabel
    ? t(copy.downloadStep.printInfo, { print: frame.printLabel })
    : copy.downloadStep.printInfoNoPrint;

  const progressPercent = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  const progressKindLabel = progress ? t(copy.downloadStep.kinds[progress.kind]) : '';
  const progressTask = progress
    ? t(copy.downloadStep.currentTask, {
        kind: progressKindLabel,
        current: progress.kind === 'framed' ? 1 : progress.index + 1,
        total: progress.kind === 'framed' ? 1 : shots.length,
      })
    : '';

  return (
    <section aria-labelledby="step-title">
      <StepHeader
        eyebrow={copy.downloadStep.eyebrow}
        eyebrowIcon="download"
        title={copy.downloadStep.title}
        subtitle={copy.downloadStep.subtitle}
        onBack={zipBuilding ? undefined : onBack}
        backLabel={copy.downloadStep.backToPreview}
      />

      {phase === 'building' && (
        <div className="card mx-auto w-full max-w-xl p-6 text-center sm:p-8" role="status" aria-live="polite">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-ink bg-sun-soft shadow-pop-sm">
            <span className="spinner h-7 w-7 text-coral-dark" aria-hidden="true" />
          </span>
          <h2 className="mt-4 font-display text-2xl font-semibold">{copy.downloadStep.preparing}</h2>
          <p className="mt-1.5 text-sm font-semibold text-ink-soft">
            {t(copy.downloadStep.preparingOf, { done: progress?.done ?? 0, total: totalFiles })}
          </p>

          <div
            className="mt-5 h-4 w-full overflow-hidden rounded-full border-2 border-ink/10 bg-cream"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={totalFiles}
            aria-valuenow={progress?.done ?? 0}
            aria-label={copy.downloadStep.preparing}
          >
            <div
              className="h-full rounded-full bg-coral transition-[width] duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="mt-2.5 min-h-5 text-xs font-semibold text-ink-soft" aria-live="polite">
            {progressTask}
          </p>
          <p className="mt-4 rounded-2xl bg-cream/80 px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft">
            {copy.downloadStep.privacyNote}
          </p>
        </div>
      )}

      {phase === 'error' && (
        <div className="card mx-auto w-full max-w-xl p-6 text-center sm:p-8" role="alert">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-ink bg-blush text-coral-dark shadow-pop-sm">
            <Icon name="alert" className="h-8 w-8" />
          </span>
          <h2 className="mt-4 font-display text-2xl font-semibold">{copy.downloadStep.prepareError}</h2>
          <div className="mt-5 flex flex-col justify-center gap-2.5 sm:flex-row">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => setAttempt((value) => value + 1)}>
              <Icon name="retake" className="h-5 w-5" />
              {copy.common.retry}
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onBack}>
              <Icon name="chevronLeft" className="h-5 w-5" />
              {copy.downloadStep.backToPreview}
            </button>
          </div>
        </div>
      )}

      {phase === 'ready' && (
        <div>
          {/* Summary + bulk actions */}
          <div className="mb-6 flex flex-col gap-4 rounded-[1.75rem] border-2 border-ink bg-white/90 p-4 shadow-pop-sm sm:p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl border-2 border-ink bg-teal text-white shadow-[2px_2px_0_#202433]">
                <Icon name="shield" className="h-6 w-6" />
              </span>
              <div>
                <p className="font-display text-lg font-semibold leading-tight sm:text-xl">{copy.downloadStep.allReady}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft sm:text-sm">{copy.downloadStep.zipHint}</p>
                <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-ink-soft">
                  <Icon name="lock" className="mt-0.5 h-3.5 w-3.5 flex-none text-teal-dark" />
                  {copy.downloadStep.privacyNote}
                </p>
              </div>
            </div>

            <div className="flex flex-none flex-col gap-2.5 sm:flex-row lg:flex-col xl:flex-row">
              <button
                type="button"
                className="btn btn-primary btn-lg w-full sm:w-auto"
                onClick={() => void handleZipDownload()}
                disabled={zipBuilding}
              >
                {zipBuilding ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    {copy.downloadStep.zipBuilding}
                  </>
                ) : (
                  <>
                    <Icon name="archive" className="h-5 w-5" />
                    {copy.downloadStep.zipButton}
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg w-full text-coral-dark sm:w-auto"
                onClick={() => setStartOverOpen(true)}
                disabled={zipBuilding}
              >
                <Icon name="trash" className="h-5 w-5" />
                {copy.downloadStep.startOver}
              </button>
            </div>
          </div>

          {zipError && (
            <p
              role="alert"
              className="mb-5 rounded-2xl border-2 border-coral/50 bg-blush/60 px-4 py-3 text-sm font-semibold text-ink"
            >
              {copy.downloadStep.zipError}
            </p>
          )}

          {/* Framed print */}
          {framedAsset && (
            <section aria-labelledby="download-framed-title" className="mb-8">
              <div className="card overflow-hidden bg-gradient-to-br from-sun-soft/70 via-paper to-blush/50">
                <div className="grid gap-5 p-4 sm:p-6 md:grid-cols-[minmax(0,270px)_minmax(0,1fr)] md:items-center">
                  <div className="bg-checker flex justify-center rounded-2xl border-2 border-ink/10 p-3 sm:p-4">
                    <img
                      src={framedAsset.thumbUrl}
                      alt={t(copy.downloadStep.framedPreviewAlt, { frame: frame.name })}
                      className="max-h-[50dvh] w-auto max-w-full rounded-lg border-2 border-ink object-contain shadow-pop-sm"
                      draggable={false}
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border-2 border-ink/10 bg-white/85 px-3 py-1 font-mono text-[11px] font-bold text-ink-soft">
                      <Icon name="image" className="h-3.5 w-3.5 flex-none text-coral-dark" />
                      <span className="truncate">{framedAsset.zipPath}</span>
                    </span>
                    <h2 id="download-framed-title" className="mt-2.5 font-display text-2xl font-semibold sm:text-3xl">
                      {copy.downloadStep.sectionFramedTitle}
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{copy.downloadStep.sectionFramedDesc}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="chip border-ink/10 bg-white/85">
                        {t(copy.downloadStep.dimensions, { width: framedAsset.width, height: framedAsset.height })}
                      </span>
                      <span className="chip border-ink/10 bg-white/85">{formatBytes(framedAsset.blob.size)}</span>
                      <span className="chip border-ink/10 bg-white/85">{t(copy.filters[filterId])}</span>
                      <span className="chip border-ink/10 bg-white/85">{framedPrintInfo}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-lg mt-4 w-full sm:w-auto"
                      onClick={() => downloadBlob(framedAsset.blob, framedAsset.downloadName)}
                      aria-label={t(copy.downloadStep.downloadOneAria, { name: framedAsset.zipPath })}
                    >
                      <Icon name="download" className="h-5 w-5" />
                      {copy.downloadStep.downloadOne}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Raw photos */}
          <section aria-labelledby="download-raw-title" className="mb-8">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="download-raw-title" className="font-display text-2xl font-semibold">
                  {copy.downloadStep.sectionRawTitle}
                </h2>
                <p className="mt-0.5 text-sm text-ink-soft">{copy.downloadStep.sectionRawDesc}</p>
              </div>
              <span className="chip border-ink/10 bg-white">
                {t(copy.downloadStep.sectionCount, { count: rawAssets.length })}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {rawAssets.map((asset) => (
                <AssetCard key={asset.id} asset={asset} />
              ))}
            </div>
          </section>

          {/* Filtered photos */}
          <section aria-labelledby="download-filtered-title" className="mb-8">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="download-filtered-title" className="font-display text-2xl font-semibold">
                  {copy.downloadStep.sectionFilteredTitle}
                </h2>
                <p className="mt-0.5 text-sm text-ink-soft">{copy.downloadStep.sectionFilteredDesc}</p>
              </div>
              <span className="chip border-ink/10 bg-white">
                {t(copy.downloadStep.sectionCount, { count: filteredAssets.length })}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredAssets.map((asset) => (
                <AssetCard key={asset.id} asset={asset} />
              ))}
            </div>
          </section>
        </div>
      )}

      <Modal
        open={startOverOpen}
        title={copy.downloadStep.startOverModal.title}
        onClose={() => setStartOverOpen(false)}
        tone="danger"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStartOverOpen(false)}
              data-autofocus
            >
              {copy.downloadStep.startOverModal.cancel}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setStartOverOpen(false);
                onStartOver();
              }}
            >
              <Icon name="trash" className="h-4 w-4" />
              {copy.downloadStep.startOverModal.confirm}
            </button>
          </>
        }
      >
        <p>{copy.downloadStep.startOverModal.message}</p>
      </Modal>
    </section>
  );
}
