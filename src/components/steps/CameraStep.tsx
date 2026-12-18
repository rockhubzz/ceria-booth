import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import { id as copy, t } from '../../i18n/id';
import {
  acquireCameraStream,
  captureVideoFrame,
  classifyCameraError,
  getCameraSupportIssue,
  listVideoInputs,
  stopStream,
} from '../../lib/camera';
import { canvasToBlob, scaleCanvas } from '../../lib/image';
import { createShutterAudio, playShutterSound } from '../../lib/sound';
import type { CameraErrorKind, CaptureMode, FrameDef, Shot, ShotsState } from '../../types';
import { CameraErrorPanel } from '../CameraErrorPanel';
import { Icon } from '../icons';
import { StepHeader } from '../StepHeader';

type CameraState = 'requesting' | 'ready' | 'error';
type Seconds = 3 | 5 | 10;
const SECOND_OPTIONS: Seconds[] = [3, 5, 10];

interface CameraFailure {
  kind: CameraErrorKind;
  detail?: string;
}

interface CameraStepProps {
  frame: FrameDef;
  shots: ShotsState;
  setShots: Dispatch<SetStateAction<ShotsState>>;
  mirror: boolean;
  onToggleMirror: () => void;
  onBack: () => void;
  onContinue: () => void;
}

function waitForVideoDimensions(
  video: HTMLVideoElement,
  fallbackWidth: number,
  fallbackHeight: number,
  timeoutMs = 2600,
): Promise<{ width: number; height: number }> {
  const read = () => ({
    width: video.videoWidth || fallbackWidth,
    height: video.videoHeight || fallbackHeight,
  });
  if (video.videoWidth > 0 && video.videoHeight > 0) return Promise.resolve(read());

  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      video.removeEventListener('loadedmetadata', finish);
      video.removeEventListener('resize', finish);
      window.clearTimeout(timer);
      resolve(read());
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener('loadedmetadata', finish);
    video.addEventListener('resize', finish);
  });
}

