import { preloadArtAssets } from './art/assets.js';
import {
  createPaperPattern,
  drawSketchbookBackdrop,
  drawWatercolorBlob,
  drawInkLine,
} from './art/sketchbook.js';
import {
  drawFrog,
  drawPlatform,
  drawHazardOrProp,
  drawPigmentDrop,
  drawGalleryPostcard,
} from './art/sprites.js';
import { LEVELS, GALLERY_CARDS, STRINGS } from './levels/levels.js';
import { createLevelState, stepLevel, isPointInBeam } from './engine/physics.js';
import { createCamera, updateCamera, triggerShake } from './engine/camera.js';
import { AudioEngine } from './audio.js';

const STORAGE_KEY = 'ttnbrk_sketchbook_v2';
const VIEW_W = 960;
const VIEW_H = 540;

const DEFAULT_SAVE = {
  lang: 'ua',
  muted: false,
  unlockedCards: [],
  highestLevel: 0,
};

function loadSave() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw);
    return {
      lang: parsed.lang === 'ru' ? 'ru' : 'ua',
      muted: Boolean(parsed.muted),
      unlockedCards: Array.isArray(parsed.unlockedCards) ? [...new Set(parsed.unlockedCards)] : [],
      highestLevel: Number.isFinite(parsed.highestLevel)
        ? Math.max(0, Math.min(LEVELS.length - 1, parsed.highestLevel))
        : 0,
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

function persistSave(data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const paperCanvas = createPaperPattern(ctx);
const audio = new AudioEngine();

const saveData = loadSave();
audio.setMuted(saveData.muted);

let currentLevelIdx = 0;
let state = createLevelState(LEVELS[0]);
let cam = createCamera(VIEW_W, VIEW_H);
let mode = 'title'; // 'title' | 'playing' | 'complete' | 'finale'
let galleryOpen = false;
let newlyUnlockedThisLevel = [];
const levelBestPigments = new Map();
let lastTime = performance.now();

// DOM references
const dom = {
  pageTabs: Array.from(document.querySelectorAll('#page-switcher .page-tab')),
  levelTitle: document.getElementById('hud-level-title'),
  pigmentPips: Array.from(document.querySelectorAll('#hud-pigments .pigment-pip')),
  pigmentCount: document.getElementById('hud-pigment-count'),
  btnLang: document.getElementById('btn-lang'),
  btnGallery: document.getElementById('btn-gallery'),
  btnGalleryLabel: document.getElementById('btn-gallery-label'),
  galleryCount: document.getElementById('hud-gallery-count'),
  btnMute: document.getElementById('btn-mute'),
  muteIcon: document.getElementById('mute-icon'),
  btnRestart: document.getElementById('btn-restart'),
  toastContainer: document.getElementById('toast-container'),
  // Overlays
  overlayTitle: document.getElementById('overlay-title'),
  titleArtistText: document.getElementById('title-artist-text'),
  titleHeading: document.getElementById('title-heading'),
  titleQuote: document.getElementById('title-quote'),
  titleSubtitle: document.getElementById('title-subtitle'),
  btnPlay: document.getElementById('btn-play'),
  btnContinue: document.getElementById('btn-continue'),
  btnTitleGallery: document.getElementById('btn-title-gallery'),
  ctrlMoveLabel: document.getElementById('ctrl-move-label'),
  ctrlJumpLabel: document.getElementById('ctrl-jump-label'),
  ctrlDashLabel: document.getElementById('ctrl-dash-label'),
  overlayComplete: document.getElementById('overlay-complete'),
  completeHeading: document.getElementById('complete-heading'),
  completeQuote: document.getElementById('complete-quote'),
  completePigmentsText: document.getElementById('complete-pigments-text'),
  completeUnlockedWrap: document.getElementById('complete-unlocked-wrap'),
  completeUnlockedLabel: document.getElementById('complete-unlocked-label'),
  completeUnlockedThumbs: document.getElementById('complete-unlocked-thumbs'),
  btnNextLevel: document.getElementById('btn-next-level'),
  btnReplayLevel: document.getElementById('btn-replay-level'),
  overlayFinale: document.getElementById('overlay-finale'),
  finaleHeading: document.getElementById('finale-heading'),
  finaleBody: document.getElementById('finale-body'),
  finalePigmentsTotal: document.getElementById('finale-pigments-total'),
  finaleCardsTotal: document.getElementById('finale-cards-total'),
  btnFinaleGallery: document.getElementById('btn-finale-gallery'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  // Gallery modal
  modalGallery: document.getElementById('modal-gallery'),
  galleryHeading: document.getElementById('gallery-heading'),
  galleryHint: document.getElementById('gallery-hint'),
  galleryGrid: document.getElementById('gallery-grid'),
  btnCloseGallery: document.getElementById('btn-close-gallery'),
  galleryDetail: document.getElementById('gallery-detail'),
  btnCloseDetail: document.getElementById('btn-close-detail'),
  detailCanvas: document.getElementById('detail-canvas'),
  detailTitle: document.getElementById('detail-title'),
  detailSubtitle: document.getElementById('detail-subtitle'),
  // Touch buttons
  touchLeft: document.getElementById('touch-left'),
  touchRight: document.getElementById('touch-right'),
  touchJump: document.getElementById('touch-jump'),
  touchDash: document.getElementById('touch-dash'),
};

function t(key, fallback = '') {
  const lang = saveData.lang === 'ru' ? 'ru' : 'ua';
  return STRINGS?.[lang]?.[key] ?? STRINGS?.ua?.[key] ?? fallback;
}

function getLocalizedText(obj, fallback = '') {
  if (!obj) return fallback;
  if (typeof obj === 'string') return obj;
  const lang = saveData.lang === 'ru' ? 'ru' : 'ua';
  return obj[lang] ?? obj.ua ?? obj.ru ?? fallback;
}

// Input state
const keys = {
  left: false,
  right: false,
  jumpHeld: false,
};
const touchInput = {
  left: false,
  right: false,
  jumpHeld: false,
};
let jumpQueued = false;
let dashQueued = false;

function unlockAudio() {
  audio.unlock();
  if (!audio.isMuted()) {
    audio.startAmbient();
  }
}

function showToast(message) {
  if (!message || !dom.toastContainer) return;
  const el = document.createElement('div');
  el.className = 'sketch-toast';
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 2900);
}

function unlockCard(cardId) {
  if (!cardId) return false;
  if (!saveData.unlockedCards.includes(cardId)) {
    saveData.unlockedCards.push(cardId);
    persistSave(saveData);
    updateHud();
    if (!newlyUnlockedThisLevel.includes(cardId)) {
      newlyUnlockedThisLevel.push(cardId);
    }
    return true;
  }
  return false;
}

function updateHud() {
  const lvl = state.level;
  const lang = saveData.lang;
  const tooltips = STRINGS?.[lang]?.pageTooltips;

  dom.pageTabs.forEach((tab, idx) => {
    const isActive = idx === lvl.index;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-current', isActive ? 'page' : 'false');
    const tip = tooltips?.[idx] || getLocalizedText(LEVELS[idx]?.title, `${t('pageSwitcherLabel', 'Сторінка')} ${idx + 1}`);
    tab.title = tip;
    tab.setAttribute('aria-label', tip);
  });

  dom.levelTitle.textContent = getLocalizedText(lvl.title, `Page ${lvl.index + 1}`);

  dom.pigmentPips.forEach((pip, idx) => {
    const p = state.pigments[idx];
    const collected = Boolean(p?.collected);
    pip.classList.toggle('collected', collected);
    const color = p?.color || lvl.palette?.[idx] || '#d9828b';
    pip.style.setProperty('--pip-color', color);
    pip.style.backgroundColor = collected ? color : 'transparent';
  });

  dom.pigmentCount.textContent = `${state.collectedCount} / ${state.totalPigments}`;
  dom.btnLang.textContent = lang.toUpperCase();
  dom.btnGalleryLabel.textContent = '«Стіл»';
  dom.btnGallery.title = t('galleryBtn', '«Стіл»');
  dom.galleryCount.textContent = `${saveData.unlockedCards.length}/${GALLERY_CARDS.length}`;
  dom.muteIcon.textContent = audio.isMuted() ? '🔇' : '🔊';
  dom.btnMute.setAttribute(
    'aria-label',
    audio.isMuted() ? t('unmuteLabel', 'Sound Off') : t('muteLabel', 'Sound On')
  );
  dom.btnRestart.title = `${t('restartBtn', 'Restart')} (R)`;
}

function updateLocalizedTexts() {
  document.documentElement.lang = saveData.lang === 'ru' ? 'ru' : 'uk';
  dom.titleArtistText.textContent = 'ttn.brk · малюю в стіл';
  dom.titleHeading.textContent = t('gameTitle', 'Малюю в стіл');
  dom.titleQuote.textContent = '«я перестала малювати..»';
  dom.titleSubtitle.textContent = t('subtitle', '');
  dom.btnPlay.textContent = t('playBtn', 'Розгорнути альбом');
  dom.btnContinue.textContent = t('continueBtn', 'Продовжити');
  dom.btnContinue.classList.toggle('hidden', saveData.highestLevel <= 0);
  dom.btnTitleGallery.textContent = '«Стіл»';
  dom.ctrlMoveLabel.textContent = t('touchLeft') ? (saveData.lang === 'ru' ? 'Шаг' : 'Крок') : 'Крок';
  dom.ctrlJumpLabel.textContent = saveData.lang === 'ru' ? 'Прыжок / парение' : 'Стрибок / ширяння';
  dom.ctrlDashLabel.textContent = saveData.lang === 'ru' ? 'Рывок тушью' : 'Ривок тушшю';

  dom.completeHeading.textContent = t('levelCompleteTitle', 'Сторінка ожила в барвах!');
  dom.btnNextLevel.textContent = `${t('nextLevelBtn', 'Наступна сторінка')} →`;
  dom.btnReplayLevel.textContent = t('replayBtn', 'Переграти сторінку');

  dom.finaleHeading.textContent = 'малюю — і дістаю зі столу!';
  dom.finaleBody.textContent = t('finaleBody', '');
  dom.btnFinaleGallery.textContent = '«Стіл»';
  dom.btnPlayAgain.textContent = t('restartBtn', 'Почати з першої сторінки');

  dom.galleryHeading.textContent = t('galleryTitle', '«Стіл»');
  dom.galleryHint.textContent = t('galleryHint', '');

  dom.touchLeft.textContent = t('touchLeft', '←');
  dom.touchRight.textContent = t('touchRight', '→');
  dom.touchJump.textContent = t('touchJump', 'Стрибок');
  dom.touchDash.textContent = t('touchDash', 'Туш');

  updateHud();
  if (galleryOpen) {
    renderGallery();
  }
}

function setLanguage(lang) {
  const normalized = String(lang || '').toLowerCase() === 'ru' ? 'ru' : 'ua';
  saveData.lang = normalized;
  persistSave(saveData);
  updateLocalizedTexts();
}

function syncOverlays() {
  dom.overlayTitle.classList.toggle('hidden', mode !== 'title');
  dom.overlayComplete.classList.toggle('hidden', mode !== 'complete');
  dom.overlayFinale.classList.toggle('hidden', mode !== 'finale');
  dom.modalGallery.classList.toggle('hidden', !galleryOpen);
}

function startLevel(idx, { playTurnSound = true } = {}) {
  const clamped = Math.max(0, Math.min(LEVELS.length - 1, idx));
  currentLevelIdx = clamped;
  newlyUnlockedThisLevel = [];
  state = createLevelState(LEVELS[clamped]);
  cam = createCamera(VIEW_W, VIEW_H);
  updateCamera(cam, state.player, state.level, 1);
  mode = 'playing';
  galleryOpen = false;
  syncOverlays();
  updateHud();
  if (playTurnSound) {
    audio.playPageTurn();
  }
}

function renderGallery() {
  dom.galleryGrid.innerHTML = '';
  dom.galleryDetail.classList.add('hidden');

  GALLERY_CARDS.forEach((card) => {
    const unlocked = saveData.unlockedCards.includes(card.id);
    const slot = document.createElement('button');
    slot.type = 'button';
    slot.className = `postcard-slot${unlocked ? '' : ' locked'}`;
    slot.disabled = !unlocked;

    if (unlocked) {
      const cardCanvas = document.createElement('canvas');
      cardCanvas.width = 440;
      cardCanvas.height = 320;
      cardCanvas.className = 'postcard-canvas';
      drawGalleryPostcard(cardCanvas, card.id);
      slot.appendChild(cardCanvas);

      const label = document.createElement('span');
      label.className = 'postcard-label';
      label.textContent = getLocalizedText(card.title, card.id);
      slot.appendChild(label);

      slot.addEventListener('click', () => {
        openCardDetail(card);
      });
    } else {
      const box = document.createElement('div');
      box.className = 'postcard-locked-box';
      box.innerHTML = `<span aria-hidden="true">🔒</span><span>${t('galleryLocked', 'В столі')}</span>`;
      slot.appendChild(box);

      const label = document.createElement('span');
      label.className = 'postcard-label';
      label.textContent = `${t('levelLabel', 'Аркуш')} ${(card.levelIndex ?? 0) + 1}`;
      slot.appendChild(label);
    }

    dom.galleryGrid.appendChild(slot);
  });
}

function openCardDetail(card) {
  drawGalleryPostcard(dom.detailCanvas, card.id);
  dom.detailTitle.textContent = getLocalizedText(card.title, card.id);
  dom.detailSubtitle.textContent = getLocalizedText(card.subtitle, '');
  dom.galleryDetail.classList.remove('hidden');
}

function showGallery() {
  galleryOpen = true;
  renderGallery();
  syncOverlays();
}

function hideGallery() {
  galleryOpen = false;
  dom.galleryDetail.classList.add('hidden');
  syncOverlays();
}

function renderCompleteUnlockedThumbs() {
  dom.completeUnlockedThumbs.innerHTML = '';
  if (newlyUnlockedThisLevel.length > 0) {
    dom.completeUnlockedWrap.classList.remove('hidden');
    newlyUnlockedThisLevel.forEach((cid) => {
      const card = GALLERY_CARDS.find((c) => c.id === cid);
      if (!card) return;
      const item = document.createElement('div');
      item.className = 'unlocked-thumb-item';
      const thumb = document.createElement('canvas');
      thumb.width = 260;
      thumb.height = 190;
      drawGalleryPostcard(thumb, cid);
      const caption = document.createElement('span');
      caption.textContent = getLocalizedText(card.title, cid);
      item.appendChild(thumb);
      item.appendChild(caption);
      dom.completeUnlockedThumbs.appendChild(item);
    });
  } else {
    dom.completeUnlockedWrap.classList.add('hidden');
  }
}

function handleLevelCompleted() {
  audio.playGoal();
  const prevBest = levelBestPigments.get(currentLevelIdx) || 0;
  levelBestPigments.set(currentLevelIdx, Math.max(prevBest, state.collectedCount));

  if (currentLevelIdx + 1 > saveData.highestLevel && currentLevelIdx + 1 < LEVELS.length) {
    saveData.highestLevel = currentLevelIdx + 1;
    persistSave(saveData);
  }

  if (currentLevelIdx === LEVELS.length - 1) {
    unlockCard('avatar');
    let totalCollected = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      totalCollected += levelBestPigments.get(i) || 0;
    }
    const maxTotal = LEVELS.reduce((acc, l) => acc + l.pigments.length, 0);
    dom.finalePigmentsTotal.textContent = `${totalCollected} / ${maxTotal}`;
    dom.finaleCardsTotal.textContent = `${saveData.unlockedCards.length} / ${GALLERY_CARDS.length}`;
    mode = 'finale';
    syncOverlays();
    return;
  }

  dom.completeQuote.textContent = getLocalizedText(state.level.quote, '');
  dom.completePigmentsText.textContent = `${state.collectedCount} / ${state.totalPigments}`;
  renderCompleteUnlockedThumbs();

  mode = 'complete';
  syncOverlays();
}

const physicsEvents = {
  onJump: () => audio.playJump(),
  onBounce: (kind) => audio.playBounce(kind),
  onDash: () => {
    audio.playDash();
    triggerShake(cam, 3.5, 0.14);
  },
  onPigment: (pigment, count) => {
    audio.playPigment(count - 1);
    const newlyUnlocked = unlockCard(pigment.cardId);
    updateHud();
    if (newlyUnlocked) {
      const card = GALLERY_CARDS.find((c) => c.id === pigment.cardId);
      const cardName = card ? getLocalizedText(card.title, pigment.cardId) : pigment.cardId;
      showToast(`${t('pigmentToast', 'Колір повернувся:')} ${cardName}`);
    }
  },
  onCheckpoint: () => {
    audio.playCheckpoint();
    showToast(t('checkpointToast', 'Чорнильницю збережено'));
  },
  onRespawn: (kind) => {
    if (kind === 'bonk') {
      audio.playBonk();
      triggerShake(cam, 4, 0.16);
      showToast(t('bonkToast', 'Ой! Шпротний шльоп — але фарби на місці'));
    } else {
      audio.playRespawn();
      triggerShake(cam, 5, 0.22);
    }
  },
  onGoal: () => {
    handleLevelCompleted();
  },
};

function drawLighthouseBeam(targetCtx, lighthouse, beamAngle, timeMs) {
  if (!lighthouse) return;
  const { x, y, length, coneHalfAngle } = lighthouse;
  const a1 = beamAngle - coneHalfAngle;
  const a2 = beamAngle + coneHalfAngle;
  const x1 = x + Math.cos(a1) * length;
  const y1 = y + Math.sin(a1) * length;
  const x2 = x + Math.cos(a2) * length;
  const y2 = y + Math.sin(a2) * length;
  const endX = x + Math.cos(beamAngle) * length;
  const endY = y + Math.sin(beamAngle) * length;

  targetCtx.save();
  const grad = targetCtx.createLinearGradient(x, y, endX, endY);
  grad.addColorStop(0, 'rgba(248, 224, 142, 0.42)');
  grad.addColorStop(0.55, 'rgba(242, 208, 118, 0.2)');
  grad.addColorStop(1, 'rgba(242, 208, 118, 0.0)');

  targetCtx.fillStyle = grad;
  targetCtx.beginPath();
  targetCtx.moveTo(x, y);
  targetCtx.lineTo(x1, y1);
  targetCtx.lineTo(x2, y2);
  targetCtx.closePath();
  targetCtx.fill();

  drawInkLine(targetCtx, x, y, x1, y1, {
    color: 'rgba(216, 162, 74, 0.35)',
    width: 1.2,
    dashed: true,
    wobble: 1.5,
    seed: Math.floor(timeMs / 180),
  });
  drawInkLine(targetCtx, x, y, x2, y2, {
    color: 'rgba(216, 162, 74, 0.35)',
    width: 1.2,
    dashed: true,
    wobble: 1.5,
    seed: Math.floor(timeMs / 180) + 7,
  });
  targetCtx.restore();
}

function drawBloomsAndParticles(targetCtx) {
  for (const b of state.blooms) {
    const alpha = Math.max(0, b.alpha ?? 0.5);
    if (alpha <= 0.01) continue;
    drawWatercolorBlob(targetCtx, b.x, b.y, b.r, b.r * 0.84, b.color || '#d9828b', {
      alpha: alpha * 0.45,
      seed: Math.round(b.x + b.y),
    });
  }

  for (const pt of state.particles) {
    const ratio = pt.maxLife > 0 ? Math.max(0, pt.life / pt.maxLife) : 1;
    const alpha = (pt.alpha ?? 0.85) * ratio;
    if (alpha <= 0.01) continue;
    targetCtx.save();
    targetCtx.globalAlpha = alpha;
    targetCtx.fillStyle = pt.color || '#231f20';
    targetCtx.beginPath();
    targetCtx.arc(pt.x, pt.y, Math.max(1.2, pt.r || 3), 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.restore();
  }
}

function renderFrame() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);

  // 1. Sketchbook backdrop with paper grain & saturation bloom
  drawSketchbookBackdrop(
    ctx,
    VIEW_W,
    VIEW_H,
    state.level.theme,
    state.saturation,
    state.timeMs,
    cam.x,
    paperCanvas
  );

  // 2. World transform
  ctx.save();
  ctx.translate(-cam.x, -cam.y);

  // 3. Background decor props (skip duplicate rainbow_portrait if goal already renders it)
  if (Array.isArray(state.level.bgDecor)) {
    for (const obj of state.level.bgDecor) {
      if (
        obj.kind === 'rainbow_portrait' &&
        state.level.goal?.kind === 'rainbow_portrait' &&
        Math.hypot(obj.x - state.level.goal.x, obj.y - state.level.goal.y) < 40
      ) {
        continue;
      }
      drawHazardOrProp(ctx, obj, state.timeMs, state.saturation);
    }
  }

  // 4. Checkpoints (inkwells)
  for (const cp of state.checkpoints) {
    drawHazardOrProp(
      ctx,
      { ...cp, kind: cp.kind || 'checkpoint_inkwell' },
      state.timeMs,
      state.saturation
    );
  }

  // 5. Platforms
  for (const plat of state.platforms) {
    drawPlatform(ctx, plat, state.timeMs, state.saturation);
  }

  // 6. Uncollected pigment drops
  for (const drop of state.pigments) {
    if (!drop.collected) {
      drawPigmentDrop(ctx, drop, state.timeMs);
    }
  }

  // 7. Hazards & ink rings
  for (const haz of state.hazards) {
    if (haz.kind === 'skull_emitter') {
      const hasBgSkull = state.level.bgDecor?.some(
        (d) => d.kind === 'skull_plinth' && Math.hypot(d.x - haz.x, d.y - haz.y) < 80
      );
      if (hasBgSkull) continue;
      drawHazardOrProp(ctx, { ...haz, kind: 'skull_plinth' }, state.timeMs, state.saturation);
      continue;
    }
    drawHazardOrProp(ctx, haz, state.timeMs, state.saturation);
  }
  for (const ring of state.rings) {
    drawHazardOrProp(
      ctx,
      { ...ring, kind: 'ink_ring' },
      state.timeMs,
      state.saturation
    );
  }

  // 8. Goal
  if (state.level.goal) {
    drawHazardOrProp(ctx, state.level.goal, state.timeMs, state.saturation);
  }

  // 9. Frog player
  drawFrog(ctx, state.player, state.timeMs);

  // 10. Watercolor blooms & particles
  drawBloomsAndParticles(ctx);

  // 11. Sweeping lighthouse beam
  if (state.level.lighthouse) {
    drawLighthouseBeam(ctx, state.level.lighthouse, state.beamAngle, state.timeMs);
  }

  // 12. Restore world transform
  ctx.restore();
}

