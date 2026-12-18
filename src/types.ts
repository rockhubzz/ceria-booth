/** Steps shown in the progress stepper, in order. */
export type WizardStepId = 'frame' | 'capture' | 'filter' | 'confirm' | 'download';

/** Every screen of the app, including the welcome screen before the stepper. */
export type StepId = 'welcome' | WizardStepId;

export const STEP_ORDER: WizardStepId[] = ['frame', 'capture', 'filter', 'confirm', 'download'];

export type FilterId =
  | 'original'
  | 'bw'
  | 'sepia'
  | 'vintage'
  | 'warm'
  | 'cool'
  | 'soft'
  | 'contrast';

/** One photo window inside a frame. Units are pixels on the frame canvas. */
export interface SlotDef {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Clockwise rotation in degrees around the slot centre. */
  rotation: number;
  /** Optional per-slot corner radius. Defaults to the frame's slotRadius. */
  radius?: number;
}

/** A print frame. Everything the app needs to draw a new frame comes from this object. */
export interface FrameDef {
  id: string;
  name: string;
  description?: string;
  /** Canvas width in pixels at 300 DPI. */
  width: number;
  /** Canvas height in pixels at 300 DPI. */
  height: number;
  /** Print size label, for example "4R" or "2×6 in". */
  printLabel?: string;
  /** Solid CSS colour drawn under the photos and overlay. */
  background: string;
  /** Optional transparent PNG path, relative to the site root (for example "frames/my-frame.png"). */
  overlay?: string;
  /** Default corner radius for all photo windows, in frame pixels. */
  slotRadius?: number;
  slots: SlotDef[];
}

/**
 * One captured photo. `blob` is the full-resolution, unmirrored, unfiltered
 * centre-crop that matches the slot aspect ratio. `previewUrl` is a small
 * object URL used only for previews and thumbnails.
 */
export interface Shot {
  id: string;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
}

export type ShotsState = (Shot | null)[];

export type CameraErrorKind =
  | 'insecure'
  | 'in-app'
  | 'unsupported'
  | 'permission-denied'
  | 'no-camera'
  | 'camera-busy'
  | 'unknown';

export type CaptureMode = 'manual' | 'auto';

export type ExportKind = 'raw' | 'filtered' | 'framed';

export interface ExportAsset {
  id: string;
  kind: ExportKind;
  /** Folder inside the ZIP: raw, filtered or framed. */
  folder: ExportKind;
  /** File name inside its folder, for example "foto-1.jpg". */
  fileName: string;
  /** Full path inside the ZIP, for example "raw/foto-1.jpg". */
  zipPath: string;
  /** File name used for an individual download. */
  downloadName: string;
  /** Full-resolution file data. */
  blob: Blob;
  /** Small JPEG preview for the download list. */
  thumbUrl: string;
  width: number;
  height: number;
}
