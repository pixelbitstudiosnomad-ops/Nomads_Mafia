'use strict';
/**
 * Mafia web game server: Express (static files) + Socket.IO (real-time game,
 * chat and voice signaling). All game data lives in memory only and is deleted
 * when a game ends or after 1 hour without activity.
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Game, GameError } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const INACTIVE_MS = 60 * 60 * 1000;          // 1 hour without any player action -> delete game
const ENDED_KEEP_MS = 15 * 60 * 1000;        // results stay visible 15 min after a game ends
const MAX_GAMES = 500;
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

const games = new Map();      // gameId -> Game
const seats = new Map();      // `${gameId}:${playerId}` -> socket.id (one live connection per player)
const seatKey = (g, p) => `${g}:${p}`;

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/healthz', (req, res) => res.type('text').send('ok'));
app.get('/api/ice', async (req, res) => res.json(await getIceServers()));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 20000, pingTimeout: 25000, maxHttpBufferSize: 128 * 1024 });

// ---------- ICE (STUN/TURN) servers for voice ----------
let turnCache = { at: 0, list: [] };
async function getIceServers() {
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URLS) {
    list.push({
      urls: process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  // e.g. Metered / Open Relay: https://<yourapp>.metered.live/api/v1/turn/credentials?apiKey=...
  const url = process.env.TURN_CREDENTIALS_URL;
  if (url) {
    if (Date.now() - turnCache.at > 60 * 60 * 1000) {
      try {
        const r = await fetch(url);
        const data = await r.json();
        if (Array.isArray(data)) turnCache = { at: Date.now(), list: data };
      } catch (e) {
        console.warn('TURN credentials fetch failed:', e.message);
      }
    }
    list.push(...turnCache.list);
  }
  return list;
}

// ---------- helpers ----------
function newGameId() {
  for (;;) {
    let id = '';
    for (let i = 0; i < 6; i++) id += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
    if (!games.has(id)) return id;
  }
}

function socketOf(game, p) {
  const sid = seats.get(seatKey(game.id, p.id));
  return sid ? io.sockets.sockets.get(sid) : null;
}

/** Push everything that changed to every connected player, each filtered to what they may see. */
function sync(game) {
  if (!games.has(game.id)) return;
  const now = Date.now();
  game.ensureHost(now);
  const msgs = game.outbox.splice(0);
  const fullChat = game.phaseChanged;
  game.phaseChanged = false;
  game.refreshVoice();
  for (const p of game.players) {
    const s = socketOf(game, p);
    if (!s) continue;
    if (fullChat) s.emit('chat:sync', game.chatFor(p));
    else for (const m of msgs) if (game.canRead(p, m.ch)) s.emit('chat:new', m);
    s.emit('state', game.stateFor(p, now));
  }
}

function destroy(game, reason) {
  for (const p of game.players) {
    const s = socketOf(game, p);
    if (s) { s.emit('ended', { reason }); s.data = {}; }
    seats.delete(seatKey(game.id, p.id));
  }
  games.delete(game.id);
}

function detach(socket) {
  const { gameId, playerId } = socket.data || {};
  socket.data = {};
  const game = games.get(gameId);
  if (!game) return;
  const k = seatKey(gameId, playerId);
  if (seats.get(k) !== socket.id) return;
  seats.delete(k);
  const p = game.player(playerId);
  if (p) {
    p.connected = false;
    p.disconnectedAt = Date.now();
    p.voiceOn = false;
  }
  sync(game);
}

function attach(socket, game, p) {
  detach(socket);   // a socket belongs to at most one player
  const k = seatKey(game.id, p.id);
  const oldId = seats.get(k);
  if (oldId && oldId !== socket.id) {
    const old = io.sockets.sockets.get(oldId);
    if (old) {
      old.data = {};
      old.emit('kicked', { reason: 'You signed in from another tab or device.' });
      old.disconnect(true);
    }
  }
  seats.set(k, socket.id);
  socket.data = { gameId: game.id, playerId: p.id };
  p.connected = true;
  p.disconnectedAt = null;
  p.voiceOn = false;
  game.lastActivity = Date.now();
  socket.emit('chat:sync', game.chatFor(p));
  socket.emit('avatars', game.avatars());
  socket.emit('lastwords', game.lastWordsMap());
  sync(game);
  return { ok: true, gameId: game.id, token: p.token, playerId: p.id, name: p.name };
}

const replyFn = (ack) => (typeof ack === 'function' ? ack : () => {});
function errorReply(reply, e) {
  if (e instanceof GameError) return reply({ ok: false, error: e.message });
  console.error(e);
  return reply({ ok: false, error: 'Something went wrong on the server.' });
}