function tick(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (mode === 'playing' && !galleryOpen && !state.completed) {
    const input = {
      left: keys.left || touchInput.left,
      right: keys.right || touchInput.right,
      jumpHeld: keys.jumpHeld || touchInput.jumpHeld,
      jumpPressed: jumpQueued,
      dashPressed: dashQueued,
    };
    jumpQueued = false;
    dashQueued = false;

    stepLevel(state, input, dt, physicsEvents);
    updateCamera(cam, state.player, state.level, dt);
  } else {
    state.timeMs += dt * 1000;
  }

  renderFrame();
  window.requestAnimationFrame(tick);
}

// Keyboard controls
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space'].includes(code)) {
    e.preventDefault();
  }
  unlockAudio();

  if (code === 'Escape' && galleryOpen) {
    hideGallery();
    return;
  }

  if (code === 'KeyR' && mode === 'playing' && !galleryOpen) {
    startLevel(currentLevelIdx);
    return;
  }

  if (code === 'ArrowLeft' || code === 'KeyA') keys.left = true;
  if (code === 'ArrowRight' || code === 'KeyD') keys.right = true;
  if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
    if (!keys.jumpHeld) jumpQueued = true;
    keys.jumpHeld = true;
  }
  if (
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'KeyJ' ||
    code === 'KeyZ' ||
    code === 'KeyK' ||
    code === 'KeyX'
  ) {
    if (!e.repeat) dashQueued = true;
  }
});

