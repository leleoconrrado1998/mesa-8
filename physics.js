export const BALL_RADIUS = 0.029;
export const TIP_LIMIT = 0.8;
export const MAX_ELEVATION = 0.48;

export const TABLE = Object.freeze({
  halfWidth: 0.68,
  halfLength: 1.36,
  cornerOpening: 0.099,
  sideOpening: 0.091,
});

const { halfWidth, halfLength, cornerOpening, sideOpening } = TABLE;
const diameter = BALL_RADIUS * 2;
const fixedStep = 1 / 360;
const ballRestitution = 0.96;
const railRestitution = 0.79;
const angularInertiaFactor = 5 / 2;
const slipResponseFactor = 1 + angularInertiaFactor;
const clothGrip = 1.65;
const minimumSlip = 0.006;
const cueStart = 0.68;
const rackOrder = [1, 10, 3, 4, 8, 12, 13, 2, 14, 5, 6, 11, 7, 15, 9];

export const POCKETS = Object.freeze([
  { x: -halfWidth, z: -halfLength, radius: 0.064 },
  { x: halfWidth, z: -halfLength, radius: 0.064 },
  { x: -halfWidth, z: 0, radius: 0.069 },
  { x: halfWidth, z: 0, radius: 0.069 },
  { x: -halfWidth, z: halfLength, radius: 0.064 },
  { x: halfWidth, z: halfLength, radius: 0.064 },
].map(Object.freeze));

const rails = [];
for (const sign of [-1, 1]) {
  rails.push(
    { axis: 'x', along: 'z', line: sign * halfWidth, sign, min: -halfLength + cornerOpening, max: -sideOpening },
    { axis: 'x', along: 'z', line: sign * halfWidth, sign, min: sideOpening, max: halfLength - cornerOpening },
    { axis: 'z', along: 'x', line: sign * halfLength, sign, min: -halfWidth + cornerOpening, max: halfWidth - cornerOpening },
  );
}

function resetBall(ball, x, z) {
  Object.assign(ball, {
    x, z, vx: 0, vz: 0, pocketed: false,
    rollX: 0, rollZ: 0, sideSpin: 0, spinGrip: 0,
  });
}

function applyCloth(ball) {
  const previousVx = ball.vx;
  const previousVz = ball.vz;
  const slipX = ball.rollX - previousVx;
  const slipZ = ball.rollZ - previousVz;
  const slip = ball.spinGrip > 0 ? Math.hypot(slipX, slipZ) : 0;
  const sliding = slip > minimumSlip;

  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > 0) {
    const nextSpeed = speed - (0.43 + 0.075 * speed) * fixedStep;
    const ratio = nextSpeed > (sliding ? 0 : 0.012) ? nextSpeed / speed : 0;
    ball.vx *= ratio;
    ball.vz *= ratio;
  }

  ball.sideSpin *= 1 - 0.72 * fixedStep;

  // rollX/rollZ express the spin as the center velocity of a freely rolling ball.
  // Cushion and ball impacts change translation immediately, leaving spin to
  // turn that slip into follow, draw, or swerve as the felt grips the ball.
  if (!sliding) {
    ball.rollX = ball.vx;
    ball.rollZ = ball.vz;
    return;
  }

  const correction = Math.min(slip / slipResponseFactor, clothGrip * fixedStep) / slip;
  const linear = correction * ball.spinGrip;
  const angular = correction * (slipResponseFactor - ball.spinGrip);
  ball.rollX += ball.vx - previousVx - slipX * angular;
  ball.rollZ += ball.vz - previousVz - slipZ * angular;
  ball.vx += slipX * linear;
  ball.vz += slipZ * linear;
}

