const GRAVITY = 1450;
const MAX_RUN_SPEED = 265;
const RUN_ACCEL_GROUND = 1900;
const RUN_ACCEL_AIR = 1350;
const RUN_DECEL_GROUND = 2100;
const RUN_DECEL_AIR = 850;
const JUMP_VELOCITY = -560;
const GLIDE_MAX_FALL = 95;
const COYOTE_TIME = 0.16;
const JUMP_BUFFER_TIME = 0.16;
const DASH_DURATION = 0.16;
const DASH_COOLDOWN = 0.65;
const DASH_SPEED = 560;
const DASH_REVEAL_RADIUS = 240;
const DASH_REVEAL_TIME = 4.0;
const RESPAWN_DELAY = 0.45;
const INVULN_DURATION = 1.0;
const SARDINE_HOP_FRAC = 0.72;

/**
 * Checks whether a 2D point lies inside the lighthouse light cone.
 * @param {number} px
 * @param {number} py
 * @param {object|null|undefined} lighthouse
 * @param {number} beamAngle
 * @returns {boolean}
 */
export function isPointInBeam(px, py, lighthouse, beamAngle) {
  if (!lighthouse) return false;
  const dx = px - lighthouse.x;
  const dy = py - lighthouse.y;
  const distSq = dx * dx + dy * dy;
  const len = lighthouse.length ?? 0;
  if (distSq > len * len) return false;
  if (distSq === 0) return true;

  const pointAngle = Math.atan2(dy, dx);
  const diff = pointAngle - beamAngle;
  const wrapped = Math.atan2(Math.sin(diff), Math.cos(diff));
  return Math.abs(wrapped) <= (lighthouse.coneHalfAngle ?? 0);
}

/**
 * Creates the initial runtime state for a level definition.
 * @param {object} levelDef
 * @returns {object}
 */
export function createLevelState(levelDef) {
  const spawnX = levelDef.spawn?.x ?? 0;
  const spawnY = levelDef.spawn?.y ?? 0;
  const lighthouse = levelDef.lighthouse || null;
  const initialBeam = lighthouse
    ? (lighthouse.angleMin + lighthouse.angleMax) * 0.5
    : 0;

  return {
    level: levelDef,
    player: {
      x: spawnX,
      y: spawnY,
      w: 34,
      h: 32,
      vx: 0,
      vy: 0,
      facing: 1,
      flipScaleX: 1,
      onGround: false,
      coyoteTimer: 0,
      jumpBuffer: 0,
      gliding: false,
      dashTimer: 0,
      dashCooldown: 0,
      invulnTimer: 0,
      respawnTimer: 0,
      state: 'idle',
      animTime: 0,
    },
    platforms: (levelDef.platforms || []).map((p) => ({
      ...p,
      currX: p.x,
      currY: p.y,
      prevX: p.x,
      prevY: p.y,
      bounceAnim: 0,
      solidAlpha: p.phantom ? 0.25 : 1,
      revealTimer: 0,
    })),
    pigments: (levelDef.pigments || []).map((p, idx) => ({
      ...p,
      collected: false,
      bobPhase: idx * 1.3,
    })),
    hazards: (levelDef.hazards || []).map((h) => ({
      ...h,
      currX: h.x,
      currY: h.baseY ?? h.y,
      vy: 0,
      angle: 0,
      active: h.kind !== 'sardine',
      emitTimer: (h.interval || 2.8) * 0.5,
    })),
    rings: [],
    checkpoints: (levelDef.checkpoints || []).map((cp) => ({
      kind: 'checkpoint_inkwell',
      ...cp,
      activated: false,
    })),
    activeCheckpoint: { x: spawnX, y: spawnY },
    particles: [],
    blooms: [],
    saturation: 0.22,
    targetSaturation: 0.22,
    collectedCount: 0,
    totalPigments: (levelDef.pigments || []).length,
    completed: false,
    timeMs: 0,
    beamAngle: initialBeam,
  };
}

function approach(value, target, maxDelta) {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return target;
}

