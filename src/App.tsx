import { useEffect, useMemo, useState } from 'react';
import framesJson from './frames/frames.json';
import { id as copy, t } from './i18n/id';
import type { FilterId, FrameDef, Shot, ShotsState, StepId } from './types';
import { Icon } from './components/icons';
import { Modal } from './components/Modal';
import { Stepper } from './components/Stepper';
import { CameraStep } from './components/steps/CameraStep';
import { ConfirmStep } from './components/steps/ConfirmStep';
import { DownloadStep } from './components/steps/DownloadStep';
import { FilterStep } from './components/steps/FilterStep';
import { FrameStep } from './components/steps/FrameStep';
import { WelcomeStep } from './components/steps/WelcomeStep';

const FRAMES = framesJson as FrameDef[];
const DEFAULT_FRAME = FRAMES[0];
const DEFAULT_FRAME_ID = DEFAULT_FRAME.id;

interface PendingFrameChange {
  nextFrame: FrameDef;
  oldFrame: FrameDef;
  kept: number;
  retake: number;
  dropped: number;
  sameCount: boolean;
}

function emptySlots(count: number): ShotsState {
  return Array.from({ length: count }, () => null);
}

function slotAspect(frame: FrameDef, index: number): number {
  const slot = frame.slots[index];
  return slot ? slot.width / slot.height : 0;
}

function releaseShots(shots: ShotsState): void {
  shots.forEach((shot) => {
    if (shot) URL.revokeObjectURL(shot.previewUrl);
  });
}

function frameChangeMessage(info: PendingFrameChange): string {
  const oldCount = info.oldFrame.slots.length;
  const newCount = info.nextFrame.slots.length;
  if (info.sameCount) {
    return t(copy.frameStep.changeModal.sameCountNewShape, { count: info.kept, oldCount, newCount });
  }
  if (info.retake > 0) {
    return t(copy.frameStep.changeModal.moreSlots, {
      newCount,
      oldCount,
      kept: info.kept,
      retake: info.retake,
    });
  }
  return t(copy.frameStep.changeModal.fewerSlots, {
    newCount,
    oldCount,
    kept: info.kept,
    dropped: info.dropped,
  });
}