window.addEventListener('keyup', (e) => {
  const code = e.code;
  if (code === 'ArrowLeft' || code === 'KeyA') keys.left = false;
  if (code === 'ArrowRight' || code === 'KeyD') keys.right = false;
  if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') keys.jumpHeld = false;
});

window.addEventListener('blur', () => {
  keys.left = false;
  keys.right = false;
  keys.jumpHeld = false;
  touchInput.left = false;
  touchInput.right = false;
  touchInput.jumpHeld = false;
});

// Touch button bindings
function bindTouchButton(btn, keyName, { edgeTrigger = false } = {}) {
  if (!btn) return;
  const press = (e) => {
    e.preventDefault();
    unlockAudio();
    btn.classList.add('active');
    if (keyName === 'jump') {
      if (!touchInput.jumpHeld) jumpQueued = true;
      touchInput.jumpHeld = true;
    } else if (keyName === 'dash') {
      if (edgeTrigger) dashQueued = true;
    } else {
      touchInput[keyName] = true;
    }
  };
  const release = (e) => {
    e.preventDefault();
    btn.classList.remove('active');
    if (keyName === 'jump') {
      touchInput.jumpHeld = false;
    } else if (keyName !== 'dash') {
      touchInput[keyName] = false;
    }
  };

  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('pointerleave', release);
}