function spawnParticles(state, x, y, count, opts = {}) {
  const {
    color = '#231f20',
    minSpeed = 30,
    maxSpeed = 120,
    minR = 2,
    maxR = 4.5,
    life = 0.45,
    gravity = 180,
    alpha = 0.85,
    angleMin = 0,
    angleMax = Math.PI * 2,
  } = opts;

  for (let i = 0; i < count; i++) {
    const angle = angleMin + Math.random() * (angleMax - angleMin);
    const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
    const r = minR + Math.random() * (maxR - minR);
    const maxLife = life * (0.7 + Math.random() * 0.6);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r,
      color,
      alpha,
      baseAlpha: alpha,
      life: maxLife,
      maxLife,
      gravity,
    });
  }
}

function isPlatformInBeam(p, lighthouse, beamAngle) {
  if (!lighthouse) return false;
  const x0 = p.currX;
  const y0 = p.currY;
  const x1 = p.currX + p.w;
  const y1 = p.currY + p.h;
  const cx = p.currX + p.w * 0.5;
  const cy = p.currY + p.h * 0.5;
  return (
    isPointInBeam(cx, cy, lighthouse, beamAngle) ||
    isPointInBeam(x0, y0, lighthouse, beamAngle) ||
    isPointInBeam(x1, y0, lighthouse, beamAngle) ||
    isPointInBeam(x0, y1, lighthouse, beamAngle) ||
    isPointInBeam(x1, y1, lighthouse, beamAngle)
  );
}

function distToRect(px, py, rx, ry, rw, rh) {
  const cx = Math.max(rx, Math.min(px, rx + rw));
  const cy = Math.max(ry, Math.min(py, ry + rh));
  return Math.hypot(px - cx, py - cy);
}

function updateEnvironment(state, dt) {
  const timeSec = state.timeMs * 0.001;
  const lighthouse = state.level.lighthouse || null;

  if (lighthouse) {
    const mid = (lighthouse.angleMin + lighthouse.angleMax) * 0.5;
    const amp = (lighthouse.angleMax - lighthouse.angleMin) * 0.5;
    const speed = lighthouse.sweepSpeed ?? 0.8;
    state.beamAngle = mid + Math.sin(timeSec * speed) * amp;
  }

  for (let i = 0; i < state.platforms.length; i++) {
    const p = state.platforms[i];
    p.prevX = p.currX;
    p.prevY = p.currY;

    if (p.move) {
      const axis = p.move.axis || 'x';
      const range = p.move.range || 0;
      const speed = p.move.speed ?? 1;
      const phase = p.move.phase ?? 0;
      const offset = Math.sin(timeSec * speed + phase) * range;
      if (axis === 'x') {
        p.currX = p.x + offset;
        p.currY = p.y;
      } else {
        p.currX = p.x;
        p.currY = p.y + offset;
      }
    }

    if (p.bounceAnim > 0) {
      p.bounceAnim = Math.max(0, p.bounceAnim - dt * 4.5);
    }

    if (p.phantom) {
      if (p.revealTimer > 0) {
        p.revealTimer = Math.max(0, p.revealTimer - dt);
      }
      const lit = p.revealTimer > 0 || isPlatformInBeam(p, lighthouse, state.beamAngle);
      if (lit) {
        p.solidAlpha = Math.min(1, p.solidAlpha + dt * 5.0);
      } else {
        p.solidAlpha = Math.max(0.25, p.solidAlpha - dt * 1.4);
      }
    }
  }
}

