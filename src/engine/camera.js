/**
 * Creates a camera state object for a given viewport size.
 * @param {number} viewW
 * @param {number} viewH
 * @returns {object}
 */
export function createCamera(viewW, viewH) {
  return {
    x: 0,
    y: 0,
    viewW,
    viewH,
    shakeTime: 0,
    shakeMag: 0,
    _shakeDuration: 0,
    _baseX: 0,
    _baseY: 0,
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Smoothly updates camera position with horizontal lookahead, world clamping, and screen shake.
 * @param {object} cam
 * @param {object} player
 * @param {object} levelDef
 * @param {number} dt
 */
export function updateCamera(cam, player, levelDef, dt) {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  const maxX = Math.max(0, (levelDef.worldWidth || cam.viewW) - cam.viewW);
  const maxY = Math.max(0, (levelDef.worldHeight || cam.viewH) - cam.viewH);

  const lookAhead = (player.facing || 1) * 50;
  const targetX = clamp(
    player.x + player.w * 0.5 + lookAhead - cam.viewW * 0.5,
    0,
    maxX
  );
  const targetY = clamp(
    player.y + player.h * 0.5 - cam.viewH * 0.5,
    0,
    maxY
  );

  const lerpX = 1 - Math.exp(-7.5 * safeDt);
  const lerpY = 1 - Math.exp(-6.0 * safeDt);

  const baseX = cam._baseX !== undefined ? cam._baseX : cam.x;
  const baseY = cam._baseY !== undefined ? cam._baseY : cam.y;

  cam._baseX = clamp(baseX + (targetX - baseX) * lerpX, 0, maxX);
  cam._baseY = clamp(baseY + (targetY - baseY) * lerpY, 0, maxY);

  let jx = 0;
  let jy = 0;
  if (cam.shakeTime > 0) {
    const ratio = cam._shakeDuration > 0 ? cam.shakeTime / cam._shakeDuration : 1;
    const curMag = cam.shakeMag * ratio;
    jx = (Math.random() * 2 - 1) * curMag;
    jy = (Math.random() * 2 - 1) * curMag;
    cam.shakeTime = Math.max(0, cam.shakeTime - safeDt);
    if (cam.shakeTime === 0) {
      cam.shakeMag = 0;
      cam._shakeDuration = 0;
    }
  }

  cam.x = clamp(cam._baseX + jx, 0, maxX);
  cam.y = clamp(cam._baseY + jy, 0, maxY);
}

/**
 * Triggers a decaying screen shake effect on the camera.
 * @param {object} cam
 * @param {number} mag
 * @param {number} duration
 */
export function triggerShake(cam, mag, duration) {
  cam.shakeMag = Math.max(cam.shakeMag || 0, mag);
  cam.shakeTime = Math.max(cam.shakeTime || 0, duration);
  cam._shakeDuration = Math.max(cam._shakeDuration || 0, duration);
}
