import {
  BALL_RADIUS, HEAD_STRING, MAX_ELEVATION, TABLE, TIP_LIMIT, canPlaceCue, createGame, cueElevationNeeded, predictShot,
} from './physics.js';
import { needsCalledPocket } from './rules.js';
import {
  createConnection, memberNames, playDraw, pocketLabel, renderLobby, renderMatchPanel, savedName,
} from './online.js';
import { createScene } from './scene.js';
import { createSound } from './sound.js';

const $ = (selector) => document.querySelector(selector);
const canvas = $('#game-canvas');
const overlay = $('#start-overlay');
const startButton = $('#start-button');
const friendsButton = $('#friends-button');
const restartButton = $('#restart-button');
const leaveButton = $('#leave-button');
const overlayTitle = $('#overlay-title');
const overlayDescription = $('#overlay-description');
const helpButton = $('#help-button');
const fullscreenButton = $('#fullscreen-button');
const gameStatus = $('#game-status');
const shotCount = $('#shot-count');
const pocketedCount = $('#pocketed-count');
const hint = $('#game-hint');
const shotPanel = $('#shot-panel');
const powerMeter = $('#power-meter');
const powerValue = $('#shot-power-value');
const powerLast = $('#power-last');
const spinPad = $('#spin-pad');
const touchControls = $('#touch-controls');
const touchAim = touchControls.querySelector('[data-action="aim"]');
const touchCrouch = touchControls.querySelector('[data-action="crouch"]');
const elevationValue = $('#cue-elevation-value');
const matchPanel = $('#match-panel');
const pocketCall = $('#pocket-call');
const pocketButtons = pocketCall.querySelectorAll('[data-pocket]');
const pocketEight = $('#pocket-eight');
const pocketCue = $('#pocket-cue');
const pocketValue = $('#pocket-call-value');
const onlineUi = {
  name: $('#player-name'),
  code: $('#room-code'),
  create: $('#create-room'),
  join: $('#join-room'),
  error: $('#online-error'),
  back: $('#online-back'),
};
const lobbyUi = {
  code: $('#lobby-code'),
  members: $('#lobby-members'),
  callPocket: $('#setting-call'),
  note: $('#lobby-note'),
  start: $('#lobby-start'),
  waiting: $('#lobby-waiting'),
  leave: $('#lobby-leave'),
  error: $('#lobby-error'),
  copy: $('#copy-link'),
  result: $('#lobby-result'),
  resultTitle: $('#lobby-result-title'),
  resultText: $('#lobby-result-text'),
};
const drawUi = {
  overlay: $('#draw-overlay'),
  reel: $('#draw-reel'),
  teams: $('#draw-teams'),
  breaker: $('#draw-breaker'),
  finish: $('#draw-finish'),
};

const TABLE_HEIGHT = 0.80;
const STANDING_HEIGHT = 1.57;
const CROUCH_HEIGHT = 1.08;
const START = { x: 0, y: STANDING_HEIGHT, z: 2.42, yaw: 0, pitch: -0.28, roll: 0 };
const WALK_LIMIT = { x: 3.11, z: 3.18 };
const DRAG_THRESHOLD = 4;
const DEGREE = Math.PI / 180;
const TWO_PI = 2 * Math.PI;
const LOOK_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
// Shot feel
const MIN_POWER = 0.03;
const KEY_CHARGE_RATE = 0.68; // power per second while Space is held
const DRAG_POWER_PIXELS = 260; // right-button drag distance for full power
const AIM_DISTANCE = { min: 0.45, base: 0.75, max: 1.7 };
const AIM_LIFT = 0.55; // camera rise per meter pulled back past the base distance
const BALL_CENTER = 0.80 + 0.029;
const CAMERA_CEILING = 1.85; // stays under the lamp shades
// The aiming guide: only a short line from the cue ball, so the player still has to judge
// the shot. The ghost ball and the object ball's direction show only for very close contacts.
const GUIDE = { reach: 0.15, object: 'short', objectScale: 0.35, deflection: false, bounce: false };
const AIM_SEND_INTERVAL = 0.1;
const RESOLVE_TIMEOUT = 30;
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

function setStyle(element, name, value) {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
}