function updateHazardsAndRings(state, dt) {
  const timeSec = state.timeMs * 0.001;

  for (let i = 0; i < state.hazards.length; i++) {
    const h = state.hazards[i];
    if (h.kind === 'sardine') {
      const period = h.period || 2.6;
      const phase = h.phase || 0;
      const baseY = h.baseY ?? h.y;
      const peakY = h.peakY ?? baseY - 140;
      const cycle = (((timeSec + phase) / period) % 1 + 1) % 1;

      if (cycle < SARDINE_HOP_FRAC) {
        const s = cycle / SARDINE_HOP_FRAC;
        const heightNorm = 4 * s * (1 - s);
        h.currX = h.x;
        h.currY = baseY + (peakY - baseY) * heightNorm;
        h.vy = ((peakY - baseY) * 4 * (1 - 2 * s)) / (period * SARDINE_HOP_FRAC);
        h.angle = Math.atan2(h.vy, 110);
        h.active = true;
      } else {
        h.currX = h.x;
        h.currY = baseY;
        h.vy = 0;
        h.angle = -Math.PI * 0.35;
        h.active = false;
      }
    } else if (h.kind === 'skull_emitter') {
      h.emitTimer -= dt;
      if (h.emitTimer <= 0) {
        const interval = h.interval || 2.8;
        h.emitTimer += interval;
        const dx = h.dirX ?? -1;
        const dy = h.dirY ?? 0;
        const len = Math.hypot(dx, dy) || 1;
        const spd = h.speed || 150;
        state.rings.push({
          kind: 'ink_ring',
          x: h.x,
          y: h.y,
          vx: (dx / len) * spd,
          vy: (dy / len) * spd,
          r: 14,
          life: 4.5,
          maxLife: 4.5,
        });
      }
    }
  }

  for (let i = state.rings.length - 1; i >= 0; i--) {
    const ring = state.rings[i];
    ring.x += ring.vx * dt;
    ring.y += ring.vy * dt;
    ring.life -= dt;
    if (ring.life <= 0) {
      state.rings.splice(i, 1);
    }
  }
}