export default function App() {
  const [step, setStep] = useState<StepId>('welcome');
  const [frameId, setFrameId] = useState<string>(DEFAULT_FRAME_ID);
  const [shots, setShots] = useState<ShotsState>(() => emptySlots(DEFAULT_FRAME.slots.length));
  const [filterId, setFilterId] = useState<FilterId>('original');
  const [mirror, setMirror] = useState(true);
  const [pendingFrame, setPendingFrame] = useState<PendingFrameChange | null>(null);

  const frame = FRAMES.find((item) => item.id === frameId) ?? DEFAULT_FRAME;

  const completeShots = useMemo(
    () => shots.filter((shot): shot is Shot => shot !== null),
    [shots],
  );

  const hasPhotos = shots.some(Boolean);

  // Set the page title from the translation file.
  useEffect(() => {
    document.title = copy.app.pageTitle;
  }, []);

  // Warn before a refresh or tab close would lose photos kept in memory.
  useEffect(() => {
    if (!hasPhotos) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasPhotos]);

  // A later step is never reachable with missing shots.
  useEffect(() => {
    if ((step === 'filter' || step === 'confirm' || step === 'download') && shots.some((shot) => !shot)) {
      setStep('capture');
    }
  }, [step, shots]);

  // Start each new step at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  function handleSelectFrame(nextFrame: FrameDef): void {
    if (nextFrame.id === frame.id) return;
    const oldCount = frame.slots.length;
    const newCount = nextFrame.slots.length;

    // Nothing to explain when no photo exists yet.
    if (!shots.some(Boolean)) {
      setFrameId(nextFrame.id);
      setShots(emptySlots(newCount));
      return;
    }

    const kept = Math.min(oldCount, newCount);
    const shapeChanged = Array.from({ length: kept }, (_, index) => index).some(
      (index) => Math.abs(slotAspect(frame, index) - slotAspect(nextFrame, index)) > 0.02,
    );

    // Same slot count and same slot shapes: every photo stays as it is.
    if (oldCount === newCount && !shapeChanged) {
      setFrameId(nextFrame.id);
      return;
    }

    setPendingFrame({
      nextFrame,
      oldFrame: frame,
      kept,
      retake: Math.max(0, newCount - oldCount),
      dropped: Math.max(0, oldCount - newCount),
      sameCount: oldCount === newCount,
    });
  }

  function confirmFrameChange(): void {
    const info = pendingFrame;
    if (!info) return;

    if (info.dropped > 0) {
      // Slots beyond the new frame's count are removed together with their photos.
      releaseShots(shots.slice(info.kept));
      setShots(shots.slice(0, info.kept));
    } else if (info.retake > 0) {
      // Keep the existing slots and add empty slots for the extra shots.
      setShots([...shots, ...emptySlots(info.retake)]);
    }
    setFrameId(info.nextFrame.id);
    setPendingFrame(null);
  }

  function resetSession(): void {
    // Clear every photo from memory and start a fresh session.
    releaseShots(shots);
    setStep('welcome');
    setFrameId(DEFAULT_FRAME_ID);
    setShots(emptySlots(DEFAULT_FRAME.slots.length));
    setFilterId('original');
    setMirror(true);
    setPendingFrame(null);
  }

  const goToFilter = () => {
    if (shots.every(Boolean)) setStep('filter');
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="relative flex h-12 w-12 flex-none -rotate-3 items-center justify-center rounded-2xl border-2 border-ink bg-coral text-white shadow-pop-sm">
              <Icon name="camera" className="h-6 w-6" weight={2.3} />
              <span className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full border-2 border-ink bg-sun" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-2xl font-semibold leading-none tracking-tight sm:text-[1.7rem]">
                {copy.app.name}
              </p>
              <p className="mt-1 hidden text-xs font-semibold text-ink-soft sm:block">{copy.app.tagline}</p>
            </div>
          </div>
          <span className="chip flex-none border-ink/10 bg-white/85 px-3 py-1.5 text-[11px] sm:text-xs">
            <Icon name="shield" className="h-4 w-4 text-teal-dark" />
            {copy.app.privacyShort}
          </span>
        </div>
        {step !== 'welcome' && <Stepper current={step} />}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-8 pt-6 sm:px-6 sm:pb-12 sm:pt-8">
        <div key={step} className="step-enter">
          {step === 'welcome' && <WelcomeStep onStart={() => setStep('frame')} />}

          {step === 'frame' && (
            <FrameStep
              frames={FRAMES}
              selectedFrame={frame}
              shots={shots}
              onSelectFrame={handleSelectFrame}
              onContinue={() => setStep('capture')}
            />
          )}

          {step === 'capture' && (
            <CameraStep
              frame={frame}
              shots={shots}
              setShots={setShots}
              mirror={mirror}
              onToggleMirror={() => setMirror((value) => !value)}
              onBack={() => setStep('frame')}
              onContinue={goToFilter}
            />
          )}

          {step === 'filter' && (
            <FilterStep
              frame={frame}
              shots={completeShots}
              filterId={filterId}
              mirror={mirror}
              onSelectFilter={setFilterId}
              onBack={() => setStep('capture')}
              onNext={() => setStep('confirm')}
            />
          )}

          {step === 'confirm' && (
            <ConfirmStep
              frame={frame}
              shots={completeShots}
              filterId={filterId}
              mirror={mirror}
              onToggleMirror={() => setMirror((value) => !value)}
              onEditFilter={() => setStep('filter')}
              onRetake={() => setStep('capture')}
              onConfirm={() => setStep('download')}
            />
          )}

          {step === 'download' && (
            <DownloadStep
              frame={frame}
              shots={completeShots}
              filterId={filterId}
              mirror={mirror}
              onBack={() => setStep('confirm')}
              onStartOver={resetSession}
            />
          )}
        </div>
      </main>

      <footer className="safe-bottom mx-auto w-full max-w-6xl px-4 pb-5 text-center sm:px-6">
        <p className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-ink-soft">
          <Icon name="shield" className="h-3.5 w-3.5 flex-none text-teal-dark" />
          {copy.footer.privacy}
        </p>
      </footer>

      {/* Explain what happens before switching to a frame with a different slot count or shape. */}
      <Modal
        open={pendingFrame !== null}
        title={copy.frameStep.changeModal.title}
        onClose={() => setPendingFrame(null)}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPendingFrame(null)} data-autofocus>
              {copy.frameStep.changeModal.cancel}
            </button>
            <button type="button" className="btn btn-primary" onClick={confirmFrameChange}>
              {copy.frameStep.changeModal.confirm}
            </button>
          </>
        }
      >
        {pendingFrame && (
          <>
            <p className="font-semibold text-ink">
              {pendingFrame.oldFrame.name} → {pendingFrame.nextFrame.name}
            </p>
            <p className="mt-2">{frameChangeMessage(pendingFrame)}</p>
          </>
        )}
      </Modal>
    </div>
  );
}