function setData(name, value) {
  const text = String(value);
  if (document.body.dataset[name] !== text) document.body.dataset[name] = text;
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
    friendsButton.disabled = true;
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
  let aimDistance = AIM_DISTANCE.base;
  let turnHeld = 0;
  let charge = null;
  let lastPower = null;
  let stroke = null;
  let drag = null;
  let spinDrag = null;
  let hover = null;
  let scratch = false;
  let shots = 0;
  let pocketed = 0;
  let message = '';
  let messageRemaining = 0;
  let elapsed = 0;

  // Online state. `room` is the last state applied to the table; while a shot plays out
  // (`resolving`), newer states wait in `pendingRoom` so the balls are not yanked mid-roll.
  let mode = 'practice';
  let me = null;
  let room = null;
  let pendingRoom = null;
  let resolving = null;
  let remoteAim = null;
  let remoteStroke = null;
  let calledPocket = null;
  let drawing = false;
  let lastAimSent = { at: -1, aiming: false };
  let overTimer = null;

  const online = createConnection({ onMessage: handleMessage, onStatus: handleStatus });

  // ---------- small helpers ----------

  const inOnline = () => mode === 'online';
  const nameOf = (id) => memberNames(room)[id] ?? 'Jogador';
  const myTurn = () => inOnline() && room?.phase === 'playing' && room.match?.shooter === me && !resolving;
  const inHand = () => (myTurn() ? room.match.ballInHand : null);
  const needCall = () => myTurn() && needsCalledPocket(room.match, game.balls);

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
    setData('playing', true);
    canvas.focus({ preventScroll: true });
    sound.resume();
    requestMouse();
  }

  function abortInput() {
    keys.clear();
    touchActions.clear();
    drag = null;
    spinDrag = null;
    charge = null;
  }

  function hideGame() {
    playing = false;
    abortInput();
    releaseMouse();
    touchControls.hidden = true;
    setData('playing', false);
  }

  function showMenu() {
    hideGame();
    overlay.dataset.view = 'menu';
    const paused = started;
    write(overlayTitle, '');
    overlayTitle.innerHTML = 'Mesa <em>8</em>';
    write(overlayDescription, 'Sinuca em primeira pessoa. Circule pela mesa, incline-se e mire pelo taco.');
    write(startButton, paused ? 'Continuar' : 'Treino livre');
    restartButton.hidden = !paused || inOnline();
    friendsButton.hidden = inOnline();
    leaveButton.hidden = !inOnline();
    overlay.hidden = false;
  }

  function pause(help = false) {
    if (!started) return;
    if (inOnline() && room && room.phase !== 'playing') {
      showLobby();
      return;
    }
    showMenu();
    write(overlayTitle, help ? 'Controles' : 'Jogo pausado');
    write(overlayDescription, help
      ? 'Explore a mesa e alinhe a tacada pela posição do taco.'
      : inOnline() ? 'A partida continua para os outros. Volte quando quiser.' : 'Volte à mesa para continuar o treino.');
    startButton.focus({ preventScroll: true });
  }

  function showOnlineView(error = '') {
    hideGame();
    overlay.dataset.view = 'online';
    write(overlayTitle, 'Jogar com amigos');
    write(overlayDescription, 'Crie uma sala e mande o link, ou entre com o código que recebeu.');
    if (!onlineUi.name.value) onlineUi.name.value = savedName();
    write(onlineUi.error, error);
    onlineUi.create.disabled = onlineUi.join.disabled = false;
    overlay.hidden = false;
    (onlineUi.name.value ? (onlineUi.code.value ? onlineUi.join : onlineUi.create) : onlineUi.name).focus({ preventScroll: true });
  }

  function showLobby() {
    hideGame();
    aiming = false;
    overlay.dataset.view = 'lobby';
    write(overlayTitle, 'Sala de jogo');
    write(overlayDescription, 'Bola 8 com as regras oficiais. Mande o link para os amigos entrarem.');
    write(lobbyUi.error, '');
    if (room) renderLobby(lobbyUi, room, me);
    overlay.hidden = false;
  }

  function resetTable() {
    game.reset();
    Object.assign(player, START);
    Object.assign(camera, START);
    aiming = false;
    stroke = null;
    charge = null;
    lastPower = null;
    scratch = false;
    shots = 0;
    pocketed = 0;
    message = '';
    messageRemaining = 0;
  }

  function restart() {
    resetTable();
    crouched = false;
    resume();
  }

  function announce(text, duration = 2.6) {
    message = text;
    messageRemaining = duration;
  }

  // ---------- aiming and shooting ----------

  function toggleAim() {
    if (stroke || charge) return;
    if (aiming) {
      abortInput();
      aiming = false;
      return;
    }
    if (inOnline()) {
      if (room?.phase !== 'playing') return;
      if (resolving) {
        announce('Espere as bolas pararem.', 1.6);
        return;
      }
      if (room.match.shooter !== me) {
        announce(`Agora é a vez de ${nameOf(room.match.shooter)}.`, 1.8);
        return;
      }
    }
    if (game.isMoving()) {
      announce('Espere as bolas pararem para mirar.', 1.6);
      return;
    }
    if (game.balls[0].pocketed || (!inOnline() && pocketed === 15)) return;
    const white = game.balls[0];
    const dx = white.x - player.x;
    const dz = white.z - player.z;
    // Aim from wherever the player stands: the cue lines up from that side of the table.
    aimYaw = Math.hypot(dx, dz) > 0.01 ? Math.atan2(dx, -dz) : player.yaw;
    aimPitch = -0.095;
    Object.assign(shotSetup, { tipX: 0, tipY: 0, elevation: 0 });
    aiming = true;
    turnHeld = 0;
    messageRemaining = 0;
    releaseMouse();
  }

  function adjustingTip() {
    return keys.has('ShiftLeft') || keys.has('ShiftRight');
  }

  function aimLocked() {
    return !aiming || Boolean(stroke || charge);
  }

  function setElevation(change) {
    if (!aimLocked()) shotSetup.elevation = clamp(shotSetup.elevation + change, 0, MAX_ELEVATION);
  }

  // The cue never goes through a rail or a ball: near a cushion it rises just enough to pass over.
  function minimumElevation(yaw = aimYaw) {
    return cueElevationNeeded(game.balls, Math.sin(yaw), -Math.cos(yaw), shotSetup.tipY);
  }

  function effectiveElevation(yaw = aimYaw) {
    return Math.max(shotSetup.elevation, minimumElevation(yaw));
  }

  function setTip(x, y) {
    const scale = Math.max(1, Math.hypot(x, y) / TIP_LIMIT);
    shotSetup.tipX = x / scale;
    shotSetup.tipY = y / scale;
  }

  function look(dx, dy, adjust = adjustingTip()) {
    if (stroke || charge) return;
    if (aiming) {
      if (adjust) {
        setTip(shotSetup.tipX + dx * 0.006, shotSetup.tipY - dy * 0.006);
        return;
      }
      aimYaw = wrap(aimYaw + dx * 0.0016);
      aimPitch = clamp(aimPitch - dy * 0.0017, -0.67, 0.43);
    } else {
      player.yaw = wrap(player.yaw + dx * 0.0028);
      player.pitch = clamp(player.pitch - dy * 0.0025, -1.12, 1.10);
    }
  }

  function canCharge() {
    if (!playing || !aiming || stroke || charge || game.isMoving() || game.balls[0].pocketed) return false;
    if (inOnline()) {
      if (!myTurn()) return false;
      if (needCall() && calledPocket === null) {
        announce('Cante a caçapa da 8 antes de tacar: escolha uma caçapa no painel.', 3);
        return false;
      }
      if (inHand() === 'kitchen' && game.balls[0].z < HEAD_STRING) {
        announce('Na saída, a branca precisa ficar atrás da linha.', 2.4);
        return false;
      }
    }
    return true;
  }

  function beginCharge(source, details = {}) {
    if (!canCharge()) return false;
    charge = { power: 0, source, ...details };
    messageRemaining = 0;
    return true;
  }

  function setCharge(power) {
    if (charge) charge.power = clamp(power, 0, 1);
  }

  function releaseCharge() {
    if (!charge) return;
    const { power } = charge;
    charge = null;
    if (power < MIN_POWER) {
      announce('Tacada cancelada', 1.2);
      return;
    }
    beginStroke(power);
  }

  function cancelCharge() {
    if (!charge) return;
    charge = null;
    announce('Tacada cancelada', 1.2);
  }

  function beginStroke(power) {
    if (!playing || !aiming || stroke || game.isMoving() || game.balls[0].pocketed) return;
    lastPower = power;
    // Stronger shots come through faster, just like a real follow-through.
    stroke = {
      progress: 0, duration: 0.2 - 0.11 * power, pull: power, power, yaw: aimYaw,
      ...shotSetup, elevation: effectiveElevation(),
    };
    if (inOnline()) {
      const white = game.balls[0];
      online.send({
        t: 'shot', dx: Math.sin(aimYaw), dz: -Math.cos(aimYaw), power, ...shotSetup, elevation: stroke.elevation,
        calledPocket, cue: { x: white.x, z: white.z },
      });
      resolving = { local: true, result: null, hit: false, since: elapsed };
    }
  }

  function stepBehind(white, yaw) {
    // Leave the player standing behind the cue ball, outside the table, to watch the shot.
    const bx = -Math.sin(yaw);
    const bz = Math.cos(yaw);
    const edgeX = TABLE.halfWidth + 0.3;
    const edgeZ = TABLE.halfLength + 0.3;
    const tx = bx ? ((bx > 0 ? edgeX : -edgeX) - white.x) / bx : Infinity;
    const tz = bz ? ((bz > 0 ? edgeZ : -edgeZ) - white.z) / bz : Infinity;
    const distance = Math.max(0, Math.min(tx, tz));
    player.x = clamp(white.x + bx * distance, -WALK_LIMIT.x, WALK_LIMIT.x);
    player.z = clamp(white.z + bz * distance, -WALK_LIMIT.z, WALK_LIMIT.z);
    player.yaw = yaw;
    const height = (crouched ? CROUCH_HEIGHT : STANDING_HEIGHT) - TABLE_HEIGHT;
    player.pitch = -Math.atan2(height, distance + 0.7);
  }

  function contactWhite() {
    const white = game.balls[0];
    const start = { x: white.x, z: white.z };
    if (game.shoot(Math.sin(stroke.yaw), -Math.cos(stroke.yaw), stroke.power, stroke)) {
      sound.hit(stroke.power, white);
      if (!inOnline()) shots += 1;
      stepBehind(start, stroke.yaw);
    }
    if (resolving) resolving.hit = true;
    aiming = false;
    stroke = null;
  }

  function stepGame(dt) {
    let index = 0;
    for (const event of game.step(dt)) {
      if (event.type === 'pocket' || event.speed > 0.05) sound.contact(event, game.balls[event.number], index);
      index += 1;
      if (event.type === 'pocket' && !inOnline()) {
        if (event.number === 0) {
          scratch = true;
          announce('A branca caiu. Ela volta assim que as bolas pararem.');
        } else {
          pocketed += 1;
          if (pocketed === 15) announce('Mesa limpa. Treino concluído!');
          else announce(`Bola ${event.number} encaçapada!`, 1.6);
        }
      }
    }
    if (!inOnline() && scratch && !game.isMoving() && game.respawnCue()) {
      scratch = false;
      if (pocketed < 15) announce('Bola branca reposta.');
    }
  }

  // ---------- cue ball in hand ----------

  function placement() {
    const kitchen = inHand();
    if (!playing || aiming || !kitchen || game.isMoving() || drawing) return null;
    let point = null;
    if (locked) point = scene.pickTable(0, 0);
    else if (hover && !coarsePointer.matches) point = scene.pickTable(hover.x, hover.y);
    if (!point) return null;
    return { ...point, valid: canPlaceCue(game.balls, point.x, point.z, kitchen === 'kitchen') };
  }

  function onTable(point) {
    return point && Math.abs(point.x) < TABLE.halfWidth + 0.12 && Math.abs(point.z) < TABLE.halfLength + 0.12;
  }

  function placeCueAt(point) {
    const kitchen = inHand();
    if (!kitchen || !point) return;
    const valid = canPlaceCue(game.balls, point.x, point.z, kitchen === 'kitchen');
    if (!valid) {
      announce(kitchen === 'kitchen' ? 'Coloque a branca atrás da linha de saída, longe das outras bolas.' : 'A branca não pode ficar aí.', 2);
      return;
    }
    if (game.placeCue(point.x, point.z, kitchen === 'kitchen')) online.send({ t: 'place', x: point.x, z: point.z });
  }

  function pointerToNdc(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width * 2 - 1,
      y: 1 - (event.clientY - rect.top) / rect.height * 2,
    };
  }

  // ---------- online: messages ----------

  function handleStatus(status) {
    if (status === 'reconnecting' && room) announce('Conexão perdida. Reconectando…', 3);
    if (status === 'online' && room) announce('Conectado de novo.', 1.5);
    if (status === 'lost' && room) leaveRoom('A conexão com a sala caiu e não voltou.');
    if (status === 'offline' && !room && overlay.dataset.view === 'online') {
      onlineUi.create.disabled = onlineUi.join.disabled = false;
      write(onlineUi.error, 'Não foi possível falar com o servidor multijogador. Ele precisa estar rodando (npm start).');
    }
  }

  function handleMessage(message) {
    switch (message.t) {
      case 'joined':
        me = message.you;
        mode = 'online';
        setData('online', true);
        room = null;
        pendingRoom = null;
        resolving = null;
        resetTable();
        history.replaceState(null, '', `${location.pathname}?sala=${message.room.code}`);
        applyRoom(message.room);
        break;
      case 'room':
        if (resolving) pendingRoom = message.room;
        else applyRoom(message.room);
        break;
      case 'draw':
        startDraw(message);
        break;
      case 'shot':
        receiveShot(message);
        break;
      case 'aim':
        if (message.from !== me && message.from === room?.match?.shooter && !remoteStroke) remoteAim = message;
        break;
      case 'reject':
        stroke = null;
        charge = null;
        resolving = null;
        remoteStroke = null;
        pendingRoom = null;
        game.load(message.room.balls);
        announce(message.message, 3);
        applyRoom(message.room);
        break;
      case 'error':
        if (!room) {
          if (online.session) online.leave();
          showOnlineView(message.message);
        } else if (overlay.dataset.view === 'lobby' && !overlay.hidden) {
          write(lobbyUi.error, message.message);
        } else {
          announce(message.message, 3);
        }
        break;
      case 'kicked':
        leaveRoom(message.message);
        break;
      default:
        break;
    }
  }

  function applyRoom(next) {
    const previous = room;
    room = next;
    if (!game.isMoving()) game.load(next.balls);
    const match = next.match;
    if (!previous || previous.match?.shooter !== match?.shooter || previous.match?.shots !== match?.shots) {
      calledPocket = null;
      remoteAim = null;
    }
    renderMatchPanel(matchPanel, next, me, game.balls);
    if (next.phase === 'playing') {
      if (!drawing && !overlay.hidden && overlay.dataset.view !== 'menu') resume();
      if (aiming && match.shooter !== me) aiming = false;
    } else {
      aiming = false;
      clearTimeout(overTimer);
      if (previous?.phase === 'playing' && next.phase === 'over') {
        // Let everyone see the final position for a moment before the result screen.
        overTimer = setTimeout(() => {
          if (room?.phase === 'over') showLobby();
        }, 2600);
      } else if (!drawing) {
        if (overlay.hidden || overlay.dataset.view !== 'lobby') showLobby();
        else renderLobby(lobbyUi, room, me);
      }
    }
  }

  function startDraw(message) {
    drawing = true;
    clearTimeout(overTimer);
    hideGame();
    overlay.hidden = true;
    resetTable();
    playDraw(drawUi, message.draw, message.names, message.shooter, () => {
      drawing = false;
      resume();
      if (room?.match?.shooter === me) {
        announce('Você abre a partida! Clique atrás da linha de saída para posicionar a branca e aperte F para mirar.', 5);
      } else {
        announce(`${message.names[message.shooter] ?? 'O adversário'} abre a partida.`, 3);
      }
    });
  }

  function receiveShot(message) {
    if (message.shooter === me && resolving?.local) {
      resolving.result = message;
      pendingRoom = message.room;
      return;
    }
    // Someone else's shot: replay it from the exact starting position.
    stroke = null;
    charge = null;
    aiming = false;
    game.load(message.start);
    const { params } = message;
    remoteAim = {
      aiming: true, yaw: Math.atan2(params.dx, -params.dz), elevation: params.elevation,
      tipX: params.tipX, tipY: params.tipY, pull: params.power, calledPocket: params.calledPocket,
    };
    remoteStroke = { progress: 0, duration: 0.2 - 0.11 * params.power, params };
    resolving = { local: false, result: message, hit: false, since: elapsed };
    pendingRoom = message.room;
  }

  function finishResolve() {
    const result = resolving.result;
    resolving = null;
    remoteStroke = null;
    remoteAim = null;
    const next = pendingRoom ?? result.room;
    pendingRoom = null;
    game.load(next.balls);
    applyRoom(next);
    let text = result.text;
    if (next.phase === 'playing' && next.match.shooter === me && result.shooter !== me) text += ' Sua vez!';
    else if (next.phase === 'playing' && next.match.shooter !== result.shooter) text += ` Agora: ${nameOf(next.match.shooter)}.`;
    announce(text, 6);
  }

  function leaveRoom(reason = '') {
    online.leave();
    mode = 'practice';
    me = null;
    room = null;
    pendingRoom = null;
    resolving = null;
    remoteAim = null;
    remoteStroke = null;
    drawing = false;
    clearTimeout(overTimer);
    drawUi.overlay.hidden = true;
    setData('online', false);
    matchPanel.hidden = true;
    history.replaceState(null, '', location.pathname);
    resetTable();
    started = false;
    showMenu();
    if (reason) write(overlayDescription, reason);
  }

  function sendAim() {
    if (!inOnline() || room?.phase !== 'playing' || room.match.shooter !== me || resolving) return;
    if (!aiming && !lastAimSent.aiming) return;
    if (aiming && elapsed - lastAimSent.at < AIM_SEND_INTERVAL) return;
    online.send({
      t: 'aim', aiming, yaw: aimYaw, elevation: effectiveElevation(), tipX: shotSetup.tipX, tipY: shotSetup.tipY,
      pull: charge?.power ?? 0, calledPocket,
    });
    lastAimSent = { at: elapsed, aiming };
  }

  // ---------- movement and camera ----------

  function moveAim(dt, down) {
    const turn = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
    const tilt = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
    const zoom = down('KeyS', 'zoom-out') - down('KeyW', 'zoom-in');
    if (zoom) aimDistance = clamp(aimDistance + zoom * dt * 0.9, AIM_DISTANCE.min, AIM_DISTANCE.max);
    if (stroke || charge) {
      turnHeld = 0;
      return;
    }
    if (adjustingTip()) {
      if (turn || tilt) look(turn * dt * 170, tilt * dt * 170, true);
      turnHeld = 0;
    } else {
      const fine = down('KeyD', 'fine-right') - down('KeyA', 'fine-left');
      const direction = turn || fine;
      if (direction) {
        // Rotation starts very slowly and speeds up the longer the key is held.
        turnHeld += dt;
        const rate = turn
          ? Math.min(0.1 + turnHeld * 0.9, 1.1)
          : Math.min(0.01 + turnHeld * 0.035, 0.09);
        aimYaw = wrap(aimYaw + direction * rate * dt);
      } else {
        turnHeld = 0;
      }
      if (tilt) aimPitch = clamp(aimPitch - tilt * dt * 0.8, -0.67, 0.43);
    }
    const elevation = down('KeyI', 'cue-up') - down('KeyK', 'cue-down');
    if (elevation) setElevation(elevation * dt * 0.44);
  }

  function movePlayer(dt) {
    const down = (key, action) => Number(keys.has(key) || touchActions.has(action));
    if (aiming) {
      moveAim(dt, down);
      return;
    }
    const turn = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
    const tilt = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
    if (turn || tilt) look(turn * dt * 550, tilt * dt * 465, false);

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
      const elevation = stroke?.elevation ?? effectiveElevation();
      const slope = Math.tan(elevation);
      const above = crouched ? 0.086 : 0.145;
      // Pulling the camera back also lifts it so the whole line stays in view. With a raised
      // cue the camera follows it up, so it can only back off as far as the ceiling allows
      // while staying above the cue.
      const headroom = CAMERA_CEILING - BALL_CENTER - above;
      const near = slope > 0 ? headroom / slope : Infinity;
      const far = (headroom + AIM_DISTANCE.base * AIM_LIFT) / (AIM_LIFT + slope);
      const distance = Math.min(aimDistance, near <= AIM_DISTANCE.base ? near : Math.max(AIM_DISTANCE.base, far));
      const lift = Math.max(0, distance - AIM_DISTANCE.base) * AIM_LIFT;
      const rise = Math.min(CAMERA_CEILING - BALL_CENTER, above + lift + distance * slope);
      yaw = stroke?.yaw ?? aimYaw;
      // Look at the cue ball from wherever the camera ended up; aimPitch is the player's offset.
      pitch = aimPitch - Math.atan2(rise, distance) + Math.atan2(above, AIM_DISTANCE.base);
      x = white.x - Math.sin(yaw) * distance;
      z = white.z + Math.cos(yaw) * distance;
      y = BALL_CENTER + rise;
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

  // ---------- HUD ----------

  function refreshPocketCall() {
    const show = aiming && needCall();
    pocketCall.hidden = !show;
    if (!show) return;
    for (const button of pocketButtons) {
      const pressed = String(Number(button.dataset.pocket) === calledPocket);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    }
    const spot = (ball, element) => {
      element.hidden = ball.pocketed;
      setStyle(element, 'left', `${((ball.x + TABLE.halfWidth) / (2 * TABLE.halfWidth) * 100).toFixed(1)}%`);
      setStyle(element, 'top', `${((ball.z + TABLE.halfLength) / (2 * TABLE.halfLength) * 100).toFixed(1)}%`);
    };
    spot(game.balls[8], pocketEight);
    spot(game.balls[0], pocketCue);
    write(pocketValue, calledPocket === null ? 'Toque numa caçapa' : pocketLabel(calledPocket));
  }

  function onlineStatus() {
    if (!room) return 'Conectando';
    if (room.phase === 'lobby') return `Sala ${room.code}`;
    if (room.phase === 'over') return 'Fim de partida';
    if (resolving) return 'Bolas rolando';
    if (room.match.shooter === me) return charge ? 'Puxando o taco' : 'Sua vez';
    return `Vez de ${nameOf(room.match.shooter)}`;
  }

  function onlineHint() {
    if (!room || room.phase !== 'playing') return '';
    if (resolving || game.isMoving()) return 'Observe a mesa enquanto as bolas rolam';
    if (room.match.shooter !== me) {
      return `Vez de ${nameOf(room.match.shooter)}. Assista de onde quiser.`;
    }
    const kitchen = room.match.ballInHand;
    if (!aiming) {
      if (kitchen === 'kitchen') return coarsePointer.matches
        ? 'Bola na mão: toque atrás da linha de saída para posicionar a branca · Mirar quando pronto'
        : 'Bola na mão: clique atrás da linha de saída para posicionar a branca · F para mirar';
      if (kitchen === 'table') return coarsePointer.matches
        ? 'Bola na mão: toque na mesa para posicionar a branca · Mirar quando pronto'
        : 'Bola na mão: clique na mesa para posicionar a branca · F para mirar';
      return coarsePointer.matches ? 'Sua vez · toque em Mirar' : 'Sua vez · F para mirar';
    }
    if (needCall() && calledPocket === null) return 'Cante a caçapa da 8: escolha uma caçapa no painel';
    return null;
  }

  function refreshHud() {
    write(shotCount, String(shots));
    write(pocketedCount, `${pocketed}/15`);
    const status = inOnline()
      ? onlineStatus()
      : pocketed === 15 ? 'Mesa limpa' : charge ? 'Puxando o taco' : aiming ? 'Em posição' : 'Treino livre';
    write(gameStatus, status);
    if (touchAim.ariaPressed !== String(aiming)) touchAim.ariaPressed = String(aiming);
    if (touchCrouch.ariaPressed !== String(crouched)) touchCrouch.ariaPressed = String(crouched);
    setData('aiming', playing && aiming);
    setData('charging', Boolean(charge));
    const shownElevation = stroke?.elevation ?? (aiming ? effectiveElevation() : shotSetup.elevation);
    const raised = aiming && !stroke && shownElevation > shotSetup.elevation + 0.001;
    write(elevationValue, `${Math.round(shownElevation / DEGREE)}°${raised ? ' ↑' : ''}`);
    elevationValue.title = raised ? 'O taco subiu para passar por cima da tabela ou de uma bola' : '';

    const power = charge?.power ?? stroke?.power ?? 0;
    const percent = Math.round(power * 100);
    write(powerValue, `${percent}%`);
    setStyle(shotPanel, '--power', power.toFixed(4));
    if (powerMeter.getAttribute('aria-valuenow') !== String(percent)) powerMeter.setAttribute('aria-valuenow', String(percent));
    powerLast.hidden = lastPower === null;
    if (lastPower !== null) setStyle(shotPanel, '--last', lastPower.toFixed(4));
    const tipX = stroke?.tipX ?? shotSetup.tipX;
    const tipY = stroke?.tipY ?? shotSetup.tipY;
    setStyle(shotPanel, '--tip-x', tipX.toFixed(3));
    setStyle(shotPanel, '--tip-y', tipY.toFixed(3));
    refreshPocketCall();

    let text;
    const onlineText = inOnline() ? onlineHint() : null;
    if (!started) text = '';
    else if (messageRemaining > 0) text = message;
    else if (!inOnline() && pocketed === 15) text = 'Reinicie a mesa no menu para jogar de novo.';
    else if (stroke) text = '';
    else if (charge) text = charge.source === 'key' ? 'Solte o Espaço para tacar · Esc cancela' : 'Solte para tacar · volte ao topo para cancelar';
    else if (onlineText) text = onlineText;
    else if (aiming) {
      if (coarsePointer.matches) text = 'Arraste para mirar · Puxe a barra de força para baixo e solte';
      else if (adjustingTip()) text = 'Mova a ponta do taco sobre a branca';
      else text = 'Arraste para mirar · Segure Espaço ou puxe a barra de força';
    } else if (onlineText === '') text = '';
    else if (game.isMoving()) text = 'Observe a mesa enquanto as bolas rolam';
    else if (coarsePointer.matches) text = 'Toque em Mirar para preparar a tacada';
    else text = locked ? 'F para mirar' : 'Arraste para olhar · F para mirar';
    write(hint, text);
  }

  // ---------- menu and lobby controls ----------

  startButton.addEventListener('click', resume);
  restartButton.addEventListener('click', restart);
  friendsButton.addEventListener('click', () => showOnlineView());
  leaveButton.addEventListener('click', () => leaveRoom());
  helpButton.addEventListener('click', () => {
    if (started) pause(true);
  });
  fullscreenButton.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      announce('Tela cheia indisponível neste navegador.');
    }
  });

  function readName() {
    const name = onlineUi.name.value.replace(/\s+/g, ' ').trim();
    if (!name) {
      write(onlineUi.error, 'Digite seu nome.');
      onlineUi.name.focus();
      return null;
    }
    return name;
  }

  onlineUi.back.addEventListener('click', showMenu);
  onlineUi.create.addEventListener('click', () => {
    const name = readName();
    if (!name) return;
    write(onlineUi.error, 'Criando a sala…');
    onlineUi.create.disabled = onlineUi.join.disabled = true;
    online.create(name);
  });
  function joinFromForm() {
    const name = readName();
    if (!name) return;
    const code = onlineUi.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) {
      write(onlineUi.error, 'O código da sala tem 4 letras ou números.');
      onlineUi.code.focus();
      return;
    }
    write(onlineUi.error, 'Entrando…');
    onlineUi.create.disabled = onlineUi.join.disabled = true;
    online.join(code, name);
  }
  onlineUi.join.addEventListener('click', joinFromForm);
  onlineUi.code.addEventListener('input', () => {
    onlineUi.code.value = onlineUi.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });
  for (const input of [onlineUi.name, onlineUi.code]) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      if (onlineUi.code.value.length === 4) joinFromForm();
      else if (input === onlineUi.name) onlineUi.create.click();
    });
  }

  lobbyUi.members.addEventListener('click', (event) => {
    const role = event.target.closest('[data-role]');
    if (role) online.send({ t: 'role', id: role.dataset.role, playing: role.dataset.playing === 'true' });
    const kick = event.target.closest('[data-kick]');
    if (kick && confirm(`Remover ${nameOf(kick.dataset.kick)} da sala?`)) online.send({ t: 'kick', id: kick.dataset.kick });
  });
  lobbyUi.callPocket.addEventListener('change', () => {
    online.send({ t: 'settings', settings: { callPocket: lobbyUi.callPocket.checked } });
  });
  lobbyUi.start.addEventListener('click', () => {
    write(lobbyUi.error, '');
    online.send({ t: 'start' });
  });
  lobbyUi.leave.addEventListener('click', () => leaveRoom());
  lobbyUi.copy.addEventListener('click', async () => {
    if (!room) return;
    const link = `${location.origin}${location.pathname}?sala=${room.code}`;
    try {
      await navigator.clipboard.writeText(link);
      write(lobbyUi.copy, 'Link copiado!');
    } catch {
      write(lobbyUi.copy, link);
    }
    setTimeout(() => write(lobbyUi.copy, 'Copiar link'), 2200);
  });

  for (const button of pocketButtons) {
    button.addEventListener('click', () => {
      if (!needCall() || aimLocked()) return;
      calledPocket = Number(button.dataset.pocket);
      canvas.focus({ preventScroll: true });
    });
  }

  // ---------- input ----------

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
    if (LOOK_KEYS.includes(event.code) || MOVE_KEYS.includes(event.code) || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === 'Escape') {
      if (charge) cancelCharge();
      else pause();
      return;
    }
    if (event.code === 'KeyC') crouched = !crouched;
    if (event.code === 'KeyF') toggleAim();
    if (event.code === 'KeyH') {
      document.body.dataset.controls = document.body.dataset.controls === 'hidden' ? 'shown' : 'hidden';
    }
    if (event.code === 'KeyI') setElevation(DEGREE);
    if (event.code === 'KeyK') setElevation(-DEGREE);
    if (aiming && !aimLocked() && event.shiftKey && LOOK_KEYS.includes(event.code)) {
      const x = Number(event.code === 'ArrowRight') - Number(event.code === 'ArrowLeft');
      const y = Number(event.code === 'ArrowDown') - Number(event.code === 'ArrowUp');
      look(x * 8, y * 8, true);
    }
    if (event.code === 'Space') {
      if (aiming) beginCharge('key');
      else toggleAim();
    }
  });
  document.addEventListener('keyup', (event) => {
    keys.delete(event.code);
    if (event.code === 'Space' && charge?.source === 'key') releaseCharge();
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('wheel', (event) => {
    if (!playing || aimLocked()) return;
    event.preventDefault();
    const delta = Math.sign(event.deltaY || event.deltaX);
    // One notch is a tenth of a degree; with Shift it is even finer.
    aimYaw = wrap(aimYaw + delta * (event.shiftKey ? 0.02 : 0.1) * DEGREE);
  }, { passive: false });
  canvas.addEventListener('pointerdown', (event) => {
    if (playing && locked && event.button === 0 && inHand() && !aiming) {
      placeCueAt(scene.pickTable(0, 0));
      return;
    }
    if (!playing || locked || stroke || charge || drag !== null || (event.button !== 0 && event.button !== 2)) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    if (aiming && event.pointerType === 'mouse' && event.button === 2) {
      beginCharge('drag', { pointerId: event.pointerId, startY: event.clientY, scale: DRAG_POWER_PIXELS });
      return;
    }
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
      lock: !aiming && event.pointerType === 'mouse' && event.button === 0,
      tap: !aiming && event.button === 0,
    };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') hover = pointerToNdc(event);
    if (charge?.pointerId === event.pointerId) {
      setCharge((event.clientY - charge.startY) / charge.scale);
      return;
    }
    if (playing && !locked && drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if ((drag.lock || drag.tap) && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      drag.lock = false;
      drag.tap = false;
      look(dx, dy, event.shiftKey);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (charge?.pointerId === event.pointerId) {
      releaseCharge();
      return;
    }
    if (drag?.id !== event.pointerId) return;
    const { lock, tap } = drag;
    drag = null;
    if (tap && inHand()) {
      // A click or tap on the table places the cue ball when it is in hand.
      const ndc = pointerToNdc(event);
      const point = scene.pickTable(ndc.x, ndc.y);
      if (onTable(point)) {
        placeCueAt(point);
        return;
      }
    }
    if (lock) requestMouse();
  });
  for (const eventName of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(eventName, (event) => {
      if (drag?.id === event.pointerId) drag = null;
      if (charge?.pointerId === event.pointerId && eventName === 'pointercancel') charge = null;
    });
  }

  // Power meter: grab it anywhere, pull down to load the shot and let go to strike.
  powerMeter.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !beginCharge('meter', {
      pointerId: event.pointerId, startY: event.clientY, scale: Math.max(powerMeter.clientHeight * 0.9, 60),
    })) return;
    event.preventDefault();
    powerMeter.setPointerCapture(event.pointerId);
  });
  powerMeter.addEventListener('pointermove', (event) => {
    if (charge?.pointerId === event.pointerId) setCharge((event.clientY - charge.startY) / charge.scale);
  });
  powerMeter.addEventListener('pointerup', (event) => {
    if (charge?.pointerId === event.pointerId) releaseCharge();
  });
  powerMeter.addEventListener('pointercancel', (event) => {
    if (charge?.pointerId === event.pointerId) charge = null;
  });

  // Spin pad: the white circle is the cue ball seen from behind.
  function spinFromPointer(event) {
    const rect = spinPad.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * 2 - 1;
    const y = 1 - (event.clientY - rect.top) / rect.height * 2;
    setTip(x, y);
  }
  spinPad.addEventListener('pointerdown', (event) => {
    if (aimLocked() || event.button !== 0) return;
    event.preventDefault();
    spinPad.setPointerCapture(event.pointerId);
    spinDrag = event.pointerId;
    spinFromPointer(event);
  });
  spinPad.addEventListener('pointermove', (event) => {
    if (spinDrag === event.pointerId && !aimLocked()) spinFromPointer(event);
  });
  for (const eventName of ['pointerup', 'pointercancel']) {
    spinPad.addEventListener(eventName, (event) => {
      if (spinDrag === event.pointerId) spinDrag = null;
      canvas.focus({ preventScroll: true });
    });
  }
  spinPad.addEventListener('dblclick', () => {
    if (!aimLocked()) setTip(0, 0);
  });

  for (const button of touchControls.querySelectorAll('[data-action]')) {
    const { action } = button.dataset;
    button.addEventListener('pointerdown', (event) => {
      if (!playing) return;
      button.setPointerCapture(event.pointerId);
      touchActions.add(action);
      if (action === 'aim') toggleAim();
      if (action === 'crouch') crouched = !crouched;
      if (action === 'cue-up') setElevation(DEGREE);
      if (action === 'cue-down') setElevation(-DEGREE);
    });
    const endTouch = () => touchActions.delete(action);
    button.addEventListener('pointerup', endTouch);
    button.addEventListener('pointercancel', endTouch);
    button.addEventListener('lostpointercapture', endTouch);
  }

  // ---------- frame ----------

  function remoteCue() {
    if (!remoteAim?.aiming || aiming) return null;
    const white = game.balls[0];
    if (white.pocketed) return null;
    const forward = remoteStroke ? Math.min(remoteStroke.progress / remoteStroke.duration, 1) : 0;
    return {
      targetX: white.x, targetZ: white.z, dx: Math.sin(remoteAim.yaw), dz: -Math.cos(remoteAim.yaw),
      elevation: remoteAim.elevation, tipX: remoteAim.tipX, tipY: remoteAim.tipY,
      pull: remoteStroke ? remoteAim.pull * (1 - forward * forward) : remoteAim.pull,
      strikeProgress: forward,
    };
  }

  let previous = performance.now();
  function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.04);
    previous = now;
    if (playing) {
      messageRemaining = Math.max(0, messageRemaining - dt);
      movePlayer(dt);
      if (charge?.source === 'key') setCharge(charge.power + dt * KEY_CHARGE_RATE);
    }
    // Online, the table keeps running even with the menu open: the match goes on for everyone.
    if (playing || inOnline()) {
      elapsed += dt;
      if (stroke) {
        stroke.progress += dt;
        if (stroke.progress >= stroke.duration) contactWhite();
      }
      if (remoteStroke) {
        remoteStroke.progress += dt;
        if (remoteStroke.progress >= remoteStroke.duration) {
          const { params } = remoteStroke;
          if (game.shoot(params.dx, params.dz, params.power, params)) sound.hit(params.power, game.balls[0]);
          remoteStroke = null;
          remoteAim = null;
          if (resolving) resolving.hit = true;
        }
      }
      stepGame(dt);
      if (resolving?.result && !stroke && !remoteStroke
        && ((resolving.hit && !game.isMoving()) || elapsed - resolving.since > RESOLVE_TIMEOUT)) {
        finishResolve();
      }
      sendAim();
    }
    placeCamera(dt);
    let guide = null;
    const guideOptions = GUIDE;
    if (aiming) {
      const white = game.balls[0];
      const yaw = stroke?.yaw ?? aimYaw;
      cue.targetX = white.x;
      cue.targetZ = white.z;
      cue.dx = Math.sin(yaw);
      cue.dz = -Math.cos(yaw);
      if (stroke) {
        const forward = Math.min(stroke.progress / stroke.duration, 1);
        cue.pull = stroke.pull * (1 - forward * forward);
        cue.strikeProgress = forward;
      } else {
        // A gentle idle "feathering" motion while lining up; the real pull while charging.
        cue.pull = charge ? charge.power : 0.035 * (1 - Math.cos(elapsed * 2.4)) / 2;
        cue.strikeProgress = 0;
      }
      cue.tipX = stroke?.tipX ?? shotSetup.tipX;
      cue.tipY = stroke?.tipY ?? shotSetup.tipY;
      cue.elevation = stroke?.elevation ?? effectiveElevation();
      if (guideOptions) guide = predictShot(game.balls, cue.dx, cue.dz);
    }
    const target = placement();
    setData('placing', Boolean(target) && locked);
    const showCue = aiming ? cue : remoteCue();
    const shownPocket = aiming ? (needCall() ? calledPocket : null) : remoteAim?.calledPocket ?? null;
    const kitchen = inOnline() && room?.phase === 'playing' && room.match.ballInHand === 'kitchen' && !resolving;
    sound.update(camera, game.balls, playing || inOnline());
    scene.render({
      camera, balls: game.balls, cue: showCue, heldCue: playing && !aiming, guide, guideOptions,
      placement: target, kitchen, calledPocket: shownPocket, elapsed,
    });
    refreshHud();
    requestAnimationFrame(frame);
  }

  // A shared link (?sala=CODE) opens the join screen; a reload rejoins the same seat.
  const linkCode = new URLSearchParams(location.search).get('sala')?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (linkCode) {
    onlineUi.code.value = linkCode;
    if (online.session?.code === linkCode) {
      showOnlineView('Voltando para a sala…');
      online.resume();
    } else {
      showOnlineView();
    }
  }

  requestAnimationFrame(frame);
}

init();
