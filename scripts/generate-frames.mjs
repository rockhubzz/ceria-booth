// Generates the placeholder overlay PNGs from src/frames/frames.json.
// The app itself never runs this script. Run `npm run frames` after you edit
// a placeholder frame or add a frame that needs an overlay image.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const framesPath = path.join(root, 'src/frames/frames.json');
const outDir = path.join(root, 'public/frames');

const INK = '#202433';
const CREAM = '#FFF8EC';
const CORAL = '#FF6B4A';
const SUN = '#FFC83D';
const TEAL = '#2EC4B6';
const PINK = '#FF8FA3';
const LILAC = '#B79CFF';

const frames = JSON.parse(await readFile(framesPath, 'utf8'));
await mkdir(outDir, { recursive: true });

const r2 = (n) => Math.round(n * 100) / 100;

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function text(value, opts = {}) {
  const {
    x,
    y,
    size = 32,
    weight = 700,
    fill = INK,
    anchor = 'middle',
    spacing = 0,
    rotate = 0,
    family = 'DejaVu Sans',
    style = 'normal',
    stroke = null,
    strokeWidth = 0,
    opacity = 1,
  } = opts;
  const transform = rotate ? ` transform="rotate(${rotate} ${x} ${y})"` : '';
  const strokeAttr = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"` : '';
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" font-style="${style}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${spacing}" opacity="${opacity}"${strokeAttr}${transform}>${esc(value)}</text>`;
}

function star(cx, cy, outer, inner, points = 5, fill = SUN, stroke = null, strokeWidth = 0, rotate = -90) {
  const pts = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = ((rotate + (i * 180) / points) * Math.PI) / 180;
    pts.push(`${r2(cx + Math.cos(angle) * radius)},${r2(cy + Math.sin(angle) * radius)}`);
  }
  const strokeAttr = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"` : '';
  return `<polygon points="${pts.join(' ')}" fill="${fill}"${strokeAttr}/>`;
}

function sparkle(cx, cy, s, fill = SUN) {
  return `<path d="M ${cx} ${cy - s} Q ${cx + s * 0.18} ${cy - s * 0.18} ${cx + s} ${cy} Q ${cx + s * 0.18} ${cy + s * 0.18} ${cx} ${cy + s} Q ${cx - s * 0.18} ${cy + s * 0.18} ${cx - s} ${cy} Q ${cx - s * 0.18} ${cy - s * 0.18} ${cx} ${cy - s} Z" fill="${fill}"/>`;
}

function burst(cx, cy, outer, inner, points, fill, stroke = null, sw = 0) {
  return star(cx, cy, outer, inner, points, fill, stroke, sw, -90);
}

function rounded(slot, grow, bottom = grow, top = grow) {
  const x = r2(slot.x - grow);
  const y = r2(slot.y - top);
  const width = r2(slot.width + grow * 2);
  const height = r2(slot.height + top + bottom);
  return { x, y, width, height };
}

function slotTransform(slot) {
  if (!slot.rotation) return '';
  const cx = r2(slot.x + slot.width / 2);
  const cy = r2(slot.y + slot.height / 2);
  return ` transform="rotate(${slot.rotation} ${cx} ${cy})"`;
}

function slotMask(frame) {
  const { width, height, slots, slotRadius = 0 } = frame;
  const holes = slots
    .map(
      (slot) =>
        `<rect x="${slot.x}" y="${slot.y}" width="${slot.width}" height="${slot.height}" rx="${slotRadius}" fill="#000"${slotTransform(slot)}/>`,
    )
    .join('');
  return `<defs><mask id="windows" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>${holes}</mask></defs>`;
}

