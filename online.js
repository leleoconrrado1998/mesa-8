// Online play: the connection to the room server, the lobby screens, the draw and the
// match panel. The game loop in main.js decides what to do with each message.
import { GROUPS, GROUP_LABELS, POCKET_LABELS, remaining, teamLabel } from './rules.js';

const NAME_KEY = 'mesa8.name';
const SESSION_KEY = 'mesa8.session';
const BALL_COLORS = ['#fff6df', '#f6ba2c', '#2358aa', '#c5392d', '#6e3d93', '#e7772d', '#328153', '#8e382f', '#191a1b'];

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function writeSession(value) {
  try {
    if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Without storage a reload just asks for the name again.
  }
}

export function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveName(name) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Not essential.
  }
}

export function memberNames(room) {
  return Object.fromEntries((room?.members ?? []).map(member => [member.id, member.name]));
}

// The WebSocket connection. Reconnects on its own while the player is in a room.
export function createConnection(handlers) {
  let socket = null;
  let session = readSession();
  let wanted = null;
  let retry = 0;
  let retryTimer = null;
  const queue = [];

  function url() {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }

  function open() {
    if (socket && socket.readyState <= 1) return;
    try {
      socket = new WebSocket(url());
    } catch {
      handlers.onStatus?.('offline');
      return;
    }
    socket.addEventListener('open', () => {
      retry = 0;
      handlers.onStatus?.('online');
      if (wanted) socket.send(JSON.stringify(wanted));
      while (queue.length) socket.send(queue.shift());
    });
    socket.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.t === 'joined') {
        session = { code: message.room.code, token: message.token, name: wanted?.name ?? session?.name };
        wanted = { t: 'join', code: session.code, token: session.token, name: session.name };
        writeSession(session);
      }
      if (message.t === 'kicked') {
        wanted = null;
        session = null;
        writeSession(null);
      }
      if (message.t === 'error' && !session) wanted = null;
      handlers.onMessage?.(message);
    });
    socket.addEventListener('close', () => {
      handlers.onStatus?.(wanted ? 'reconnecting' : 'offline');
      if (!wanted) return;
      clearTimeout(retryTimer);
      retry += 1;
      if (retry > 8) {
        handlers.onStatus?.('lost');
        return;
      }
      retryTimer = setTimeout(open, Math.min(4000, 400 * retry));
    });
  }

  function request(message) {
    wanted = message;
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
    else open();
  }

  return {
    get session() {
      return session;
    },
    create(name) {
      saveName(name);
      request({ t: 'create', name });
    },
    join(code, name) {
      saveName(name);
      const token = session?.code === code ? session.token : undefined;
      request({ t: 'join', code, name, token });
    },
    resume() {
      if (session) request({ t: 'join', code: session.code, token: session.token, name: session.name });
    },
    send(message) {
      const text = JSON.stringify(message);
      if (socket?.readyState === 1) socket.send(text);
      else if (message.t !== 'aim') {
        queue.push(text);
        open();
      }
    },
    leave() {
      if (socket?.readyState === 1) socket.send(JSON.stringify({ t: 'leave' }));
      wanted = null;
      session = null;
      writeSession(null);
    },
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ballChip(number, pocketed) {
  const chip = element('span', 'ball-chip');
  const color = BALL_COLORS[number > 8 ? number - 8 : number];
  chip.style.setProperty('--ball', color);
  if (number > 8) chip.classList.add('striped');
  if (pocketed) chip.classList.add('down');
  chip.title = `Bola ${number}${pocketed ? ' (encaçapada)' : ''}`;
  chip.append(element('span', '', String(number)));
  return chip;
}

// Lobby: participants, settings and the start button.
export function renderLobby(ui, room, me) {
  const isHost = room.hostId === me;
  const editable = isHost && room.phase !== 'playing';
  ui.code.textContent = room.code;
  ui.members.replaceChildren();
  const playing = room.members.filter(member => member.playing);
  for (const member of room.members) {
    const item = element('li', 'lobby-member');
    if (!member.connected) item.classList.add('offline');
    const name = element('span', 'member-name', member.name);
    if (member.id === room.hostId) name.append(element('span', 'member-tag', 'anfitrião'));
    if (member.id === me) name.append(element('span', 'member-tag you', 'você'));
    if (!member.connected) name.append(element('span', 'member-tag', 'desconectado'));
    item.append(name);
    const actions = element('span', 'member-actions');
    if (editable) {
      const role = element('button', `member-role${member.playing ? ' on' : ''}`, member.playing ? 'Joga' : 'Assiste');
      role.type = 'button';
      role.dataset.role = member.id;
      role.dataset.playing = String(!member.playing);
      role.setAttribute('aria-label', `${member.name}: ${member.playing ? 'joga (mudar para assistir)' : 'assiste (mudar para jogar)'}`);
      actions.append(role);
      if (member.id !== me) {
        const kick = element('button', 'member-kick', '✕');
        kick.type = 'button';
        kick.dataset.kick = member.id;
        kick.setAttribute('aria-label', `Remover ${member.name} da sala`);
        actions.append(kick);
      }
    } else {
      actions.append(element('span', `member-role static${member.playing ? ' on' : ''}`, member.playing ? 'Joga' : 'Assiste'));
    }
    item.append(actions);
    ui.members.append(item);
  }

  ui.callPocket.checked = room.settings.callPocket;
  ui.callPocket.disabled = !editable;

  const count = playing.length;
  ui.note.textContent = count < 2
    ? 'Esperando pelo menos 2 jogadores. Mande o link da sala para os amigos.'
    : count === 2
      ? 'O sorteio decide quem abre a partida.'
      : `Com ${count} jogadores, o sorteio forma duas equipes e decide quem abre. Dentro de cada equipe, os jogadores se revezam.`;

  ui.start.hidden = !isHost;
  ui.start.disabled = count < 2 || room.phase === 'playing';
  ui.start.textContent = room.phase === 'over' ? 'Jogar de novo (novo sorteio)' : 'Sortear e começar';
  ui.waiting.hidden = isHost;

  const over = room.phase === 'over' && room.match;
  ui.result.hidden = !over;
  if (over) {
    const names = memberNames(room);
    ui.resultTitle.textContent = `${teamLabel(room.match, room.match.winner, names)} venceu!`;
    ui.resultText.textContent = room.match.last?.text ?? '';
  }
}

// The draw screen: names shuffle for a moment, then the teams and the breaker appear.
export function playDraw(ui, draw, names, shooter, done) {
  const label = (id) => names[id] ?? 'Jogador';
  ui.overlay.hidden = false;
  ui.teams.hidden = true;
  ui.breaker.textContent = '';
  ui.finish.hidden = true;
  const all = draw.order.map(label);
  let tick = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timer = setInterval(() => {
    tick += 1;
    ui.reel.textContent = all[Math.floor(Math.random() * all.length)];
  }, 90);
  const reveal = () => {
    clearInterval(timer);
    ui.reel.textContent = '';
    ui.teams.hidden = false;
    ui.teams.replaceChildren();
    draw.teams.forEach((ids, index) => {
      const column = element('div', `draw-team${index === draw.breaker ? ' breaks' : ''}`);
      const title = draw.teams.every(team => team.length === 1) ? `Jogador ${index + 1}` : `Equipe ${index + 1}`;
      column.append(element('p', 'draw-team-title', title));
      const list = element('ol', 'draw-team-list');
      for (const id of ids) list.append(element('li', '', label(id)));
      column.append(list);
      ui.teams.append(column);
    });
    ui.breaker.textContent = `${label(shooter)} abre a partida`;
    ui.finish.hidden = false;
    ui.finish.focus({ preventScroll: true });
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    clearTimeout(revealTimer);
    clearTimeout(closeTimer);
    ui.overlay.hidden = true;
    ui.finish.removeEventListener('click', close);
    done();
  };
  const revealTimer = setTimeout(reveal, reduced ? 0 : 1600);
  const closeTimer = setTimeout(close, reduced ? 4000 : 6000);
  ui.finish.addEventListener('click', close);
  return close;
}

// Match panel: both sides, their group and which balls are still on the table.
export function renderMatchPanel(panel, room, me, balls) {
  const match = room?.match;
  panel.hidden = !match;
  if (!match) return;
  const names = memberNames(room);
  panel.replaceChildren();
  match.teams.forEach((team, index) => {
    const side = element('section', 'match-side');
    if (match.turn === index && room.phase === 'playing') side.classList.add('active');
    if (match.winner === index) side.classList.add('winner');
    const head = element('p', 'match-side-title');
    head.append(element('span', '', teamLabel(match, index, names)));
    head.append(element('span', 'match-group', team.group ? GROUP_LABELS[team.group] : 'Mesa aberta'));
    side.append(head);
    if (team.players.length > 1) {
      const list = element('p', 'match-players');
      team.players.forEach((id, position) => {
        if (position) list.append(', ');
        const name = element('span', id === match.shooter && room.phase === 'playing' ? 'shooting' : '', names[id] ?? 'Jogador');
        if (id === me) name.append(' (você)');
        list.append(name);
      });
      side.append(list);
    } else if (team.players[0] === me) {
      side.querySelector('.match-side-title span').append(' (você)');
    }
    if (team.group) {
      const chips = element('div', 'match-balls');
      for (const number of GROUPS[team.group]) chips.append(ballChip(number, balls[number]?.pocketed));
      chips.append(ballChip(8, balls[8]?.pocketed));
      if (remaining(balls, team.group) === 0) side.classList.add('on-eight');
      side.append(chips);
    }
    panel.append(side);
  });
  const footer = element('p', 'match-room', `Sala ${room.code}`);
  if (match.settings.callPocket) footer.append(' · 8 cantada');
  panel.append(footer);
}

export function pocketLabel(index) {
  return POCKET_LABELS[index] ?? '';
}
