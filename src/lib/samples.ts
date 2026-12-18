/**
 * Cute illustrated sample photos used only for the frame gallery.
 * They are drawn with Canvas 2D, so adding a frame automatically gets a
 * preview without shipping extra image assets.
 */

interface SamplePalette {
  a: string;
  b: string;
  shirt: string;
  skin: string;
  hair: string;
  accent: string;
}

const PALETTES: SamplePalette[] = [
  { a: '#FFE7A8', b: '#FFAD82', shirt: '#2EC4B6', skin: '#F4C6A3', hair: '#3A2A25', accent: '#FFF8EC' },
  { a: '#C7E4FF', b: '#86B8F4', shirt: '#FF6B4A', skin: '#E7B08B', hair: '#1F2937', accent: '#FFE066' },
  { a: '#D7F3DD', b: '#84C9A0', shirt: '#FFC83D', skin: '#F2C4A0', hair: '#5B3A29', accent: '#FF8FA3' },
  { a: '#FDE0E6', b: '#F59CB3', shirt: '#7C6BFF', skin: '#C98E6B', hair: '#1B1B2F', accent: '#FFF1A8' },
  { a: '#E9DEFF', b: '#AE97F2', shirt: '#3BB273', skin: '#F4C6A3', hair: '#4A2E2A', accent: '#FFD166' },
  { a: '#FFF0C7', b: '#FFC08A', shirt: '#3B82F6', skin: '#D59B76', hair: '#26201E', accent: '#FFFFFF' },
  { a: '#D8F1F5', b: '#73C5D6', shirt: '#FF7A59', skin: '#F1C3A1', hair: '#3B2A26', accent: '#FFE066' },
  { a: '#FFE1CC', b: '#F09B7B', shirt: '#6C63FF', skin: '#EDB792', hair: '#2C1F1C', accent: '#C8F7DC' },
];