bindTouchButton(dom.touchLeft, 'left');
bindTouchButton(dom.touchRight, 'right');
bindTouchButton(dom.touchJump, 'jump');
bindTouchButton(dom.touchDash, 'dash', { edgeTrigger: true });

// Page-switcher tabs (1-4)
dom.pageTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const idx = Number(tab.dataset.level);
    if (!Number.isFinite(idx)) return;
    unlockAudio();
    startLevel(idx);
  });
});

// UI Buttons
dom.btnPlay.addEventListener('click', () => {
  unlockAudio();
  startLevel(0);
});

dom.btnContinue.addEventListener('click', () => {
  unlockAudio();
  startLevel(saveData.highestLevel);
});

dom.btnTitleGallery.addEventListener('click', () => {
  unlockAudio();
  showGallery();
});

dom.btnGallery.addEventListener('click', () => {
  unlockAudio();
  if (galleryOpen) hideGallery();
  else showGallery();
});

dom.btnCloseGallery.addEventListener('click', hideGallery);
dom.btnCloseDetail.addEventListener('click', () => {
  dom.galleryDetail.classList.add('hidden');
});

dom.btnLang.addEventListener('click', () => {
  unlockAudio();
  setLanguage(saveData.lang === 'ua' ? 'ru' : 'ua');
});

