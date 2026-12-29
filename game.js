'use strict';
/**
 * Mafia game engine. Pure game state + rules, no networking.
 * All hidden information is filtered in stateFor(), so a client only ever
 * receives what that player is allowed to know.
 */
const crypto = require('crypto');

const ROLE = { MAFIA: 'mafia', DOCTOR: 'doctor', DETECTIVE: 'detective', VILLAGER: 'villager' };
const ROLE_LABEL = { mafia: 'Mafia', doctor: 'Doctor', detective: 'Detective', villager: 'Villager' };

const MIN_PLAYERS = 4;
const MAX_PLAYERS = 16;
const HOST_GRACE_MS = 30 * 1000;   // host offline this long -> host passes to next in line
const NIGHT_MIN_MS = 15 * 1000;    // a night never ends sooner than this (hides who has acted)
const CHAT_KEEP = 200;             // messages kept per channel

const DEFAULT_SETTINGS = Object.freeze({
  mafiaCount: 0,      // 0 = automatic
  doctor: true,
  detective: true,
  nightSec: 60,
  daySec: 180,
  voteSec: 60,
  theme: 'godfather',
  reveal: 'team',    // on death show: 'none' | 'team' (Mafia or Town) | 'role' (exact role)
});
const REVEALS = ['none', 'team', 'role'];
const THEMES = ['noir', 'godfather', 'flatcap', 'famiglia', 'funny', 'mighty'];
const AVATAR_RE = /^(p:\d{1,2}|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/;
const AVATAR_MAX = 60000;
const CLIP_RE = /^data:audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|x-m4a|m4a)(;[a-z0-9=.,+-]+)*;base64,[A-Za-z0-9+/=]+$/i;
const CLIP_MAX = 82000;    // characters: about 4-5 seconds of compressed audio   // characters; a 112px JPEG photo is about 6-10k
const SETTING_LIMITS = { mafiaCount: [0, 6], nightSec: [20, 300], daySec: [30, 900], voteSec: [15, 300] };

const randomHex = (n) => crypto.randomBytes(n).toString('hex');
const hashPassword = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function safeEqualHex(a, b) {
  const A = Buffer.from(String(a), 'hex');
  const B = Buffer.from(String(b), 'hex');
  return A.length === B.length && A.length > 0 && crypto.timingSafeEqual(A, B);
}
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const pickRandom = (arr) => arr[crypto.randomInt(arr.length)];
const autoMafiaCount = (n) => Math.max(1, Math.round(n / 3.5));
const normName = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 16);

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

class Game {
  constructor(id, now = Date.now()) {
    this.id = id;
    this.createdAt = now;
    this.lastActivity = now;
    this.players = [];
    this.hostId = null;
    this.orderSeq = 0;
    this.msgSeq = 0;
    this.settings = { ...DEFAULT_SETTINGS };
    this.phase = 'lobby';            // lobby | night | day | vote | ended
    this.round = 0;
    this.phaseStartedAt = now;
    this.phaseEndsAt = null;
    this.night = null;               // { kills: {mafiaId: targetId}, save, check }
    this.votes = {};                 // voterId -> targetId | 'skip'
    this.ready = new Set();          // players ready to vote during day
    this.chat = { town: [], mafia: [], dead: [] };
    this.outbox = [];                // new chat messages waiting to be sent
    this.phaseChanged = false;
    this.winner = null;
    this.endedAt = null;
  }

  // ---------- helpers ----------
  get timed() { return this.phase === 'night' || this.phase === 'day' || this.phase === 'vote'; }
  player(id) { return this.players.find((p) => p.id === id) || null; }
  byName(name) {
    const n = normName(name).toLowerCase();
    return this.players.find((p) => p.name.toLowerCase() === n) || null;
  }
  byToken(token) { return this.players.find((p) => token && p.token === token) || null; }
  alive() { return this.players.filter((p) => p.alive); }
  isHost(p) { return !!p && p.id === this.hostId; }
  ordered() { return [...this.players].sort((a, b) => a.order - b.order); }
  /** Order players are shown in: join order in the lobby, a fresh random seating once a game starts. */
  shown() {
    if (this.phase === 'lobby') return this.ordered();
    return [...this.players].sort((a, b) => (a.seat ?? a.order) - (b.seat ?? b.order));
  }