/** Draws photo-window borders. Everything in this group is hidden inside the photo windows. */
function maskedBorders(frame, { grow, bottom = grow, top = grow, colors, offset = 6, ringFill = '#FFFDF8', ringStroke = INK, ringWidth = 5 }) {
  const ringRx = (frame.slotRadius ?? 0) + Math.max(grow, top, bottom);
  let svg = '';
  frame.slots.forEach((slot, index) => {
    const shadow = rounded(slot, grow + offset, bottom + offset, top + offset);
    svg += `<rect x="${shadow.x}" y="${shadow.y}" width="${shadow.width}" height="${shadow.height}" rx="${ringRx + offset}" fill="${colors[index % colors.length]}"${slotTransform(slot)}/>`;
  });
  frame.slots.forEach((slot) => {
    const r = rounded(slot, grow, bottom, top);
    svg += `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${ringRx}" fill="${ringFill}" stroke="${ringStroke}" stroke-width="${ringWidth}"${slotTransform(slot)}/>`;
  });
  return `<g mask="url(#windows)">${svg}</g>`;
}

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function tape(cx, cy, angle, color, width = 138, height = 44) {
  const lines = [];
  for (let x = -width / 2 + 14; x < width / 2; x += 24) {
    lines.push(`<line x1="${x}" y1="${-height / 2 + 5}" x2="${x + 16}" y2="${height / 2 - 5}" stroke="#FFFFFF" stroke-opacity="0.42" stroke-width="5"/>`);
  }
  return `<g transform="translate(${cx} ${cy}) rotate(${angle})"><rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" rx="3" fill="${color}" opacity="0.9"/>${lines.join('')}</g>`;
}

function speechBubble(cx, cy, width, height, label, fill, angle, tail = 'left') {
  const tailX = tail === 'left' ? -width / 2 + 34 : width / 2 - 34;
  const tailDir = tail === 'left' ? -1 : 1;
  return `<g transform="translate(${cx} ${cy}) rotate(${angle})">
    <rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" rx="${height / 2}" fill="${fill}" stroke="${INK}" stroke-width="6"/>
    <path d="M ${tailX} ${height / 2 - 4} L ${tailX + tailDir * 30} ${height / 2 + 24} L ${tailX + tailDir * 34} ${height / 2 - 4} Z" fill="${fill}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <rect x="${tailX - 5}" y="${height / 2 - 11}" width="44" height="10" fill="${fill}"/>
    ${text(label, { x: 0, y: 9, size: Math.min(26, width / (label.length * 0.7)), weight: 800, fill: INK, spacing: 0.5, style: 'italic' })}
  </g>`;
}

function wrap(frame, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}">${slotMask(frame)}${body}</svg>`;
}