function captureBall(ball, events) {
  const beyondRail =
    Math.abs(ball.x) > halfWidth + BALL_RADIUS ||
    Math.abs(ball.z) > halfLength + BALL_RADIUS;

  for (const [index, pocket] of POCKETS.entries()) {
    const dx = ball.x - pocket.x;
    const dz = ball.z - pocket.z;
    const captureRadius = beyondRail ? pocket.radius + BALL_RADIUS * 2 : pocket.radius;
    if (dx * dx + dz * dz > captureRadius * captureRadius) continue;

    events.push({
      type: 'pocket', number: ball.number, speed: Math.hypot(ball.vx, ball.vz),
      pocket: index, x: pocket.x, z: pocket.z,
    });
    ball.pocketed = true;
    ball.vx = 0;
    ball.vz = 0;
    ball.rollX = 0;
    ball.rollZ = 0;
    ball.sideSpin = 0;
    return true;
  }
  return false;
}

function collideWithRail(ball, rail, events) {
  const { axis, along, line, sign, min, max } = rail;
  const position = ball[along];
  const nearest = Math.max(min, Math.min(max, position));
  let acrossNormal = -sign;
  let alongNormal = 0;
  let distance = (ball[axis] - line) * acrossNormal;

  if (position !== nearest) {
    const offset = position - nearest;
    const delta = ball[axis] - line;
    distance = Math.hypot(offset, delta);
    if (distance >= BALL_RADIUS) return;
    acrossNormal = delta / distance;
    alongNormal = offset / distance;
  } else if (distance >= BALL_RADIUS) {
    return;
  }

  const penetration = BALL_RADIUS - distance;
  ball[axis] += acrossNormal * penetration;
  ball[along] += alongNormal * penetration;

  const acrossVelocity = axis === 'x' ? 'vx' : 'vz';
  const alongVelocity = axis === 'x' ? 'vz' : 'vx';
  const speed = -(ball[acrossVelocity] * acrossNormal + ball[alongVelocity] * alongNormal);
  if (speed <= 0) return;

  const impulse = speed * (1 + railRestitution);
  ball[acrossVelocity] += impulse * acrossNormal;
  ball[alongVelocity] += impulse * alongNormal;

  if (ball.sideSpin !== 0) {
    const nx = axis === 'x' ? acrossNormal : alongNormal;
    const nz = axis === 'z' ? acrossNormal : alongNormal;
    const frictionLimit = impulse * 0.18;
    const tangentImpulse = Math.max(-frictionLimit, Math.min(frictionLimit, -ball.sideSpin / slipResponseFactor));
    ball.vx -= nz * tangentImpulse;
    ball.vz += nx * tangentImpulse;
    ball.sideSpin += angularInertiaFactor * tangentImpulse;
  }

  if (speed > 0.08) {
    events.push({ type: 'rail', number: ball.number, speed, x: ball.x, z: ball.z });
  }
}

function collideBalls(first, second, events) {
  const dx = second.x - first.x;
  const dz = second.z - first.z;
  const distanceSquared = dx * dx + dz * dz;
  if (distanceSquared >= diameter * diameter) return;

  const distance = Math.sqrt(distanceSquared);
  const nx = distance > 0 ? dx / distance : 1;
  const nz = distance > 0 ? dz / distance : 0;
  const separation = (diameter - distance) * 0.5;
  first.x -= nx * separation;
  first.z -= nz * separation;
  second.x += nx * separation;
  second.z += nz * separation;

  const speed = (first.vx - second.vx) * nx + (first.vz - second.vz) * nz;
  if (speed <= 0) return;

  const impulse = speed * (1 + ballRestitution) * 0.5;
  first.vx -= impulse * nx;
  first.vz -= impulse * nz;
  second.vx += impulse * nx;
  second.vz += impulse * nz;
  if (speed > 0.08) {
    events.push({
      type: 'ball', number: first.number, other: second.number, speed,
      x: (first.x + second.x) * 0.5, z: (first.z + second.z) * 0.5,
    });
  }
}

