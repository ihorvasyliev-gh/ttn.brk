// Real-artwork paper cutouts, torn-paper collage platforms & gallery postcards for ttn.brk
import { getArtImage } from './assets.js';
import {
  createPaperPattern,
  getWobbleFrame,
  drawInkLine,
  drawInkRect,
  drawWatercolorBlob,
  drawCrosshatch,
} from './sketchbook.js';

const INK = '#241f1c';
const PAPER_RIM = '#faf4e8';
let cachedPostcardPaper = null;
const grayCutoutCache = new Map();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return { r: 120, g: 112, b: 104 };
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return { r: 120, g: 112, b: 104 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function satColor(mutedHex, vividHex, saturation, alpha = 1) {
  const k = clamp((saturation - 0.22) / 0.78, 0, 1);
  const a = hexToRgb(mutedHex);
  const b = hexToRgb(vividHex);
  const r = Math.round(a.r + (b.r - a.r) * k);
  const g = Math.round(a.g + (b.g - a.g) * k);
  const bl = Math.round(a.b + (b.b - a.b) * k);
  return alpha < 1 ? `rgba(${r},${g},${bl},${alpha})` : `rgb(${r},${g},${bl})`;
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
 * One-time desaturated sepia twin for cutouts so saturation blooms cleanly at 60+ FPS.
 */
function getGrayCutout(id, img) {
  if (grayCutoutCache.has(id)) return grayCutoutCache.get(id);
  const maxDim = 260;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const c = makeOffscreenCanvas(w, h);
  const gctx = c.getContext('2d');
  gctx.drawImage(img, 0, 0, w, h);
  const data = gctx.getImageData(0, 0, w, h);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const lum = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    d[i] = clamp(lum * 1.03 + 5, 0, 255);
    d[i + 1] = clamp(lum * 0.99 + 1, 0, 255);
    d[i + 2] = clamp(lum * 0.91 - 4, 0, 255);
  }
  gctx.putImageData(data, 0, 0);
  grayCutoutCache.set(id, c);
  return c;
}

function drawReactiveCutout(ctx, id, dx, dy, dw, dh, saturation = 1) {
  const img = getArtImage('cutouts', id);
  if (!img) return false;

  const t = clamp((saturation - 0.22) / 0.78, 0, 1);
  if (t >= 0.96) {
    ctx.drawImage(img, dx, dy, dw, dh);
    return true;
  }

  const gray = getGrayCutout(id, img);
  ctx.save();
  const baseAlpha = ctx.globalAlpha;
  ctx.globalAlpha = baseAlpha * (1 - t * 0.85);
  ctx.drawImage(gray, dx, dy, dw, dh);
  if (t > 0.02) {
    ctx.globalAlpha = baseAlpha * t;
    ctx.drawImage(img, dx, dy, dw, dh);
  }
  ctx.restore();
  return true;
}

function drawFittedCutout(ctx, id, x, y, w, h, saturation = 1, alignY = 0.5) {
  const img = getArtImage('cutouts', id);
  if (!img) return false;
  const aspect = img.naturalWidth / img.naturalHeight;
  let dw = w;
  let dh = dw / aspect;
  if (dh > h) {
    dh = h;
    dw = dh * aspect;
  }
  const dx = x + (w - dw) * 0.5;
  const dy = y + (h - dh) * alignY;
  return drawReactiveCutout(ctx, id, dx, dy, dw, dh, saturation);
}

/**
 * Draws a deckled torn-paper collage strip with #faf4e8 paper rim, soft drop shadow,
 * and optional cropped texture from a real originals painting.
 */
function drawTornPaperStrip(ctx, x, y, w, h, tintColor, originalId, saturation, timeMs, seed) {
  const step = 14;
  const pts = [];
  for (let px = x; px <= x + w; px += step) {
    const j = (hash01(seed * 7.3 + px * 0.13) - 0.5) * 3.6;
    pts.push({ x: px, y: y + j });
  }
  pts.push({ x: x + w, y: y + (hash01(seed * 11.1) - 0.5) * 3 });
  for (let px = x + w; px >= x; px -= step) {
    const j = (hash01(seed * 13.7 + px * 0.17) - 0.5) * 4.4;
    pts.push({ x: px, y: y + h + j });
  }
  pts.push({ x, y: y + h });

  const tracePath = (ox, oy) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x + ox, pts[0].y + oy);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x + ox, pts[i].y + oy);
    }
    ctx.closePath();
  };

  // Soft paper cutout drop shadow
  ctx.save();
  tracePath(3, 5);
  ctx.fillStyle = 'rgba(46, 36, 28, 0.17)';
  ctx.fill();

  // Warm-white torn paper rim
  tracePath(0, 0);
  ctx.fillStyle = PAPER_RIM;
  ctx.fill();
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = PAPER_RIM;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Inner collage fill + cropped artwork texture
  ctx.save();
  tracePath(0, 0);
  ctx.clip();
  ctx.fillStyle = tintColor;
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);

  const tex = originalId ? getArtImage('originals', originalId) : null;
  if (tex) {
    const t = clamp((saturation - 0.22) / 0.78, 0, 1);
    ctx.globalAlpha = 0.28 + t * 0.34;
    const sx = (Math.abs(Math.round(x * 0.5)) % Math.max(1, tex.naturalWidth - 180));
    const sy = (Math.abs(Math.round(y * 0.4)) % Math.max(1, tex.naturalHeight - 100));
    const sw = Math.min(tex.naturalWidth - sx, 220);
    const sh = Math.min(tex.naturalHeight - sy, 110);
    if (sw > 10 && sh > 10) {
      ctx.drawImage(tex, sx, sy, sw, sh, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  drawCrosshatch(ctx, x + 4, y + 6, w - 8, Math.max(0, h - 10), {
    color: 'rgba(38, 32, 28, 0.16)',
    spacing: 9,
    cross: false,
    seed,
    timeMs,
  });
  ctx.restore();

  // Hand-drawn ink rim
  tracePath(0, 0);
  ctx.strokeStyle = 'rgba(36, 31, 28, 0.55)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

// --- Player: Real Frog Cutout with 2.5D Paper Flip, Bellflower Glide & Ink Dash ---

export function drawFrog(ctx, player, timeMs) {
  const {
    x = 0,
    y = 0,
    w = 34,
    h = 34,
    facing = 1,
    flipScaleX,
    state = 'idle',
    animTime = 0,
    invulnTimer = 0,
    respawnTimer = 0,
  } = player;

  const frame = getWobbleFrame(timeMs);
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const rawFlip = flipScaleX !== undefined ? flipScaleX : facing >= 0 ? 1 : -1;
  const turnScale = Math.abs(rawFlip) < 0.08 ? (rawFlip >= 0 ? 0.08 : -0.08) : rawFlip;

  if (respawnTimer > 0) {
    ctx.save();
    const p = clamp(respawnTimer / 0.45, 0, 1);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + timeMs * 0.005;
      const rad = (1 - p) * 22 + 4;
      drawWatercolorBlob(
        ctx,
        cx + Math.cos(ang) * rad,
        cy + Math.sin(ang) * rad,
        9 * p + 2,
        7 * p + 2,
        'rgba(222, 212, 198, 0.72)',
        { alpha: p * 0.85, seed: i + 3, edgeBleed: true }
      );
    }
    ctx.restore();
    return;
  }

  ctx.save();
  if (invulnTimer > 0 && Math.floor(timeMs / 80) % 2 === 0) {
    ctx.globalAlpha *= 0.45;
  }

  // Painterly ink-brush streaks during Ink-Dash
  if (state === 'dash') {
    const dir = -(facing >= 0 ? 1 : -1);
    for (let i = 0; i < 5; i++) {
      const sy = cy - 12 + i * 6.5;
      const len = 26 + i * 10;
      drawWatercolorBlob(
        ctx,
        cx + dir * (16 + i * 8),
        sy,
        len * 0.48,
        5,
        i % 2 === 0 ? 'rgba(54, 42, 72, 0.58)' : 'rgba(155, 86, 178, 0.48)',
        { alpha: 0.72, seed: 20 + i, edgeBleed: false }
      );
      drawInkLine(ctx, cx + dir * 6, sy, cx + dir * (24 + len * 0.65), sy + (i - 2) * 2, {
        color: INK,
        width: 2.2 - i * 0.28,
        wobble: 1.6,
        seed: 50 + i,
        frame,
      });
    }
  }

  // Swirling watercolor wind ribbons & floating purple petals during Flower-Hat Glide
  if (state === 'glide') {
    const canopyY = y - 12;
    for (let i = 0; i < 3; i++) {
      const wave = Math.sin(timeMs * 0.008 + i * 2.1) * 7;
      const rx = cx - 22 + i * 22 + wave * 0.4;
      const ry = canopyY - 4 + (i % 2) * 8;
      drawWatercolorBlob(ctx, rx, ry, 14, 5, 'rgba(182, 114, 212, 0.42)', {
        alpha: 0.65,
        seed: 31 + i,
        edgeBleed: true,
      });
      // Floating bellflower petals
      const py = cy + 6 + ((timeMs * 0.04 + i * 17) % 26);
      const px = cx + Math.sin(timeMs * 0.006 + i * 2.3) * 18;
      ctx.fillStyle = '#c57de2';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(px, py, 3.6, 2.1, i * 0.8 + timeMs * 0.003, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Translucent bellflower wind-canopy arc over frog's flower hat
    drawWatercolorBlob(ctx, cx, canopyY, 24, 9, 'rgba(190, 118, 224, 0.45)', {
      alpha: 0.75,
      seed: 39,
      edgeBleed: true,
    });
    drawInkLine(ctx, cx - 22, canopyY + 4, cx, canopyY - 8, { color: '#6b3884', width: 1.4, seed: 40, frame });
    drawInkLine(ctx, cx, canopyY - 8, cx + 22, canopyY + 4, { color: '#6b3884', width: 1.4, seed: 41, frame });
  }

  ctx.translate(cx, cy);
  ctx.scale(turnScale, 1);

  // Stop-motion squash, stretch & tilt
  let sx = 1;
  let sy = 1;
  let bobY = 0;
  let tilt = 0;

  if (state === 'idle') {
    const breath = Math.sin(animTime * 4.2);
    sx = 1 + breath * 0.04;
    sy = 1 - breath * 0.04;
  } else if (state === 'run') {
    const step = Math.floor(animTime * 10) % 2;
    const stride = Math.sin(animTime * 15);
    bobY = -Math.abs(stride) * 4;
    sx = 1 + (step === 0 ? 0.07 : -0.05);
    sy = 1 + (step === 0 ? -0.06 : 0.06);
    tilt = 0.08 * (step === 0 ? 1 : 0.4);
  } else if (state === 'jump') {
    sx = 0.88;
    sy = 1.14;
    tilt = -0.07;
  } else if (state === 'glide') {
    sx = 1.05;
    sy = 0.96;
    tilt = Math.sin(animTime * 5) * 0.1;
  } else if (state === 'dash') {
    sx = 1.22;
    sy = 0.84;
    tilt = 0.16;
  }

  ctx.translate(0, bobY);
  ctx.rotate(tilt);
  ctx.scale(sx, sy);

  const frogImg = getArtImage('cutouts', 'frog');
  if (frogImg) {
    // Draw cutout frog slightly larger than hitbox so bellflower hat & legs read richly
    const drawW = w * 1.48;
    const drawH = drawW * (frogImg.naturalHeight / frogImg.naturalWidth);
    ctx.drawImage(frogImg, -drawW * 0.5, -drawH * 0.56, drawW, drawH);
  } else {
    // Fallback hand-drawn frog while image loads
    ctx.fillStyle = '#89c483';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 2, w * 0.45, h * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b46bd1';
    ctx.beginPath();
    ctx.moveTo(-10, -h * 0.3);
    ctx.lineTo(0, -h * 0.62);
    ctx.lineTo(10, -h * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

// --- Platforms (Real Cutouts + Torn-Paper Collage Strips) ---

export function drawPlatform(ctx, plat, timeMs, saturation = 1) {
  const x = plat.currX !== undefined ? plat.currX : plat.x;
  const y = plat.currY !== undefined ? plat.currY : plat.y;
  const w = plat.w;
  const h = plat.h;
  const bounce = plat.bounceAnim || 0;
  const solidAlpha = plat.solidAlpha !== undefined ? plat.solidAlpha : 1;
  const kind = plat.kind || 'sketch_ground';
  const frame = getWobbleFrame(timeMs);

  const squish = bounce > 0 ? Math.sin(bounce * Math.PI) : 0;
  const py = y + squish * 6;

  ctx.save();

  if (kind === 'phantom_pencil') {
    const isSolid = solidAlpha >= 0.5;
    if (!isSolid) {
      drawInkRect(ctx, x, py, w, h, {
        fill: 'rgba(218, 210, 195, 0.16)',
        stroke: 'rgba(92, 86, 80, 0.58)',
        width: 1.5,
        dashed: [6, 5],
        roughness: 1.1,
        seed: 51,
        timeMs,
      });
      drawCrosshatch(ctx, x + 4, py + 3, w - 8, h - 6, {
        color: 'rgba(105, 98, 90, 0.18)',
        spacing: 8,
        cross: false,
        seed: 52,
        timeMs,
      });
    } else {
      drawWatercolorBlob(
        ctx,
        x + w * 0.5,
        py + h * 0.5,
        w * 0.54,
        h * 0.9,
        satColor('#ded4bd', '#f4d97a', saturation, 0.5),
        { alpha: 0.6, seed: 55, edgeBleed: true }
      );
      drawTornPaperStrip(
        ctx,
        x,
        py,
        w,
        h,
        satColor('#e8e0cf', '#fdf0b8', saturation, 0.92),
        null,
        saturation,
        timeMs,
        53
      );
      drawInkRect(ctx, x, py, w, h, {
        fill: 'none',
        stroke: INK,
        width: 2.2,
        roughness: 1.4,
        seed: 54,
        timeMs,
      });
    }
    ctx.restore();
    return;
  }

  if (kind === 'daisy') {
    const img = getArtImage('cutouts', 'daisies');
    if (img) {
      const drawW = Math.max(w * 0.96, 88);
      const drawH = drawW * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.translate(x + w * 0.5, py + 4);
      ctx.scale(1 + squish * 0.12, 1 - squish * 0.14);
      drawReactiveCutout(ctx, 'daisies', -drawW * 0.5, -10, drawW, drawH, saturation);
      ctx.restore();
      ctx.restore();
      return;
    }
    drawTornPaperStrip(ctx, x, py, w, h, '#fcfaf2', 'daisies', saturation, timeMs, 60);
    ctx.restore();
    return;
  }

  if (kind === 'scooter') {
    const img = getArtImage('cutouts', 'scooter');
    if (img) {
      const drawW = Math.max(w + 10, 108);
      const drawH = drawW * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.translate(x + w * 0.5, py + h);
      ctx.scale(1 + squish * 0.1, 1 - squish * 0.15);
      drawReactiveCutout(ctx, 'scooter', -drawW * 0.5, -drawH + 2, drawW, drawH, saturation);
      ctx.restore();
      ctx.restore();
      return;
    }
    drawTornPaperStrip(ctx, x, py, w, h, satColor('#9e8f87', '#d94842', saturation), 'house', saturation, timeMs, 90);
    ctx.restore();
    return;
  }

  if (kind === 'sheep') {
    const img = getArtImage('cutouts', 'sheep');
    if (img) {
      const drawW = Math.max(w + 12, 108);
      const drawH = drawW * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.translate(x + w * 0.5, py + h * 0.5);
      ctx.scale(1 + squish * 0.12, 1 - squish * 0.16);
      drawReactiveCutout(ctx, 'sheep', -drawW * 0.5, -drawH * 0.56, drawW, drawH, saturation);
      ctx.restore();
      ctx.restore();
      return;
    }
    drawTornPaperStrip(ctx, x, py, w, h, '#fbf8f1', 'sheep', saturation, timeMs, 120);
    ctx.restore();
    return;
  }

  if (kind === 'beetle') {
    const img = getArtImage('cutouts', 'beetle');
    if (img) {
      // Rotate upright beetle cutout horizontally so its spotted carapace forms the riding platform
      const scuttle = Math.sin(timeMs * 0.01) * 0.04;
      const drawH = Math.max(w + 16, 112);
      const drawW = drawH * (img.naturalWidth / img.naturalHeight);
      ctx.save();
      ctx.translate(x + w * 0.5, py + h * 0.55);
      ctx.rotate(Math.PI * 0.46 + scuttle);
      drawReactiveCutout(ctx, 'beetle', -drawW * 0.5, -drawH * 0.5, drawW, drawH, saturation);
      ctx.restore();
      ctx.restore();
      return;
    }
    drawTornPaperStrip(ctx, x, py, w, h, '#ece3d0', 'beetle', saturation, timeMs, 140);
    ctx.restore();
    return;
  }

  // Torn-paper collage strips with real artwork textures & fineliner accents
  if (kind === 'balcony') {
    const railH = 18;
    drawInkLine(ctx, x + 2, py - railH, x + w - 2, py - railH, { color: INK, width: 2, seed: 71, frame });
    for (let bx = x + 6; bx < x + w - 4; bx += 13) {
      drawInkLine(ctx, bx, py - railH, bx, py, { color: INK, width: 1.2, seed: bx, frame });
    }
    drawTornPaperStrip(
      ctx,
      x,
      py,
      w,
      h,
      satColor('#cfc6b8', '#c8805d', saturation, 0.88),
      'house',
      saturation,
      timeMs,
      70
    );
  } else if (kind === 'laundry') {
    drawInkLine(ctx, x, py + 2, x + w, py + 2, { color: INK, width: 1.5, wobble: 1.8, seed: 80, frame });
    const count = Math.max(2, Math.floor(w / 36));
    const clothColors = [
      satColor('#d1c7ba', '#e88da3', saturation, 0.9),
      satColor('#c4bcb0', '#8bbdd9', saturation, 0.9),
      satColor('#dcd5c8', '#f0cf7b', saturation, 0.9),
    ];
    for (let i = 0; i < count; i++) {
      const cw = (w - 8) / count - 4;
      const cx = x + 4 + i * (cw + 4);
      const sway = Math.sin(timeMs * 0.004 + i) * 2.5;
      drawTornPaperStrip(
        ctx,
        cx + sway * 0.3,
        py + 3,
        cw,
        Math.max(14, h),
        clothColors[i % clothColors.length],
        'house',
        saturation,
        timeMs,
        82 + i
      );
    }
  } else if (kind === 'succulent') {
    const teal = satColor('#6f7875', '#3e8e7e', saturation);
    drawTornPaperStrip(
      ctx,
      x,
      py + 4,
      w,
      Math.max(16, h - 2),
      satColor('#d7ddd8', '#b7dfc9', saturation, 0.85),
      'plant_man',
      saturation,
      timeMs,
      100
    );
    const rosettes = Math.max(2, Math.floor(w / 26));
    for (let i = 0; i < rosettes; i++) {
      const rx = x + ((i + 0.5) / rosettes) * w;
      drawInkLine(ctx, rx - 7, py + 5, rx, py - 5, { color: teal, width: 1.6, seed: 105 + i, frame });
      drawInkLine(ctx, rx, py - 5, rx + 7, py + 5, { color: teal, width: 1.6, seed: 110 + i, frame });
    }
  } else if (kind === 'pine_branch') {
    drawTornPaperStrip(
      ctx,
      x,
      py,
      w,
      h,
      satColor('#857f76', '#4c6b53', saturation, 0.86),
      'misty_pines',
      saturation,
      timeMs,
      130
    );
    const needleColor = satColor('#68625b', '#2f4e37', saturation);
    for (let nx = x + 8; nx < x + w - 6; nx += 11) {
      drawInkLine(ctx, nx, py + 3, nx - 5, py - 4, { color: needleColor, width: 1.3, seed: nx, frame });
      drawInkLine(ctx, nx, py + h - 2, nx + 4, py + h + 5, { color: needleColor, width: 1.3, seed: nx + 1, frame });
    }
  } else {
    // 'sketch_ground'
    drawTornPaperStrip(
      ctx,
      x,
      py,
      w,
      h,
      satColor('#cec5b4', '#a7c485', saturation, 0.86),
      'clover_fish',
      saturation,
      timeMs,
      150
    );
    for (let gx = x + 14; gx < x + w - 14; gx += 30) {
      drawInkLine(ctx, gx, py, gx - 3, py - 6, { color: INK, width: 1.2, seed: gx, frame });
      drawInkLine(ctx, gx + 2, py, gx + 4, py - 7, { color: INK, width: 1.2, seed: gx + 1, frame });
    }
  }

  ctx.restore();
}

// --- Hazards & Background Props (Real Paper Cutouts + Inkwells & Bookmarks) ---

export function drawHazardOrProp(ctx, obj, timeMs, saturation = 1) {
  const kind = obj.kind || 'bookmark_goal';
  const x = obj.currX !== undefined ? obj.currX : obj.x || 0;
  const y = obj.currY !== undefined ? obj.currY : obj.y || 0;
  const frame = getWobbleFrame(timeMs);

  ctx.save();

  if (kind === 'sardine') {
    const img = getArtImage('cutouts', 'sardines');
    ctx.translate(x, y);
    // cutouts/sardines.png is upright (pointing up), so +PI/2 aligns with velocity vector angle
    ctx.rotate((obj.angle || 0) + Math.PI * 0.5);
    if (img) {
      const drawW = 34;
      const drawH = drawW * (img.naturalHeight / img.naturalWidth);
      drawReactiveCutout(ctx, 'sardines', -drawW * 0.5, -drawH * 0.5, drawW, drawH, saturation);
    } else {
      ctx.fillStyle = satColor('#cfc9bf', '#8ac4d4', saturation);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (kind === 'ink_ring') {
    const r = obj.r || 14;
    const lifeRatio = obj.maxLife ? clamp((obj.life || 0) / obj.maxLife, 0, 1) : 1;
    ctx.globalAlpha *= 0.35 + lifeRatio * 0.65;
    drawWatercolorBlob(ctx, x, y, r * 1.1, r * 1.1, 'rgba(42, 36, 38, 0.34)', {
      alpha: 0.55,
      seed: 300,
      edgeBleed: true,
    });
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(x + 1.5, y - 1, r * 0.56, 0.4, Math.PI * 1.8);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (kind === 'checkpoint_inkwell') {
    const active = Boolean(obj.activated);
    const inkColor = active ? '#4a8ea6' : '#58514a';
    if (active) {
      drawWatercolorBlob(ctx, x, y - 16, 26, 18, 'rgba(92, 178, 198, 0.44)', {
        alpha: 0.72,
        seed: 310,
        edgeBleed: true,
      });
    }
    drawInkRect(ctx, x - 11, y - 20, 22, 20, {
      fill: active ? '#cce8ef' : '#e6dfd1',
      stroke: INK,
      width: 1.7,
      seed: 311,
      timeMs,
    });
    drawInkRect(ctx, x - 7, y - 13, 14, 11, {
      fill: inkColor,
      stroke: 'none',
      seed: 312,
      timeMs,
    });
    drawInkRect(ctx, x - 6, y - 25, 12, 5, {
      fill: '#f5efe1',
      stroke: INK,
      width: 1.4,
      seed: 313,
      timeMs,
    });
    drawInkLine(ctx, x + 1, y - 23, x + 13, y - 42, {
      color: active ? '#8d4ea8' : INK,
      width: 2.3,
      seed: 314,
      frame,
    });
    ctx.restore();
    return;
  }

  const scale = obj.scale || 1;
  const w = obj.w || 72 * scale;
  const h = obj.h || 96 * scale;

  if (kind === 'house_facade') {
    if (!drawFittedCutout(ctx, 'house', x, y, w, h, saturation, 1)) {
      drawInkRect(ctx, x, y, w, h, { fill: '#c97e5d', stroke: INK, timeMs });
    }
    ctx.restore();
    return;
  }

  if (kind === 'plant_man') {
    const bob = Math.sin(timeMs * 0.0025) * 3;
    drawWatercolorBlob(
      ctx,
      x + w * 0.5,
      y + h * 0.45,
      w * 0.5,
      h * 0.44,
      satColor('#ddd5cb', '#f2cad0', saturation, 0.45),
      { alpha: 0.55, seed: 220, edgeBleed: false }
    );
    if (!drawFittedCutout(ctx, 'plant_man', x, y + bob, w, h, saturation, 0.5)) {
      drawInkRect(ctx, x + w * 0.25, y + h * 0.2, w * 0.5, h * 0.6, { stroke: '#3e9282', timeMs });
    }
    ctx.restore();
    return;
  }

  if (kind === 'skull_plinth') {
    if (!drawFittedCutout(ctx, 'skull', x, y, w, h, saturation, 1)) {
      drawInkRect(ctx, x + w * 0.2, y + h * 0.3, w * 0.6, h * 0.7, { fill: '#dcd5c7', stroke: INK, timeMs });
    }
    ctx.restore();
    return;
  }

  if (kind === 'lighthouse_tower') {
    // Warm golden beacon halo at top lantern
    drawWatercolorBlob(
      ctx,
      x + w * 0.5,
      y + h * 0.16,
      w * 0.45,
      w * 0.45,
      satColor('#e5dec8', '#fae078', saturation, 0.55),
      { alpha: 0.7, seed: 270, edgeBleed: false }
    );
    if (!drawFittedCutout(ctx, 'lighthouse', x - w * 0.12, y, w * 1.24, h, saturation, 1)) {
      drawInkRect(ctx, x + w * 0.3, y + h * 0.2, w * 0.4, h * 0.8, { fill: '#454e59', stroke: INK, timeMs });
    }
    ctx.restore();
    return;
  }

  if (kind === 'rainbow_portrait') {
    drawWatercolorBlob(
      ctx,
      x + w * 0.5,
      y + h * 0.5,
      w * 0.65,
      h * 0.6,
      satColor('#d5ccbe', '#f7df94', saturation, 0.52),
      { alpha: 0.75, seed: 280, edgeBleed: true }
    );
    if (!drawFittedCutout(ctx, 'avatar', x, y, w, h, saturation, 0.5)) {
      drawInkRect(ctx, x, y, w, h, { fill: '#f2cf4e', stroke: INK, timeMs });
    }
    ctx.restore();
    return;
  }

  // 'bookmark_goal' (woven sketchbook ribbon goal)
  const pulse = Math.sin(timeMs * 0.004) * 3;
  const ribbon = satColor('#a88c86', '#b84254', saturation);
  drawWatercolorBlob(
    ctx,
    x + w * 0.5,
    y + h * 0.45,
    w * 0.62,
    h * 0.55,
    'rgba(242, 206, 112, 0.38)',
    { alpha: 0.65, seed: 320, edgeBleed: false }
  );
  ctx.fillStyle = ribbon;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.25, y + 4);
  ctx.lineTo(x + w * 0.75, y + 4);
  ctx.lineTo(x + w * 0.75, y + h - 6 + pulse);
  ctx.lineTo(x + w * 0.5, y + h - 18 + pulse);
  ctx.lineTo(x + w * 0.25, y + h - 6 + pulse);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawInkLine(ctx, x + w * 0.5, y + 10, x + w * 0.5, y + h - 22 + pulse, {
    color: '#f2d074',
    width: 1.5,
    dashed: [4, 4],
    seed: 321,
    frame,
  });

  ctx.restore();
}

// --- Collectible Watercolor Pigment Drop ---

export function drawPigmentDrop(ctx, drop, timeMs) {
  const bob = Math.sin(timeMs * 0.0045 + (drop.bobPhase || 0)) * 4.5;
  const x = drop.x;
  const y = drop.y + bob;
  const color = drop.color || '#c75b8f';
  const frame = getWobbleFrame(timeMs);

  ctx.save();
  drawWatercolorBlob(ctx, x, y + 2, 17, 17, color, {
    alpha: 0.36,
    seed: Math.round(x + y),
    edgeBleed: true,
  });

  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(x, y - 13);
  ctx.bezierCurveTo(x + 11, y - 2, x + 11, y + 11, x, y + 12);
  ctx.bezierCurveTo(x - 11, y + 11, x - 11, y - 2, x, y - 13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 252, 244, 0.78)';
  ctx.beginPath();
  ctx.ellipse(x - 3.2, y + 2, 2.2, 4.2, 0.35, 0, Math.PI * 2);
  ctx.fill();

  const orbit = timeMs * 0.003 + (drop.bobPhase || 0);
  drawInkLine(
    ctx,
    x + Math.cos(orbit) * 14,
    y + Math.sin(orbit) * 11,
    x + Math.cos(orbit) * 14 + 1.5,
    y + Math.sin(orbit) * 11 + 1.5,
    { color, width: 2.5, seed: 340, frame }
  );

  ctx.restore();
}

// --- Desk Drawer Gallery Postcards (mounts real originals/<cardId>.png in cream mat + washi tape) ---

function drawWashiTape(ctx, cx, cy, angle, w, h, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  ctx.strokeStyle = 'rgba(60, 48, 36, 0.22)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
  ctx.restore();
}

export function drawGalleryPostcard(canvas, cardId) {
  if (!canvas) return;
  const w = canvas.width || 220;
  const h = canvas.height || 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (!cachedPostcardPaper) {
    cachedPostcardPaper = createPaperPattern(ctx);
  }

  ctx.save();
  // Cream sketchbook outer mat
  ctx.fillStyle = '#f6efe2';
  ctx.fillRect(0, 0, w, h);
  const pat = ctx.createPattern(cachedPostcardPaper, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }

  const mx = Math.round(w * 0.075);
  const my = Math.round(h * 0.09);
  const iw = w - mx * 2;
  const ih = h - my * 2;

  // Soft mounted print shadow
  ctx.fillStyle = 'rgba(54, 42, 30, 0.16)';
  ctx.fillRect(mx + 3, my + 4, iw, ih);

  // Cream mat backing
  ctx.fillStyle = '#faf5ea';
  ctx.fillRect(mx, my, iw, ih);

  // Mount the real originals/<cardId>.png crisp & cover-fitted inside the mat window
  const img = getArtImage('originals', cardId);
  ctx.save();
  ctx.beginPath();
  ctx.rect(mx + 4, my + 4, iw - 8, ih - 8);
  ctx.clip();

  if (img) {
    const winW = iw - 8;
    const winH = ih - 8;
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const winRatio = winW / winH;
    let dw = winW;
    let dh = winH;
    if (imgRatio > winRatio) {
      dh = winH;
      dw = dh * imgRatio;
    } else {
      dw = winW;
      dh = dw / imgRatio;
    }
    const dx = mx + 4 + (winW - dw) * 0.5;
    const dy = my + 4 + (winH - dh) * 0.42;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    drawWatercolorBlob(ctx, w * 0.5, h * 0.5, iw * 0.35, ih * 0.35, '#9f82b8', { alpha: 0.45, seed: 9 });
  }
  ctx.restore();

  // Hand-drawn ink inner caption frame
  drawInkRect(ctx, mx + 2, my + 2, iw - 4, ih - 4, {
    fill: 'none',
    stroke: INK,
    width: Math.max(1.4, w * 0.0055),
    roughness: Math.max(1.1, w * 0.0045),
    seed: 99,
  });

  // Charming washi-tape corners
  const tapeW = Math.round(w * 0.14);
  const tapeH = Math.round(h * 0.075);
  drawWashiTape(ctx, mx + tapeW * 0.25, my + 2, -0.48, tapeW, tapeH, 'rgba(229, 152, 155, 0.72)');
  drawWashiTape(ctx, mx + iw - tapeW * 0.25, my + 2, 0.48, tapeW, tapeH, 'rgba(137, 190, 219, 0.72)');

  ctx.restore();
}