/* ------------------------------------------------------------------ */
/* 1. Strip Retro — 600×1800, 4 landscape shots                        */
/* ------------------------------------------------------------------ */
function designStripRetro(frame) {
  let body = '';
  // Warm dotted side rails
  const railDots = [];
  for (let y = 190; y < 1600; y += 34) {
    railDots.push(`<circle cx="24" cy="${y}" r="5" fill="${CORAL}" opacity="0.55"/><circle cx="576" cy="${y + 17}" r="5" fill="${TEAL}" opacity="0.55"/>`);
  }
  body += `<g mask="url(#windows)">${railDots.join('')}</g>`;

  // Top band with scalloped edge
  body += `<path d="M0 0 H600 V126 Q450 168 300 142 Q150 116 0 146 Z" fill="#1C8F88"/>`;
  body += `<path d="M0 136 Q150 108 300 134 Q450 160 600 118" fill="none" stroke="${SUN}" stroke-width="7" stroke-linecap="round"/>`;
  body += `<circle cx="532" cy="52" r="25" fill="${SUN}" stroke="${INK}" stroke-width="5"/>`;
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    body += `<line x1="${r2(532 + Math.cos(a) * 32)}" y1="${r2(52 + Math.sin(a) * 32)}" x2="${r2(532 + Math.cos(a) * 39)}" y2="${r2(52 + Math.sin(a) * 39)}" stroke="${SUN}" stroke-width="5" stroke-linecap="round"/>`;
  }
  body += text('MOMEN MANIS', { x: 272, y: 78, size: 56, weight: 800, fill: CREAM, spacing: 1.5 });
  body += text('PHOTOBOX  •  STRIP RETRO', { x: 272, y: 114, size: 18, weight: 700, fill: '#FFE2A8', spacing: 3.4 });

  // Photo window rings
  body += maskedBorders(frame, {
    grow: 10,
    colors: [CORAL, SUN, CORAL, SUN],
    offset: 5,
    ringFill: '#FFFDF8',
    ringStroke: INK,
    ringWidth: 5,
  });

  // Little corner stars that sit on the borders
  frame.slots.forEach((slot, index) => {
    const cx = index % 2 === 0 ? slot.x - 9 : slot.x + slot.width + 9;
    const cy = index % 2 === 0 ? slot.y - 9 : slot.y + slot.height + 9;
    body += `<circle cx="${cx}" cy="${cy}" r="24" fill="${index % 2 === 0 ? SUN : CORAL}" stroke="${INK}" stroke-width="4"/>`;
    body += star(cx, cy, 14, 6, 5, index % 2 === 0 ? INK : CREAM);
  });

  // Footer band
  body += `<path d="M0 1660 Q150 1628 300 1652 Q450 1676 600 1640 V1800 H0 Z" fill="${INK}"/>`;
  body += `<path d="M32 1688 Q150 1664 300 1682 Q450 1700 568 1674" fill="none" stroke="${TEAL}" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 14"/>`;
  body += text('CERIA BOOTH', { x: 300, y: 1732, size: 40, weight: 800, fill: CREAM, spacing: 6 });
  body += text('SIMPAN KENANGANNYA', { x: 300, y: 1764, size: 16, weight: 700, fill: SUN, spacing: 4 });
  body += sparkle(96, 1736, 17, CORAL) + sparkle(504, 1736, 17, TEAL);
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* 2. Konfeti Ceria — 1200×1800, 4 portrait shots in a 2×2 grid        */
/* ------------------------------------------------------------------ */
function designConfetti(frame) {
  const rand = rng(4);
  const confettiColors = [CORAL, SUN, TEAL, '#7C6BFF', '#FF9DB0', '#45B7E8'];
  let bg = '';
  bg += `<circle cx="-20" cy="-10" r="260" fill="${SUN}" opacity="0.55"/>`;
  bg += `<circle cx="1220" cy="1810" r="290" fill="${TEAL}" opacity="0.32"/>`;
  for (let i = 0; i < 150; i += 1) {
    const x = r2(rand() * frame.width);
    const y = r2(rand() * frame.height);
    const color = confettiColors[Math.floor(rand() * confettiColors.length)];
    const kind = Math.floor(rand() * 3);
    const angle = Math.round(rand() * 180);
    if (kind === 0) {
      bg += `<rect x="${x}" y="${y}" width="${r2(12 + rand() * 12)}" height="${r2(6 + rand() * 5)}" rx="3" fill="${color}" transform="rotate(${angle} ${x} ${y})" opacity="0.85"/>`;
    } else if (kind === 1) {
      bg += `<circle cx="${x}" cy="${y}" r="${r2(4 + rand() * 6)}" fill="${color}" opacity="0.8"/>`;
    } else {
      bg += `<path d="M${x} ${y} q 10 -12 20 0 t 20 0" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" opacity="0.75"/>`;
    }
  }
  let body = `<g mask="url(#windows)">${bg}`;
  // Borders inside the mask group
  body += '</g>';
  body += maskedBorders(frame, {
    grow: 24,
    colors: [SUN, TEAL, CORAL, '#7C6BFF'],
    offset: 10,
    ringFill: '#FFFDF8',
    ringStroke: INK,
    ringWidth: 6,
  });

  // Washi tape corners
  const tapeColors = [CORAL, TEAL, SUN, '#7C6BFF'];
  frame.slots.forEach((slot, index) => {
    body += tape(slot.x + 12, slot.y + 6, -38, tapeColors[index % tapeColors.length], 122, 38);
    body += tape(slot.x + slot.width - 12, slot.y + 6, 38, tapeColors[(index + 2) % tapeColors.length], 122, 38);
  });

  // Header
  body += `<g transform="rotate(-2 600 98)">`;
  body += `<rect x="232" y="32" width="720" height="114" rx="57" fill="${SUN}" stroke="${INK}" stroke-width="7"/>`;
  body += `<rect x="246" y="44" width="692" height="90" rx="45" fill="none" stroke="#FFF4C9" stroke-width="4" stroke-dasharray="2 16" stroke-linecap="round"/>`;
  body += text('HARI SERU!', { x: 592, y: 112, size: 84, weight: 800, fill: INK, spacing: 2 });
  body += '</g>';
  body += text('EMPAT MOMEN, SATU CETAKAN', { x: 600, y: 163, size: 19, weight: 700, fill: '#6B4135', spacing: 3.4 });
  // 4 FOTO badge
  body += `<g transform="rotate(8 1052 88)"><circle cx="1052" cy="88" r="58" fill="${CORAL}" stroke="${INK}" stroke-width="6"/>${text('4', { x: 1052, y: 94, size: 48, weight: 800, fill: CREAM })}${text('FOTO', { x: 1052, y: 120, size: 17, weight: 800, fill: CREAM, spacing: 2 })}</g>`;
  body += sparkle(138, 78, 26, TEAL) + sparkle(176, 122, 13, CORAL);

  // Footer
  body += `<rect x="348" y="1688" width="504" height="78" rx="39" fill="${INK}"/>`;
  body += text('CERIA BOOTH', { x: 600, y: 1737, size: 28, weight: 800, fill: CREAM, spacing: 5 });
  body += star(286, 1728, 22, 10, 5, CORAL) + star(914, 1728, 22, 10, 5, TEAL);
  body += sparkle(228, 1718, 13, SUN) + sparkle(972, 1718, 13, SUN);
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* 3. Pesta Warna — 1200×1800, 6 landscape shots in a 2×3 grid         */
/* ------------------------------------------------------------------ */
function designMemphis(frame) {
  const NAVY = '#1D2B53';
  let body = '';
  // Background pattern lanes, clipped away from photos
  let bg = '';
  // dot grid top-right and bottom-left
  for (let y = 36; y < 170; y += 26) {
    for (let x = 936; x < 1170; x += 26) {
      bg += `<circle cx="${x}" cy="${y}" r="4.5" fill="${NAVY}" opacity="0.26"/>`;
    }
  }
  for (let y = 1660; y < 1780; y += 26) {
    for (let x = 40; x < 310; x += 26) {
      bg += `<circle cx="${x}" cy="${y}" r="4.5" fill="${CORAL}" opacity="0.4"/>`;
    }
  }
  body += `<g mask="url(#windows)">${bg}</g>`;

  // Side zigzags + shapes
  body += `<path d="M34 240 l 16 -18 l 0 36 l 16 -18 l 0 36 l 16 -18" fill="none" stroke="${CORAL}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  body += `<path d="M34 900 l 16 -18 l 0 36 l 16 -18 l 0 36 l 16 -18" fill="none" stroke="${TEAL}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  body += `<path d="M1166 240 l -16 -18 l 0 36 l -16 -18 l 0 36 l -16 -18" fill="none" stroke="${TEAL}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  body += `<path d="M1166 900 l -16 -18 l 0 36 l -16 -18 l 0 36 l -16 -18" fill="none" stroke="${SUN}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;

  body += maskedBorders(frame, {
    grow: 16,
    colors: [CORAL, TEAL, SUN, '#6C63FF', CORAL, TEAL],
    offset: 9,
    ringFill: '#FFFDF8',
    ringStroke: NAVY,
    ringWidth: 7,
  });

  // Number stickers on the borders
  frame.slots.forEach((slot, index) => {
    const cx = slot.x - 9;
    const cy = slot.y - 9;
    const color = [SUN, CORAL, TEAL, SUN, '#6C63FF', CORAL][index];
    body += `<circle cx="${cx}" cy="${cy}" r="29" fill="${color}" stroke="${NAVY}" stroke-width="5"/>`;
    body += text(String(index + 1).padStart(2, '0'), { x: cx, y: cy + 9, size: 24, weight: 800, fill: index === 2 || index === 3 ? NAVY : CREAM });
  });

  // Header
  body += text('CERIA BOOTH MEMPERSEMBAHKAN', { x: 600, y: 44, size: 18, weight: 700, fill: NAVY, spacing: 4.5, opacity: 0.8 });
  body += text('PESTA WARNA', { x: 605, y: 124, size: 88, weight: 800, fill: CORAL, spacing: 1 });
  body += text('PESTA WARNA', { x: 600, y: 119, size: 88, weight: 800, fill: NAVY, spacing: 1 });
  body += `<path d="M 338 140 l 28 -13 l 26 13 l 28 -13 l 26 13 l 28 -13 l 26 13 l 28 -13 l 26 13 l 28 -13 l 26 13 l 28 -13" fill="none" stroke="${TEAL}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  // top-left circle badge
  body += `<g transform="rotate(-9 112 94)"><circle cx="112" cy="94" r="54" fill="${TEAL}" stroke="${NAVY}" stroke-width="6"/>${text('6', { x: 112, y: 102, size: 48, weight: 800, fill: CREAM })}${text('FOTO', { x: 112, y: 126, size: 16, weight: 800, fill: CREAM, spacing: 2 })}</g>`;
  // top-right memphis shapes
  body += `<circle cx="1084" cy="92" r="44" fill="${SUN}" stroke="${NAVY}" stroke-width="6"/>`;
  body += `<path d="M 1084 48 A 44 44 0 0 1 1084 136 Z" fill="${CORAL}"/>`;
  body += `<path d="M 984 148 l 28 -24 l 28 24 Z" fill="${TEAL}" stroke="${NAVY}" stroke-width="5" stroke-linejoin="round"/>`;
  body += `<circle cx="1000" cy="66" r="12" fill="none" stroke="${NAVY}" stroke-width="6"/>`;

  // Footer
  body += `<path d="M 358 1724 q 16 -20 32 0 t 32 0" fill="none" stroke="${TEAL}" stroke-width="8" stroke-linecap="round"/>`;
  body += text('CERIA BOOTH', { x: 600, y: 1722, size: 34, weight: 800, fill: NAVY, spacing: 5.5 });
  body += text('06 KENANGAN  •  SATU LEMBAR', { x: 600, y: 1758, size: 17, weight: 700, fill: '#5A4D3A', spacing: 3.2 });
  body += star(836, 1710, 24, 11, 5, CORAL, NAVY, 4);
  body += `<circle cx="880" cy="1746" r="11" fill="${SUN}" stroke="${NAVY}" stroke-width="5"/>`;
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* 4. Buku Tempel — 1200×1800, 6 rotated polaroids                     */
/* ------------------------------------------------------------------ */
function designScrapbook(frame) {
  const PAPER = '#FFFDF7';
  const FOREST = '#283A33';
  const captions = ['senyum!', 'seru!', 'manis!', 'ketawa!', 'ceria!', 'kenangan'];
  const tapeColors = [CORAL, SUN, TEAL, LILAC, PINK, '#6CBF84'];

  // faint grid paper lines, clipped under the polaroids
  let grid = '';
  for (let x = 30; x < frame.width; x += 44) {
    grid += `<line x1="${x}" y1="0" x2="${x}" y2="${frame.height}" stroke="#FFFFFF" stroke-width="2" opacity="0.55"/>`;
  }
  for (let y = 24; y < frame.height; y += 44) {
    grid += `<line x1="0" y1="${y}" x2="${frame.width}" y2="${y}" stroke="#FFFFFF" stroke-width="2" opacity="0.55"/>`;
  }
  let masked = grid;
  frame.slots.forEach((slot) => {
    const shadow = rounded(slot, 14, 58, 14);
    masked += `<rect x="${shadow.x + 7}" y="${shadow.y + 9}" width="${shadow.width}" height="${shadow.height}" rx="8" fill="${FOREST}" opacity="0.2"${slotTransform(slot)}/>`;
  });
  frame.slots.forEach((slot, index) => {
    const outer = rounded(slot, 14, 58, 14);
    masked += `<rect x="${outer.x}" y="${outer.y}" width="${outer.width}" height="${outer.height}" rx="8" fill="${PAPER}" stroke="${FOREST}" stroke-width="4"${slotTransform(slot)}/>`;
    // thin inner border around the photo opening
    masked += `<rect x="${slot.x - 4}" y="${slot.y - 4}" width="${slot.width + 8}" height="${slot.height + 8}" rx="${(frame.slotRadius ?? 0) + 4}" fill="none" stroke="${FOREST}" stroke-width="3"${slotTransform(slot)}/>`;
    const cx = slot.x + slot.width / 2;
    const cy = slot.y + slot.height + 43;
    const capX = slot.rotation < 0 ? cx - 30 : cx + 20;
    masked += text(captions[index], {
      x: capX,
      y: cy,
      size: 31,
      weight: 700,
      fill: '#3D4E46',
      family: 'DejaVu Serif',
      style: 'italic',
      rotate: slot.rotation,
    });
    masked += `<circle cx="${r2(capX + (slot.rotation < 0 ? 126 : 126))}" cy="${cy - 8}" r="6" fill="${index % 2 === 0 ? CORAL : TEAL}"${slotTransform({ ...slot, x: 0, y: 0, rotation: 0 })}/>`;
  });

  let body = `<g mask="url(#windows)">${masked}</g>`;

  // Washi tape over the top of each polaroid
  frame.slots.forEach((slot, index) => {
    const cx = slot.x + slot.width / 2 + (index % 2 === 0 ? -14 : 16);
    const cy = slot.y - 7;
    const angle = slot.rotation + (index % 2 === 0 ? -4 : 4);
    body += tape(cx, cy, angle, tapeColors[index % tapeColors.length], 148, 42);
  });

  // Header
  body += text('CERIA BOOTH', { x: 600, y: 34, size: 17, weight: 700, fill: '#50665C', spacing: 6 });
  body += text('Buku Kenangan', { x: 600, y: 90, size: 64, weight: 700, fill: FOREST, family: 'DejaVu Serif', style: 'italic' });
  body += `<path d="M 362 106 q 60 14 120 2 t 120 2 t 120 -2 t 120 4" fill="none" stroke="${CORAL}" stroke-width="6" stroke-linecap="round"/>`;
  body += text('tempel momen, simpan cerita', { x: 600, y: 136, size: 21, weight: 400, fill: '#4A5D53', family: 'DejaVu Serif', style: 'italic' });
  // tiny doodles around header
  body += sparkle(238, 82, 22, SUN) + sparkle(962, 86, 22, TEAL);
  body += `<path d="M 196 112 q 10 -14 20 0" fill="none" stroke="${CORAL}" stroke-width="5" stroke-linecap="round"/>`;
  body += `<path d="M 984 112 q 10 -14 20 0" fill="none" stroke="${CORAL}" stroke-width="5" stroke-linecap="round"/>`;

  // Footer
  body += `<path d="M 360 1732 q 40 -22 80 0 t 80 0 t 80 0" fill="none" stroke="${TEAL}" stroke-width="6" stroke-linecap="round" opacity="0.6"/>`;
  body += text('ceria booth  •  dibuat dengan sepenuh hati', { x: 600, y: 1750, size: 24, weight: 700, fill: FOREST, family: 'DejaVu Serif', style: 'italic' });
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* 5. Komik Pop — 1200×1800, 8 landscape shots in a 2×4 grid           */
/* ------------------------------------------------------------------ */
function designComic(frame) {
  const COMIC_INK = '#111827';
  const COMIC_RED = '#FF5A3C';
  const COMIC_YELLOW = '#FFD83D';
  let body = '';

  // Halftone dots at corners + burst behind header
  let bg = '';
  for (let y = 1690; y < 1800; y += 22) {
    for (let x = 22; x < 220; x += 22) {
      const row = Math.round((y - 1690) / 22);
      bg += `<circle cx="${x + (row % 2) * 11}" cy="${y}" r="${r2(3 + (y - 1680) / 40)}" fill="${COMIC_RED}" opacity="0.35"/>`;
    }
  }
  body += `<g mask="url(#windows)">${bg}</g>`;

  // Outer comic panel line
  body += `<rect x="16" y="16" width="${frame.width - 32}" height="${frame.height - 32}" rx="26" fill="none" stroke="${COMIC_INK}" stroke-width="7"/>`;

  body += maskedBorders(frame, {
    grow: 14,
    colors: [COMIC_RED, COMIC_YELLOW, TEAL, LILAC, COMIC_RED, COMIC_YELLOW, TEAL, LILAC],
    offset: 9,
    ringFill: '#FFFDF8',
    ringStroke: COMIC_INK,
    ringWidth: 8,
  });

  // Wide comic burst (kept above the photo windows) + title
  const burstPts = [];
  for (let i = 0; i < 32; i += 1) {
    const angle = (-Math.PI / 2) + (i * Math.PI) / 16;
    const outer = i % 2 === 0;
    const rx = outer ? 264 : 210;
    const ry = outer ? 98 : 74;
    burstPts.push(`${r2(600 + Math.cos(angle) * rx)},${r2(90 + Math.sin(angle) * ry)}`);
  }
  body += `<polygon points="${burstPts.join(' ')}" fill="${COMIC_YELLOW}" stroke="${COMIC_INK}" stroke-width="7" stroke-linejoin="round"/>`;
  body += text('SO FUN!', { x: 606, y: 125, size: 88, weight: 800, fill: COMIC_INK, style: 'italic', spacing: 1 });
  body += text('SO FUN!', { x: 598, y: 119, size: 88, weight: 800, fill: COMIC_RED, style: 'italic', spacing: 1, stroke: COMIC_INK, strokeWidth: 5 });
  body += text('SO FUN!', { x: 598, y: 119, size: 88, weight: 800, fill: COMIC_RED, style: 'italic', spacing: 1 });

  // Header mini bubbles
  body += speechBubble(152, 96, 170, 64, '8 FOTO!', '#FFFFFF', -9, 'left');
  body += speechBubble(1052, 100, 150, 62, 'WOW!', TEAL, 8, 'right');
  body += star(902, 46, 22, 10, 5, COMIC_RED, COMIC_INK, 5);

  // Gap speech bubbles
  body += speechBubble(78, 539, 152, 56, 'HAHA!', COMIC_YELLOW, -6, 'left');
  body += speechBubble(1122, 539, 178, 56, 'CILUKBA!', TEAL, 6, 'right');
  body += speechBubble(78, 897, 150, 56, 'YEAH!', PINK, -5, 'left');
  body += speechBubble(1122, 897, 138, 56, 'WOW!', '#FFFFFF', 7, 'right');
  body += speechBubble(78, 1255, 144, 56, 'KEREN!', COMIC_RED, -6, 'left');
  body += speechBubble(1122, 1255, 146, 56, 'SERU!', LILAC, 6, 'right');

  // Footer
  body += `<rect x="164" y="1676" width="872" height="80" rx="14" fill="${COMIC_INK}"/>`;
  body += `<rect x="176" y="1688" width="848" height="56" rx="8" fill="none" stroke="${COMIC_YELLOW}" stroke-width="3" stroke-dasharray="14 10"/>`;
  body += text('CERIA BOOTH  •  8 FOTO  •  HARI SERU!', { x: 600, y: 1727, size: 28, weight: 800, fill: COMIC_YELLOW, spacing: 2.4, style: 'italic' });
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* 6. Strip Pesta — 600×1800, 8 portrait shots in a 2×4 grid           */
/* ------------------------------------------------------------------ */
function designStripParty(frame) {
  const NIGHT = '#191B4F';
  const rand = rng(8);
  const bulbColors = [CORAL, SUN, TEAL, PINK, LILAC];
  let body = '';

  // Stars across the whole canvas (clipped out of windows)
  let stars = '';
  for (let i = 0; i < 90; i += 1) {
    const x = r2(rand() * 600);
    const y = r2(rand() * 1800);
    const r = r2(1.5 + rand() * 2.6);
    stars += `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" opacity="${r2(0.35 + rand() * 0.55)}"/>`;
  }
  stars += sparkle(88, 230, 13, '#FFE27A') + sparkle(540, 600, 11, '#FFFFFF') + sparkle(58, 780, 10, '#FFE27A');
  stars += sparkle(548, 1120, 10, '#FFFFFF') + sparkle(64, 1400, 12, '#FFE27A') + sparkle(544, 1500, 9, '#FFFFFF');
  body += `<g mask="url(#windows)">${stars}</g>`;

  // Crescent moon top right
  body += `<g mask="url(#windows)"><circle cx="530" cy="82" r="34" fill="#FFE27A"/><circle cx="545" cy="72" r="30" fill="#2B2D6E"/></g>`;

  body += maskedBorders(frame, {
    grow: 10,
    colors: [SUN, '#FF6B8B', TEAL, LILAC],
    offset: 6,
    ringFill: '#FFFDF8',
    ringStroke: NIGHT,
    ringWidth: 5,
  });

  // Star stickers on the border corners
  frame.slots.forEach((slot, index) => {
    const left = index % 2 === 0;
    const cx = left ? slot.x - 3 : slot.x + slot.width + 3;
    const cy = left ? slot.y - 3 : slot.y + slot.height + 3;
    body += `<circle cx="${cx}" cy="${cy}" r="18" fill="${bulbColors[index % bulbColors.length]}" stroke="${NIGHT}" stroke-width="4"/>`;
    body += star(cx, cy, 10, 4.5, 5, NIGHT);
  });

  // String lights in the header
  body += `<path d="M -8 22 Q 150 86 300 40 T 608 26" fill="none" stroke="${SUN}" stroke-width="4" stroke-linecap="round"/>`;
  const bulbs = [
    [54, 38, CORAL],
    [126, 57, SUN],
    [204, 62, TEAL],
    [284, 46, PINK],
    [364, 37, SUN],
    [444, 35, LILAC],
    [530, 32, CORAL],
  ];
  bulbs.forEach(([x, y, color]) => {
    body += `<rect x="${x - 6}" y="${y - 4}" width="12" height="10" rx="2" fill="${NIGHT}" stroke="${SUN}" stroke-width="2"/>`;
    body += `<ellipse cx="${x}" cy="${y + 15}" rx="11" ry="15" fill="${color}"/>`;
    body += `<ellipse cx="${x - 3}" cy="${y + 11}" rx="3" ry="4" fill="#FFFFFF" opacity="0.45"/>`;
  });

  // Header title with offset shadow
  body += text('PESTA KITA', { x: 304, y: 120, size: 64, weight: 800, fill: '#FF6B8B', spacing: 2.5 });
  body += text('PESTA KITA', { x: 300, y: 116, size: 64, weight: 800, fill: '#FFE27A', spacing: 2.5 });
  body += text('8 FOTO  •  1 MALAM SERU', { x: 300, y: 148, size: 16, weight: 700, fill: '#CFE0FF', spacing: 3.6 });
  body += sparkle(74, 112, 15, '#FFFFFF') + sparkle(526, 118, 15, '#FFFFFF');

  // Footer
  body += `<path d="M 0 1668 Q 150 1640 300 1662 Q 450 1684 600 1652 V 1800 H 0 Z" fill="${NIGHT}"/>`;
  body += sparkle(96, 1720, 15, SUN) + sparkle(504, 1720, 15, TEAL);
  body += text('CERIA BOOTH', { x: 300, y: 1730, size: 38, weight: 800, fill: '#FFF6D6', spacing: 6 });
  body += text('SIMPAN MALAM INI', { x: 300, y: 1764, size: 15, weight: 700, fill: SUN, spacing: 4.2 });
  return wrap(frame, body);
}

/* ------------------------------------------------------------------ */
/* Generic fallback: works for any new frame with no custom design     */
/* ------------------------------------------------------------------ */
function designGeneric(frame) {
  let body = `<rect x="18" y="18" width="${frame.width - 36}" height="${frame.height - 36}" rx="30" fill="none" stroke="${INK}" stroke-width="10"/>`;
  body += maskedBorders(frame, {
    grow: 12,
    colors: [CORAL, TEAL, SUN],
    offset: 6,
    ringFill: '#FFFDF8',
    ringStroke: INK,
    ringWidth: 5,
  });
  body += text(frame.name.toUpperCase(), { x: frame.width / 2, y: 74, size: Math.min(54, frame.width / (frame.name.length * 0.72)), weight: 800, fill: INK, spacing: 2 });
  return wrap(frame, body);
}

const designs = {
  'strip-retro-4': designStripRetro,
  'classic-confetti-4': designConfetti,
  'classic-memphis-6': designMemphis,
  'classic-scrapbook-6': designScrapbook,
  'classic-comic-8': designComic,
  'strip-party-8': designStripParty,
};

for (const frame of frames) {
  if (!frame.overlay) {
    console.log(`skip ${frame.id}: no overlay path`);
    continue;
  }
  const design = designs[frame.id] ?? designGeneric;
  const svg = design(frame);
  const outPath = path.join(root, 'public', frame.overlay);
  await mkdir(path.dirname(outPath), { recursive: true });
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(outPath);

  // Sanity check: the middle of the first photo window must be transparent.
  const first = frame.slots[0];
  const { data, info } = await sharp(outPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Math.floor(first.x + first.width / 2);
  const py = Math.floor(first.y + first.height / 2);
  const alpha = data[(py * info.width + px) * 4 + 3];
  if (info.width !== frame.width || info.height !== frame.height || alpha !== 0) {
    throw new Error(`Overlay check failed for ${frame.id}: ${info.width}x${info.height}, center alpha ${alpha}`);
  }
  console.log(`✓ ${frame.id}: ${info.width}×${info.height}, ${frame.slots.length} transparent windows`);
}