// ---------- socket handlers ----------
io.on('connection', (socket) => {
  socket.data = {};

  // Create a new game: the creator becomes host.
  socket.on('create', (d = {}, ack) => {
    const reply = replyFn(ack);
    try {
      if (games.size >= MAX_GAMES) throw new GameError('The server is busy. Try again later.');
      const game = new Game(newGameId(), Date.now());
      const p = game.addPlayer(d.name, d.password);
      games.set(game.id, game);
      reply(attach(socket, game, p));
    } catch (e) { errorReply(reply, e); }
  });

  // Join a game, or rejoin it with the same name + password.
  socket.on('join', (d = {}, ack) => {
    const reply = replyFn(ack);
    try {
      const game = games.get(String(d.gameId || '').trim().toUpperCase());
      if (!game) throw new GameError('Game not found. Check the Game ID (it may have ended or expired).');
      const existing = game.byName(d.name);
      if (existing) {
        if (!game.verify(existing, d.password)) throw new GameError('That name is taken in this game, or the password is wrong.');
        return reply({ ...attach(socket, game, existing), rejoined: true });
      }
      const p = game.addPlayer(d.name, d.password);
      game.lastActivity = Date.now();
      reply(attach(socket, game, p));
    } catch (e) { errorReply(reply, e); }
  });

  // Silent reconnect with the token saved on the device (refresh, back button, network drop).
  socket.on('resume', (d = {}, ack) => {
    const reply = replyFn(ack);
    const game = games.get(String(d.gameId || '').toUpperCase());
    const p = game && game.byToken(String(d.token || ''));
    if (!p) return reply({ ok: false, error: 'That game has ended or expired.' });
    reply(attach(socket, game, p));
  });

  // Every in-game action goes through here.
  const on = (event, fn, { activity = true } = {}) => {
    socket.on(event, (payload, ack) => {
      const reply = replyFn(ack);
      const { gameId, playerId } = socket.data || {};
      const game = games.get(gameId);
      const player = game && game.player(playerId);
      if (!player || seats.get(seatKey(gameId, playerId)) !== socket.id) return reply({ ok: false, error: 'You are not in a game.' });
      const now = Date.now();
      if (activity) game.lastActivity = now;
      try {
        reply({ ok: true, ...(fn(game, player, payload || {}, now) || {}) });
      } catch (e) { errorReply(reply, e); }
      if (games.has(game.id)) sync(game);
    });
  };

  on('leave', (game, p, d, now) => {
    seats.delete(seatKey(game.id, p.id));
    socket.data = {};
    p.connected = false;
    p.disconnectedAt = now;
    p.voiceOn = false;
    if (game.phase === 'lobby') {
      game.removePlayer(p.id, now, 'left');
      if (!game.players.length) games.delete(game.id);
    }
  });

  on('kick', (game, p, d, now) => {
    if (!game.isHost(p)) throw new GameError('Only the host can remove players.');
    const t = game.player(d.playerId);
    if (!t || t === p) throw new GameError('Pick another player.');
    const s = socketOf(game, t);
    game.removePlayer(t.id, now, 'was removed by the host');
    seats.delete(seatKey(game.id, t.id));
    if (s) { s.data = {}; s.emit('kicked', { reason: 'The host removed you from the game.' }); }
  });

  // Host closes the game for everyone after it ends: all game data is deleted at once.
  on('close', (game, p) => {
    if (!game.isHost(p)) throw new GameError('Only the host can close the game.');
    if (game.phase !== 'ended') throw new GameError('You can close the game once it has ended.');
    destroy(game, `${p.name} (host) closed the game. All game data has been deleted.`);
  });

  // Profile picture: sent once to everyone in the game (not inside every state update).
  on('avatar', (game, p, d) => {
    game.setAvatar(p, d.avatar);
    for (const q of game.players) { const s = socketOf(game, q); if (s) s.emit('avatar', { id: p.id, avatar: p.avatar }); }
  });

  on('lastwords', (game, p, d) => {
    game.setLastWords(p, d.clip);
    for (const q of game.players) { const s = socketOf(game, q); if (s) s.emit('lastword', { id: p.id, clip: p.lastWords }); }
  });

  on('settings', (game, p, d) => game.updateSettings(p, d));
  on('start', (game, p, d, now) => game.start(p, now));
  on('night', (game, p, d, now) => game.nightAction(p, d.kind, d.targetId, now));
  on('ready', (game, p, d, now) => game.toggleReady(p, now));
  on('vote', (game, p, d, now) => game.castVote(p, d.targetId, now));
  on('host', (game, p, d, now) => game.hostAction(p, d.action, now));
  on('chat', (game, p, d, now) => game.say(p, d.channel, d.text, now));

  on('voice:on', (game, p, d) => { p.voiceOn = true; p.hasMic = !!d.mic; p.voiceKey = 'reset'; }, { activity: false });
  on('voice:off', (game, p) => { p.voiceOn = false; }, { activity: false });

  // WebRTC signaling relay: only between players who share a voice room right now.
  socket.on('voice:signal', (d = {}) => {
    const { gameId, playerId } = socket.data || {};
    const game = games.get(gameId);
    const from = game && game.player(playerId);
    const to = game && game.player(d.to);
    if (!from || !to || seats.get(seatKey(gameId, playerId)) !== socket.id) return;
    if (!game.canSignal(from, to)) return;
    const s = socketOf(game, to);
    if (s) s.emit('voice:signal', { from: from.id, fromVer: d.fromVer, toVer: d.toVer, data: d.data });
  });

  socket.on('disconnect', () => detach(socket));
});

// ---------- timers: phases, host hand-over, cleanup ----------
setInterval(() => {
  const now = Date.now();
  for (const game of [...games.values()]) {
    if (now - game.lastActivity > INACTIVE_MS) { destroy(game, 'This game was closed after 1 hour of inactivity.'); continue; }
    if (game.phase === 'ended' && now - game.endedAt > ENDED_KEEP_MS) { destroy(game, 'This game has ended and its data was deleted.'); continue; }
    const changed = game.tick(now);
    const hostChanged = game.ensureHost(now);
    if (changed || hostChanged) sync(game);
  }
}, 1000).unref();

if (require.main === module) {
  server.listen(PORT, () => console.log(`Mafia server running on http://localhost:${PORT}`));
}

module.exports = { server, io, games, sync };
