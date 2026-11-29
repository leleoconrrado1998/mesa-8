import { BALL_RADIUS, TABLE, createGame } from './physics.js';
import { createScene } from './scene.js';
import { createSound } from './sound.js';

const canvas = document.querySelector('#game-canvas');
const overlay = document.querySelector('#start-overlay');
const startButton = document.querySelector('#start-button');
const restartButton = document.querySelector('#restart-button');
const overlayTitle = document.querySelector('#overlay-title');
const overlayDescription = document.querySelector('#overlay-description');
const helpButton = document.querySelector('#help-button');
const fullscreenButton = document.querySelector('#fullscreen-button');
const gameStatus = document.querySelector('#game-status');
const shotCount = document.querySelector('#shot-count');
const pocketedCount = document.querySelector('#pocketed-count');
const hint = document.querySelector('#game-hint');
const touchControls = document.querySelector('#touch-controls');
const touchAim = touchControls.querySelector('[data-action="aim"]');
const touchCrouch = touchControls.querySelector('[data-action="crouch"]');

const TABLE_HEIGHT = 0.80;
const STANDING_HEIGHT = 1.57;
const CROUCH_HEIGHT = 1.08;
const START = { x: 0, y: STANDING_HEIGHT, z: 2.42, yaw: 0, pitch: -0.28, roll: 0 };
const WALK_LIMIT = { x: 3.11, z: 3.18 };
const POWER_TIME = 0.95;
const STRIKE_TIME = 0.088;
const TWO_PI = 2 * Math.PI;
const LOOK_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const coarsePointer = matchMedia('(pointer: coarse)');

function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

