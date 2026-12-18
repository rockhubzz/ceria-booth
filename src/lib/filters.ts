import type { FilterId } from '../types';

/**
 * Colour filters are implemented with real pixel manipulation (no
 * CanvasRenderingContext2D.filter), so they behave the same in Safari, Chrome,
 * Firefox and on mobile. Preview and export both call applyFilter().
 *
 * Pipeline for every pixel:
 *   1. optional 3×3 colour matrix (cross-channel looks: sepia, B&W, pastel…)
 *   2. per-channel look-up tables (curves, warm/cool colour shifts, fade)
 *   3. optional radial vignette (drawn from the pixel position)
 */

type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

export interface FilterSpec {
  id: FilterId;
  matrix: Mat3 | null;
  lutR: Uint8ClampedArray;
  lutG: Uint8ClampedArray;
  lutB: Uint8ClampedArray;
  /** Strength of the radial corner darkening, 0..1. */
  vignette: number;
}

export const FILTER_ORDER: FilterId[] = [
  'original',
  'bw',
  'sepia',
  'vintage',
  'warm',
  'cool',
  'soft',
  'contrast',
];

const clamp255 = (value: number): number => (value < 0 ? 0 : value > 255 ? 255 : value);

const IDENTITY_LUT = (() => {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) lut[i] = i;
  return lut;
})();

function makeLut(fn: (x: number) => number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) {
    lut[i] = clamp255(Math.round(fn(i / 255) * 255));
  }
  return lut;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** S-curve that lifts contrast without clipping flat areas. */
const contrastCurve = (x: number, power: number): number => {
  if (x < 0.5) return 0.5 * Math.pow(2 * x, power);
  return 1 - 0.5 * Math.pow(2 * (1 - x), power);
};

/** Blends the identity matrix with a target matrix. */
function mixMatrix(target: Mat3, amount: number): Mat3 {
  const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return target.map((v, i) => identity[i] + (v - identity[i]) * amount) as unknown as Mat3;
}

/** Saturation matrix around Rec.601 luma. */
function saturationMatrix(saturation: number): Mat3 {
  const lr = 0.299;
  const lg = 0.587;
  const lb = 0.114;
  const inv = 1 - saturation;
  return [
    lr * inv + saturation,
    lg * inv,
    lb * inv,
    lr * inv,
    lg * inv + saturation,
    lb * inv,
    lr * inv,
    lg * inv,
    lb * inv + saturation,
  ];
}

const BW_MATRIX: Mat3 = [
  0.299, 0.587, 0.114,
  0.299, 0.587, 0.114,
  0.299, 0.587, 0.114,
];

const SEPIA_MATRIX: Mat3 = [
  0.393, 0.769, 0.189,
  0.349, 0.686, 0.168,
  0.272, 0.534, 0.131,
];