dom.btnMute.addEventListener('click', () => {
  audio.unlock();
  const nextMuted = !audio.isMuted();
  audio.setMuted(nextMuted);
  saveData.muted = nextMuted;
  persistSave(saveData);
  if (!nextMuted) {
    audio.startAmbient();
  }
  updateHud();
});

dom.btnRestart.addEventListener('click', () => {
  unlockAudio();
  startLevel(currentLevelIdx);
});

dom.btnNextLevel.addEventListener('click', () => {
  unlockAudio();
  startLevel(currentLevelIdx + 1);
});

dom.btnReplayLevel.addEventListener('click', () => {
  unlockAudio();
  startLevel(currentLevelIdx);
});

dom.btnFinaleGallery.addEventListener('click', () => {
  unlockAudio();
  showGallery();
});

dom.btnPlayAgain.addEventListener('click', () => {
  unlockAudio();
  startLevel(0);
});

// Expose debug hook for automated browser verification
window.__GAME_DEBUG__ = {
  getState: () => state,
  loadLevel: (idx) => startLevel(idx),
  openGallery: () => showGallery(),
  setLang: (l) => setLanguage(l),
  isPointInBeam,
};

// Initialize UI & preload real artworks
updateLocalizedTexts();
updateCamera(cam, state.player, state.level, 1);
syncOverlays();
window.requestAnimationFrame(tick);

preloadArtAssets().then(() => {
  if (galleryOpen) {
    renderGallery();
  }
  if (mode === 'complete') {
    renderCompleteUnlockedThumbs();
  }
  renderFrame();
});