  // ---------- players ----------
  addPlayer(name, password) {
    name = normName(name);
    if (!name) fail('Enter a name.');
    const pw = String(password || '');
    if (pw.length < 1 || pw.length > 40) fail('Enter a password (up to 40 characters).');
    if (this.byName(name)) fail('That name is already taken in this game.');
    if (this.phase !== 'lobby') fail('This game has already started. Only existing players can rejoin.');
    if (this.players.length >= MAX_PLAYERS) fail(`This game is full (${MAX_PLAYERS} players).`);
    const salt = randomHex(8);
    const p = {
      id: randomHex(6), name, salt, passHash: hashPassword(pw, salt), token: randomHex(24),
      order: ++this.orderSeq, connected: false, disconnectedAt: null,
      alive: true, role: null, lastSave: null, selfSaveUsed: false, checks: [],
      voiceOn: false, hasMic: false, voiceVer: 0, voiceKey: 'off', lastChatAt: 0, avatar: null, lastWords: null,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.sys(`${name} joined.`);
    return p;
  }

  /** Profile picture: a preset character ('p:3') or a small photo as a data: URL; null removes it. */
  setAvatar(p, value) {
    if (value === null || value === '') { p.avatar = null; return; }
    value = String(value);
    if (value.length > AVATAR_MAX || !AVATAR_RE.test(value)) fail('That picture can\'t be used. Try a smaller photo.');
    p.avatar = value;
  }
  /** Last words: a short recorded clip played to everyone when this player dies. */
  setLastWords(p, value) {
    if (value === null || value === '') { p.lastWords = null; return; }
    value = String(value);
    if (value.length > CLIP_MAX || !CLIP_RE.test(value)) fail('That recording can\'t be used. Keep it to about 4 seconds.');
    p.lastWords = value;
  }
  lastWordsMap() { return Object.fromEntries(this.players.filter((q) => q.lastWords).map((q) => [q.id, q.lastWords])); }
  avatars() { return Object.fromEntries(this.players.filter((q) => q.avatar).map((q) => [q.id, q.avatar])); }

  verify(p, password) { return safeEqualHex(hashPassword(String(password || ''), p.salt), p.passHash); }

  removePlayer(id, now, reason = 'left') {
    if (this.phase !== 'lobby') fail('Players can only be removed in the lobby.');
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return null;
    const [p] = this.players.splice(i, 1);
    this.sys(`${p.name} ${reason}.`);
    if (this.hostId === id) { this.hostId = null; this.ensureHost(now, p); }
    return p;
  }

  /**
   * Makes sure there is a usable host. The host passes to the next player in
   * join order when the host is gone, dead (during a game) or offline > 30 s.
   */
  ensureHost(now, previous = null) {
    const h = this.player(this.hostId);
    const offlineTooLong = h && !h.connected && now - (h.disconnectedAt || now) >= HOST_GRACE_MS;
    const hostOk = h && !offlineTooLong && (!this.timed || h.alive);
    if (hostOk) return false;
    if (!this.players.length) { this.hostId = null; return false; }

    const sorted = this.ordered();
    const ref = h || previous;
    let start = ref ? sorted.findIndex((q) => q.order > ref.order) : 0;
    if (start < 0) start = 0;
    const line = [...sorted.slice(start), ...sorted.slice(0, start)].filter((q) => q !== h);
    const next = line.find((q) => q.connected && (!this.timed || q.alive))
      || line.find((q) => q.connected)
      || (!h ? line[0] : null);
    if (!next) return false;           // nobody better available: keep current host
    this.hostId = next.id;
    this.sys(`👑 ${next.name} is now the host.`);
    return true;
  }

  // ---------- lobby ----------
  updateSettings(p, s = {}) {
    if (!this.isHost(p)) fail('Only the host can change settings.');
    // The theme is only looks, so the host may change it at any time.
    if (THEMES.includes(s.theme)) this.settings = { ...this.settings, theme: s.theme };
    const rest = Object.keys(s).filter((k) => k !== 'theme');
    if (!rest.length) return;
    if (this.phase !== 'lobby') fail('Settings are locked once the game starts.');
    const out = { ...this.settings };
    for (const k of Object.keys(SETTING_LIMITS)) {
      if (s[k] === undefined) continue;
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v)) continue;
      const [lo, hi] = SETTING_LIMITS[k];
      out[k] = Math.min(hi, Math.max(lo, v));
    }
    for (const k of ['doctor', 'detective']) if (s[k] !== undefined) out[k] = !!s[k];
    if (REVEALS.includes(s.reveal)) out.reveal = s.reveal;
    this.settings = out;
  }

  roleCounts(n = this.players.length) {
    const mafia = this.settings.mafiaCount || autoMafiaCount(n);
    const doctor = this.settings.doctor ? 1 : 0;
    const detective = this.settings.detective ? 1 : 0;
    return { mafia, doctor, detective, villager: n - mafia - doctor - detective };
  }

  start(p, now) {
    if (!this.isHost(p)) fail('Only the host can start the game.');
    if (this.phase !== 'lobby') fail('The game has already started.');
    const n = this.players.length;
    if (n < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players.`);
    const c = this.roleCounts(n);
    if (c.mafia >= n - c.mafia) fail('Too many Mafia for this many players. Lower the Mafia count.');
    if (c.villager < 0) fail('Not enough players for these roles.');
    // Layered deal, every step from the secure random generator:
    // shuffle the role cards several times, cut the deck at a random point,
    // seat the players in a random order, then deal one card per seat.
    // Each deal is independent: no memory of earlier games, so anyone,
    // including last game's Mafia, can be Mafia again.
    const deck = [
      ...Array(c.mafia).fill(ROLE.MAFIA),
      ...Array(c.doctor).fill(ROLE.DOCTOR),
      ...Array(c.detective).fill(ROLE.DETECTIVE),
      ...Array(c.villager).fill(ROLE.VILLAGER),
    ];
    const passes = 3 + crypto.randomInt(5);
    for (let i = 0; i < passes; i++) shuffle(deck);
    const cut = crypto.randomInt(deck.length);
    const dealt = [...deck.slice(cut), ...deck.slice(0, cut)];
    shuffle([...this.players]).forEach((q, i) => Object.assign(q, {
      role: dealt[i], alive: true, lastSave: null, selfSaveUsed: false, checks: [],
    }));
    // A separate random seating for how everyone sees the player list this game.
    shuffle([...this.players]).forEach((q, i) => { q.seat = i; });
    this.round = 0;
    this.winner = null;
    this.endedAt = null;
    this.chat.mafia = [];
    this.chat.dead = [];
    this.sys(`🎭 The game begins: ${describeCounts(c)}. ${{ none: 'Roles stay secret, even after death.', team: 'When someone dies, everyone learns if they were Mafia or Town.', role: 'When someone dies, their role is revealed.' }[this.settings.reveal || 'none']}`);
    this.setPhase('night', now);
  }

  // ---------- phases ----------
  setPhase(phase, now) {
    this.phase = phase;
    this.phaseStartedAt = now;
    this.phaseChanged = true;
    this.ready = new Set();
    const s = this.settings;
    if (phase === 'night') {
      this.round++;
      this.night = { kills: {}, save: null, check: null };
      this.phaseEndsAt = now + s.nightSec * 1000;
      this.sys(`🌙 Night ${this.round}. The town sleeps…`);
      this.push('mafia', { type: 'sys', text: `🔪 Night ${this.round}: the Mafia channel is open. Pick your target.` });
    } else if (phase === 'day') {
      this.phaseEndsAt = now + s.daySec * 1000;
      this.sys(`💬 Day ${this.round}. Discuss: who is lying?`);
    } else if (phase === 'vote') {
      this.votes = {};
      this.phaseEndsAt = now + s.voteSec * 1000;
      this.sys('🗳️ Voting is open. Vote for a player or skip.');
    } else {
      this.phaseEndsAt = null;
    }
  }

  shorten(until) { if (this.phaseEndsAt && this.phaseEndsAt > until) this.phaseEndsAt = until; }

  /** Called every second by the server. Returns true if anything changed. */
  tick(now) {
    if (this.timed && this.phaseEndsAt && now >= this.phaseEndsAt) { this.advance(now); return true; }
    return false;
  }

  advance(now) {
    if (this.phase === 'night') this.resolveNight(now);
    else if (this.phase === 'day') this.setPhase('vote', now);
    else if (this.phase === 'vote') this.resolveVote(now);
  }

  // ---------- night ----------
  nightAction(p, kind, targetId, now) {
    if (this.phase !== 'night') fail('That can only be done at night.');
    if (!p.alive) fail('You are out of the game.');
    const t = this.player(targetId);
    if (!t || !t.alive) fail('Pick a living player.');
    const n = this.night;
    if (kind === 'kill') {
      if (p.role !== ROLE.MAFIA) fail('Only the Mafia can do that.');
      if (t.role === ROLE.MAFIA) fail("You can't target a fellow Mafia member.");
      n.kills[p.id] = t.id;
    } else if (kind === 'save') {
      if (p.role !== ROLE.DOCTOR) fail('Only the Doctor can do that.');
      if (t.id === p.lastSave) fail("You can't protect the same person two nights in a row.");
      if (t.id === p.id && p.selfSaveUsed) fail('You have already protected yourself once.');
      n.save = t.id;
    } else if (kind === 'check') {
      if (p.role !== ROLE.DETECTIVE) fail('Only the Detective can do that.');
      if (n.check) fail('You have already investigated someone tonight.');
      if (t.id === p.id) fail("You can't investigate yourself.");
      n.check = t.id;
      p.checks.push({ round: this.round, targetId: t.id, name: t.name, mafia: t.role === ROLE.MAFIA });
    } else fail('Unknown action.');
    this.maybeEndNightEarly(now);
  }

  maybeEndNightEarly(now) {
    const alive = this.alive();
    const mafia = alive.filter((q) => q.role === ROLE.MAFIA);
    const picks = mafia.map((m) => this.night.kills[m.id]);
    if (picks.some((t) => !t) || new Set(picks).size !== 1) return;   // all Mafia must agree
    if (alive.some((q) => q.role === ROLE.DOCTOR) && !this.night.save) return;
    if (alive.some((q) => q.role === ROLE.DETECTIVE) && !this.night.check) return;
    this.shorten(Math.max(this.phaseStartedAt + NIGHT_MIN_MS, now + 3000));
  }

  resolveNight(now) {
    const n = this.night || { kills: {}, save: null };
    const tally = {};
    for (const m of this.alive().filter((q) => q.role === ROLE.MAFIA)) {
      const t = this.player(n.kills[m.id]);
      if (t && t.alive && t.role !== ROLE.MAFIA) tally[t.id] = (tally[t.id] || 0) + 1;
    }
    let victim = null;
    const ids = Object.keys(tally);
    if (ids.length) {
      const max = Math.max(...Object.values(tally));
      victim = this.player(pickRandom(ids.filter((id) => tally[id] === max)));  // ties: random
    }
    const doc = this.alive().find((q) => q.role === ROLE.DOCTOR);
    if (doc) {
      doc.lastSave = n.save || null;
      if (n.save === doc.id) doc.selfSaveUsed = true;
    }
    if (victim && victim.id !== n.save) {
      victim.alive = false;
      this.sys(`☀️ Morning. ${victim.name} was killed during the night.`);
      this.revealDeath(victim);
    } else {
      this.sys('☀️ Morning. Nobody died last night.');
    }
    this.night = null;
    if (!this.checkWin(now)) this.setPhase('day', now);
  }

  // ---------- day & vote ----------
  toggleReady(p, now) {
    if (this.phase !== 'day') fail('You can only do that during the day.');
    if (!p.alive) fail('You are out of the game.');
    if (this.ready.has(p.id)) this.ready.delete(p.id); else this.ready.add(p.id);
    if (this.ready.size > this.alive().length / 2) {
      this.sys('⏩ Most players are ready. Voting begins.');
      this.setPhase('vote', now);
    }
  }

  castVote(p, targetId, now) {
    if (this.phase !== 'vote') fail('Voting is not open.');
    if (!p.alive) fail('You are out of the game.');
    if (targetId !== 'skip') {
      const t = this.player(targetId);
      if (!t || !t.alive) fail('Pick a living player.');
      if (t.id === p.id) fail("You can't vote for yourself.");
    }
    this.votes[p.id] = targetId;
    if (this.alive().every((q) => this.votes[q.id])) this.shorten(now + 3000);
  }

  resolveVote(now) {
    const tally = {};
    let skip = 0;
    for (const v of this.alive()) {
      const t = this.votes[v.id];
      if (t === 'skip') skip++;
      else if (t && this.player(t)?.alive) tally[t] = (tally[t] || 0) + 1;
    }
    const entries = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    const summary = [
      ...entries.map(([id, c]) => `${this.player(id).name} ${c}`),
      ...(skip ? [`Skip ${skip}`] : []),
    ].join(', ') || 'no votes';
    let out = null;
    if (entries.length && entries[0][1] > skip && (entries.length === 1 || entries[0][1] > entries[1][1])) {
      out = this.player(entries[0][0]);
    }
    if (out) {
      out.alive = false;
      this.sys(`⚖️ Votes: ${summary}. The town voted out ${out.name}.`);
      this.revealDeath(out);
    } else {
      this.sys(`⚖️ Votes: ${summary}. No one was voted out.`);
    }
    this.votes = {};
    if (!this.checkWin(now)) this.setPhase('night', now);
  }

  checkWin(now) {
    const alive = this.alive();
    const m = alive.filter((q) => q.role === ROLE.MAFIA).length;
    const t = alive.length - m;
    if (m === 0) return this.end('town', now);
    if (m >= t) return this.end('mafia', now);
    return false;
  }

  end(winner, now) {
    this.winner = winner;
    this.phase = 'ended';
    this.phaseChanged = true;
    this.phaseEndsAt = null;
    this.endedAt = now;
    this.night = null;
    this.sys(winner === 'town'
      ? '🏆 The Town wins! Every Mafia member has been eliminated.'
      : '🩸 The Mafia wins! They now control the town.');
    this.sys(`Roles: ${this.rolesList()}`);
    return true;
  }

  /** After a death, a separate message telling everyone what the dead player was (per the reveal setting). */
  revealDeath(q) {
    const mode = this.settings.reveal || 'none';
    if (mode === 'none') return;
    if (mode === 'role') this.sys(`${q.role === ROLE.MAFIA ? '🔪' : '🪦'} ${q.name} was ${q.role === ROLE.MAFIA ? 'Mafia' : `the ${ROLE_LABEL[q.role]}`}.`);
    else this.sys(q.role === ROLE.MAFIA ? `🔪 ${q.name} was Mafia!` : `🏘️ ${q.name} was Town (not Mafia).`);
  }

  rolesList() { return this.shown().map((q) => `${q.name}: ${ROLE_LABEL[q.role] || '?'}`).join(' · '); }

  // ---------- host ----------
  hostAction(p, action, now) {
    if (!this.isHost(p)) fail('Only the host can do that.');
    if (action === 'skip') {
      if (this.phase !== 'day') fail('You can only skip to voting during the day.');
      this.sys('⏩ The host moved to voting.');
      this.setPhase('vote', now);
    } else if (action === 'extend') {
      if (!this.timed) fail('There is no timer running.');
      this.phaseEndsAt += 30 * 1000;
      this.sys('⏱️ The host added 30 seconds.');
    } else if (action === 'abort') {
      if (!this.timed) fail('No game is running.');
      this.sys(`🛑 The host ended the game. Roles: ${this.rolesList()}`);
      this.toLobby('Back to the lobby.');
    } else if (action === 'again') {
      if (this.phase !== 'ended') fail('The game has not ended yet.');
      this.toLobby('🔁 New game! Back to the lobby.');
    } else fail('Unknown action.');
  }

  toLobby(msg) {
    for (const q of this.players) Object.assign(q, { role: null, alive: true, lastSave: null, selfSaveUsed: false, checks: [] });
    Object.assign(this, { phase: 'lobby', round: 0, phaseEndsAt: null, night: null, votes: {}, winner: null, endedAt: null, phaseChanged: true });
    this.ready = new Set();
    this.chat.mafia = [];
    this.chat.dead = [];
    this.sys(msg);
  }

  // ---------- chat ----------
  canRead(p, ch) {
    if (ch === 'town') return true;
    if (ch === 'mafia') return p.role === ROLE.MAFIA || this.phase === 'ended';
    if (ch === 'dead') return (!p.alive && this.timed) || this.phase === 'ended';
    return false;
  }

  canWrite(p, ch) {
    if (ch === 'town') {
      if (this.phase === 'lobby' || this.phase === 'ended') return true;
      return (this.phase === 'day' || this.phase === 'vote') && p.alive;
    }
    if (ch === 'mafia') return p.role === ROLE.MAFIA && p.alive && this.phase === 'night';
    if (ch === 'dead') return !p.alive && this.timed;
    return false;
  }

  say(p, ch, text, now) {
    text = String(text || '').trim().slice(0, 300);
    if (!text) return;
    if (!this.canWrite(p, ch)) fail("You can't write in that channel right now.");
    if (now - p.lastChatAt < 400) fail('Slow down a little.');
    p.lastChatAt = now;
    this.push(ch, { type: 'msg', from: p.id, name: p.name, text });
  }

  push(ch, m) {
    const msg = { id: ++this.msgSeq, ch, t: Date.now(), ...m };
    const arr = this.chat[ch];
    arr.push(msg);
    if (arr.length > CHAT_KEEP) arr.shift();
    this.outbox.push(msg);
  }

  sys(text) { this.push('town', { type: 'sys', text }); }

  chatFor(p) {
    const out = {};
    for (const ch of Object.keys(this.chat)) out[ch] = this.canRead(p, ch) ? this.chat[ch] : [];
    return out;
  }

  // ---------- voice ----------
  /** Which voice room a player belongs in right now, and whether they may talk. */
  voiceRoom(p) {
    if (!p.connected) return null;
    if (this.phase === 'lobby' || this.phase === 'ended') return { room: 'town', speak: true };
    if (this.phase === 'day' || this.phase === 'vote') return { room: 'town', speak: p.alive };
    if (this.phase === 'night' && p.role === ROLE.MAFIA && p.alive) return { room: 'mafia', speak: true };
    return null;   // night for everyone else: silence
  }

  /** Bumps a player's voice version whenever their room or speaking right changes. */
  refreshVoice() {
    for (const p of this.players) {
      const r = p.voiceOn ? this.voiceRoom(p) : null;
      const key = p.voiceOn ? (r ? `${r.room}|${r.speak && p.hasMic}` : 'none') : 'off';
      if (key !== p.voiceKey) { p.voiceKey = key; p.voiceVer++; }
    }
  }

  voiceFor(p) {
    if (!p.voiceOn) return null;
    const r = this.voiceRoom(p);
    const me = { room: r ? r.room : null, canSpeak: !!(r && r.speak && p.hasMic), ver: p.voiceVer, peers: [] };
    if (!r) return me;
    for (const q of this.players) {
      if (q === p || !q.voiceOn) continue;
      const rq = this.voiceRoom(q);
      if (!rq || rq.room !== r.room) continue;
      const qSpeaks = rq.speak && q.hasMic;
      if (!me.canSpeak && !qSpeaks) continue;   // two listeners need no connection
      me.peers.push({ id: q.id, name: q.name, ver: q.voiceVer, canSpeak: qSpeaks });
    }
    return me;
  }

  canSignal(a, b) {
    const v = this.voiceFor(a);
    return !!v && v.peers.some((x) => x.id === b.id);
  }

  // ---------- per-player view ----------
  stateFor(p, now) {
    const ended = this.phase === 'ended';
    const mode = this.settings.reveal || 'none';
    const seesRole = (q) => ended || q.id === p.id || (p.role === ROLE.MAFIA && q.role === ROLE.MAFIA) || (!q.alive && mode === 'role');
    const teamOf = (q) => (ended || (!q.alive && mode !== 'none') ? (q.role === ROLE.MAFIA ? 'mafia' : 'town') : null);
    const deadShown = this.players.filter((q) => !q.alive && mode !== 'none' && q.role);
    let night = null;
    if (this.phase === 'night' && this.night) {
      if (p.role === ROLE.MAFIA) night = { kills: { ...this.night.kills } };
      else if (p.role === ROLE.DOCTOR) night = { save: this.night.save };
      else if (p.role === ROLE.DETECTIVE) night = { check: this.night.check };
      else night = {};
    }
    const chans = ['town', 'mafia', 'dead'];
    return {
      serverNow: now,
      game: {
        id: this.id, phase: this.phase, round: this.round, phaseEndsAt: this.phaseEndsAt,
        settings: this.settings, hostId: this.hostId, winner: this.winner,
        counts: this.roleCounts(), minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS,
        aliveCount: this.alive().length, readyCount: this.ready.size,
        deadMafia: deadShown.filter((q) => q.role === ROLE.MAFIA).length, deadTown: deadShown.filter((q) => q.role !== ROLE.MAFIA).length,
      },
      me: { id: p.id, name: p.name, role: p.role, alive: p.alive, isHost: this.isHost(p) },
      players: this.shown().map((q) => ({
        id: q.id, name: q.name, alive: q.alive, connected: q.connected, voice: q.voiceOn,
        isHost: q.id === this.hostId, ready: this.phase === 'day' && this.ready.has(q.id),
        role: seesRole(q) ? q.role : null,
        team: teamOf(q),
      })),
      votes: this.phase === 'vote' ? { ...this.votes } : null,
      night,
      checks: p.role === ROLE.DETECTIVE ? p.checks : null,
      doctor: p.role === ROLE.DOCTOR ? { lastSave: p.lastSave, selfSaveUsed: p.selfSaveUsed } : null,
      chat: {
        read: Object.fromEntries(chans.map((c) => [c, this.canRead(p, c)])),
        write: Object.fromEntries(chans.map((c) => [c, this.canWrite(p, c)])),
      },
      voice: this.voiceFor(p),
    };
  }
}

function describeCounts(c) {
  const parts = [`${c.mafia} Mafia`];
  if (c.doctor) parts.push('1 Doctor');
  if (c.detective) parts.push('1 Detective');
  parts.push(`${c.villager} Villager${c.villager === 1 ? '' : 's'}`);
  return parts.join(', ');
}

module.exports = { Game, GameError, ROLE, ROLE_LABEL, MIN_PLAYERS, MAX_PLAYERS, HOST_GRACE_MS, DEFAULT_SETTINGS, autoMafiaCount };