function wrap(angle) {
  return ((angle + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
}

function write(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function init() {
  let scene;
  try {
    scene = createScene(canvas);
  } catch (error) {
    console.error(error);
    write(overlayDescription, 'Use um navegador com WebGL e aceleração gráfica para abrir a mesa em 3D.');
    write(gameStatus, 'Gráficos indisponíveis');
    startButton.disabled = true;
    helpButton.disabled = true;
    return;
  }

  const game = createGame();
  const sound = createSound();
  const player = { ...START };
  const camera = { ...START, yaw: -0.17 };
  const keys = new Set();
  const touchActions = new Set();
  const cue = { targetX: 0, targetZ: 0, dx: 0, dz: -1, pull: 0 };
  let playing = false;
  let started = false;
  let locked = false;
  let aiming = false;
  let crouched = false;
  let aimYaw = 0;
  let aimPitch = -0.09;
  let chargeInput = null;
  let power = 0;
  let stroke = null;
  let drag = null;
  let scratch = false;
  let shots = 0;
  let pocketed = 0;
  let message = '';
  let messageRemaining = 0;
  let elapsed = 0;

  function requestMouse() {
    if (!coarsePointer.matches && canvas.requestPointerLock && document.pointerLockElement !== canvas) {
      try {
        canvas.requestPointerLock()?.catch(() => {});
      } catch {
        // Dragging and the arrow keys remain available in embedded browsers.
      }
    }
  }

  function resume() {
    started = true;
    playing = true;
    overlay.hidden = true;
    touchControls.hidden = false;
    document.body.dataset.playing = 'true';
    canvas.focus({ preventScroll: true });
    sound.resume();
    requestMouse();
  }

  function abortInput() {
    keys.clear();
    touchActions.clear();
    chargeInput = null;
    power = 0;
    drag = null;
  }

  function pause(help = false) {
    if (!started) return;
    playing = false;
    abortInput();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    write(overlayTitle, help ? 'Controles' : 'Jogo pausado');
    write(overlayDescription, help ? 'Explore a mesa e alinhe a tacada pela posição do taco.' : 'Volte à mesa para continuar o treino.');
    write(startButton, 'Continuar');
    restartButton.hidden = false;
    touchControls.hidden = true;
    document.body.dataset.playing = 'false';
    overlay.hidden = false;
    startButton.focus({ preventScroll: true });
  }

  function restart() {
    game.reset();
    Object.assign(player, START);
    Object.assign(camera, START);
    aiming = false;
    crouched = false;
    stroke = null;
    scratch = false;
    shots = 0;
    pocketed = 0;
    message = '';
    messageRemaining = 0;
    resume();
  }

  function announce(text, duration = 2.6) {
    message = text;
    messageRemaining = duration;
  }

  function toggleAim() {
    if (stroke) return;
    if (aiming) {
      abortInput();
      aiming = false;
      return;
    }
    if (game.isMoving() || game.balls[0].pocketed || pocketed === 15) return;
    const white = game.balls[0];
    const dx = white.x - player.x;
    const dz = white.z - player.z;
    if (Math.hypot(dx, dz) > 1.90) {
      announce('Aproxime-se da bola branca para preparar a tacada.');
      return;
    }
    aimYaw = Math.atan2(dx, -dz);
    aimPitch = -0.095;
    aiming = true;
    messageRemaining = 0;
  }

  function look(dx, dy) {
    if (stroke) return;
    if (aiming) {
      aimYaw = wrap(aimYaw + dx * 0.0021);
      aimPitch = clamp(aimPitch - dy * 0.0017, -0.67, 0.43);
    } else {
      player.yaw = wrap(player.yaw + dx * 0.0028);
      player.pitch = clamp(player.pitch - dy * 0.0025, -1.12, 1.10);
    }
  }

  function startCharge(input) {
    if (!playing || !aiming || stroke || chargeInput !== null || game.isMoving()) return;
    chargeInput = input;
    power = 0.05;
  }

  function releaseCharge(input) {
    if (chargeInput !== input) return;
    chargeInput = null;
    stroke = { remaining: STRIKE_TIME, power, yaw: aimYaw };
  }

  function contactWhite() {
    if (game.shoot(Math.sin(stroke.yaw), -Math.cos(stroke.yaw), stroke.power)) {
      sound.hit(stroke.power);
      shots += 1;
    }
    aiming = false;
    power = 0;
    stroke = null;
  }

  function stepGame(dt) {
    for (const event of game.step(dt)) {
      if (event.type === 'pocket') {
        sound.pocket();
        if (event.number === 0) {
          scratch = true;
          announce('A branca caiu. Ela volta assim que as bolas pararem.');
        } else {
          pocketed += 1;
          if (pocketed === 15) announce('Mesa limpa. Treino concluído!');
        }
      } else if (event.type === 'ball' || event.type === 'rail') {
        sound.collision(event.speed, event.type === 'rail');
      }
    }
    if (scratch && !game.isMoving() && game.respawnCue()) {
      scratch = false;
      if (pocketed < 15) announce('Bola branca reposta.');
    }
  }

  function movePlayer(dt) {
    const down = (key, action) => Number(keys.has(key) || touchActions.has(action));
    const turn = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
    const tilt = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
    if (turn || tilt) look(turn * dt * 550, tilt * dt * 465);

    if (aiming) return;
    const forward = down('KeyW', 'forward') - down('KeyS', 'back');
    const side = down('KeyD', 'right') - down('KeyA', 'left');
    if (!forward && !side) return;
    const walkingSpeed = (crouched ? 1.00 : 1.95) * dt / Math.hypot(forward, side);
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const x = clamp(player.x + (forward * sin + side * cos) * walkingSpeed, -WALK_LIMIT.x, WALK_LIMIT.x);
    const z = clamp(player.z + (-forward * cos + side * sin) * walkingSpeed, -WALK_LIMIT.z, WALK_LIMIT.z);
    const clearanceX = TABLE.halfWidth + 0.25;
    const clearanceZ = TABLE.halfLength + 0.25;
    if (Math.abs(x) >= clearanceX || Math.abs(player.z) >= clearanceZ) player.x = x;
    if (Math.abs(player.x) >= clearanceX || Math.abs(z) >= clearanceZ) player.z = z;
  }

  function placeCamera(dt) {
    const lean = Number(keys.has('KeyE') || touchActions.has('lean-right'))
      - Number(keys.has('KeyQ') || touchActions.has('lean-left'));
    let x = player.x;
    let z = player.z;
    let yaw = started ? player.yaw : -0.17;
    let pitch = player.pitch;
    let y = crouched ? CROUCH_HEIGHT : STANDING_HEIGHT;
    if (aiming) {
      const white = game.balls[0];
      yaw = stroke?.yaw ?? aimYaw;
      pitch = aimPitch;
      x = white.x - Math.sin(yaw) * 0.81;
      z = white.z + Math.cos(yaw) * 0.81;
      y = TABLE_HEIGHT + BALL_RADIUS + (crouched ? 0.083 : 0.145);
    }

    const offset = lean * (aiming ? 0.105 : 0.25);
    const smooth = 1 - Math.exp(-dt * (aiming ? 18 : 12));
    camera.x += (x + Math.cos(yaw) * offset - camera.x) * smooth;
    camera.y += (y - Math.abs(lean) * 0.045 - camera.y) * smooth;
    camera.z += (z + Math.sin(yaw) * offset - camera.z) * smooth;
    camera.yaw = wrap(camera.yaw + wrap(yaw - camera.yaw) * smooth);
    camera.pitch += (pitch - camera.pitch) * smooth;
    camera.roll += (lean * -0.125 - camera.roll) * smooth;
  }

  function refreshHud() {
    write(shotCount, String(shots));
    write(pocketedCount, `${pocketed}/15`);
    write(gameStatus, pocketed === 15 ? 'Mesa limpa' : aiming ? 'Em posição' : 'Treino livre');
    if (touchAim.ariaPressed !== String(aiming)) touchAim.ariaPressed = String(aiming);
    if (touchCrouch.ariaPressed !== String(crouched)) touchCrouch.ariaPressed = String(crouched);

    let text;
    if (!started) text = '';
    else if (messageRemaining > 0) text = message;
    else if (pocketed === 15) text = 'Reinicie a mesa no menu para jogar de novo.';
    else if (stroke) text = '';
    else if (chargeInput !== null) text = 'Solte para dar a tacada';
    else if (aiming) {
      if (coarsePointer.matches) text = 'Arraste para alinhar o taco · Segure e solte Tacada';
      else if (!locked) text = 'Botão direito ou setas para mirar · Segure e solte o clique esquerdo';
      else text = 'Alinhe o taco · Segure e solte o clique esquerdo';
    } else if (game.isMoving()) text = 'Observe a mesa enquanto as bolas rolam';
    else if (coarsePointer.matches) text = 'Explore a mesa · Toque em Mirar para preparar a tacada';
    else text = locked ? 'F para preparar a tacada' : 'Arraste para olhar · F para preparar a tacada';
    write(hint, text);
  }

  startButton.addEventListener('click', resume);
  restartButton.addEventListener('click', restart);
  helpButton.addEventListener('click', () => pause(true));
  fullscreenButton.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      announce('Tela cheia indisponível neste navegador.');
    }
  });

  document.addEventListener('pointerlockchange', () => {
    const wasLocked = locked;
    locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked && playing) pause();
  });
  document.addEventListener('mousemove', (event) => {
    if (playing && locked) look(event.movementX, event.movementY);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) pause();
  });
  window.addEventListener('blur', abortInput);

  document.addEventListener('keydown', (event) => {
    if (!playing) return;
    if ((event.target instanceof HTMLButtonElement) && event.code === 'Space') return;
    if (LOOK_KEYS.includes(event.code) || MOVE_KEYS.includes(event.code) || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === 'Escape') pause();
    if (event.code === 'KeyC') crouched = !crouched;
    if (event.code === 'KeyF') toggleAim();
    if (event.code === 'Space') startCharge('keyboard');
  });
  document.addEventListener('keyup', (event) => {
    keys.delete(event.code);
    if (event.code === 'Space') releaseCharge('keyboard');
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    if (!playing) return;
    if (aiming && event.pointerType === 'mouse' && event.button === 0) {
      if (!locked) canvas.setPointerCapture(event.pointerId);
      startCharge(event.pointerId);
    } else if (!locked && drag === null && (event.button === 0 || event.button === 2)) {
      canvas.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (playing && !locked && drag?.id === event.pointerId) {
      look(event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (drag?.id === event.pointerId) drag = null;
    releaseCharge(event.pointerId);
  });
  canvas.addEventListener('pointercancel', (event) => {
    if (drag?.id === event.pointerId) drag = null;
    if (chargeInput === event.pointerId) {
      chargeInput = null;
      power = 0;
    }
  });

  for (const button of touchControls.querySelectorAll('[data-action]')) {
    const { action } = button.dataset;
    button.addEventListener('pointerdown', (event) => {
      if (!playing) return;
      button.setPointerCapture(event.pointerId);
      touchActions.add(action);
      if (action === 'aim') toggleAim();
      if (action === 'crouch') crouched = !crouched;
      if (action === 'shoot') startCharge(event.pointerId);
    });
    button.addEventListener('pointerup', (event) => {
      touchActions.delete(action);
      if (action === 'shoot') releaseCharge(event.pointerId);
    });
    button.addEventListener('pointercancel', (event) => {
      touchActions.delete(action);
      if (chargeInput === event.pointerId) {
        chargeInput = null;
        power = 0;
      }
    });
  }

  let previous = performance.now();
  function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.04);
    previous = now;
    if (playing) {
      elapsed += dt;
      messageRemaining = Math.max(0, messageRemaining - dt);
      movePlayer(dt);
      if (chargeInput !== null) power = Math.min(1, power + dt / POWER_TIME);
      if (stroke) {
        stroke.remaining -= dt;
        if (stroke.remaining <= 0) contactWhite();
      }
      stepGame(dt);
    }
    placeCamera(dt);
    if (aiming) {
      const white = game.balls[0];
      const yaw = stroke?.yaw ?? aimYaw;
      cue.targetX = white.x;
      cue.targetZ = white.z;
      cue.dx = Math.sin(yaw);
      cue.dz = -Math.cos(yaw);
      cue.pull = stroke ? stroke.power * stroke.remaining / STRIKE_TIME : power;
    }
    scene.render({ camera, balls: game.balls, cue: aiming ? cue : null, elapsed });
    refreshHud();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

init();
