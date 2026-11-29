import { BALL_RADIUS, MAX_ELEVATION, TABLE, TIP_LIMIT, createGame } from './physics.js';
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
const powerRange = document.querySelector('#shot-power');
const powerValue = document.querySelector('#shot-power-value');
const powerDecrease = document.querySelector('#power-decrease');
const powerIncrease = document.querySelector('#power-increase');
const touchControls = document.querySelector('#touch-controls');
const touchAim = touchControls.querySelector('[data-action="aim"]');
const touchCrouch = touchControls.querySelector('[data-action="crouch"]');
const touchTip = touchControls.querySelector('[data-action="tip-mode"]');
const elevationValue = document.querySelector('#cue-elevation-value');

const TABLE_HEIGHT = 0.80;
const STANDING_HEIGHT = 1.57;
const CROUCH_HEIGHT = 1.08;
const START = { x: 0, y: STANDING_HEIGHT, z: 2.42, yaw: 0, pitch: -0.28, roll: 0 };
const WALK_LIMIT = { x: 3.11, z: 3.18 };
const BACKSWING_TIME = 0.14;
const FORWARD_TIME = 0.085;
const POWER_INCREMENT = 5;
const DRAG_THRESHOLD = 4;
const DEGREE = Math.PI / 180;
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
  const cue = { targetX: 0, targetZ: 0, dx: 0, dz: -1, pull: 0, strikeProgress: 0, tipX: 0, tipY: 0, elevation: 0 };
  const shotSetup = { tipX: 0, tipY: 0, elevation: 0 };
  let playing = false;
  let started = false;
  let locked = false;
  let deliberateUnlock = false;
  let aiming = false;
  let crouched = false;
  let aimYaw = 0;
  let aimPitch = -0.09;
  let touchTipMode = false;
  let stroke = null;
  let drag = null;
  let scratch = false;
  let shots = 0;
  let pocketed = 0;
  let message = '';
  let messageRemaining = 0;
  let elapsed = 0;

  function requestMouse() {
    if (!aiming && !coarsePointer.matches && canvas.requestPointerLock && document.pointerLockElement !== canvas) {
      try {
        canvas.requestPointerLock()?.catch(() => {});
      } catch {
        // Dragging and the arrow keys remain available in embedded browsers.
      }
    }
  }

  function releaseMouse() {
    if (document.pointerLockElement !== canvas) return;
    deliberateUnlock = true;
    document.exitPointerLock();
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
    drag = null;
  }

  function pause(help = false) {
    if (!started) return;
    playing = false;
    abortInput();
    releaseMouse();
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
    touchTipMode = false;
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
      touchTipMode = false;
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
    Object.assign(shotSetup, { tipX: 0, tipY: 0, elevation: 0 });
    touchTipMode = false;
    aiming = true;
    messageRemaining = 0;
    releaseMouse();
  }

  function adjustingTip() {
    return touchTipMode || keys.has('ShiftLeft') || keys.has('ShiftRight');
  }

  function setElevation(change) {
    if (aiming && !stroke) shotSetup.elevation = clamp(shotSetup.elevation + change, 0, MAX_ELEVATION);
  }

  function look(dx, dy, adjust = adjustingTip()) {
    if (stroke) return;
    if (aiming) {
      if (adjust) {
        const x = shotSetup.tipX + dx * 0.006;
        const y = shotSetup.tipY - dy * 0.006;
        const scale = Math.max(1, Math.hypot(x, y) / TIP_LIMIT);
        shotSetup.tipX = x / scale;
        shotSetup.tipY = y / scale;
        return;
      }
      aimYaw = wrap(aimYaw + dx * 0.0021);
      aimPitch = clamp(aimPitch - dy * 0.0017, -0.67, 0.43);
    } else {
      player.yaw = wrap(player.yaw + dx * 0.0028);
      player.pitch = clamp(player.pitch - dy * 0.0025, -1.12, 1.10);
    }
  }

  function setPower(value) {
    const percent = clamp(value, Number(powerRange.min), Number(powerRange.max));
    powerRange.valueAsNumber = percent;
    const label = `${percent}%`;
    write(powerValue, label);
    powerRange.setAttribute('aria-valuetext', label);
  }

  function beginStroke() {
    if (!playing || !aiming || stroke || game.isMoving() || game.balls[0].pocketed) return;
    stroke = { progress: 0, power: powerRange.valueAsNumber / 100, yaw: aimYaw, ...shotSetup };
  }

  function contactWhite() {
    if (game.shoot(Math.sin(stroke.yaw), -Math.cos(stroke.yaw), stroke.power, stroke)) {
      sound.hit(stroke.power, game.balls[0]);
      shots += 1;
    }
    aiming = false;
    touchTipMode = false;
    stroke = null;
  }

  function stepGame(dt) {
    let index = 0;
    for (const event of game.step(dt)) {
      sound.contact(event, game.balls[event.number], index);
      index += 1;
      if (event.type === 'pocket') {
        if (event.number === 0) {
          scratch = true;
          announce('A branca caiu. Ela volta assim que as bolas pararem.');
        } else {
          pocketed += 1;
          if (pocketed === 15) announce('Mesa limpa. Treino concluído!');
        }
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
    const adjust = aiming && adjustingTip();
    if (turn || tilt) {
      look(turn * dt * (adjust ? 170 : 550), tilt * dt * (adjust ? 170 : 465), adjust);
    }

    if (aiming) {
      const elevation = down('KeyI', 'cue-up') - down('KeyK', 'cue-down');
      if (elevation) setElevation(elevation * dt * 0.44);
      return;
    }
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
      const elevation = stroke?.elevation ?? shotSetup.elevation;
      const distance = 0.75;
      yaw = stroke?.yaw ?? aimYaw;
      pitch = aimPitch - elevation * 0.94;
      x = white.x - Math.sin(yaw) * distance;
      z = white.z + Math.cos(yaw) * distance;
      y = TABLE_HEIGHT + BALL_RADIUS + (crouched ? 0.086 : 0.145) + distance * Math.tan(elevation);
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
    if (touchTip.ariaPressed !== String(touchTipMode)) touchTip.ariaPressed = String(touchTipMode);
    const showingAim = String(playing && aiming);
    if (document.body.dataset.aiming !== showingAim) document.body.dataset.aiming = showingAim;
    write(elevationValue, `${Math.round(shotSetup.elevation / DEGREE)}°`);

    let text;
    if (!started) text = '';
    else if (messageRemaining > 0) text = message;
    else if (pocketed === 15) text = 'Reinicie a mesa no menu para jogar de novo.';
    else if (stroke) text = '';
    else if (aiming) {
      if (coarsePointer.matches) text = touchTipMode ? 'Arraste para mover a ponta do taco' : 'Arraste para mirar · Toque em Tacada para bater';
      else if (adjustingTip()) text = 'Mova a ponta do taco sobre a branca';
      else text = 'Arraste para corrigir a mira · Clique ou pressione Espaço para bater';
    } else if (game.isMoving()) text = 'Observe a mesa enquanto as bolas rolam';
    else if (coarsePointer.matches) text = 'Explore a mesa · Toque em Mirar para preparar a tacada';
    else text = locked ? 'F para preparar a tacada' : 'Arraste para olhar · F para preparar a tacada';
    write(hint, text);
  }

  startButton.addEventListener('click', resume);
  restartButton.addEventListener('click', restart);
  helpButton.addEventListener('click', () => pause(true));
  powerRange.addEventListener('input', () => setPower(powerRange.valueAsNumber));
  for (const [button, delta] of [[powerDecrease, -POWER_INCREMENT], [powerIncrease, POWER_INCREMENT]]) {
    button.addEventListener('click', (event) => {
      setPower(powerRange.valueAsNumber + delta);
      if (event.detail > 0) canvas.focus({ preventScroll: true });
    });
  }
  setPower(powerRange.valueAsNumber);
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
    const intentional = deliberateUnlock;
    deliberateUnlock = false;
    if (locked && (!playing || aiming)) releaseMouse();
    if (wasLocked && !locked && playing && !intentional) pause();
  });
  document.addEventListener('mousemove', (event) => {
    if (playing && locked && !aiming) look(event.movementX, event.movementY);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) pause();
  });
  window.addEventListener('blur', abortInput);

  document.addEventListener('keydown', (event) => {
    if (!playing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if ((event.target instanceof HTMLButtonElement) && event.code === 'Space') return;
    if (event.target === powerRange && !event.shiftKey && LOOK_KEYS.includes(event.code)) return;
    const powerDirection = Number(event.key === ']' || event.key === '+')
      - Number(event.key === '[' || event.key === '-');
    if (powerDirection) {
      event.preventDefault();
      setPower(powerRange.valueAsNumber + powerDirection * POWER_INCREMENT);
      return;
    }
    if (LOOK_KEYS.includes(event.code) || MOVE_KEYS.includes(event.code) || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === 'Escape') pause();
    if (event.code === 'KeyC') crouched = !crouched;
    if (event.code === 'KeyF') toggleAim();
    if (event.code === 'KeyI') setElevation(DEGREE);
    if (event.code === 'KeyK') setElevation(-DEGREE);
    if (aiming && event.shiftKey && LOOK_KEYS.includes(event.code)) {
      const x = Number(event.code === 'ArrowRight') - Number(event.code === 'ArrowLeft');
      const y = Number(event.code === 'ArrowDown') - Number(event.code === 'ArrowUp');
      look(x * 8, y * 8, true);
    }
    if (event.code === 'Space') beginStroke();
  });
  document.addEventListener('keyup', (event) => {
    keys.delete(event.code);
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    if (!playing || locked || stroke || drag !== null || (event.button !== 0 && event.button !== 2)) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      shot: aiming && event.pointerType === 'mouse' && event.button === 0 && !event.shiftKey,
      lock: !aiming && event.pointerType === 'mouse' && event.button === 0,
    };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (playing && !locked && drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if ((drag.shot || drag.lock) && !event.shiftKey && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      drag.shot = false;
      drag.lock = false;
      look(dx, dy, event.shiftKey || touchTipMode);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (drag?.id !== event.pointerId) return;
    const clicked = !event.shiftKey && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD;
    const { shot, lock } = drag;
    drag = null;
    if (clicked && shot) beginStroke();
    if (clicked && lock) requestMouse();
  });
  for (const eventName of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(eventName, (event) => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }

  for (const button of touchControls.querySelectorAll('[data-action]')) {
    const { action } = button.dataset;
    if (action === 'shoot') {
      button.addEventListener('click', beginStroke);
      continue;
    }
    button.addEventListener('pointerdown', (event) => {
      if (!playing) return;
      button.setPointerCapture(event.pointerId);
      touchActions.add(action);
      if (action === 'aim') toggleAim();
      if (action === 'crouch') crouched = !crouched;
      if (action === 'tip-mode' && aiming && !stroke) touchTipMode = !touchTipMode;
      if (action === 'cue-up') setElevation(DEGREE);
      if (action === 'cue-down') setElevation(-DEGREE);
    });
    const endTouch = () => touchActions.delete(action);
    button.addEventListener('pointerup', endTouch);
    button.addEventListener('pointercancel', endTouch);
    button.addEventListener('lostpointercapture', endTouch);
  }

  let previous = performance.now();
  function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.04);
    previous = now;
    if (playing) {
      elapsed += dt;
      messageRemaining = Math.max(0, messageRemaining - dt);
      movePlayer(dt);
      if (stroke) {
        stroke.progress += dt;
        if (stroke.progress >= BACKSWING_TIME + FORWARD_TIME) contactWhite();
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
      const backswing = stroke ? Math.min(stroke.progress / BACKSWING_TIME, 1) : 0;
      const forward = stroke ? Math.max((stroke.progress - BACKSWING_TIME) / FORWARD_TIME, 0) : 0;
      cue.pull = stroke ? stroke.power * backswing * (1 - forward * forward) : 0;
      cue.strikeProgress = forward;
      cue.tipX = stroke?.tipX ?? shotSetup.tipX;
      cue.tipY = stroke?.tipY ?? shotSetup.tipY;
      cue.elevation = stroke?.elevation ?? shotSetup.elevation;
    }
    sound.update(camera, game.balls, playing);
    scene.render({ camera, balls: game.balls, cue: aiming ? cue : null, heldCue: playing && !aiming, elapsed });
    refreshHud();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

init();
