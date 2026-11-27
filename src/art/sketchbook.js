// Procedural hand-drawn sketchbook, boiling-line ink, watercolor washes & soft real-painting parallax
// Inspired by ttn.brk ("малюю в стіл"): fineliner, graphite, watercolor & ink-wash

import { getArtImage } from './assets.js';

const PAPER_SIZE = 256;
const INK_DARK = '#26211e';
const softBackdropCache = new Map();

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return { r: 120, g: 112, b: 104 };
  let h = hex.replace('#', '').trim();
  if (h.length === 3) {
    h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  }
  const num = parseInt(h, 16);
  if (Number.isNaN(num)) return { r: 120, g: 112, b: 104 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function mixColors(mutedHex, vividHex, t, alpha = 1) {
  const k = clamp(t, 0, 1);
  const a = hexToRgb(mutedHex);
  const b = hexToRgb(vividHex);
  const r = Math.round(a.r + (b.r - a.r) * k);
  const g = Math.round(a.g + (b.g - a.g) * k);
  const bl = Math.round(a.b + (b.b - a.b) * k);
  return alpha < 1 ? `rgba(${r},${g},${bl},${alpha})` : `rgb(${r},${g},${bl})`;
}

function satProgress(saturation) {
  return clamp((saturation - 0.22) / 0.78, 0, 1);
}

function makeOffscreenCanvas(w, h) {
  const c =
    typeof document !== 'undefined'
      ? document.createElement('canvas')
      : new OffscreenCanvas(w, h);
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Pre-bakes a feathered watercolor-edge color canvas + desaturated sepia-graphite canvas
 * once per backdrop painting so per-frame saturation crossfades stay >= 60 FPS.
 */
function getSoftBackdropPair(id) {
  if (softBackdropCache.has(id)) return softBackdropCache.get(id);
  const img = getArtImage('originals', id);
  if (!img) return null;

  const maxDim = 420;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(32, Math.round(img.naturalWidth * scale));
  const h = Math.max(32, Math.round(img.naturalHeight * scale));

  // Color feathered canvas
  const colorCanvas = makeOffscreenCanvas(w, h);
  const cctx = colorCanvas.getContext('2d');
  cctx.drawImage(img, 0, 0, w, h);

  // Feathered elliptical vignette mask so artworks melt softly into cream paper
  const maskCanvas = makeOffscreenCanvas(w, h);
  const mctx = maskCanvas.getContext('2d');
  mctx.save();
  mctx.translate(w * 0.5, h * 0.5);
  mctx.scale(1, h / w);
  const r = w * 0.5;
  const grad = mctx.createRadialGradient(0, 0, r * 0.22, 0, 0, r * 0.96);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.62, 'rgba(0,0,0,0.72)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  mctx.fillStyle = grad;
  mctx.beginPath();
  mctx.arc(0, 0, r, 0, Math.PI * 2);
  mctx.fill();
  mctx.restore();

  cctx.globalCompositeOperation = 'destination-in';
  cctx.drawImage(maskCanvas, 0, 0);
  cctx.globalCompositeOperation = 'source-over';

  // One-time sepia/graphite desaturated twin
  const grayCanvas = makeOffscreenCanvas(w, h);
  const gctx = grayCanvas.getContext('2d');
  gctx.drawImage(colorCanvas, 0, 0);
  const imgData = gctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const lum = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    // Warm pencil/sepia paper tone
    d[i] = clamp(lum * 1.03 + 6, 0, 255);
    d[i + 1] = clamp(lum * 0.99 + 2, 0, 255);
    d[i + 2] = clamp(lum * 0.91 - 4, 0, 255);
  }
  gctx.putImageData(imgData, 0, 0);

  const pair = { colorCanvas, grayCanvas, w, h };
  softBackdropCache.set(id, pair);
  return pair;
}

function drawSoftPaintingWash(ctx, id, dx, dy, dw, dh, saturation, baseAlpha = 0.28) {
  const pair = getSoftBackdropPair(id);
  if (!pair) return;
  const t = satProgress(saturation);
  ctx.save();
  if (t < 0.98) {
    ctx.globalAlpha = baseAlpha * (1 - t * 0.72);
    ctx.drawImage(pair.grayCanvas, dx, dy, dw, dh);
  }
  if (t > 0.02) {
    ctx.globalAlpha = baseAlpha * (0.12 + t * 0.88);
    ctx.drawImage(pair.colorCanvas, dx, dy, dw, dh);
  }
  ctx.restore();
}

/**
 * Creates a pre-baked 256x256 offscreen cream watercolor paper grain canvas.
 */
export function createPaperPattern(ctx) {
  const canvas = makeOffscreenCanvas(PAPER_SIZE, PAPER_SIZE);
  const pctx = canvas.getContext('2d');

  pctx.fillStyle = '#f5efe1';
  pctx.fillRect(0, 0, PAPER_SIZE, PAPER_SIZE);

  const img = pctx.getImageData(0, 0, PAPER_SIZE, PAPER_SIZE);
  const data = img.data;
  for (let y = 0; y < PAPER_SIZE; y++) {
    for (let x = 0; x < PAPER_SIZE; x++) {
      const idx = (y * PAPER_SIZE + x) * 4;
      const n1 = hash01(x * 0.73 + y * 19.31);
      const n2 = hash01(Math.floor(x / 2) * 5.17 + Math.floor(y / 2) * 11.43);
      const tooth = (n1 - 0.5) * 9 + (n2 - 0.5) * 6;
      data[idx] = clamp(data[idx] + tooth, 0, 255);
      data[idx + 1] = clamp(data[idx + 1] + tooth - 1, 0, 255);
      data[idx + 2] = clamp(data[idx + 2] + tooth - 3, 0, 255);
    }
  }
  pctx.putImageData(img, 0, 0);

  pctx.lineCap = 'round';
  for (let i = 0; i < 95; i++) {
    const x = hash01(i * 3.1 + 1) * PAPER_SIZE;
    const y = hash01(i * 7.7 + 2) * PAPER_SIZE;
    const len = 4 + hash01(i * 5.3 + 3) * 11;
    const ang = hash01(i * 11.9 + 4) * Math.PI * 2;
    pctx.strokeStyle =
      i % 3 === 0 ? 'rgba(170, 152, 126, 0.08)' : 'rgba(255, 252, 244, 0.14)';
    pctx.lineWidth = 0.7;
    pctx.beginPath();
    pctx.moveTo(x, y);
    pctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    pctx.stroke();
  }

  for (let i = 0; i < 45; i++) {
    const x = hash01(i * 13.7 + 9) * PAPER_SIZE;
    const y = hash01(i * 17.3 + 5) * PAPER_SIZE;
    pctx.fillStyle = 'rgba(138, 120, 96, 0.07)';
    pctx.fillRect(x, y, 1.2, 1.2);
  }

  void ctx;
  return canvas;
}

/**
 * Returns 0 | 1 | 2 at ~6 Hz for hand-drawn boiling-line animation.
 */
export function getWobbleFrame(timeMs) {
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  return ((Math.floor(t / 166.67) % 3) + 3) % 3;
}

/**
 * Draws a hand-drawn wobbly fineliner/pencil line between (x1, y1) and (x2, y2).
 */
export function drawInkLine(ctx, x1, y1, x2, y2, opts = {}) {
  const {
    color = INK_DARK,
    width = 1.6,
    wobble = 1.25,
    dashed = false,
    alpha = 1,
    seed = 1,
    timeMs,
    frame,
  } = opts;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return;

  const wFrame = frame !== undefined ? frame : timeMs !== undefined ? getWobbleFrame(timeMs) : 0;
  const nx = -dy / len;
  const ny = dx / len;
  const steps = clamp(Math.ceil(len / 16), 2, 22);

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (dashed) {
    ctx.setLineDash(Array.isArray(dashed) ? dashed : [6, 5]);
  }

  ctx.beginPath();
  const s0 = (hash01(seed * 17.3 + wFrame * 41.7) - 0.5) * wobble * 0.45;
  ctx.moveTo(x1 + nx * s0, y1 + ny * s0);

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const endFade = i === steps ? 0.35 : 1;
    const jitter =
      (hash01(seed * 31.7 + i * 13.1 + wFrame * 59.3) - 0.5) * 2 * wobble * endFade;
    ctx.lineTo(x1 + dx * t + nx * jitter, y1 + dy * t + ny * jitter);
  }

  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a hand-drawn wobbly rectangle with optional fill, stroke, and roughness.
 */
export function drawInkRect(ctx, x, y, w, h, opts = {}) {
  const {
    fill = null,
    stroke = INK_DARK,
    width = 1.7,
    lineWidth,
    roughness,
    wobble = 1.5,
    alpha = 1,
    fillAlpha = 1,
    strokeAlpha = 1,
    dashed = false,
    seed = 1,
    timeMs,
    overshoot = 1.8,
  } = opts;

  const strokeW = lineWidth !== undefined ? lineWidth : width;
  const rough = roughness !== undefined ? roughness : wobble;
  const wFrame = timeMs !== undefined ? getWobbleFrame(timeMs) : 0;

  const c = (idx) => (hash01(seed * 23.1 + idx * 7.9 + wFrame * 37.3) - 0.5) * rough;
  const p0 = { x: x + c(0), y: y + c(1) };
  const p1 = { x: x + w + c(2), y: y + c(3) };
  const p2 = { x: x + w + c(4), y: y + h + c(5) };
  const p3 = { x: x + c(6), y: y + h + c(7) };

  if (fill && fill !== 'none') {
    ctx.save();
    ctx.globalAlpha *= alpha * fillAlpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo((p0.x + p1.x) * 0.5, p0.y + c(8), p1.x, p1.y);
    ctx.quadraticCurveTo(p1.x + c(9), (p1.y + p2.y) * 0.5, p2.x, p2.y);
    ctx.quadraticCurveTo((p2.x + p3.x) * 0.5, p2.y + c(10), p3.x, p3.y);
    ctx.quadraticCurveTo(p3.x + c(11), (p3.y + p0.y) * 0.5, p0.x, p0.y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  if (stroke && stroke !== 'none') {
    const lineOpts = {
      color: stroke,
      width: strokeW,
      wobble: rough,
      dashed,
      alpha: alpha * strokeAlpha,
      frame: wFrame,
    };
    const ov = dashed ? 0 : overshoot;
    drawInkLine(ctx, p0.x - ov, p0.y, p1.x + ov, p1.y, { ...lineOpts, seed: seed + 1 });
    drawInkLine(ctx, p1.x, p1.y - ov, p2.x, p2.y + ov, { ...lineOpts, seed: seed + 2 });
    drawInkLine(ctx, p2.x + ov, p2.y, p3.x - ov, p3.y, { ...lineOpts, seed: seed + 3 });
    drawInkLine(ctx, p3.x, p3.y + ov, p0.x, p0.y - ov, { ...lineOpts, seed: seed + 4 });
  }
}

function traceOrganicEllipse(ctx, x, y, rx, ry, lobes, wobble, seed, rotation) {
  const pts = [];
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rotation;
    const radScale = 1 + (hash01(seed * 19.7 + i * 5.3) - 0.5) * 2 * wobble;
    pts.push({
      x: x + Math.cos(a) * rx * radScale,
      y: y + Math.sin(a) * ry * radScale,
    });
  }
  ctx.beginPath();
  const last = pts[pts.length - 1];
  const first = pts[0];
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

/**
 * Draws a soft layered watercolor wash with subtle drying-edge pigment bleed.
 */
export function drawWatercolorBlob(ctx, x, y, rx, ry, color, opts = {}) {
  const {
    alpha = 0.38,
    seed = 1,
    lobes = 10,
    wobble = 0.16,
    edgeBleed = true,
    rotation = 0,
  } = opts;

  ctx.save();
  ctx.fillStyle = color;

  ctx.globalAlpha *= alpha * 0.55;
  traceOrganicEllipse(
    ctx,
    x + (hash01(seed * 3.1) - 0.5) * rx * 0.12,
    y + (hash01(seed * 5.7) - 0.5) * ry * 0.12,
    rx * 0.88,
    ry * 0.88,
    lobes,
    wobble * 0.9,
    seed + 1.3,
    rotation
  );
  ctx.fill();

  ctx.globalAlpha = (ctx.globalAlpha / 0.55) * 0.72;
  traceOrganicEllipse(ctx, x, y, rx, ry, lobes, wobble, seed + 4.7, rotation + 0.25);
  ctx.fill();

  ctx.globalAlpha = (ctx.globalAlpha / 0.72) * 0.45;
  traceOrganicEllipse(
    ctx,
    x + (hash01(seed * 9.3) - 0.5) * rx * 0.18,
    y + (hash01(seed * 11.1) - 0.5) * ry * 0.18,
    rx * 0.96,
    ry * 0.94,
    lobes,
    wobble * 1.15,
    seed + 8.9,
    rotation - 0.2
  );
  ctx.fill();

  if (edgeBleed) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, Math.min(rx, ry) * 0.08);
    ctx.globalAlpha = (ctx.globalAlpha / 0.45) * 0.52;
    traceOrganicEllipse(ctx, x, y, rx * 1.01, ry * 1.01, lobes, wobble, seed + 4.7, rotation + 0.25);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws pen/pencil crosshatching texture inside (x, y, w, h).
 */
export function drawCrosshatch(ctx, x, y, w, h, opts = {}) {
  const {
    color = 'rgba(38, 33, 30, 0.26)',
    spacing = 6,
    width = 0.9,
    angle = -Math.PI / 4,
    cross = true,
    seed = 1,
    wobble = 0.75,
    alpha = 1,
    timeMs,
  } = opts;

  if (w <= 0 || h <= 0) return;
  const wFrame = timeMs !== undefined ? getWobbleFrame(timeMs) : 0;
  const diag = Math.hypot(w, h);
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  const drawPass = (ang, passSeed) => {
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const nx = -sin;
    const ny = cos;
    const half = diag * 0.55;
    let idx = 0;
    for (let d = -half; d <= half; d += Math.max(3, spacing)) {
      idx++;
      const jitter = (hash01(passSeed * 17.1 + idx * 4.3) - 0.5) * spacing * 0.22;
      const ox = cx + nx * (d + jitter);
      const oy = cy + ny * (d + jitter);
      drawInkLine(
        ctx,
        ox - cos * half,
        oy - sin * half,
        ox + cos * half,
        oy + sin * half,
        {
          color,
          width,
          wobble,
          alpha,
          seed: passSeed + idx * 0.37,
          frame: wFrame,
        }
      );
    }
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  drawPass(angle, seed);
  if (cross) {
    drawPass(angle + Math.PI * 0.48, seed + 97);
  }
  ctx.restore();
}

// --- Theme Parallax Renderers (blending real ttn.brk paintings + watercolor washes) ---

function drawMeadowBackdrop(ctx, w, h, sat, timeMs, camX) {
  const t = satProgress(sat);
  const frame = getWobbleFrame(timeMs);

  drawWatercolorBlob(
    ctx,
    w * 0.3,
    h * 0.22,
    w * 0.44,
    h * 0.24,
    mixColors('#ddd6c7', '#bfe3e8', t, 0.42),
    { alpha: 0.45, seed: 11, edgeBleed: false }
  );
  drawWatercolorBlob(
    ctx,
    w * 0.72,
    h * 0.28,
    w * 0.4,
    h * 0.22,
    mixColors('#d9d1c2', '#e4ecc0', t, 0.44),
    { alpha: 0.4, seed: 14, edgeBleed: false }
  );

  // Soft parallax spreads of real ttn.brk artworks: doodle_spread, daisies, clover_fish
  const p1 = -((camX * 0.08) % 920);
  for (let x = p1; x < w + 420; x += 920) {
    drawSoftPaintingWash(ctx, 'doodle_spread', x + 40, 30, 360, 280, sat, 0.22);
    drawSoftPaintingWash(ctx, 'daisies', x + 390, 80, 310, 300, sat, 0.24);
    drawSoftPaintingWash(ctx, 'clover_fish', x + 690, 95, 300, 290, sat, 0.24);
  }

  // Rolling clover hills
  const hillShift = -(camX * 0.22) % 320;
  const hillWash = mixColors('#d2cab8', '#7fb66c', t, 0.3);
  const ink = mixColors('#7a7267', '#354032', t, 0.28);
  for (let hx = hillShift - 320; hx < w + 320; hx += 320) {
    drawWatercolorBlob(ctx, hx + 160, h * 0.89, 220, 90, hillWash, {
      alpha: 0.36,
      seed: 44,
      edgeBleed: true,
    });
    drawInkLine(ctx, hx + 40, h * 0.84, hx + 44, h * 0.78, { color: ink, width: 1.2, seed: 45, frame });
  }
}

function drawHouseBackdrop(ctx, w, h, sat, timeMs, camX) {
  const t = satProgress(sat);

  drawWatercolorBlob(
    ctx,
    w * 0.5,
    h * 0.28,
    w * 0.58,
    h * 0.34,
    mixColors('#d8d2c7', '#89bedb', t, 0.36),
    { alpha: 0.44, seed: 21, edgeBleed: false }
  );

  // Real architectural watercolor washes of house.png & plant_man.png
  const p1 = -((camX * 0.1) % 860);
  for (let x = p1; x < w + 440; x += 860) {
    drawSoftPaintingWash(ctx, 'house', x + 60, 38, 300, 420, sat, 0.26);
    drawSoftPaintingWash(ctx, 'plant_man', x + 470, 90, 320, 320, sat, 0.22);
  }

  ctx.save();
  ctx.font = 'italic 13px Georgia, serif';
  ctx.fillStyle = mixColors('#8f8578', '#3c312b', t, 0.45);
  ctx.fillText('31.08.25', w - 82, h - 22);
  ctx.restore();
  void timeMs;
}

function drawMountainsBackdrop(ctx, w, h, sat, timeMs, camX) {
  const t = satProgress(sat);
  const frame = getWobbleFrame(timeMs);

  drawWatercolorBlob(
    ctx,
    w * 0.5,
    h * 0.22,
    w * 0.56,
    h * 0.26,
    mixColors('#ddd8ce', '#f2dce4', t, 0.42),
    { alpha: 0.42, seed: 31, edgeBleed: false }
  );

  // Soft parallax washes of sheep.png, misty_pines.png, forest_ink.png
  const p1 = -((camX * 0.1) % 980);
  for (let x = p1; x < w + 460; x += 980) {
    drawSoftPaintingWash(ctx, 'misty_pines', x + 30, 30, 310, 400, sat, 0.26);
    drawSoftPaintingWash(ctx, 'sheep', x + 330, 120, 350, 330, sat, 0.28);
    drawSoftPaintingWash(ctx, 'forest_ink', x + 670, 110, 360, 220, sat, 0.22);
  }

  // Rose-pink foreground mountain slope wash
  const nearShift = -(camX * 0.22) % 380;
  const roseWash = mixColors('#c2b8aa', '#d95890', t, 0.28);
  const pineInk = mixColors('#6d675f', '#26382b', t, 0.34);
  for (let rx = nearShift - 380; rx < w + 380; rx += 380) {
    drawWatercolorBlob(ctx, rx + 190, h * 0.86, 260, 110, roseWash, {
      alpha: 0.36,
      seed: 73,
      edgeBleed: true,
    });
    const px = rx + 85;
    const py = h * 0.74;
    drawInkLine(ctx, px, py + 42, px, py - 38, { color: pineInk, width: 1.5, seed: 74, frame });
  }
}

function drawLighthouseBackdrop(ctx, w, h, sat, timeMs, camX) {
  const t = satProgress(sat);
  const frame = getWobbleFrame(timeMs);

  drawWatercolorBlob(
    ctx,
    w * 0.45,
    h * 0.25,
    w * 0.62,
    h * 0.3,
    mixColors('#ccc5b9', '#6e8399', t, 0.42),
    { alpha: 0.46, seed: 101, edgeBleed: true }
  );
  drawWatercolorBlob(
    ctx,
    w * 0.5,
    h * 0.86,
    w * 0.65,
    h * 0.18,
    mixColors('#b7b0a6', '#466982', t, 0.45),
    { alpha: 0.46, seed: 103, edgeBleed: true }
  );

  // Dramatic ink-wash lighthouse.png & portrait_veil.png washes
  const p1 = -((camX * 0.09) % 880);
  for (let x = p1; x < w + 420; x += 880) {
    drawSoftPaintingWash(ctx, 'lighthouse', x + 50, 30, 320, 420, sat, 0.28);
    drawSoftPaintingWash(ctx, 'portrait_veil', x + 480, 60, 290, 360, sat, 0.2);
  }

  const ink = mixColors('#6d665e', '#26303d', t, 0.25);
  const shift = -(camX * 0.16) % 220;
  for (let wx = shift - 220; wx < w + 220; wx += 220) {
    drawInkLine(ctx, wx + 20, h * 0.86, wx + 140, h * 0.85, {
      color: ink,
      width: 1.2,
      wobble: 2.0,
      seed: 112,
      frame,
    });
  }
}

function drawSketchbookSpreadChrome(ctx, w, h) {
  const spine = ctx.createLinearGradient(w * 0.5 - 26, 0, w * 0.5 + 26, 0);
  spine.addColorStop(0, 'rgba(65, 52, 38, 0)');
  spine.addColorStop(0.5, 'rgba(65, 52, 38, 0.08)');
  spine.addColorStop(1, 'rgba(65, 52, 38, 0)');
  ctx.fillStyle = spine;
  ctx.fillRect(w * 0.5 - 26, 0, 52, h);

  ctx.save();
  ctx.strokeStyle = 'rgba(72, 60, 48, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 10);
  ctx.lineTo(w * 0.5, h - 10);
  ctx.stroke();

  const edge = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.35,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72
  );
  edge.addColorStop(0, 'rgba(245, 239, 225, 0)');
  edge.addColorStop(1, 'rgba(130, 106, 78, 0.14)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(168, 56, 56, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.restore();
}

/**
 * Draws the full reactive watercolor + paper sketchbook backdrop with parallax layers.
 */
export function drawSketchbookBackdrop(
  ctx,
  width,
  height,
  levelTheme,
  saturation,
  timeMs,
  cameraX,
  paperCanvas
) {
  ctx.save();

  ctx.fillStyle = '#f5efe1';
  ctx.fillRect(0, 0, width, height);

  if (paperCanvas) {
    const pattern = ctx.createPattern(paperCanvas, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
  }

  const sat = clamp(saturation ?? 0.3, 0.22, 1);
  const camX = cameraX || 0;

  if (levelTheme === 'house') {
    drawHouseBackdrop(ctx, width, height, sat, timeMs, camX);
  } else if (levelTheme === 'mountains') {
    drawMountainsBackdrop(ctx, width, height, sat, timeMs, camX);
  } else if (levelTheme === 'lighthouse') {
    drawLighthouseBackdrop(ctx, width, height, sat, timeMs, camX);
  } else {
    drawMeadowBackdrop(ctx, width, height, sat, timeMs, camX);
  }

  const desat = 1 - satProgress(sat);
  if (desat > 0.02) {
    ctx.fillStyle = `rgba(224, 214, 196, ${(desat * 0.18).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }

  drawSketchbookSpreadChrome(ctx, width, height);
  ctx.restore();
}
