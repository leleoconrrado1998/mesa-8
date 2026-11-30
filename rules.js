// Bola 8 (eight-ball) rules, shared by the server, which is the authority, and the
// browser, which uses them to show whose turn it is and what each side must hit.
// They follow the WPA world-standardized rules, with the shot-calling limited to the 8.

export const GROUPS = Object.freeze({
  solids: Object.freeze([1, 2, 3, 4, 5, 6, 7]),
  stripes: Object.freeze([9, 10, 11, 12, 13, 14, 15]),
});
export const GROUP_LABELS = Object.freeze({ solids: 'Lisas', stripes: 'Listradas' });
export const POCKET_LABELS = Object.freeze([
  'canto do fundo à esquerda', 'canto do fundo à direita',
  'meio à esquerda', 'meio à direita',
  'canto da cabeceira à esquerda', 'canto da cabeceira à direita',
]);
export const DEFAULT_SETTINGS = Object.freeze({ callPocket: true });
export const MIN_BREAK_RAILS = 4;

export function groupOf(number) {
  if (number >= 1 && number <= 7) return 'solids';
  if (number >= 9 && number <= 15) return 'stripes';
  if (number === 8) return 'eight';
  return null;
}

export function otherGroup(group) {
  return group === 'solids' ? 'stripes' : group === 'stripes' ? 'solids' : null;
}

export function remaining(balls, group) {
  return GROUPS[group]?.filter(number => !balls[number]?.pocketed).length ?? 0;
}

// The team must now play the 8: its group is assigned and fully pocketed.
export function shootingEight(match, balls, teamIndex = match.turn) {
  const group = match.teams[teamIndex]?.group;
  return Boolean(group) && remaining(balls, group) === 0;
}

export function needsCalledPocket(match, balls) {
  return match.settings.callPocket && match.phase === 'play' && shootingEight(match, balls);
}

export function teamLabel(match, teamIndex, names) {
  const team = match.teams[teamIndex];
  if (!team) return '';
  if (team.players.length === 1) return names[team.players[0]] ?? 'Jogador';
  return `Equipe ${teamIndex + 1}`;
}