export function CameraStep({
  frame,
  shots,
  setShots,
  mirror,
  onToggleMirror,
  onBack,
  onContinue,
}: CameraStepProps) {
  const total = frame.slots.length;

  // ---------- Refs that async capture code can read without stale closures ----------
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef(0);
  const aliveRef = useRef(true);
  const shotsRef = useRef(shots);
  const autoRunningRef = useRef(false);
  const cancelRef = useRef(false);
  const sleepResolveRef = useRef<(() => void) | null>(null);
  const sleepTimerRef = useRef<number | null>(null);
  const secondsRef = useRef<Seconds>(3);
  const soundOnRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // ---------- Camera state ----------
  const [cameraState, setCameraState] = useState<CameraState>('requesting');
  const [cameraError, setCameraError] = useState<CameraFailure | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState('');
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<CameraErrorKind | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number } | null>(null);

  // ---------- Capture settings and phase ----------
  const [mode, setMode] = useState<CaptureMode>('manual');
  const [countdownSeconds, setCountdownSeconds] = useState<Seconds>(3);
  const [soundOn, setSoundOn] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [activeSlot, setActiveSlot] = useState<number | null>(() => {
    const missing = shots.findIndex((shot) => !shot);
    return missing >= 0 ? missing : null;
  });
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  useEffect(() => {
    secondsRef.current = countdownSeconds;
  }, [countdownSeconds]);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  // ---------- Small helpers ----------
  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      sleepResolveRef.current = resolve;
      sleepTimerRef.current = window.setTimeout(() => {
        sleepTimerRef.current = null;
        sleepResolveRef.current = null;
        resolve();
      }, ms);
    });
  }

  function wakeSleep(): void {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    const resolve = sleepResolveRef.current;
    sleepResolveRef.current = null;
    resolve?.();
  }

  function primeAudio(): void {
    if (!soundOnRef.current) return;
    try {
      if (!audioCtxRef.current) audioCtxRef.current = createShutterAudio();
      const ctx = audioCtxRef.current;
      if (ctx && ctx.state === 'suspended') void ctx.resume();
    } catch {
      // The shutter sound is optional; capture still works without it.
    }
  }

  function triggerShutterSound(): void {
    if (!soundOnRef.current) return;
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') void ctx.resume();
      playShutterSound(ctx);
    } catch {
      // Optional feature.
    }
  }

  function cancelSequence(): void {
    cancelRef.current = true;
    wakeSleep();
    autoRunningRef.current = false;
    setAutoRunning(false);
    setCountdown(null);
  }

  // ---------- Opening and switching cameras ----------
  async function openCamera(options: { deviceId?: string; isSwitch?: boolean } = {}): Promise<void> {
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    const switching = options.isSwitch === true && streamRef.current !== null;

    if (switching) {
      setIsSwitching(true);
      setSwitchError(null);
    } else {
      setCameraError(null);
      setCameraState('requesting');
      setVideoReady(false);
      setVideoDims(null);
      setSwitchError(null);
      setActionError(null);
    }

    try {
      const supportIssue = getCameraSupportIssue();
      if (supportIssue) {
        if (session !== sessionRef.current) return;
        if (switching) setSwitchError(supportIssue);
        else {
          setCameraError({ kind: supportIssue });
          setCameraState('error');
        }
        return;
      }

      const acquired = await acquireCameraStream(options.deviceId);
      if (session !== sessionRef.current || !aliveRef.current) {
        stopStream(acquired.stream);
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stopStream(acquired.stream);
        return;
      }

      const previous = streamRef.current;
      streamRef.current = acquired.stream;
      const track = acquired.stream.getVideoTracks()[0];

      video.muted = true;
      video.playsInline = true;
      video.srcObject = acquired.stream;
      try {
        await video.play();
      } catch {
        // iOS can reject play() until metadata arrives; the stream is still attached.
      }
      if (session !== sessionRef.current || !aliveRef.current) {
        if (streamRef.current === acquired.stream) {
          stopStream(acquired.stream);
          streamRef.current = null;
        }
        return;
      }

      const dims = await waitForVideoDimensions(video, acquired.width, acquired.height);
      if (session !== sessionRef.current || !aliveRef.current) {
        if (streamRef.current === acquired.stream) {
          stopStream(acquired.stream);
          streamRef.current = null;
        }
        return;
      }

      // Only stop the old camera after the new stream is actually running.
      if (previous && previous !== acquired.stream) stopStream(previous);

      track.addEventListener('ended', () => {
        // Only react when this track is still the active one and the step is mounted.
        if (!aliveRef.current) return;
        if (!streamRef.current?.getVideoTracks().includes(track)) return;
        cancelSequence();
        stopStream(streamRef.current);
        streamRef.current = null;
        setVideoReady(false);
        if (videoRef.current) videoRef.current.srcObject = null;
        setCameraError({ kind: 'unknown', detail: copy.captureStep.cameraEnded });
        setCameraState('error');
      });

      const settings = track.getSettings?.() ?? {};
      setVideoDims({ width: dims.width, height: dims.height });
      setVideoReady(dims.width > 0 && dims.height > 0);
      setActiveDeviceId(settings.deviceId || options.deviceId || '');
      setCameraState('ready');

      // After an error view, React mounts a new <video> element. Attach the
      // stream to that element once the ready view has rendered.
      window.setTimeout(() => {
        if (!aliveRef.current || session !== sessionRef.current) return;
        const current = videoRef.current;
        if (current && current.srcObject !== acquired.stream) {
          current.muted = true;
          current.playsInline = true;
          current.srcObject = acquired.stream;
          void current.play().catch(() => undefined);
        }
      }, 0);

      const inputs = await listVideoInputs();
      if (session === sessionRef.current) {
        setDevices(inputs);
        if (!settings.deviceId && inputs.length > 0) setActiveDeviceId(inputs[0].deviceId);
      }
    } catch (error) {
      if (session !== sessionRef.current) return;
      const kind = classifyCameraError(error);
      if (switching) {
        setSwitchError(kind);
      } else {
        setCameraError({ kind });
        setCameraState('error');
        setVideoReady(false);
      }
    } finally {
      if (session === sessionRef.current) setIsSwitching(false);
    }
  }

  // Start the camera only when this step mounts, and always release it on unmount.
  useEffect(() => {
    aliveRef.current = true;
    void openCamera();
    return () => {
      aliveRef.current = false;
      cancelRef.current = true;
      autoRunningRef.current = false;
      wakeSleep();
      sessionRef.current += 1;
      stopStream(streamRef.current);
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctx) void ctx.close().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Capture ----------
  async function takeShot(index: number): Promise<boolean> {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !aliveRef.current) {
      setActionError(copy.captureStep.captureFailed);
      return false;
    }

    setCapturing(true);
    try {
      triggerShutterSound();
      setFlashKey((key) => key + 1);

      const slot = frame.slots[index];
      // Full-resolution centre crop matching the on-screen preview aspect ratio.
      const raw = captureVideoFrame(video, slot.width / slot.height);
      const [blob, previewBlob] = await Promise.all([
        canvasToBlob(raw, 'image/jpeg', 0.95),
        canvasToBlob(scaleCanvas(raw, 720), 'image/jpeg', 0.84),
      ]);

      if (!aliveRef.current) return false;

      const previewUrl = URL.createObjectURL(previewBlob);
      const shot: Shot = {
        id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
        blob,
        previewUrl,
        width: raw.width,
        height: raw.height,
      };

      const previous = shotsRef.current[index];
      const next = shotsRef.current.slice();
      next[index] = shot;
      shotsRef.current = next;
      setShots(next);
      if (previous) URL.revokeObjectURL(previous.previewUrl);

      const nextMissing = next.findIndex((item) => !item);
      setActiveSlot(nextMissing >= 0 ? nextMissing : null);
      setActionError(null);
      return true;
    } catch (error) {
      console.error('Gagal mengambil foto:', error);
      if (aliveRef.current) setActionError(copy.captureStep.captureFailed);
      return false;
    } finally {
      if (aliveRef.current) setCapturing(false);
    }
  }

  async function runCountdown(index: number): Promise<boolean> {
    for (let n = secondsRef.current; n >= 1; n -= 1) {
      if (cancelRef.current || !aliveRef.current) return false;
      setCountdown(n);
      await sleep(1000);
      if (cancelRef.current || !aliveRef.current) return false;
    }
    setCountdown(null);
    return takeShot(index);
  }

  const busy = countdown !== null || autoRunning || capturing || isSwitching;
  const controlsLocked = busy || cameraState !== 'ready' || !videoReady;

  function startManual(): void {
    if (controlsLocked || mode !== 'manual' || activeSlot === null) return;
    primeAudio();
    cancelRef.current = false;
    setActionError(null);
    const target = activeSlot;
    void (async () => {
      const ok = await runCountdown(target);
      if (ok && aliveRef.current) setRetakeIndex(null);
    })();
  }

  function startAuto(): void {
    if (controlsLocked || mode !== 'auto' || capturing) return;
    const missing = shotsRef.current
      .map((shot, index) => (shot ? -1 : index))
      .filter((index) => index >= 0);
    if (missing.length === 0) return;

    primeAudio();
    cancelRef.current = false;
    setActionError(null);
    setRetakeIndex(null);
    autoRunningRef.current = true;
    setAutoRunning(true);

    void (async () => {
      try {
        for (let i = 0; i < missing.length; i += 1) {
          if (cancelRef.current || !aliveRef.current) break;
          const index = missing[i];
          setActiveSlot(index);
          const ok = await runCountdown(index);
          if (!ok || cancelRef.current || !aliveRef.current) break;
          if (i < missing.length - 1) {
            await sleep(1100);
          }
        }
      } finally {
        if (aliveRef.current) {
          autoRunningRef.current = false;
          setAutoRunning(false);
          setCountdown(null);
          cancelRef.current = false;
        }
      }
    })();
  }

  function handleRetake(index: number): void {
    if (controlsLocked) return;
    const previous = shotsRef.current[index];
    if (!previous) return;
    const next = shotsRef.current.slice();
    next[index] = null;
    shotsRef.current = next;
    setShots(next);
    URL.revokeObjectURL(previous.previewUrl);
    setActiveSlot(index);
    setRetakeIndex(index);
    setActionError(null);
  }

  function handleDeviceChange(nextDeviceId: string): void {
    if (!nextDeviceId || nextDeviceId === activeDeviceId || controlsLocked) return;
    void openCamera({ deviceId: nextDeviceId, isSwitch: true });
  }

  function toggleSound(): void {
    if (controlsLocked) return;
    const next = !soundOn;
    soundOnRef.current = next;
    setSoundOn(next);
    if (next) primeAudio();
  }

  function handleVideoMetadata(): void {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
    setVideoDims({ width: video.videoWidth, height: video.videoHeight });
    setVideoReady(true);
  }

  function handleErrorRetry(): void {
    setCameraError(null);
    void openCamera({ deviceId: activeDeviceId || undefined });
  }

  // ---------- Derived UI values ----------
  const done = shots.filter(Boolean).length;
  const allDone = done === total;
  const missingIndices = shots
    .map((shot, index) => (shot ? -1 : index))
    .filter((index) => index >= 0);
  const focusSlotIndex = activeSlot ?? missingIndices[0] ?? 0;
  const focusSlot = frame.slots[Math.min(focusSlotIndex, total - 1)];
  const aspect = focusSlot ? focusSlot.width / focusSlot.height : 4 / 3;
  const primaryManualNumber = focusSlotIndex + 1;

  const errorView = cameraState === 'error' && cameraError;

  const videoNode = (
    <video
      ref={videoRef}
      className={
        cameraState === 'ready'
          ? 'absolute inset-0 h-full w-full object-cover'
          : 'pointer-events-none fixed left-0 top-0 h-px w-px opacity-0'
      }
      style={cameraState === 'ready' ? { transform: mirror ? 'scaleX(-1)' : 'none' } : undefined}
      autoPlay
      playsInline
      muted
      controls={false}
      disablePictureInPicture
      aria-label={cameraState === 'ready' ? copy.captureStep.previewAlt : undefined}
      onLoadedMetadata={handleVideoMetadata}
      onCanPlay={handleVideoMetadata}
    />
  );

  if (errorView) {
    return (
      <section aria-labelledby="capture-step-title">
        {videoNode}
        <StepHeader
          eyebrow={copy.captureStep.eyebrow}
          eyebrowIcon="camera"
          title={copy.captureStep.title}
          subtitle={t(copy.captureStep.subtitle, { count: total })}
          onBack={onBack}
          backLabel={copy.captureStep.back}
        />
        <CameraErrorPanel
          kind={cameraError.kind}
          detail={cameraError.detail}
          onRetry={handleErrorRetry}
          onBack={onBack}
          backLabel={copy.cameraErrorPanel.back}
        />
      </section>
    );
  }

  const statusText = allDone
    ? t(copy.captureStep.allShotsDone, { count: total })
    : t(copy.captureStep.shotOf, { current: primaryManualNumber, total });

  const statusHint = allDone
    ? copy.captureStep.allReadyHint
    : autoRunning
      ? copy.captureStep.autoRunningHint
      : capturing
        ? copy.common.processing
        : activeSlot !== null
          ? t(copy.captureStep.slotHint, { number: activeSlot + 1 })
          : '';

  const resolutionText = videoDims
    ? t(copy.captureStep.resolution, { width: videoDims.width, height: videoDims.height })
    : copy.captureStep.resolutionPending;

  const selectionValue = devices.some((device) => device.deviceId === activeDeviceId)
    ? activeDeviceId
    : devices[0]?.deviceId ?? '';

  const switchErrorCopy = switchError ? copy.cameraErrors[switchError] : null;
  const thumbGridClass = total === 6 ? 'grid-cols-3' : 'grid-cols-4';

  return (
    <section aria-labelledby="capture-step-title">
      {flashKey > 0 &&
        createPortal(<div key={flashKey} className="flash-layer fixed inset-0 z-[80] bg-white" aria-hidden="true" />, document.body)}

      <StepHeader
        eyebrow={copy.captureStep.eyebrow}
        eyebrowIcon="camera"
        title={copy.captureStep.title}
        subtitle={t(copy.captureStep.subtitle, { count: total })}
        onBack={onBack}
        backLabel={copy.captureStep.back}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(330px,0.9fr)] lg:items-start lg:gap-6">
        {/* ---------------- Camera stage ---------------- */}
        <div className="rounded-[1.75rem] border-2 border-ink bg-paper p-3 shadow-pop sm:p-4">
          <div className="flex justify-center">
            <div
              className="w-full"
              style={{ maxWidth: `min(100%, calc(clamp(240px, 54dvh, 640px) * ${aspect}))` }}
            >
              <div
                className="relative w-full overflow-hidden rounded-[1.3rem] border-2 border-ink bg-ink"
                style={{ aspectRatio: `${focusSlot.width} / ${focusSlot.height}` }}
              >
                {videoNode}

                {!videoReady && (
                  <div
                    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-ink px-5 text-center text-cream"
                    role="status"
                  >
                    <span className="spinner h-9 w-9 text-sun" aria-hidden="true" />
                    <span className="font-display text-lg font-semibold">{copy.captureStep.starting}</span>
                    <span className="max-w-xs text-xs leading-relaxed text-cream/75">{copy.captureStep.requestingHint}</span>
                  </div>
                )}

                {isSwitching && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-ink/60 text-sm font-semibold text-white backdrop-blur-[2px]" role="status">
                    <span className="spinner h-7 w-7 text-sun" aria-hidden="true" />
                    {copy.captureStep.switching}
                  </div>
                )}

                {countdown !== null && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-ink/30 backdrop-blur-[1px]" aria-hidden="true">
                    <div
                      key={countdown}
                      className="countdown-pop flex h-28 w-28 items-center justify-center rounded-full border-4 border-ink bg-sun font-display text-7xl font-semibold leading-none text-ink shadow-pop-lg sm:h-32 sm:w-32 sm:text-8xl"
                    >
                      {countdown}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="sr-only" role="status" aria-live="assertive">
            {countdown !== null ? t(copy.captureStep.countdownAria, { count: countdown }) : ''}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {devices.length > 1 ? (
              <label className="relative flex min-h-11 min-w-[10.5rem] flex-1 items-center gap-2 rounded-2xl border-2 border-ink/15 bg-white pl-3 pr-1 transition focus-within:border-ink/50">
                <Icon name="switchCamera" className="h-4 w-4 flex-none text-coral-dark" />
                <span className="sr-only">{copy.captureStep.cameraSelectLabel}</span>
                <select
                  value={selectionValue}
                  onChange={(event) => handleDeviceChange(event.target.value)}
                  disabled={controlsLocked}
                  aria-label={copy.captureStep.cameraSelectLabel}
                  className="min-h-10 min-w-0 flex-1 appearance-none truncate bg-transparent py-2 pr-6 font-display text-sm font-semibold text-ink outline-none disabled:opacity-50"
                >
                  {devices.map((device, index) => (
                    <option key={device.deviceId || `camera-${index}`} value={device.deviceId}>
                      {device.label || t(copy.captureStep.cameraFallback, { number: index + 1 })}
                    </option>
                  ))}
                </select>
                <Icon
                  name="chevronRight"
                  className="pointer-events-none absolute right-2.5 h-4 w-4 rotate-90 text-ink-soft"
                />
              </label>
            ) : (
              <span className="inline-flex min-h-11 items-center gap-2 rounded-2xl border-2 border-ink/15 bg-white px-3 py-2 font-display text-sm font-semibold">
                <Icon name="camera" className="h-4 w-4 text-coral-dark" />
                {copy.captureStep.cameraSingle}
              </span>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={mirror}
              aria-label={t(copy.captureStep.mirrorAria, {
                state: mirror ? copy.captureStep.mirrorOn : copy.captureStep.mirrorOff,
              })}
              disabled={controlsLocked}
              onClick={onToggleMirror}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl border-2 border-ink/15 bg-white px-3 py-2 font-display text-sm font-semibold transition hover:border-ink/40 disabled:opacity-50"
            >
              <Icon name="mirror" className="h-4 w-4 text-coral-dark" />
              {copy.captureStep.mirrorToggle}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  mirror ? 'bg-teal text-white' : 'bg-cream text-ink-soft'
                }`}
              >
                {mirror ? copy.captureStep.mirrorOn : copy.captureStep.mirrorOff}
              </span>
            </button>
          </div>

          <p className="mt-2.5 flex items-center gap-1.5 px-1 text-xs font-semibold text-ink-soft">
            <Icon name="info" className="h-3.5 w-3.5 flex-none text-teal-dark" />
            {resolutionText}
          </p>
        </div>

        {/* ---------------- Controls ---------------- */}
        <div className="card p-4 sm:p-5">
          {switchErrorCopy && (
            <div role="alert" className="mb-4 rounded-2xl border-2 border-coral/50 bg-blush/50 p-3.5 text-sm">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-xl border-2 border-ink bg-white">
                  <Icon name="alert" className="h-4 w-4 text-coral-dark" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-semibold leading-tight">{copy.captureStep.switchFailedTitle}</p>
                  <p className="mt-1.5 font-bold text-ink">{switchErrorCopy.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{switchErrorCopy.message}</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-ink-soft">
                    {switchErrorCopy.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
                <button
                  type="button"
                  className="icon-btn min-h-9 min-w-9 flex-none border-ink/10"
                  aria-label={copy.captureStep.dismiss}
                  onClick={() => setSwitchError(null)}
                >
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold leading-tight">{statusText}</h2>
              {statusHint && <p className="mt-1 text-xs font-semibold leading-relaxed text-ink-soft">{statusHint}</p>}
            </div>
            <span
              className={`inline-flex flex-none items-center gap-1.5 rounded-full border-2 px-2.5 py-1 font-display text-xs font-semibold ${
                allDone ? 'border-ink bg-teal text-white' : 'border-ink/15 bg-cream text-ink'
              }`}
            >
              {allDone && <Icon name="check" className="h-3.5 w-3.5" weight={3} />}
              {done}/{total}
            </span>
          </div>

          <div
            className="mt-3 h-3 w-full overflow-hidden rounded-full border-2 border-ink/10 bg-cream"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-label={t(copy.captureStep.progressAria, { done, total })}
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${allDone ? 'bg-teal' : 'bg-coral'}`}
              style={{ width: `${(done / total) * 100}%` }}
            />
          </div>

          {/* Thumbnails: tap a filled thumbnail to retake that single shot */}
          <div className={`mt-4 grid gap-2 ${thumbGridClass}`}>
            {shots.map((shot, index) => {
              const number = index + 1;
              if (shot) {
                return (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={() => handleRetake(index)}
                    disabled={controlsLocked}
                    aria-label={t(copy.captureStep.retakeAria, { number })}
                    title={t(copy.captureStep.retakeAria, { number })}
                    className="group relative aspect-square overflow-hidden rounded-xl border-2 border-ink bg-ink transition enabled:hover:-translate-y-0.5 enabled:hover:shadow-pop-sm disabled:opacity-70"
                  >
                    <img
                      src={shot.previewUrl}
                      alt={t(copy.captureStep.filledSlotAria, { number })}
                      className="h-full w-full object-cover transition group-hover:scale-[1.03]"
                      style={{ transform: mirror ? 'scaleX(-1)' : undefined }}
                      draggable={false}
                    />
                    <span
                      className="absolute inset-0 bg-ink/0 transition group-enabled:group-hover:bg-ink/20"
                      aria-hidden="true"
                    />
                    <span className="absolute left-1 top-1 rounded-md border-2 border-ink/10 bg-white/95 px-1.5 py-0.5 font-display text-[11px] font-semibold leading-none">
                      {number}
                    </span>
                    <span
                      className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-lg border-2 border-ink bg-sun text-ink shadow-[1.5px_1.5px_0_#202433]"
                      aria-hidden="true"
                    >
                      <Icon name="retake" className="h-3.5 w-3.5" weight={2.6} />
                    </span>
                  </button>
                );
              }

              const isActiveEmpty = activeSlot === index;
              return (
                <div
                  key={`empty-${index}`}
                  aria-label={t(copy.captureStep.emptySlotAria, { number })}
                  className={`flex aspect-square items-center justify-center rounded-xl border-2 border-dashed font-display text-xl font-semibold ${
                    isActiveEmpty
                      ? 'border-coral bg-blush/50 text-coral-dark'
                      : 'border-ink/20 bg-white/60 text-ink/30'
                  }`}
                >
                  {number}
                </div>
              );
            })}
          </div>

          {done > 0 && !allDone && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] font-semibold leading-snug text-ink-soft">
              <Icon name="retake" className="mt-0.5 h-3.5 w-3.5 flex-none text-coral-dark" />
              {copy.captureStep.retakeHint}
            </p>
          )}

          {/* Mode + countdown */}
          <div className="mt-4 grid gap-3.5 border-t-2 border-dashed border-ink/10 pt-4 sm:grid-cols-2">
            <div role="group" aria-label={copy.captureStep.modeLabel}>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-soft">
                {copy.captureStep.modeLabel}
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-2xl border-2 border-ink/15 bg-cream/70 p-1">
                {(['manual', 'auto'] as const).map((option) => {
                  const selected = mode === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={selected}
                      disabled={controlsLocked}
                      onClick={() => setMode(option)}
                      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-2 px-2 font-display text-sm font-semibold transition disabled:opacity-50 ${
                        selected
                          ? 'border-ink bg-white text-ink shadow-[1.5px_1.5px_0_#202433]'
                          : 'border-transparent text-ink-soft hover:text-ink'
                      }`}
                    >
                      <Icon name={option === 'manual' ? 'camera' : 'play'} className="h-4 w-4" />
                      {option === 'manual' ? copy.captureStep.modeManual : copy.captureStep.modeAuto}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-soft">
                {mode === 'manual' ? copy.captureStep.modeManualHint : copy.captureStep.modeAutoHint}
              </p>
            </div>

            <div role="group" aria-label={copy.captureStep.countdownLabel}>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-soft">
                {copy.captureStep.countdownLabel}
              </p>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-2xl border-2 border-ink/15 bg-cream/70 p-1">
                {SECOND_OPTIONS.map((seconds) => {
                  const selected = countdownSeconds === seconds;
                  return (
                    <button
                      key={seconds}
                      type="button"
                      aria-pressed={selected}
                      disabled={controlsLocked}
                      onClick={() => setCountdownSeconds(seconds)}
                      className={`flex min-h-11 items-center justify-center rounded-xl border-2 px-1 font-display text-xs font-semibold transition disabled:opacity-50 sm:text-sm ${
                        selected
                          ? 'border-ink bg-sun text-ink shadow-[1.5px_1.5px_0_#202433]'
                          : 'border-transparent text-ink-soft hover:text-ink'
                      }`}
                    >
                      {t(copy.captureStep.seconds, { count: seconds })}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={soundOn}
            aria-label={t(copy.captureStep.soundAria, {
              state: soundOn ? copy.captureStep.soundOn : copy.captureStep.soundOff,
            })}
            disabled={controlsLocked}
            onClick={toggleSound}
            className="mt-3.5 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border-2 border-ink/15 bg-white/80 px-3.5 py-2.5 text-left transition hover:border-ink/40 disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5 font-display text-sm font-semibold">
              <Icon name={soundOn ? 'volume' : 'volumeOff'} className="h-5 w-5 text-coral-dark" />
              {copy.captureStep.soundLabel}
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ${
                soundOn ? 'bg-mint-soft text-teal-dark' : 'bg-cream text-ink-soft'
              }`}
            >
              {soundOn ? copy.captureStep.soundOn : copy.captureStep.soundOff}
            </span>
          </button>

          {actionError && (
            <p role="alert" className="mt-3 rounded-2xl border-2 border-coral/40 bg-blush/50 px-3.5 py-2.5 text-sm font-semibold text-ink">
              {actionError}
            </p>
          )}

          {/* Primary action */}
          <div className="mt-4">
            {countdown !== null || autoRunning ? (
              <button type="button" className="btn btn-danger btn-lg w-full" onClick={cancelSequence}>
                <Icon name={countdown !== null ? 'close' : 'stop'} className="h-5 w-5" weight={2.6} />
                {countdown !== null ? copy.captureStep.cancelCountdown : copy.captureStep.stopAuto}
              </button>
            ) : capturing ? (
              <button type="button" className="btn btn-primary btn-lg w-full" disabled>
                <span className="spinner" aria-hidden="true" />
                {copy.common.processing}
              </button>
            ) : allDone ? (
              <button type="button" className="btn btn-primary btn-lg w-full" onClick={onContinue}>
                {copy.captureStep.continue}
                <Icon name="chevronRight" className="h-5 w-5" weight={2.6} />
              </button>
            ) : mode === 'manual' ? (
              <button
                type="button"
                className="btn btn-primary btn-lg w-full"
                disabled={controlsLocked}
                onClick={startManual}
              >
                <Icon name={retakeIndex !== null ? 'retake' : 'camera'} className="h-5 w-5" weight={2.4} />
                {retakeIndex !== null
                  ? t(copy.captureStep.startRetake, { number: primaryManualNumber })
                  : t(copy.captureStep.startManual, { number: primaryManualNumber })}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-teal btn-lg w-full"
                disabled={controlsLocked}
                onClick={startAuto}
              >
                <Icon name="play" className="h-5 w-5" filled />
                {copy.captureStep.startAuto}
              </button>
            )}
          </div>

          <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-soft">
            {copy.captureStep.framingTip}
          </p>
        </div>
      </div>
    </section>
  );
}