const sampleCache = new Map<number, HTMLCanvasElement[]>();

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.quadraticCurveTo(x + size * 0.2, y - size * 0.2, x + size, y);
  ctx.quadraticCurveTo(x + size * 0.2, y + size * 0.2, x, y + size);
  ctx.quadraticCurveTo(x - size * 0.2, y + size * 0.2, x - size, y);
  ctx.quadraticCurveTo(x - size * 0.2, y - size * 0.2, x, y - size);
  ctx.fill();
  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function createSampleShot(index: number): HTMLCanvasElement {
  const width = 480;
  const height = 600;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const palette = PALETTES[index % PALETTES.length];
  const variant = index % 6;

  // Background gradient and soft patterns.
  const gradient = ctx.createLinearGradient(0, 0, width * 0.35, height);
  gradient.addColorStop(0, palette.a);
  gradient.addColorStop(1, palette.b);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Big sun / halo behind the character.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.arc(240, 250, 176, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(372, 92, 46, 0, Math.PI * 2);
  ctx.fill();

  // Dotted confetti.
  const dots = [
    [54, 96, 8, 0.55],
    [102, 168, 5, 0.5],
    [420, 206, 7, 0.6],
    [60, 330, 6, 0.45],
    [430, 390, 9, 0.45],
    [402, 44, 5, 0.6],
    [142, 58, 4, 0.5],
  ];
  dots.forEach(([x, y, r, alpha], dotIndex) => {
    ctx.fillStyle = dotIndex % 2 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(32,36,51,0.25)';
    ctx.globalAlpha = alpha + 0.25;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // Wavy hill at the bottom.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.moveTo(0, 520);
  ctx.quadraticCurveTo(130, 450, 280, 505);
  ctx.quadraticCurveTo(400, 550, 480, 480);
  ctx.lineTo(480, 600);
  ctx.lineTo(0, 600);
  ctx.closePath();
  ctx.fill();

  // Balloons for some variants.
  if (variant === 1 || variant === 4) {
    const balloonX = variant === 1 ? 404 : 78;
    ctx.strokeStyle = 'rgba(32, 36, 51, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(balloonX, 232);
    ctx.quadraticCurveTo(balloonX - 20, 346, balloonX + 34, 470);
    ctx.stroke();
    ctx.fillStyle = variant === 1 ? '#FF6B4A' : '#FFC83D';
    ctx.beginPath();
    ctx.ellipse(balloonX, 176, 42, 54, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(balloonX - 14, 158, 10, 17, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hair at the back (bun or long hair).
  ctx.fillStyle = palette.hair;
  if (variant === 2) {
    ctx.beginPath();
    ctx.arc(240, 132, 42, 0, Math.PI * 2);
    ctx.fill();
  }
  if (variant === 3 || variant === 5) {
    roundedRect(ctx, 142, 250, 196, 210, 78);
    ctx.fill();
  }

  // Shoulders / shirt.
  ctx.fillStyle = palette.shirt;
  ctx.beginPath();
  ctx.moveTo(48, 600);
  ctx.quadraticCurveTo(64, 452, 190, 426);
  ctx.lineTo(290, 426);
  ctx.quadraticCurveTo(416, 452, 432, 600);
  ctx.closePath();
  ctx.fill();

  // Collar and simple shirt detail.
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(188, 426);
  ctx.quadraticCurveTo(240, 486, 292, 426);
  ctx.quadraticCurveTo(242, 456, 188, 426);
  ctx.fill();

  // Neck.
  ctx.fillStyle = palette.skin;
  roundedRect(ctx, 212, 368, 56, 78, 24);
  ctx.fill();

  // Ears.
  ctx.beginPath();
  ctx.arc(158, 280, 22, 0, Math.PI * 2);
  ctx.arc(322, 280, 22, 0, Math.PI * 2);
  ctx.fill();

  // Head.
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  ctx.ellipse(240, 276, 88, 100, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair on top.
  ctx.fillStyle = palette.hair;
  ctx.beginPath();
  ctx.ellipse(240, 238, 94, 82, 0, Math.PI, Math.PI * 2);
  ctx.quadraticCurveTo(300, 214, 318, 262);
  ctx.quadraticCurveTo(292, 226, 262, 222);
  ctx.quadraticCurveTo(200, 214, 166, 262);
  ctx.quadraticCurveTo(176, 232, 146, 238);
  ctx.closePath();
  ctx.fill();
  if (variant === 0 || variant === 4) {
    // Small side fringe.
    ctx.beginPath();
    ctx.ellipse(176, 232, 46, 28, -0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Party hat for some variants.
  if (variant === 1 || variant === 5) {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(240, 100);
    ctx.lineTo(308, 196);
    ctx.lineTo(172, 196);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = palette.shirt;
    ctx.beginPath();
    ctx.arc(240, 96, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(32,36,51,0.3)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(214, 150);
    ctx.lineTo(266, 150);
    ctx.moveTo(196, 178);
    ctx.lineTo(284, 178);
    ctx.stroke();
  }

  // Cheeks.
  ctx.fillStyle = 'rgba(255, 122, 120, 0.34)';
  ctx.beginPath();
  ctx.ellipse(190, 314, 20, 12, 0, 0, Math.PI * 2);
  ctx.ellipse(290, 314, 20, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (closed happy arcs for some, dots for others) and glasses.
  ctx.strokeStyle = palette.hair;
  ctx.fillStyle = palette.hair;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  const happyEyes = variant % 2 === 1;
  if (happyEyes) {
    [-44, 44].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(240 + dx, 282, 15, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    });
  } else {
    [-44, 44].forEach((dx) => {
      ctx.beginPath();
      ctx.ellipse(240 + dx, 282, 10, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(240 + dx - 3, 277, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.hair;
    });
  }
  // Eyebrows.
  ctx.lineWidth = 5;
  [-44, 44].forEach((dx) => {
    ctx.beginPath();
    ctx.moveTo(240 + dx - 13, 256);
    ctx.quadraticCurveTo(240 + dx, 249, 240 + dx + 13, 256);
    ctx.stroke();
  });

  if (variant === 2 || variant === 5) {
    ctx.strokeStyle = palette.hair;
    ctx.lineWidth = 6;
    [-44, 44].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(240 + dx, 283, 27, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(225, 283);
    ctx.lineTo(255, 283);
    ctx.stroke();
  }

  // Smile.
  const smileY = 328;
  if (variant % 3 === 0) {
    // Open smile.
    ctx.fillStyle = '#7A3B33';
    ctx.beginPath();
    ctx.moveTo(214, smileY - 4);
    ctx.quadraticCurveTo(240, smileY + 36, 266, smileY - 4);
    ctx.quadraticCurveTo(240, smileY + 4, 214, smileY - 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(220, smileY);
    ctx.quadraticCurveTo(240, smileY + 9, 260, smileY);
    ctx.quadraticCurveTo(240, smileY + 4, 220, smileY);
    ctx.fill();
  } else {
    ctx.strokeStyle = palette.hair;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(240, smileY - 8, 24, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
  }

  // Sparkle props near the face.
  drawStar(ctx, 76, 250, 18, 8, '#FFFFFF');
  drawSparkle(ctx, 396, 310, 17, '#FFFFFF');
  if (variant % 2 === 0) drawSparkle(ctx, 112, 412, 12, palette.accent);

  return canvas;
}

/** Returns (and caches) one illustrated sample photo per slot for the gallery. */
export function getSampleShots(count: number): HTMLCanvasElement[] {
  const cached = sampleCache.get(count);
  if (cached) return cached;
  const shots = Array.from({ length: count }, (_, index) => createSampleShot(index));
  sampleCache.set(count, shots);
  return shots;
}
