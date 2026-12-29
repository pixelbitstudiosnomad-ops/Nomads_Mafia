'use strict';
/* Run with: npm test   (engine rules + a real server with simulated players) */
const assert = require('assert/strict');
const { Game, GameError } = require('../game');

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n', e); process.exitCode = 1; }
};

function setup(n, settings = {}) {
  const g = new Game('TEST01', 0);
  const ps = [];
  for (let i = 0; i < n; i++) { const p = g.addPlayer(`P${i}`, 'pw'); p.connected = true; ps.push(p); }
  g.updateSettings(ps[0], settings);
  g.start(ps[0], 1000);
  const by = (role) => g.players.filter((p) => p.role === role);
  return { g, ps, by };
}

(async () => {
  console.log('Engine');

  await test('roles are dealt with the right counts', () => {
    const { g, by } = setup(7);
    assert.equal(by('mafia').length, 2);
    assert.equal(by('doctor').length, 1);
    assert.equal(by('detective').length, 1);
    assert.equal(by('villager').length, 3);
    assert.equal(g.phase, 'night');
  });

  await test('deal is fair and independent: anyone can repeat as Mafia; list order is shuffled', () => {
    const g = new Game('FAIR', 0);
    const ps = ['A', 'B', 'C', 'D', 'E'].map((n) => { const p = g.addPlayer(n, 'x'); p.connected = true; return p; });
    const N = 6000; const mafia = Array(5).fill(0); let repeats = 0; let prev = null; const firstShown = new Set();
    for (let r = 0; r < N; r++) {
      g.start(ps[0], r);
      const m = ps.findIndex((p) => p.role === 'mafia');
      mafia[m]++; if (m === prev) repeats++; prev = m;
      firstShown.add(g.stateFor(ps[0], r).players[0].name);
      g.end('town', r); g.hostAction(ps[0], 'again', r);
    }
    for (const c of mafia) assert.ok(Math.abs(c / N - 0.2) < 0.03, `share ${c / N}`);
    assert.ok(Math.abs(repeats / N - 0.2) < 0.03, `repeat rate ${repeats / N}`);   // 1 in 5 by pure chance
    assert.equal(firstShown.size, 5);   // every player has been shown first
    assert.deepEqual(g.stateFor(ps[0], 0).players.map((p) => p.name), ['A', 'B', 'C', 'D', 'E']);   // lobby keeps join order
  });

  await test('cannot start with fewer than 4 players', () => {
    const g = new Game('X', 0);
    const a = g.addPlayer('a', 'p'); g.addPlayer('b', 'p'); g.addPlayer('c', 'p');
    assert.throws(() => g.start(a, 0), GameError);
  });

  await test('town players never see other roles; mafia see each other', () => {
    const { g, by } = setup(8);
    const vill = by('villager')[0];
    const s = g.stateFor(vill, 0);
    for (const p of s.players) if (p.id !== vill.id) assert.equal(p.role, null);
    const m = by('mafia')[0];
    const ms = g.stateFor(m, 0);
    assert.equal(ms.players.filter((p) => p.role === 'mafia').length, by('mafia').length);
    assert.equal(ms.players.filter((p) => p.role && p.role !== 'mafia').length, 0);
  });

  await test('night kill works, doctor save blocks it, roles not revealed on death (reveal: nothing)', () => {
    const { g, by } = setup(6, { reveal: 'none' });
    const [m1, m2] = by('mafia');
    const vic = by('villager')[0];
    g.nightAction(m1, 'kill', vic.id, 2000);
    g.nightAction(m2, 'kill', vic.id, 2000);
    g.resolveNight(5000);
    assert.equal(vic.alive, false);
    assert.equal(g.phase, 'day');
    const last = g.chat.town.at(-2).text;
    assert.match(last, /was killed/);
    assert.doesNotMatch(last, /villager|mafia|doctor|detective/i);
    const other = by('detective')[0];
    assert.equal(g.stateFor(other, 0).players.find((p) => p.id === vic.id).role, null);

    // next night: doctor saves the target
    g.setPhase('night', 6000);
    const doc = by('doctor')[0];
    const det = by('detective')[0];
    g.nightAction(m1, 'kill', det.id, 6000);
    g.nightAction(doc, 'save', det.id, 6000);
    g.resolveNight(7000);
    assert.equal(det.alive, true);
    assert.match(g.chat.town.at(-2).text, /Nobody died/);
  });

  await test('reveal on death: Mafia or Town (default), exact role, or nothing', () => {
    const { g, by } = setup(7);
    assert.equal(g.settings.reveal, 'team');
    const [m1, m2] = by('mafia');
    const v = by('villager')[0];
    const doc = by('doctor')[0];
    g.nightAction(m1, 'kill', v.id, 2000); g.nightAction(m2, 'kill', v.id, 2000);
    g.resolveNight(5000);
    assert.ok(g.chat.town.some((x) => x.text === `🏘️ ${v.name} was Town (not Mafia).`));
    const st = g.stateFor(doc, 0);
    const dead = st.players.find((q) => q.id === v.id);
    assert.equal(dead.team, 'town');
    assert.equal(dead.role, null);                       // team only, not the exact role
    assert.equal(st.players.find((q) => q.id === m1.id).team, null);   // living players stay hidden
    assert.equal(st.game.deadTown, 1); assert.equal(st.game.deadMafia, 0);
    // vote out a Mafia member
    g.setPhase('vote', 6000);
    for (const q of g.alive()) if (q !== m1) g.castVote(q, m1.id, 6000);
    g.castVote(m1, doc.id, 6000);
    g.resolveVote(7000);
    assert.ok(g.chat.town.some((x) => x.text === `🔪 ${m1.name} was Mafia!`));
    assert.equal(g.stateFor(doc, 0).game.deadMafia, 1);
    // exact role mode
    const r = setup(6, { reveal: 'role' });
    const d2 = r.by('doctor')[0];
    r.by('mafia').forEach((m) => r.g.nightAction(m, 'kill', d2.id, 2000));
    r.g.resolveNight(5000);
    assert.ok(r.g.chat.town.some((x) => x.text === `🪦 ${d2.name} was the Doctor.`));
    assert.equal(r.g.stateFor(r.by('villager')[0], 0).players.find((q) => q.id === d2.id).role, 'doctor');
  });

  await test('doctor cannot save the same player twice in a row, self only once', () => {
    const { g, by } = setup(6);
    const doc = by('doctor')[0];
    g.nightAction(doc, 'save', doc.id, 2000);
    g.resolveNight(3000);
    g.setPhase('night', 4000);
    assert.throws(() => g.nightAction(doc, 'save', doc.id, 4000), /two nights/);
    g.nightAction(doc, 'save', by('villager')[0].id, 4000);
    g.resolveNight(5000);
    g.setPhase('night', 6000);
    assert.throws(() => g.nightAction(doc, 'save', doc.id, 6000), /already protected yourself/);
  });

  await test('detective learns the truth, only once per night, only privately', () => {
    const { g, by } = setup(6);
    const det = by('detective')[0];
    const m = by('mafia')[0];
    g.nightAction(det, 'check', m.id, 2000);
    assert.equal(det.checks[0].mafia, true);
    assert.throws(() => g.nightAction(det, 'check', by('villager')[0].id, 2000), /already/);
    assert.equal(g.stateFor(by('villager')[0], 0).checks, null);
  });

  await test('mafia cannot target mafia; villagers cannot act at night', () => {
    const { g, by } = setup(8);
    const [m1, m2] = by('mafia');
    assert.throws(() => g.nightAction(m1, 'kill', m2.id, 2000), GameError);
    assert.throws(() => g.nightAction(by('villager')[0], 'kill', m1.id, 2000), GameError);
  });

  await test('night ends early only when everyone has acted and mafia agree (min 15s)', () => {
    const { g, by } = setup(6);
    const [m1, m2] = by('mafia');
    const vs = by('villager');
    const end0 = g.phaseEndsAt;
    g.nightAction(m1, 'kill', vs[0].id, 2000);
    g.nightAction(m2, 'kill', vs[1].id, 2000);   // disagree
    g.nightAction(by('doctor')[0], 'save', vs[0].id, 2000);
    g.nightAction(by('detective')[0], 'check', vs[0].id, 2000);
    assert.equal(g.phaseEndsAt, end0);
    g.nightAction(m2, 'kill', vs[0].id, 3000);    // now agree
    assert.equal(g.phaseEndsAt, 1000 + 15000);
  });

  await test('voting: plurality eliminates, tie or skip-majority eliminates nobody', () => {
    const { g, by, ps } = setup(6);
    g.resolveNight(2000);                 // no kill
    g.setPhase('vote', 3000);
    const alive = g.alive();
    const target = by('mafia')[0];
    alive.forEach((p, i) => { if (p !== target) g.castVote(p, i < 3 ? target.id : 'skip', 3000); });
    g.castVote(target, alive.find((p) => p !== target).id, 3000);
    const before = target.alive;
    g.resolveVote(4000);
    assert.equal(before, true);
    // count: votes for target = alive non-target with index < 3
    const forTarget = alive.filter((p, i) => p !== target && i < 3).length;
    const skips = alive.filter((p, i) => p !== target && i >= 3).length;
    assert.equal(target.alive, !(forTarget > skips && forTarget > 1));

    const g2 = setup(6);
    g2.g.setPhase('vote', 0);
    const a = g2.g.alive();
    g2.g.castVote(a[0], a[1].id, 0); g2.g.castVote(a[1], a[0].id, 0);   // 1-1 tie
    g2.g.resolveVote(1);
    assert.equal(g2.g.alive().length, 6);
    assert.ok(ps);
  });

  await test('cannot vote for yourself; dead cannot vote or chat in town', () => {
    const { g, by } = setup(6);
    const v = by('villager')[0];
    v.alive = false;
    g.setPhase('vote', 0);
    const a = g.alive()[0];
    assert.throws(() => g.castVote(a, a.id, 0), /yourself/);
    assert.throws(() => g.castVote(v, a.id, 0), /out of the game/);
    assert.throws(() => g.say(v, 'town', 'boo', 5000), GameError);
    g.say(v, 'dead', 'hello ghosts', 5000);
  });

  await test('town chat closed at night; mafia channel only for mafia at night', () => {
    const { g, by } = setup(6);
    const m = by('mafia')[0];
    const v = by('villager')[0];
    assert.throws(() => g.say(v, 'town', 'hi', 5000), GameError);
    assert.throws(() => g.say(v, 'mafia', 'hi', 5000), GameError);
    g.say(m, 'mafia', 'kill P1', 5000);
    assert.equal(g.chatFor(v).mafia.length, 0);
    assert.ok(g.chatFor(m).mafia.some((x) => x.text === 'kill P1'));
    g.setPhase('day', 6000);
    assert.throws(() => g.say(m, 'mafia', 'psst', 9000), GameError);
  });

  await test('voice: town room by day, mafia-only room at night, dead listen only', () => {
    const { g, by } = setup(6);
    g.players.forEach((p) => { p.voiceOn = true; p.hasMic = true; });
    const [m1, m2] = by('mafia');
    const v = by('villager')[0];
    assert.equal(g.voiceFor(v).room, null);
    assert.deepEqual(g.voiceFor(m1).peers.map((p) => p.id), [m2.id]);
    assert.equal(g.canSignal(m1, v), false);
    g.setPhase('day', 2000);
    v.alive = false;
    assert.equal(g.voiceFor(v).room, 'town');
    assert.equal(g.voiceFor(v).canSpeak, false);
    assert.equal(g.voiceFor(m1).peers.length, 5);
  });

  await test('mafia win and town win', () => {
    const { g, by } = setup(4, { doctor: false, detective: false });   // 1 mafia, 3 villagers
    const vs = by('villager');
    vs[0].alive = false;
    vs[1].alive = false;                    // 1 mafia vs 1 town
    assert.equal(g.checkWin(0), true);
    assert.equal(g.winner, 'mafia');
    const t = setup(5);
    t.by('mafia')[0].alive = false;
    assert.equal(t.g.checkWin(0), true);
    assert.equal(t.g.winner, 'town');
    assert.equal(t.g.stateFor(t.by('villager')[0], 0).players.every((p) => p.role), true);   // revealed at end
  });

  await test('host passes to next in line when host dies or is offline > 30s', () => {
    const { g, ps } = setup(6);
    assert.equal(g.hostId, ps[0].id);
    ps[0].alive = false;
    g.ensureHost(5000);
    assert.equal(g.hostId, ps[1].id);
    ps[1].connected = false; ps[1].disconnectedAt = 5000;
    assert.equal(g.ensureHost(20000), false);   // still within grace
    g.ensureHost(36000);
    assert.equal(g.hostId, ps[2].id);
  });

  await test('profile pictures: presets and small photos only', () => {
    const { g, ps } = setup(4);
    g.setAvatar(ps[0], 'p:3');
    assert.equal(g.avatars()[ps[0].id], 'p:3');
    g.setAvatar(ps[1], 'data:image/jpeg;base64,' + 'A'.repeat(4000));
    assert.throws(() => g.setAvatar(ps[2], 'javascript:alert(1)'), GameError);
    assert.throws(() => g.setAvatar(ps[2], 'data:image/svg+xml;base64,AAAA'), GameError);
    assert.throws(() => g.setAvatar(ps[2], 'data:image/png;base64,' + 'A'.repeat(70000)), GameError);
    g.setAvatar(ps[0], null);
    assert.equal(Object.keys(g.avatars()).length, 1);
  });

  await test('last words: short audio clips only', () => {
    const { g, ps } = setup(4);
    g.setLastWords(ps[0], 'data:audio/webm;codecs=opus;base64,' + 'A'.repeat(20000));
    g.setLastWords(ps[1], 'data:audio/mp4;base64,AAAA');
    assert.equal(Object.keys(g.lastWordsMap()).length, 2);
    assert.throws(() => g.setLastWords(ps[2], 'data:text/html;base64,AAAA'), GameError);
    assert.throws(() => g.setLastWords(ps[2], 'data:audio/webm;base64,' + 'A'.repeat(90000)), GameError);
    g.setLastWords(ps[0], null);
    assert.equal(Object.keys(g.lastWordsMap()).length, 1);
  });

  await test('rejoin password check; no new joins after start', () => {
    const { g } = setup(5);
    const p = g.byName('p2');
    assert.ok(g.verify(p, 'pw'));
    assert.ok(!g.verify(p, 'nope'));
    assert.throws(() => g.addPlayer('newbie', 'x'), /already started/);
  });

  // ---------------- real server, simulated players ----------------
  console.log('Server (simulated players)');
  const { server, games, sync } = require('../server');
  const { io: ioc } = require('socket.io-client');
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  const connect = () => new Promise((res) => {
    const c = ioc(url, { transports: ['websocket'], forceNew: true });
    c.states = []; c.chat = [];
    c.on('state', (s) => c.states.push(s));
    c.on('chat:new', (m) => c.chat.push(m));
    c.on('chat:sync', (all) => { c.chat = Object.values(all).flat(); });
    clients.push(c);
    c.on('connect', () => res(c));
  });
  const call = (c, ev, d) => new Promise((res) => c.emit(ev, d, res));
  const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
  const last = (c) => c.states.at(-1);

  await test('create, join, full game flow over sockets with private info intact', async () => {
    const host = await connect();
    const r = await call(host, 'create', { name: 'Host', password: 'h' });
    assert.ok(r.ok, r.error);
    const gid = r.gameId;
    const others = [];
    for (const n of ['Ana', 'Ben', 'Cy', 'Dee', 'Eve']) {
      const c = await connect();
      const jr = await call(c, 'join', { gameId: gid.toLowerCase(), name: n, password: n });
      assert.ok(jr.ok, jr.error);
      c.token = jr.token; c.name = n;
      others.push(c);
    }
    const dup = await call(await connect(), 'join', { gameId: gid, name: 'ana', password: 'wrong' });
    assert.equal(dup.ok, false);

    assert.equal((await call(others[0], 'start')).ok, false);          // only host can start
    assert.ok((await call(host, 'start')).ok);
    await wait();
    const all = [host, ...others];
    const roleOf = (c) => last(c).me.role;
    for (const c of all) {
      const s = last(c);
      assert.equal(s.game.phase, 'night');
      const visible = s.players.filter((p) => p.role && p.id !== s.me.id);
      if (s.me.role === 'mafia') assert.ok(visible.every((p) => p.role === 'mafia'));
      else assert.equal(visible.length, 0, 'town must not see roles');
    }

    // Mafia whisper is only delivered to mafia sockets
    const mafia = all.filter((c) => roleOf(c) === 'mafia');
    const town = all.filter((c) => roleOf(c) !== 'mafia');
    assert.ok((await call(mafia[0], 'chat', { channel: 'mafia', text: 'secret-plan' })).ok);
    assert.equal((await call(town[0], 'chat', { channel: 'town', text: 'night talk' })).ok, false);
    await wait();
    for (const c of mafia) assert.ok(c.chat.some((m) => m.text === 'secret-plan'));
    for (const c of town) assert.ok(!c.chat.some((m) => m.text === 'secret-plan'));

    // voice signaling: town -> mafia is refused at night
    for (const c of all) await call(c, 'voice:on', { mic: true });
    let leaked = false;
    mafia[0].on('voice:signal', (d) => { if (d.data && d.data.probe) leaked = true; });
    town[0].emit('voice:signal', { to: last(mafia[0]).me.id, data: { probe: 1 } });
    await wait();
    assert.equal(leaked, false);
    let mafiaSig = false;
    if (mafia[1]) {
      mafia[1].on('voice:signal', (d) => { if (d.data && d.data.probe2) mafiaSig = true; });
      mafia[0].emit('voice:signal', { to: last(mafia[1]).me.id, data: { probe2: 1 } });
      await wait();
      assert.equal(mafiaSig, true);
    }

    // mafia kill a town player, resolve the night
    const victim = town.find((c) => c !== host);
    const victimId = last(victim).me.id;
    for (const m of mafia) assert.ok((await call(m, 'night', { kind: 'kill', targetId: victimId })).ok);
    const g = games.get(gid);
    g.advance(Date.now()); sync(g);
    await wait();
    assert.equal(last(host).game.phase, 'day');
    assert.equal(last(victim).me.alive, false);
    assert.equal(last(host).players.find((p) => p.id === victimId).role, null, 'role not revealed on death');
    assert.equal((await call(victim, 'chat', { channel: 'town', text: 'I was a villager!' })).ok, false);

    // reconnect with the saved token (refresh / back button)
    const vName = victim.name;
    victim.disconnect();
    await wait();
    const again = await connect();
    const rr = await call(again, 'resume', { gameId: gid, token: victim.token });
    assert.ok(rr.ok);
    await wait();
    assert.equal(last(again).me.name, vName);
    // rejoin from another device with name + password kicks the old one
    const other = await connect();
    let kicked = false;
    again.on('kicked', () => { kicked = true; });
    assert.ok((await call(other, 'join', { gameId: gid, name: vName, password: vName })).ok);
    await wait();
    assert.ok(kicked);

    // host leaves -> next in line takes over after grace
    host.disconnect();
    await wait();
    const g2 = games.get(gid);
    g2.players.find((p) => p.name === 'Host').disconnectedAt = Date.now() - 31000;
    g2.ensureHost(Date.now()); sync(g2);
    await wait();
    const watcher = others.find((c) => c.connected) || other;
    const ws = last(watcher);
    const newHost = ws.players.find((p) => p.id === ws.game.hostId);
    assert.notEqual(newHost.name, 'Host');
    assert.equal(newHost.alive, true);
    assert.equal(newHost.connected, true);
  });

  await test('host can close the game for everyone after it ends', async () => {
    const cs = [];
    let gid;
    for (const n of ['H', 'A', 'B', 'C']) {
      const c = await connect();
      const r = n === 'H' ? await call(c, 'create', { name: n, password: 'x' }) : await call(c, 'join', { gameId: gid, name: n, password: 'x' });
      gid = r.gameId;
      c.gotEnded = null;
      c.on('ended', (d) => { c.gotEnded = d.reason; });
      cs.push(c);
    }
    assert.equal((await call(cs[0], 'close')).ok, false);           // not ended yet
    games.get(gid).end('town', Date.now());
    assert.equal((await call(cs[1], 'close')).ok, false);           // not the host
    assert.ok(games.has(gid));
    assert.ok((await call(cs[0], 'close')).ok);
    await wait();
    assert.ok(!games.has(gid));
    for (const c of cs) assert.match(c.gotEnded || '', /closed the game/);
  });

  await test('inactive games are deleted after 1 hour', async () => {
    const c = await connect();
    const r = await call(c, 'create', { name: 'Solo', password: 'x' });
    let ended = false;
    c.on('ended', () => { ended = true; });
    games.get(r.gameId).lastActivity = Date.now() - 61 * 60 * 1000;
    await wait(1300);
    assert.ok(!games.has(r.gameId));
    assert.ok(ended);
  });

  clients.forEach((c) => c.disconnect());
  server.close();
  console.log(`\n${passed} tests passed${process.exitCode ? ', some FAILED' : ''}.`);
  process.exit(process.exitCode || 0);
})();