function updateEffects(state, dt) {
  state.saturation +=
    (state.targetSaturation - state.saturation) * Math.min(1, dt * 4.5);

  for (let i = state.blooms.length - 1; i >= 0; i--) {
    const b = state.blooms[i];
    b.r += (b.maxR - b.r) * Math.min(1, dt * 3.5) + 90 * dt;
    b.alpha -= dt * 0.38;
    if (b.alpha <= 0.01 || b.r >= b.maxR) {
      state.blooms.splice(i, 1);
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (pt.gravity) pt.vy += pt.gravity * dt;
    pt.life -= dt;
    pt.alpha = Math.max(0, (pt.life / pt.maxLife) * (pt.baseAlpha ?? 0.85));
    if (pt.life <= 0) {
      state.particles.splice(i, 1);
    }
  }
}

function spawnEraserPoof(state, x, y) {
  spawnParticles(state, x, y, 16, {
    color: '#e8dcc8',
    minSpeed: 40,
    maxSpeed: 150,
    minR: 3,
    maxR: 6.5,
    life: 0.45,
    gravity: -40,
    alpha: 0.9,
  });
  spawnParticles(state, x, y, 8, {
    color: '#6b6560',
    minSpeed: 20,
    maxSpeed: 90,
    minR: 1.5,
    maxR: 3.5,
    life: 0.35,
    gravity: 60,
    alpha: 0.7,
  });
}

function triggerPlayerRespawn(state, events) {
  const { player } = state;
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;

  player.respawnTimer = RESPAWN_DELAY;
  player.vx = 0;
  player.vy = 0;
  player.gliding = false;
  player.dashTimer = 0;
  player.onGround = false;
  player._groundPlatform = null;

  spawnEraserPoof(state, cx, cy);
  events.onRespawn?.('pit');
}

function triggerHazardBonk(state, events) {
  const { player } = state;
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;

  player.vy = -300;
  player.vx = -(player.facing || 1) * 180;
  player.invulnTimer = 1.1;
  player.gliding = false;
  player.dashTimer = 0;
  player.onGround = false;
  player._groundPlatform = null;

  spawnEraserPoof(state, cx, cy);
  events.onRespawn?.('bonk');
}

/**
 * Advances the level simulation by dt seconds.
 * @param {object} state
 * @param {object} input
 * @param {number} dt
 * @param {object} [events]
 * @returns {object}
 */
export function stepLevel(state, input, dt, events = {}) {
  dt = Math.min(Math.max(dt, 0), 0.05);
  state.timeMs += dt * 1000;

  updateEnvironment(state, dt);
  updateHazardsAndRings(state, dt);
  updateEffects(state, dt);

  if (state.completed) {
    return state;
  }

  const { player } = state;

  if (player.respawnTimer > 0) {
    player.respawnTimer = Math.max(0, player.respawnTimer - dt);
    if (player.respawnTimer === 0) {
      player.x = state.activeCheckpoint.x;
      player.y = state.activeCheckpoint.y;
      player.vx = 0;
      player.vy = 0;
      player.onGround = false;
      player.gliding = false;
      player.dashTimer = 0;
      player.invulnTimer = INVULN_DURATION;
      player.flipScaleX = player.facing || 1;
      player.state = 'idle';
      spawnParticles(
        state,
        player.x + player.w * 0.5,
        player.y + player.h * 0.5,
        10,
        {
          color: '#7f6cb3',
          minSpeed: 25,
          maxSpeed: 85,
          minR: 2,
          maxR: 4,
          life: 0.35,
          gravity: -20,
        }
      );
    }
    return state;
  }

  // Timers
  if (player.invulnTimer > 0) {
    player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  }
  if (player.dashCooldown > 0) {
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  }
  if (player.onGround) {
    player.coyoteTimer = COYOTE_TIME;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }
  if (input.jumpPressed) {
    player.jumpBuffer = JUMP_BUFFER_TIME;
  } else {
    player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
  }

  // Carry player with moving platform they were standing on
  const gp = player._groundPlatform;
  if (player.onGround && gp && (!gp.phantom || gp.solidAlpha >= 0.5)) {
    player.x += gp.currX - gp.prevX;
    player.y += gp.currY - gp.prevY;
  }

  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveDir !== 0 && player.dashTimer <= 0) {
    player.facing = moveDir;
  }

  // Ink-Dash activation
  if (input.dashPressed && player.dashCooldown <= 0 && player.dashTimer <= 0) {
    if (moveDir !== 0) player.facing = moveDir;
    player.dashTimer = DASH_DURATION;
    player.dashCooldown = DASH_COOLDOWN;
    player.vx = player.facing * DASH_SPEED;
    player.vy = 0;
    player.gliding = false;
    events.onDash?.();

    const pcx = player.x + player.w * 0.5;
    const pcy = player.y + player.h * 0.5;
    spawnParticles(state, pcx, pcy, 12, {
      color: '#231f20',
      minSpeed: 50,
      maxSpeed: 170,
      minR: 2,
      maxR: 5,
      life: 0.35,
      gravity: 90,
      alpha: 0.85,
    });

    let newlyRevealed = false;
    for (let i = 0; i < state.platforms.length; i++) {
      const p = state.platforms[i];
      if (!p.phantom) continue;
      if (distToRect(pcx, pcy, p.currX, p.currY, p.w, p.h) <= DASH_REVEAL_RADIUS) {
        const wasLit = p.solidAlpha >= 0.5 || p.revealTimer > 0;
        p.revealTimer = DASH_REVEAL_TIME;
        if (!wasLit) newlyRevealed = true;
      }
    }
    if (newlyRevealed) {
      events.onReveal?.();
    }
  }

  // Horizontal & vertical velocities
  if (player.dashTimer > 0) {
    player.dashTimer = Math.max(0, player.dashTimer - dt);
    player.vx = player.facing * DASH_SPEED;
    player.vy = 0;
    if (Math.random() < 0.7) {
      spawnParticles(
        state,
        player.x + player.w * 0.5 - player.facing * 12,
        player.y + player.h * 0.5 + (Math.random() - 0.5) * 14,
        1,
        {
          color: '#231f20',
          minSpeed: 10,
          maxSpeed: 40,
          minR: 2,
          maxR: 4,
          life: 0.25,
          gravity: 30,
          alpha: 0.65,
        }
      );
    }
  } else {
    const accel = player.onGround ? RUN_ACCEL_GROUND : RUN_ACCEL_AIR;
    const decel = player.onGround ? RUN_DECEL_GROUND : RUN_DECEL_AIR;
    if (moveDir !== 0) {
      player.vx = approach(player.vx, moveDir * MAX_RUN_SPEED, accel * dt);
    } else {
      player.vx = approach(player.vx, 0, decel * dt);
    }

    player.vy += GRAVITY * dt;

    if (player.jumpBuffer > 0 && player.coyoteTimer > 0) {
      player.vy = JUMP_VELOCITY;
      player.onGround = false;
      player.coyoteTimer = 0;
      player.jumpBuffer = 0;
      player.gliding = false;
      player._groundPlatform = null;
      events.onJump?.();
      spawnParticles(state, player.x + player.w * 0.5, player.y + player.h, 5, {
        color: '#8f8478',
        minSpeed: 20,
        maxSpeed: 65,
        minR: 1.8,
        maxR: 3.2,
        life: 0.28,
        gravity: 40,
        alpha: 0.6,
        angleMin: -Math.PI,
        angleMax: 0,
      });
    }

    // Flower-Hat Glide
    if (!player.onGround && player.vy > 0 && input.jumpHeld && player.dashTimer <= 0) {
      const wasGliding = player.gliding;
      player.gliding = true;
      if (player.vy > GLIDE_MAX_FALL) {
        player.vy = GLIDE_MAX_FALL;
      }
      if (!wasGliding) {
        events.onGlide?.();
      }
    } else {
      player.gliding = false;
    }
  }

  // Move & resolve collisions
  const prevY = player.y;
  const prevBottom = prevY + player.h;
  const worldWidth = state.level.worldWidth || 960;

  // X axis
  player.x += player.vx * dt;
  if (player.x < 0) {
    player.x = 0;
    player.vx = 0;
  } else if (player.x + player.w > worldWidth) {
    player.x = worldWidth - player.w;
    player.vx = 0;
  }

  for (let i = 0; i < state.platforms.length; i++) {
    const p = state.platforms[i];
    if (p.oneWay) continue;
    if (p.phantom && p.solidAlpha < 0.5) continue;

    if (
      player.x + player.w > p.currX &&
      player.x < p.currX + p.w &&
      player.y + player.h > p.currY &&
      player.y < p.currY + p.h
    ) {
      if (player.vx > 0) {
        player.x = p.currX - player.w;
        player.vx = 0;
      } else if (player.vx < 0) {
        player.x = p.currX + p.w;
        player.vx = 0;
      }
    }
  }

  // Y axis
  player.y += player.vy * dt;
  player.onGround = false;
  player._groundPlatform = null;

  for (let i = 0; i < state.platforms.length; i++) {
    const p = state.platforms[i];
    if (p.phantom && p.solidAlpha < 0.5) continue;

    const overlapX = player.x + player.w > p.currX && player.x < p.currX + p.w;
    const overlapY = player.y + player.h > p.currY && player.y < p.currY + p.h;
    if (!overlapX || !overlapY) continue;

    if (p.oneWay) {
      if (prevBottom <= p.prevY + 6 && player.vy >= 0) {
        if (p.bouncePower) {
          player.y = p.currY - player.h;
          player.vy = -p.bouncePower;
          p.bounceAnim = 1;
          player.onGround = false;
          player.gliding = false;
          events.onBounce?.(p.kind);
          spawnParticles(state, player.x + player.w * 0.5, p.currY, 7, {
            color: '#f4d35e',
            minSpeed: 35,
            maxSpeed: 100,
            minR: 2,
            maxR: 4,
            life: 0.32,
            gravity: 120,
          });
        } else {
          player.y = p.currY - player.h;
          player.vy = 0;
          player.onGround = true;
          player._groundPlatform = p;
        }
      }
    } else {
      const movingDeltaY = Math.abs(p.currY - p.prevY);
      if (player.vy >= 0 && prevBottom <= p.prevY + Math.max(10, movingDeltaY + 8)) {
        if (p.bouncePower) {
          player.y = p.currY - player.h;
          player.vy = -p.bouncePower;
          p.bounceAnim = 1;
          player.onGround = false;
          player.gliding = false;
          events.onBounce?.(p.kind);
          spawnParticles(state, player.x + player.w * 0.5, p.currY, 7, {
            color: '#f4d35e',
            minSpeed: 35,
            maxSpeed: 100,
            minR: 2,
            maxR: 4,
            life: 0.32,
            gravity: 120,
          });
        } else {
          player.y = p.currY - player.h;
          player.vy = 0;
          player.onGround = true;
          player._groundPlatform = p;
        }
      } else if (player.vy < 0 && prevY >= p.prevY + p.h - 10) {
        player.y = p.currY + p.h;
        player.vy = 0;
      }
    }
  }

  if (player.onGround) {
    player.gliding = false;
  }

  const pcx = player.x + player.w * 0.5;
  const pcy = player.y + player.h * 0.5;

  // Checkpoints
  for (let i = 0; i < state.checkpoints.length; i++) {
    const cp = state.checkpoints[i];
    if (!cp.activated && Math.hypot(pcx - cp.x, pcy - cp.y) <= 42) {
      cp.activated = true;
      state.activeCheckpoint = {
        x: cp.x - player.w / 2,
        y: cp.y - player.h - 2,
      };
      spawnParticles(state, cp.x, cp.y - 14, 14, {
        color: '#d49a3a',
        minSpeed: 35,
        maxSpeed: 120,
        minR: 2,
        maxR: 4.5,
        life: 0.55,
        gravity: -30,
      });
      events.onCheckpoint?.(cp);
    }
  }

  // Pigments
  for (let i = 0; i < state.pigments.length; i++) {
    const pig = state.pigments[i];
    if (!pig.collected && Math.hypot(pcx - pig.x, pcy - pig.y) <= 30) {
      pig.collected = true;
      state.collectedCount += 1;
      state.targetSaturation =
        0.22 + 0.78 * (state.collectedCount / Math.max(1, state.totalPigments));
      state.blooms.push({
        x: pig.x,
        y: pig.y,
        r: 10,
        maxR: 420,
        color: pig.color,
        alpha: 0.55,
      });
      spawnParticles(state, pig.x, pig.y, 16, {
        color: pig.color,
        minSpeed: 40,
        maxSpeed: 160,
        minR: 2.5,
        maxR: 5.5,
        life: 0.55,
        gravity: 60,
      });
      events.onPigment?.(pig, state.collectedCount);
    }
  }

  // Pitfall & Hazard collisions
  const worldHeight = state.level.worldHeight || 720;
  if (player.y > worldHeight + 80) {
    triggerPlayerRespawn(state, events);
    return state;
  }

  let hitHazard = false;
  if (player.invulnTimer <= 0) {
    for (let i = 0; i < state.hazards.length; i++) {
      const h = state.hazards[i];
      if (h.kind === 'sardine' && h.active) {
        if (Math.hypot(pcx - h.currX, pcy - h.currY) <= 22) {
          hitHazard = true;
          break;
        }
      }
    }
  }

  if (!hitHazard && player.invulnTimer <= 0) {
    for (let i = 0; i < state.rings.length; i++) {
      const ring = state.rings[i];
      if (Math.hypot(pcx - ring.x, pcy - ring.y) <= (ring.r || 14) + 11) {
        hitHazard = true;
        break;
      }
    }
  }

  if (hitHazard) {
    triggerHazardBonk(state, events);
  }

  // Goal
  const g = state.level.goal;
  if (
    g &&
    player.x + player.w > g.x &&
    player.x < g.x + g.w &&
    player.y + player.h > g.y &&
    player.y < g.y + g.h
  ) {
    state.completed = true;
    spawnParticles(state, g.x + g.w * 0.5, g.y + g.h * 0.5, 24, {
      color: '#e07a9a',
      minSpeed: 50,
      maxSpeed: 190,
      minR: 2.5,
      maxR: 5.5,
      life: 0.75,
      gravity: 40,
    });
    events.onGoal?.(state);
  }

  // Smooth 2.5D paper-cutout flip & animation state
  const currentFlip = player.flipScaleX ?? (player.facing || 1);
  player.flipScaleX = Math.max(
    -1,
    Math.min(1, approach(currentFlip, player.facing || 1, 14 * dt))
  );

  player.animTime += dt;
  if (player.dashTimer > 0) {
    player.state = 'dash';
  } else if (player.gliding) {
    player.state = 'glide';
  } else if (!player.onGround) {
    player.state = 'jump';
  } else if (Math.abs(player.vx) > 15) {
    player.state = 'run';
  } else {
    player.state = 'idle';
  }

  return state;
}
