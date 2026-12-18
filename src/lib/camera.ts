import type { CameraErrorKind } from '../types';

/** Upper bound for the capture stream's long side. 4K is plenty for 300 DPI prints. */
export const MAX_CAPTURE_SIDE = 3840;

const IN_APP_PATTERN =
  /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\/|MicroMessenger|TikTok|BytedanceWebview|musical_ly|Twitter|Snapchat|LinkedInApp|; wv\)|WebView|GSA\/|KAKAOTALK/i;

export function isInAppBrowser(userAgent: string = navigator.userAgent): boolean {
  return IN_APP_PATTERN.test(userAgent);
}

/**
 * Checks the environment without asking for camera permission.
 * Returns an error kind when the camera cannot work here, or null when it can.
 */
export function getCameraSupportIssue(): CameraErrorKind | null {
  if (typeof window === 'undefined') return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  if (isInAppBrowser()) return 'in-app';
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return 'unsupported';
  }
  return null;
}

/** Translates getUserMedia failures into a small set of actionable error kinds. */
export function classifyCameraError(error: unknown): CameraErrorKind {
  const name =
    error && typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name ?? '') : '';
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'PermissionDismissedError') {
    return 'permission-denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'no-camera';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'camera-busy';
  }
  if (name === 'SecurityError' || /secure context|https/i.test(message)) return 'insecure';
  if (name === 'NotSupportedError' || name === 'TypeError') return 'unsupported';
  return 'unknown';
}

export function stopStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // The track may already be ended.
    }
  });
}

export interface AcquiredStream {
  stream: MediaStream;
  width: number;
  height: number;
}

function buildConstraints(deviceId?: string): MediaStreamConstraints {
  const video: MediaTrackConstraints = {
    width: { ideal: MAX_CAPTURE_SIDE },
    height: { ideal: 2160 },
  };
  if (deviceId) {
    video.deviceId = { exact: deviceId };
  } else {
    video.facingMode = { ideal: 'user' };
  }
  return { video, audio: false };
}

/**
 * Asks the camera for its highest reasonable resolution. The initial request
 * already uses 4K ideals; capabilities let us raise it when the first stream
 * came back at preview resolution. Failures here are non-fatal.
 */
async function raiseResolution(track: MediaStreamTrack): Promise<void> {
  try {
    const capabilities = track.getCapabilities?.();
    if (!capabilities) return;
    const capWidth = capabilities.width?.max;
    const capHeight = capabilities.height?.max;
    const settings = track.getSettings?.();
    const currentWidth = settings?.width ?? 0;
    const currentHeight = settings?.height ?? 0;
    const targetWidth = Math.min(MAX_CAPTURE_SIDE, typeof capWidth === 'number' ? capWidth : MAX_CAPTURE_SIDE);
    const targetHeight = Math.min(
      MAX_CAPTURE_SIDE,
      typeof capHeight === 'number' ? capHeight : Math.round((targetWidth * 9) / 16),
    );
    const currentArea = currentWidth * currentHeight;
    const targetArea = targetWidth * targetHeight;
    if (targetArea > currentArea * 1.15) {
      await track.applyConstraints({
        width: { ideal: targetWidth },
        height: { ideal: targetHeight },
      });
    }
  } catch {
    // Some browsers expose partial capabilities or reject applyConstraints.
    // The stream we already have stays usable.
  }
}

/** Opens a camera stream. Throws the original getUserMedia error on failure. */
export async function acquireCameraStream(deviceId?: string): Promise<AcquiredStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new DOMException('getUserMedia tidak tersedia', 'NotSupportedError');
  }
  const stream = await navigator.mediaDevices.getUserMedia(buildConstraints(deviceId));
  const track = stream.getVideoTracks()[0];
  if (!track) {
    stopStream(stream);
    throw new DOMException('Tidak ada trek video', 'NotFoundError');
  }
  try {
    await raiseResolution(track);
  } catch {
    // Ignore: keep the stream at the resolution the camera gave us.
  }
  const settings = track.getSettings?.() ?? {};
  return {
    stream,
    width: typeof settings.width === 'number' ? settings.width : 0,
    height: typeof settings.height === 'number' ? settings.height : 0,
  };
}

export async function listVideoInputs(): Promise<MediaDeviceInfo[]> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'videoinput');
  } catch {
    return [];
  }
}

/**
 * Captures the current video frame as a centred crop matching the slot aspect.
 * The output uses the video's real pixel size, not the size of the preview on screen.
 */
export function captureVideoFrame(
  video: HTMLVideoElement,
  aspect: number,
  maxSide = MAX_CAPTURE_SIDE,
): HTMLCanvasElement {
  const sourceWidth = video.videoWidth;
  const sourceHeight = video.videoHeight;
  if (!sourceWidth || !sourceHeight) {
    throw new Error('Video kamera belum siap.');
  }

  let cropWidth = sourceWidth;
  let cropHeight = sourceHeight;
  if (sourceWidth / sourceHeight > aspect) {
    cropWidth = sourceHeight * aspect;
  } else {
    cropHeight = sourceWidth / aspect;
  }
  const sx = (sourceWidth - cropWidth) / 2;
  const sy = (sourceHeight - cropHeight) / 2;

  const longest = Math.max(cropWidth, cropHeight);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const outputWidth = Math.max(1, Math.round(cropWidth * scale));
  const outputHeight = Math.max(1, Math.round(cropHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Stored unmirrored. The mirror setting is applied when previewing and exporting.
  ctx.drawImage(video, sx, sy, cropWidth, cropHeight, 0, 0, outputWidth, outputHeight);
  return canvas;
}