export function createGame() {
  const balls = Array.from({ length: 16 }, (_, number) => ({ number }));
  const cue = balls[0];
  let accumulated = 0;

  function reset() {
    accumulated = 0;
    resetBall(cue, 0, cueStart);

    const spacing = diameter + 0.001;
    let index = 0;
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column <= row; column++) {
        const x = (column - row * 0.5) * spacing;
        const z = -0.55 - row * spacing * Math.sqrt(3) * 0.5;
        resetBall(balls[rackOrder[index++]], x, z);
      }
    }
  }

  function isMoving() {
    return balls.some(ball => ball.vx !== 0 || ball.vz !== 0 ||
      (ball.spinGrip > 0 && Math.hypot(ball.rollX, ball.rollZ) > minimumSlip));
  }

  function shoot(dx, dz, power, { tipX = 0, tipY = 0, elevation = 0 } = {}) {
    const magnitude = Math.hypot(dx, dz);
    if (cue.pocketed || isMoving() || !Number.isFinite(magnitude) || magnitude === 0 || !Number.isFinite(power) || power <= 0) {
      return false;
    }

    tipX = Number.isFinite(tipX) ? tipX : 0;
    tipY = Number.isFinite(tipY) ? tipY : 0;
    const offset = Math.hypot(tipX, tipY);
    if (offset > TIP_LIMIT) {
      const ratio = TIP_LIMIT / offset;
      tipX *= ratio;
      tipY *= ratio;
    }
    const angle = Number.isFinite(elevation) ? Math.min(MAX_ELEVATION, Math.max(0, elevation)) : 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const forwardX = dx / magnitude;
    const forwardZ = dz / magnitude;
    const contactEfficiency = 1 + 0.25 * (tipX * tipX + tipY * tipY);
    const strike = Math.min(power, 1) * 5.8 / contactEfficiency;
    const speed = strike * cos;
    cue.vx = forwardX * speed;
    cue.vz = forwardZ * speed;

    const verticalGrip = Math.min(1, Math.abs(tipY) * 5);
    const lateralRoll = strike * angularInertiaFactor * tipX * sin;
    const forwardRoll = speed + verticalGrip * (strike * angularInertiaFactor * tipY - speed);
    cue.rollX = forwardX * forwardRoll - forwardZ * lateralRoll;
    cue.rollZ = forwardZ * forwardRoll + forwardX * lateralRoll;
    cue.sideSpin = angularInertiaFactor * tipX * speed;
    cue.spinGrip = Math.min(1, verticalGrip + Math.abs(tipX * sin) * 3);
    return true;
  }

  function respawnCue() {
    if (!cue.pocketed || isMoving()) return false;

    const spacing = diameter + 0.002;
    const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7];
    for (const row of offsets) {
      for (const column of offsets) {
        const x = column * spacing;
        const z = cueStart + row * spacing;
        const occupied = balls.some(ball => !ball.pocketed && Math.hypot(ball.x - x, ball.z - z) < spacing);
        if (!occupied) {
          resetBall(cue, x, z);
          return true;
        }
      }
    }
    return false;
  }

  function step(seconds) {
    const events = [];
    if (!Number.isFinite(seconds) || seconds <= 0) return events;

    if (!isMoving()) {
      accumulated = 0;
      return events;
    }

    const frameTime = Math.min(seconds, 0.12);
    accumulated += frameTime;
    while (accumulated >= fixedStep) {
      accumulated -= fixedStep;
      const firstEvent = events.length;

      for (const ball of balls) {
        if (ball.pocketed) continue;
        ball.x += ball.vx * fixedStep;
        ball.z += ball.vz * fixedStep;
        if (captureBall(ball, events)) continue;
        for (const rail of rails) collideWithRail(ball, rail, events);
        applyCloth(ball);
      }

      for (let i = 0; i < balls.length; i++) {
        const first = balls[i];
        if (first.pocketed) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const second = balls[j];
          if (!second.pocketed) collideBalls(first, second, events);
        }
      }

      const time = Math.max(0, frameTime - accumulated);
      for (let i = firstEvent; i < events.length; i++) events[i].time = time;
    }
    return events;
  }

  reset();
  return { balls, reset, isMoving, shoot, respawnCue, step };
}