// The draw: shuffles the players, deals them into two teams and picks who breaks.
export function drawTeams(playerIds, random = Math.random) {
  const order = [...playerIds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const teams = [[], []];
  order.forEach((id, index) => teams[index % 2].push(id));
  return { order, teams, breaker: random() < 0.5 ? 0 : 1 };
}

export function createMatch(draw, settings = DEFAULT_SETTINGS) {
  const match = {
    mode: 'eight',
    settings: { ...DEFAULT_SETTINGS, ...settings },
    teams: draw.teams.map(players => ({ players: [...players], next: 0, group: null })),
    turn: draw.breaker,
    shooter: null,
    phase: 'break',
    // WPA: the breaker starts with the cue ball in hand behind the head string.
    ballInHand: 'kitchen',
    winner: null,
    shots: 0,
    last: null,
  };
  return match;
}

// Hands the turn to a team. Inside a team the players take turns, skipping anyone offline.
export function giveTurn(match, teamIndex, isConnected = () => true) {
  const team = match.teams[teamIndex];
  match.turn = teamIndex;
  const count = team.players.length;
  for (let offset = 0; offset < count; offset++) {
    const index = (team.next + offset) % count;
    if (isConnected(team.players[index])) {
      match.shooter = team.players[index];
      team.next = (index + 1) % count;
      return match.shooter;
    }
  }
  match.shooter = team.players[team.next % count];
  return match.shooter;
}

// Turns the physics events of one shot into the facts the rules care about.
export function summarizeShot(events) {
  const summary = {
    first: null,
    pocketed: [],
    eightPocket: null,
    cuePocketed: false,
    railAfterContact: false,
    railBalls: new Set(),
  };
  for (const event of events) {
    if (event.type === 'ball') {
      if (summary.first === null && (event.number === 0 || event.other === 0)) {
        summary.first = event.number === 0 ? event.other : event.number;
      }
    } else if (event.type === 'rail') {
      if (summary.first !== null) summary.railAfterContact = true;
      if (event.number !== 0) summary.railBalls.add(event.number);
    } else if (event.type === 'pocket') {
      if (event.number === 0) summary.cuePocketed = true;
      else {
        summary.pocketed.push(event.number);
        if (event.number === 8) summary.eightPocket = event.pocket;
      }
    }
  }
  return summary;
}

function describeBalls(numbers) {
  if (numbers.length === 1) return `a bola ${numbers[0]}`;
  return `as bolas ${numbers.slice(0, -1).join(', ')} e ${numbers.at(-1)}`;
}

// Applies one shot to the match. `before` is the table before the shot (array indexed by
// ball number, with `pocketed`), `shot` comes from summarizeShot and `calledPocket` is the
// pocket called for the 8. Returns what the table needs (re-spot, re-rack, cue in hand)
// and a text that explains the ruling.
export function applyShot(match, before, shot, { calledPocket = null, names = {}, isConnected } = {}) {
  const team = match.turn;
  const opponent = 1 - team;
  const shooterName = names[match.shooter] ?? 'Jogador';
  const effects = { respotEight: false, rerack: false, cueInHand: false };
  const fouls = [];
  const objects = shot.pocketed.filter(number => number !== 8);
  const eightDown = shot.pocketed.includes(8);
  const scratch = shot.cuePocketed;
  match.shots += 1;

  const finish = (winner, text) => {
    match.phase = 'over';
    match.winner = winner;
    match.ballInHand = null;
    match.last = { text, fouls, winner };
    return { effects, text, fouls, over: true };
  };
  const pass = (text, inHand = null) => {
    match.ballInHand = inHand;
    giveTurn(match, opponent, isConnected);
    match.last = { text, fouls, continued: false };
    return { effects, text, fouls, over: false };
  };
  const stay = (text) => {
    match.ballInHand = null;
    match.last = { text, fouls, continued: true };
    return { effects, text, fouls, over: false };
  };

  if (match.phase === 'break') {
    match.phase = 'play';
    const legal = shot.pocketed.length > 0 || shot.railBalls.size >= MIN_BREAK_RAILS;
    if (eightDown) effects.respotEight = true;
    if (!legal) {
      // Illegal break: the table is re-racked and the opponent breaks.
      fouls.push(`Saída inválida: nenhuma bola caiu e menos de ${MIN_BREAK_RAILS} bolas foram à tabela`);
      effects.rerack = true;
      match.phase = 'break';
      match.ballInHand = 'kitchen';
      giveTurn(match, opponent, isConnected);
      const text = `${fouls[0]}. A mesa foi rearrumada e ${names[match.shooter] ?? 'o adversário'} abre.`;
      match.last = { text, fouls, continued: false };
      return { effects, text, fouls, over: false };
    }
    if (scratch) {
      fouls.push('A branca caiu na saída');
      effects.cueInHand = true;
      const extra = eightDown ? ' A 8 voltou para a marca.' : '';
      return pass(`Falta: a branca caiu na saída.${extra} Bola na mão atrás da linha de saída para o adversário.`, 'kitchen');
    }
    const parts = [];
    if (eightDown) parts.push('A 8 caiu na saída e voltou para a marca.');
    if (objects.length) {
      parts.push(`Saída com ${describeBalls(objects)}. A mesa continua aberta.`);
      return stay(`${parts.join(' ')} ${shooterName} continua.`);
    }
    if (eightDown) return stay(`${parts.join(' ')} ${shooterName} continua com a mesa aberta.`);
    return pass('Saída válida, mas nenhuma bola caiu. Mesa aberta, vez do adversário.');
  }

  const open = !match.teams[team].group;
  const onEight = shootingEight(match, before, team);
  const group = match.teams[team].group;

  if (shot.first === null) fouls.push('A branca não tocou em nenhuma bola');
  else if (open && shot.first === 8) fouls.push('Com a mesa aberta, a 8 não pode ser a primeira bola atingida');
  else if (!open && onEight && shot.first !== 8) fouls.push('Era preciso atingir a 8 primeiro');
  else if (!open && !onEight && groupOf(shot.first) !== group) fouls.push(`A primeira bola atingida precisava ser das ${GROUP_LABELS[group].toLowerCase()}`);
  if (shot.first !== null && shot.pocketed.length === 0 && !shot.railAfterContact) {
    fouls.push('Nenhuma bola foi à tabela depois do contato');
  }
  if (scratch) fouls.push('A branca caiu');

  if (eightDown) {
    const name = teamLabel(match, opponent, names);
    if (!onEight) return finish(opponent, `A 8 caiu antes da hora. ${name} vence!`);
    if (fouls.length) return finish(opponent, `A 8 caiu com falta (${fouls[0].toLowerCase()}). ${name} vence!`);
    if (match.settings.callPocket && shot.eightPocket !== calledPocket) {
      return finish(opponent, `A 8 caiu em uma caçapa que não foi cantada. ${name} vence!`);
    }
    return finish(team, `${shooterName} encaçapou a 8. ${teamLabel(match, team, names)} vence!`);
  }

  if (fouls.length) {
    effects.cueInHand = true;
    return pass(`Falta: ${fouls.join('; ').toLowerCase()}. Bola na mão para o adversário.`, 'table');
  }

  if (open) {
    if (!objects.length) return pass('Nenhuma bola caiu. Vez do adversário.');
    // On an open table, the first ball legally pocketed decides the groups.
    const chosen = groupOf(objects[0]);
    match.teams[team].group = chosen;
    match.teams[opponent].group = otherGroup(chosen);
    return stay(`${shooterName} encaçapou ${describeBalls(objects)} e fica com as ${GROUP_LABELS[chosen].toLowerCase()}.`);
  }

  const own = objects.filter(number => groupOf(number) === group);
  if (own.length) {
    const left = GROUPS[group].filter(number => !before[number]?.pocketed && !shot.pocketed.includes(number)).length;
    const next = left === 0 ? ' Agora é a vez da 8.' : '';
    return stay(`${shooterName} encaçapou ${describeBalls(own)}.${next}`);
  }
  if (objects.length) {
    const balls = describeBalls(objects);
    const verb = objects.length > 1 ? 'caíram' : 'caiu';
    return pass(`${balls[0].toUpperCase()}${balls.slice(1)} do adversário ${verb}. Vez do adversário.`);
  }
  return pass('Nenhuma bola caiu. Vez do adversário.');
}