function buildFilters(): Record<FilterId, FilterSpec> {
  // Hitam & Putih: luminance conversion + a confident contrast curve on all channels.
  const bwCurve = makeLut((x) => {
    const contrasted = contrastCurve(x, 1.28);
    return contrasted * 0.94 + 0.025;
  });

  // Sepia: classic matrix, slightly softened and lifted so it does not look muddy.
  const sepiaCurve = makeLut((x) => 0.035 + 0.93 * contrastCurve(x, 1.05));

  // Vintage: faded warm matte with lifted blacks and a soft vignette.
  const vintageMatrix = mixMatrix(
    [
      0.62, 0.30, 0.06,
      0.18, 0.70, 0.08,
      0.10, 0.18, 0.58,
    ],
    0.72,
  );
  const vintageR = makeLut((x) => 0.075 + 0.875 * contrastCurve(x, 1.06) + 0.015 * (1 - x));
  const vintageG = makeLut((x) => 0.065 + 0.87 * contrastCurve(x, 1.06));
  const vintageB = makeLut((x) => 0.085 + 0.78 * Math.pow(x, 1.08));

  // Hangat: golden channel curves with gentle highlight warmth.
  const warmR = makeLut((x) => 0.018 + 1.045 * x + 0.028 * Math.sin(Math.PI * x));
  const warmG = makeLut((x) => 0.012 + 1.005 * x + 0.012 * Math.sin(Math.PI * x));
  const warmB = makeLut((x) => 0.855 * Math.pow(x, 1.04));

  // Sejuk: clean blue-cyan shift with lifted shadows.
  const coolR = makeLut((x) => 0.875 * Math.pow(x, 1.07) + 0.012);
  const coolG = makeLut((x) => 0.985 * x + 0.018);
  const coolB = makeLut((x) => 0.028 + 1.045 * x + 0.02 * Math.sin(Math.PI * x));

  // Lembut: pastel, lifted shadows, rolled highlights, slightly desaturated.
  const softMatrix = saturationMatrix(0.82);
  const softR = makeLut((x) => 0.095 + 0.83 * x);
  const softG = makeLut((x) => 0.085 + 0.83 * x);
  const softB = makeLut((x) => 0.09 + 0.83 * x);

  // Kontras Tinggi: stronger S-curve and richer saturation.
  const contrastCurveLut = makeLut((x) => contrastCurve(x, 1.48));

  return {
    original: {
      id: 'original',
      matrix: null,
      lutR: IDENTITY_LUT,
      lutG: IDENTITY_LUT,
      lutB: IDENTITY_LUT,
      vignette: 0,
    },
    bw: {
      id: 'bw',
      matrix: BW_MATRIX,
      lutR: bwCurve,
      lutG: bwCurve,
      lutB: bwCurve,
      vignette: 0,
    },
    sepia: {
      id: 'sepia',
      matrix: SEPIA_MATRIX,
      lutR: sepiaCurve,
      lutG: sepiaCurve,
      lutB: sepiaCurve,
      vignette: 0,
    },
    vintage: {
      id: 'vintage',
      matrix: vintageMatrix,
      lutR: vintageR,
      lutG: vintageG,
      lutB: vintageB,
      vignette: 0.4,
    },
    warm: {
      id: 'warm',
      matrix: null,
      lutR: warmR,
      lutG: warmG,
      lutB: warmB,
      vignette: 0,
    },
    cool: {
      id: 'cool',
      matrix: null,
      lutR: coolR,
      lutG: coolG,
      lutB: coolB,
      vignette: 0,
    },
    soft: {
      id: 'soft',
      matrix: softMatrix,
      lutR: softR,
      lutG: softG,
      lutB: softB,
      vignette: 0,
    },
    contrast: {
      id: 'contrast',
      matrix: saturationMatrix(1.18),
      lutR: contrastCurveLut,
      lutG: contrastCurveLut,
      lutB: contrastCurveLut,
      vignette: 0,
    },
  };
}

export const FILTERS: Record<FilterId, FilterSpec> = buildFilters();

/** Applies a filter to ImageData in place and returns it. */
export function applyFilter(imageData: ImageData, filterId: FilterId): ImageData {
  const filter = FILTERS[filterId];
  if (!filter || filterId === 'original') return imageData;

  const { data, width, height } = imageData;
  const { matrix, lutR, lutG, lutB, vignette } = filter;
  const m = matrix;
  const useVignette = vignette > 0;
  const invW = 1 / Math.max(1, width - 1);
  const invH = 1 / Math.max(1, height - 1);
  const rowShift = new Float32Array(height);
  for (let y = 0; y < height; y += 1) {
    const dy = y * invH * 2 - 1;
    rowShift[y] = dy * dy;
  }

  for (let y = 0; y < height; y += 1) {
    const dy2 = rowShift[y];
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const i = rowOffset + x * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      let rr: number;
      let gg: number;
      let bb: number;
      if (m) {
        rr = r * m[0] + g * m[1] + b * m[2];
        gg = r * m[3] + g * m[4] + b * m[5];
        bb = r * m[6] + g * m[7] + b * m[8];
      } else {
        rr = r;
        gg = g;
        bb = b;
      }

      let outR = lutR[clamp255(rr) | 0];
      let outG = lutG[clamp255(gg) | 0];
      let outB = lutB[clamp255(bb) | 0];

      if (useVignette) {
        const dx = x * invW * 2 - 1;
        // Normalised diagonal distance: 0 in the centre, about 1.41 in the corners.
        const d = Math.sqrt(dx * dx + dy2);
        const edge = 1 - vignette * smoothstep(0.55, 1.35, d);
        outR = outR * edge;
        outG = outG * edge;
        outB = outB * edge;
      }

      data[i] = outR;
      data[i + 1] = outG;
      data[i + 2] = outB;
    }
  }

  return imageData;
}

/**
 * Filters a canvas in place. Used for slot previews (scaled) and full-size
 * export (unscaled), so both paths run exactly the same pixel code.
 */
export function filterCanvas(canvas: HTMLCanvasElement, filterId: FilterId): void {
  if (filterId === 'original') return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  applyFilter(imageData, filterId);
  ctx.putImageData(imageData, 0, 0);
}
