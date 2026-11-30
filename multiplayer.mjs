// Online rooms for Bola 8. The server is the referee: it keeps the table, simulates every
// shot with the same physics as the browser, applies the rules and tells everyone the result.
import { randomBytes, randomInt } from 'node:crypto';
import { HEAD_STRING, MAX_CUE_ELEVATION, POCKETS, TIP_LIMIT, createGame, cueElevationNeeded } from './physics.js';
import {
  DEFAULT_SETTINGS, applyShot, createMatch, drawTeams, giveTurn, needsCalledPocket, summarizeShot,
} from './rules.js';

const MAX_PLAYING = 8;
const MAX_MEMBERS = 16;
const MAX_ROOMS = 200;
const LOBBY_GRACE_MS = 45_000;
const EMPTY_ROOM_MS = 15 * 60_000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map();

const random = () => randomInt(0, 2 ** 32) / 2 ** 32;
const finite = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const clamp = (value, low, high) => Math.max(low, Math.min(high, finite(value, low)));

function cleanName(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function newCode() {
  for (;;) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
}

function send(member, message) {
  if (member?.socket?.readyState === 1) member.socket.send(JSON.stringify(message));
}

function connected(room, id) {
  return Boolean(room.members.get(id)?.connected);
}

function names(room) {
  return Object.fromEntries([...room.members.values()].map(member => [member.id, member.name]));
}

function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    settings: room.settings,
    members: [...room.members.values()].map(({ id, name, connected: online, playing }) => ({ id, name, connected: online, playing })),
    match: room.match,
    balls: room.game.snapshot(),
  };
}

function broadcast(room, message, except = null) {
  const text = JSON.stringify(message);
  for (const member of room.members.values()) {
    if (member !== except && member.socket?.readyState === 1) member.socket.send(text);
  }
}

function syncRoom(room) {
  broadcast(room, { t: 'room', room: publicRoom(room) });
}

function ensureHost(room) {
  if (connected(room, room.hostId)) return;
  const next = [...room.members.values()].find(member => member.connected);
  if (next) room.hostId = next.id;
}

// When the player whose turn it is goes offline, a connected teammate takes over.
function ensureShooter(room) {
  const { match } = room;
  if (room.phase !== 'playing' || !match || connected(room, match.shooter)) return;
  const team = match.teams[match.turn];
  if (team.players.some(id => connected(room, id))) giveTurn(match, match.turn, id => connected(room, id));
}

function removeMember(room, member) {
  room.members.delete(member.id);
  if (member.socket) member.socket.room = null;
  if (!room.members.size) {
    rooms.delete(room.code);
    return;
  }
  ensureHost(room);
  syncRoom(room);
}

function scheduleCleanup(room) {
  if ([...room.members.values()].some(member => member.connected)) return;
  clearTimeout(room.cleanup);
  room.cleanup = setTimeout(() => {
    if (![...room.members.values()].some(member => member.connected)) rooms.delete(room.code);
  }, EMPTY_ROOM_MS);
}

function createMember(name, socket) {
  return {
    id: randomBytes(6).toString('hex'),
    token: randomBytes(16).toString('hex'),
    name,
    socket,
    connected: true,
    playing: true,
  };
}

function attachMember(socket, room, member) {
  member.socket = socket;
  member.connected = true;
  clearTimeout(member.grace);
  socket.room = room;
  socket.member = member;
  send(member, { t: 'joined', you: member.id, token: member.token, room: publicRoom(room) });
}

const handlers = {
  create(socket, message) {
    const name = cleanName(message.name);
    if (!name) return { error: 'Digite seu nome para criar a sala.' };
    if (rooms.size >= MAX_ROOMS) return { error: 'O servidor está cheio. Tente de novo em alguns minutos.' };
    leave(socket);
    const room = {
      code: newCode(), members: new Map(), hostId: null, settings: { ...DEFAULT_SETTINGS },
      phase: 'lobby', match: null, game: createGame(), cleanup: null,
    };
    const member = createMember(name, socket);
    room.members.set(member.id, member);
    room.hostId = member.id;
    rooms.set(room.code, room);
    attachMember(socket, room, member);
    return null;
  },

  join(socket, message) {
    const code = String(message.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const room = rooms.get(code);
    if (!room) return { error: 'Sala não encontrada. Confira o código.' };
    const name = cleanName(message.name);
    const returning = [...room.members.values()].find(member => member.token && member.token === message.token);
    if (returning) {
      if (socket.member && socket.member !== returning) leave(socket);
      if (returning.socket && returning.socket !== socket) {
        send(returning, { t: 'kicked', message: 'Você entrou na sala por outra aba.' });
        returning.socket.room = null;
      }
      if (name) returning.name = name;
      attachMember(socket, room, returning);
      ensureHost(room);
      ensureShooter(room);
      syncRoom(room);
      return null;
    }
    if (!name) return { error: 'Digite seu nome para entrar.' };
    if (room.members.size >= MAX_MEMBERS) return { error: 'A sala está cheia.' };
    leave(socket);
    const member = createMember(name, socket);
    // Anyone arriving after the draw watches until the next game.
    member.playing = room.phase === 'lobby' && [...room.members.values()].filter(m => m.playing).length < MAX_PLAYING;
    room.members.set(member.id, member);
    clearTimeout(room.cleanup);
    attachMember(socket, room, member);
    syncRoom(room);
    return null;
  },

  settings(socket, message, room, member) {
    if (member.id !== room.hostId || room.phase === 'playing') return { error: 'Só o anfitrião muda as regras, antes da partida.' };
    const next = message.settings ?? {};
    if (typeof next.callPocket === 'boolean') room.settings.callPocket = next.callPocket;
    syncRoom(room);
    return null;
  },

  role(socket, message, room, member) {
    if (member.id !== room.hostId || room.phase === 'playing') return { error: 'Só o anfitrião escolhe quem joga, antes da partida.' };
    const target = room.members.get(message.id);
    if (!target) return null;
    if (message.playing && !target.playing && [...room.members.values()].filter(m => m.playing).length >= MAX_PLAYING) {
      return { error: `No máximo ${MAX_PLAYING} jogadores por partida.` };
    }
    target.playing = Boolean(message.playing);
    syncRoom(room);
    return null;
  },

  kick(socket, message, room, member) {
    const target = room.members.get(message.id);
    if (member.id !== room.hostId || !target || target === member) return null;
    if (room.phase === 'playing' && room.match?.teams.some(team => team.players.includes(target.id))) {
      return { error: 'Não dá para remover quem está na partida em andamento.' };
    }
    send(target, { t: 'kicked', message: 'O anfitrião removeu você da sala.' });
    removeMember(room, target);
    return null;
  },

  start(socket, message, room, member) {
    if (member.id !== room.hostId) return { error: 'Só o anfitrião começa a partida.' };
    if (room.phase === 'playing') return null;
    const players = [...room.members.values()].filter(m => m.playing && m.connected).map(m => m.id);
    if (players.length < 2) return { error: 'São precisos pelo menos 2 jogadores.' };
    const draw = drawTeams(players, random);
    room.match = createMatch(draw, room.settings);
    room.game.reset();
    giveTurn(room.match, draw.breaker, id => connected(room, id));
    room.phase = 'playing';
    broadcast(room, { t: 'draw', draw, names: names(room), shooter: room.match.shooter });
    syncRoom(room);
    return null;
  },

  lobby(socket, message, room, member) {
    if (member.id !== room.hostId || room.phase === 'playing') return null;
    room.phase = 'lobby';
    room.match = null;
    room.game.reset();
    syncRoom(room);
    return null;
  },

  place(socket, message, room, member) {
    const { match } = room;
    if (room.phase !== 'playing' || match.shooter !== member.id || !match.ballInHand) return null;
    if (!room.game.placeCue(finite(message.x, NaN), finite(message.z, NaN), match.ballInHand === 'kitchen')) {
      send(member, { t: 'room', room: publicRoom(room) });
      return null;
    }
    syncRoom(room);
    return null;
  },

  aim(socket, message, room, member) {
    if (room.phase !== 'playing' || room.match.shooter !== member.id) return null;
    const now = Date.now();
    if (now - (member.lastAim ?? 0) < 45) return null;
    member.lastAim = now;
    const pocket = Number.isInteger(message.calledPocket) && message.calledPocket >= 0 && message.calledPocket < POCKETS.length
      ? message.calledPocket : null;
    broadcast(room, {
      t: 'aim', from: member.id, aiming: Boolean(message.aiming),
      yaw: finite(message.yaw), elevation: clamp(message.elevation, 0, MAX_CUE_ELEVATION),
      tipX: clamp(message.tipX, -TIP_LIMIT, TIP_LIMIT), tipY: clamp(message.tipY, -TIP_LIMIT, TIP_LIMIT),
      pull: clamp(message.pull, 0, 1), calledPocket: pocket,
    }, member);
    return null;
  },

  shot(socket, message, room, member) {
    const { match, game } = room;
    const reject = (text) => {
      send(member, { t: 'reject', message: text, room: publicRoom(room) });
      return null;
    };
    if (room.phase !== 'playing' || match.shooter !== member.id) return reject('Não é a sua vez.');
    if (game.isMoving()) return reject('Espere as bolas pararem.');
    const before = game.snapshot();
    if (match.ballInHand && message.cue) {
      const { x, z } = message.cue;
      const cue = game.balls[0];
      const moved = Math.hypot(finite(x) - cue.x, finite(z) - cue.z) > 1e-6 || cue.pocketed;
      if (moved && !game.placeCue(finite(x, NaN), finite(z, NaN), match.ballInHand === 'kitchen')) {
        return reject('A branca não pode ficar nessa posição.');
      }
    }
    if (game.balls[0].pocketed) return reject('Posicione a branca antes de tacar.');
    if (match.ballInHand === 'kitchen' && game.balls[0].z < HEAD_STRING) {
      return reject('Posicione a branca atrás da linha de saída.');
    }
    const called = Number.isInteger(message.calledPocket) ? message.calledPocket : null;
    if (needsCalledPocket(match, before) && (called === null || called < 0 || called >= POCKETS.length)) {
      return reject('Escolha a caçapa da 8 antes de tacar.');
    }

    const params = {
      dx: finite(message.dx), dz: finite(message.dz), power: clamp(message.power, 0, 1),
      tipX: clamp(message.tipX, -TIP_LIMIT, TIP_LIMIT), tipY: clamp(message.tipY, -TIP_LIMIT, TIP_LIMIT),
      elevation: clamp(message.elevation, 0, MAX_CUE_ELEVATION), calledPocket: called,
    };
    // The cue can never go through a rail or a ball: raise it as a real player would.
    params.elevation = Math.max(params.elevation, cueElevationNeeded(game.balls, params.dx, params.dz, params.tipY));
    const start = game.snapshot();
    if (!game.shoot(params.dx, params.dz, params.power, params)) return reject('Tacada inválida.');

    const events = [];
    for (let i = 0; i < 40_000 && game.isMoving(); i++) events.push(...game.step(1 / 120));
    const summary = summarizeShot(events);
    const ruling = applyShot(match, before, summary, {
      calledPocket: called, names: names(room), isConnected: id => connected(room, id),
    });
    if (ruling.effects.rerack) game.reset();
    else {
      if (ruling.effects.respotEight) game.spotBall(8);
      if (game.balls[0].pocketed) game.respawnCue();
    }
    if (ruling.over) room.phase = 'over';
    ensureShooter(room);
    broadcast(room, { t: 'shot', shooter: member.id, params, start, text: ruling.text, room: publicRoom(room) });
    return null;
  },

  leave(socket) {
    leave(socket);
    return null;
  },
};

function leave(socket) {
  const { room, member } = socket;
  socket.room = null;
  socket.member = null;
  if (!room || !member || room.members.get(member.id) !== member) return;
  const inMatch = room.phase === 'playing' && room.match?.teams.some(team => team.players.includes(member.id));
  if (inMatch) {
    // Keep the seat so the match can go on; the player may come back with the same link.
    member.connected = false;
    member.socket = null;
    ensureHost(room);
    ensureShooter(room);
    syncRoom(room);
    scheduleCleanup(room);
  } else {
    removeMember(room, member);
  }
}

function disconnect(socket) {
  const { room, member } = socket;
  if (!room || !member || member.socket !== socket) return;
  member.connected = false;
  member.socket = null;
  ensureHost(room);
  ensureShooter(room);
  syncRoom(room);
  scheduleCleanup(room);
  const inMatch = room.match?.teams.some(team => team.players.includes(member.id)) && room.phase === 'playing';
  if (!inMatch) {
    // A page reload reconnects within the grace period and keeps the seat.
    member.grace = setTimeout(() => {
      if (!member.connected && room.members.get(member.id) === member) removeMember(room, member);
    }, LOBBY_GRACE_MS);
  }
}

export function attachMultiplayer(wss) {
  wss.on('connection', (socket) => {
    socket.room = null;
    socket.member = null;
    socket.on('message', (data) => {
      let message;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      const handler = Object.hasOwn(handlers, message?.t) ? handlers[message.t] : null;
      if (!handler) return;
      const needsRoom = !['create', 'join', 'leave'].includes(message.t);
      if (needsRoom && (!socket.room || !socket.member)) {
        socket.send(JSON.stringify({ t: 'error', message: 'Você não está em uma sala.' }));
        return;
      }
      try {
        const result = handler(socket, message, socket.room, socket.member);
        if (result?.error) socket.send(JSON.stringify({ t: 'error', message: result.error }));
      } catch (error) {
        console.error(error);
        socket.send(JSON.stringify({ t: 'error', message: 'Algo deu errado no servidor.' }));
      }
    });
    socket.on('close', () => disconnect(socket));
  });
}
