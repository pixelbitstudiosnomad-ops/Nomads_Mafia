(() => {
  'use strict';

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const SESSION_KEY = 'mafia.session.v1';
  const LAST_KEY = 'mafia.last.v1';

  const ROLE = {
    mafia: { label: 'Mafia', icon: '🔪', desc: 'Each night, agree with your fellow Mafia on someone to kill. By day, blend in.' },
    doctor: { label: 'Doctor', icon: '🩺', desc: 'Each night, protect one player from the Mafia. Not the same person twice in a row; yourself only once.' },
    detective: { label: 'Detective', icon: '🕵️', desc: 'Each night, investigate one player to learn whether they are Mafia.' },
    villager: { label: 'Villager', icon: '🧑‍🌾', desc: 'No special power. Find the Mafia by talking and voting them out.' },
  };
  const PHASE = { lobby: 'Lobby', night: 'Night', day: 'Day', vote: 'Voting', ended: 'Game over' };
  const CHANNEL = { town: 'Town', mafia: '🔪 Mafia', dead: '👻 Graveyard' };

  // ---------- state ----------
  const socket = io({ transports: ['websocket', 'polling'] });
  let session = load(SESSION_KEY);
  let mode = 'join';
  let st = null;             // latest state from server
  let clockOffset = 0;
  let chat = { town: [], mafia: [], dead: [] };
  let tab = 'town';
  const unread = { town: 0, mafia: 0, dead: 0 };
  let view = 'game';
  let inGame = false;
  let roleCovered = false;
  let lastPhaseKey = '';
  let wakeLock = null;

  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  function clearSession() {
    if (session) save(LAST_KEY, { gameId: session.gameId, name: session.name });
    session = null;
    try { localStorage.removeItem(SESSION_KEY); } catch {}
  }

  let toastTimer;
  function toast(msg, bad = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  function emit(event, data = {}) {
    return new Promise((resolve) => {
      socket.timeout(8000).emit(event, data, (err, res) => {
        if (err) { toast('No response from server. Check your connection.', true); return resolve({ ok: false }); }
        if (!res.ok && res.error) toast(res.error, true);
        resolve(res);
      });
    });
  }

  // ---------- login ----------
  function showLogin(error) {
    inGame = false;
    document.body.dataset.phase = 'login';
    $('#game').classList.add('hidden');
    $('#login').classList.remove('hidden');
    $('#loginErr').textContent = error || '';
    const last = load(LAST_KEY) || {};
    const urlGame = new URLSearchParams(location.search).get('g');
    if (!$('#gid').value) $('#gid').value = (urlGame || last.gameId || '').toUpperCase();
    if (!$('#uname').value && last.name) $('#uname').value = last.name;
    setMode(urlGame || last.gameId ? 'join' : mode);
  }

  function setMode(m) {
    mode = m;
    $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    $('#gidWrap').classList.toggle('hidden', m === 'create');
    $('#loginBtn').textContent = m === 'create' ? 'Create game' : 'Join game';
    $('#upass').autocomplete = m === 'create' ? 'new-password' : 'current-password';
  }
  $$('.seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  $('#loginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = $('#uname').value.trim();
    const password = $('#upass').value;
    const gameId = $('#gid').value.trim().toUpperCase();
    if (mode === 'join' && !gameId) return ($('#loginErr').textContent = 'Enter the Game ID.');
    if (!name) return ($('#loginErr').textContent = 'Enter your name.');
    if (!password) return ($('#loginErr').textContent = 'Choose a password so you can rejoin.');
    $('#loginBtn').disabled = true;
    $('#loginErr').textContent = '';
    socket.timeout(8000).emit(mode, { gameId, name, password }, (err, res) => {
      $('#loginBtn').disabled = false;
      if (err) return ($('#loginErr').textContent = 'Can\'t reach the server. If it was asleep, wait a few seconds and try again.');
      if (!res.ok) return ($('#loginErr').textContent = res.error);
      session = { gameId: res.gameId, token: res.token, name: res.name };
      save(SESSION_KEY, session);
      save(LAST_KEY, { gameId: res.gameId, name: res.name });
      $('#upass').value = '';
      enterGame();
      if (res.rejoined) toast(`Welcome back, ${res.name}!`);
    });
  });

  function enterGame() {
    inGame = true;
    $('#login').classList.add('hidden');
    $('#game').classList.remove('hidden');
    history.replaceState(null, '', `/?g=${session.gameId}`);
    history.pushState({ trap: 1 }, '', `/?g=${session.gameId}`);   // catches the phone back button
    keepAwake();
  }

  function leaveToLogin(msg) {
    Voice.disable();
    clearSession();
    st = null;
    chat = { town: [], mafia: [], dead: [] };
    $('#lobbyPanel').dataset.built = '';
    showLogin(msg);
  }

  // Back button: stay in the game instead of navigating away.
  window.addEventListener('popstate', () => {
    if (!inGame) return;
    history.pushState({ trap: 1 }, '', location.href);
    toast('You are still in the game. Use ☰ → Leave game to exit.');
  });

  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && inGame) {
      keepAwake();
      if (!socket.connected) socket.connect();
    }
  });

  // ---------- socket ----------
  socket.on('connect', () => {
    $('#connBar').classList.add('hidden');
    if (!session) return showLogin();
    socket.emit('resume', { gameId: session.gameId, token: session.token }, (res) => {
      if (!res || !res.ok) return leaveToLogin(res && res.error);
      if (!inGame) enterGame();
      Voice.rejoin();
    });
  });
  socket.on('disconnect', () => { if (inGame) $('#connBar').classList.remove('hidden'); });
  socket.on('connect_error', () => {
    if (inGame) $('#connBar').classList.remove('hidden');
    else if (session) showLogin('Connecting to the server… (a free server can take up to a minute to wake up)');
  });
  socket.on('kicked', ({ reason }) => leaveToLogin(reason));
  socket.on('ended', ({ reason }) => leaveToLogin(reason));

  socket.on('state', (s) => {
    st = s;
    clockOffset = s.serverNow - Date.now();
    render();
    Voice.update(s.voice, s.me.id);
  });

  socket.on('chat:sync', (c) => { chat = c; renderChat(true); });
  socket.on('chat:new', (m) => {
    const list = (chat[m.ch] ||= []);
    if (list.some((x) => x.id === m.id)) return;   // already received via chat:sync
    list.push(m);
    if (chat[m.ch].length > 200) chat[m.ch].shift();
    const visible = m.ch === tab && (view === 'chat' || window.innerWidth > 860);
    if (!visible && m.type === 'msg') unread[m.ch]++;
    renderChat(m.from === st?.me?.id);
  });

  Voice.init(socket, renderVoice, toast);

  // ---------- render ----------
  function render() {
    if (!st) return;
    const { game, me } = st;
    document.body.dataset.phase = game.phase;
    $('#gidText').textContent = game.id;
    $('#phaseName').textContent = PHASE[game.phase] + (game.round && game.phase !== 'ended' ? ` ${game.round}` : '');

    const key = `${game.phase}:${game.round}`;
    if (key !== lastPhaseKey) {
      if (lastPhaseKey) onPhaseChange(game.phase);
      lastPhaseKey = key;
    }
    renderRole();
    renderBanner();
    renderLobby();
    renderHostBar();
    renderPlayers();
    renderExtra();
    renderTabs();
    renderChatInput();
    tickTimer();
  }

  function onPhaseChange(phase) {
    if (navigator.vibrate) navigator.vibrate(phase === 'night' ? [80, 60, 80] : 120);
    const me = st.me;
    if (phase === 'night') tab = me.role === 'mafia' && me.alive ? 'mafia' : (!me.alive ? 'dead' : 'town');
    else if (phase === 'day' || phase === 'lobby') tab = me.alive || phase === 'lobby' ? 'town' : tab;
    if (phase === 'night' && me.alive && me.role !== 'villager') setView('game');
    renderChat(true);
  }

  function renderRole() {
    const { me, game, players } = st;
    const el = $('#roleCard');
    if (!me.role) {
      el.innerHTML = `<div class="wait-card">🃏 Roles are dealt secretly when the host starts the game.</div>`;
      return;
    }
    const r = ROLE[me.role];
    const mates = me.role === 'mafia'
      ? players.filter((p) => p.role === 'mafia' && p.id !== me.id).map((p) => p.name) : [];
    el.innerHTML = `
      <button class="role-card ${me.role} ${roleCovered ? 'covered' : ''} ${me.alive ? '' : 'dead'}" id="roleBtn">
        <span class="peek">${roleCovered ? 'Tap to show' : 'Tap to hide'}</span>
        <div class="ri">${r.icon}</div>
        <div>
          <div class="rk">${game.phase === 'ended' ? 'You were' : 'You are'}</div>
          <div class="rn">${r.label}</div>
          <div class="rd">${esc(r.desc)}</div>
          ${me.role === 'mafia' ? `<div class="rt">${mates.length ? `Your partners: ${esc(mates.join(', '))}` : 'You are the only Mafia member.'}</div>` : ''}
        </div>
      </button>`;
    $('#roleBtn').onclick = () => { roleCovered = !roleCovered; renderRole(); };
  }

  function nameOf(id) { return st.players.find((p) => p.id === id)?.name || '?'; }

  function renderBanner() {
    const { game, me, night } = st;
    const b = $('#banner');
    b.className = 'banner';
    let html = '';
    if (game.phase === 'lobby') {
      const n = st.players.length;
      html = me.isHost
        ? `<b>Invite your friends.</b> Share the Game ID <b>${game.id}</b> or tap it above to share a link.<div class="sub">${n < game.minPlayers ? `You need at least ${game.minPlayers} players (${n} so far).` : 'Set up the game below and press Start when everyone is in.'}</div>`
        : `<b>Waiting for the host to start…</b><div class="sub">Join voice with 🎙️ to chat while you wait.</div>`;
    } else if (game.phase === 'ended') {
      b.classList.add(game.winner === 'town' ? 'win-town' : 'win-mafia');
      const won = (game.winner === 'mafia') === (me.role === 'mafia');
      html = `<h2>${game.winner === 'town' ? '🏆 Town wins' : '🩸 Mafia wins'}</h2>${won ? 'Your side won!' : 'Your side lost.'} All roles are now revealed below.
        <div class="sub">This game's data will be deleted in 15 minutes${me.isHost ? ' unless you start a new game.' : '.'}</div>`;
    } else if (!me.alive) {
      html = `<b>👻 You are out of the game.</b><div class="sub">You can still listen during the day and talk with other eliminated players in the Graveyard. Don't reveal anything to the living!</div>`;
    } else if (game.phase === 'night') {
      if (me.role === 'mafia') {
        const picks = Object.entries(night.kills || {});
        html = `<b>Choose your target.</b> Talk in the Mafia channel, then tap <b>Kill</b> on a player. If you don't agree, a random choice is made from your top picks.`;
        if (picks.length) html += `<div class="sub">Current picks: ${picks.map(([m, t]) => `${esc(nameOf(m))} → ${esc(nameOf(t))}`).join(' · ')}</div>`;
      } else if (me.role === 'doctor') {
        html = night.save ? `<b>You are protecting ${esc(nameOf(night.save))}.</b><div class="sub">You can change your choice until morning.</div>` : '<b>Choose someone to protect tonight.</b>';
      } else if (me.role === 'detective') {
        const c = (st.checks || []).find((x) => x.round === game.round);
        html = c
          ? `<b>${esc(c.name)} is ${c.mafia ? '<span style="color:#ff6b73">MAFIA</span>' : '<span style="color:#4fd39a">not Mafia</span>'}.</b><div class="sub">Only you can see this. Use it wisely.</div>`
          : '<b>Choose someone to investigate.</b> You will learn whether they are Mafia.';
      } else {
        html = '<b>🌙 Night has fallen.</b> Stay silent. The Mafia, the Doctor and the Detective are making their moves…';
      }
    } else if (game.phase === 'day') {
      html = `<b>Discuss.</b> Who is lying? When you're done, tap <b>Ready to vote</b>. Voting starts when most players are ready or time runs out.`;
    } else if (game.phase === 'vote') {
      const mine = st.votes?.[me.id];
      html = `<b>Vote someone out</b> or skip.${mine ? ` You voted: <b>${mine === 'skip' ? 'Skip' : esc(nameOf(mine))}</b>.` : ''}<div class="sub">Most votes is out. A tie, or as many Skip votes, means nobody leaves.</div>`;
    }
    b.innerHTML = html;
  }

  // ----- lobby settings -----
  const OPTS = {
    nightSec: [30, 45, 60, 90, 120, 180],
    daySec: [60, 120, 180, 240, 300, 420, 600],
    voteSec: [30, 45, 60, 90, 120],
  };
  const fmtSec = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ''}`);

  function renderLobby() {
    const panel = $('#lobbyPanel');
    const { game, me } = st;
    if (game.phase !== 'lobby') { panel.classList.add('hidden'); panel.dataset.built = ''; return; }
    panel.classList.remove('hidden');
    if (!panel.dataset.built) {
      const sel = (k, vals, fmt) => `<select data-k="${k}">${vals.map((v) => `<option value="${v}">${fmt(v)}</option>`).join('')}</select>`;
      panel.innerHTML = `
        <div class="card-h"><h3>Game setup</h3><span class="muted" id="setupWho"></span></div>
        <div class="settings">
          <label>Mafia ${sel('mafiaCount', [0, 1, 2, 3, 4, 5, 6], (v) => (v ? v : 'Auto'))}</label>
          <label class="tog"><input type="checkbox" data-k="doctor"> 🩺 Doctor</label>
          <label class="tog"><input type="checkbox" data-k="detective"> 🕵️ Detective</label>
          <label>Night ${sel('nightSec', OPTS.nightSec, fmtSec)}</label>
          <label>Discussion ${sel('daySec', OPTS.daySec, fmtSec)}</label>
          <label>Voting ${sel('voteSec', OPTS.voteSec, fmtSec)}</label>
        </div>
        <div class="roles-sum" id="rolesSum"></div>
        <div class="lobby-actions" id="lobbyActions"></div>`;
      panel.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('change', () => {
        const v = el.type === 'checkbox' ? el.checked : Number(el.value);
        emit('settings', { [el.dataset.k]: v });
      }));
      panel.dataset.built = '1';
    }
    const s = game.settings;
    panel.querySelectorAll('[data-k]').forEach((el) => {
      el.disabled = !me.isHost;
      if (document.activeElement === el) return;
      const v = s[el.dataset.k];
      if (el.type === 'checkbox') el.checked = !!v;
      else {
        if (![...el.options].some((o) => Number(o.value) === v)) el.add(new Option(fmtSec(v), v));
        el.value = String(v);
      }
    });
    $('#setupWho').textContent = me.isHost ? 'You are the host' : 'Host decides';
    const c = game.counts;
    const n = st.players.length;
    const chips = [`🔪 ${c.mafia} Mafia`];
    if (c.doctor) chips.push('🩺 1 Doctor');
    if (c.detective) chips.push('🕵️ 1 Detective');
    chips.push(`🧑‍🌾 ${Math.max(0, c.villager)} Villager${c.villager === 1 ? '' : 's'}`);
    $('#rolesSum').innerHTML = `With ${n} player${n === 1 ? '' : 's'}: ${chips.map((x) => `<span>${x}</span>`).join('')}`;
    const okCount = n >= game.minPlayers && c.mafia < n - c.mafia && c.villager >= 0;
    $('#lobbyActions').innerHTML = me.isHost
      ? `<button class="btn primary big" id="startBtn" ${okCount ? '' : 'disabled'}>Start game</button>`
      : '';
    const sb = $('#startBtn');
    if (sb) sb.onclick = () => emit('start');
  }

  function renderHostBar() {
    const bar = $('#hostBar');
    const { game, me } = st;
    const timed = ['night', 'day', 'vote'].includes(game.phase);
    if (!me.isHost || !(timed || game.phase === 'ended')) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    let html = '<span class="lbl">👑 Host</span>';
    if (game.phase === 'day') html += '<button class="btn sm" data-h="skip">Start vote now</button>';
    if (timed) html += '<button class="btn sm" data-h="extend">+30s</button><button class="btn sm ghost" data-h="abort">End game</button>';
    if (game.phase === 'ended') html += '<button class="btn sm primary" data-h="again">🔁 New game, same players</button>';
    bar.innerHTML = html;
    bar.querySelectorAll('[data-h]').forEach((btn) => btn.addEventListener('click', () => {
      const a = btn.dataset.h;
      if (a === 'abort' && !confirm('End this game for everyone and go back to the lobby?')) return;
      emit('host', { action: a });
    }));
  }

  function renderPlayers() {
    const { game, me, players, night, votes } = st;
    const alive = players.filter((p) => p.alive).length;
    $('#pcount').textContent = game.phase === 'lobby' ? `${players.length}/${game.maxPlayers}` : `${alive} alive · ${players.length - alive} out`;

    const tally = {};
    const voters = {};
    if (votes) for (const [v, t] of Object.entries(votes)) { tally[t] = (tally[t] || 0) + 1; (voters[t] ||= []).push(nameOf(v)); }
    const checks = Object.fromEntries((st.checks || []).map((c) => [c.targetId, c.mafia]));
    const mafiaPicks = {};
    if (night && night.kills) for (const [m, t] of Object.entries(night.kills)) (mafiaPicks[t] ||= []).push(nameOf(m));

    $('#players').innerHTML = players.map((p) => {
      const isMe = p.id === me.id;
      const tags = [];
      if (p.isHost) tags.push('👑 host');
      if (isMe) tags.push('you');
      if (!p.connected) tags.push('offline');
      if (p.voice) tags.push('🎙️');
      if (p.ready) tags.push('✅ ready');
      if (!p.alive) tags.push('💀 out');
      let roleTag = '';
      if (p.role && (!isMe || game.phase === 'ended')) roleTag = `<span class="tag ${p.role}">${ROLE[p.role].icon} ${ROLE[p.role].label}</span>`;
      if (p.id in checks && game.phase !== 'ended') roleTag += checks[p.id] ? '<span class="tag mafia">🕵️ MAFIA</span>' : '<span class="tag innocent">🕵️ innocent</span>';
      let sub = '';
      if (mafiaPicks[p.id]) sub = `🔪 ${esc(mafiaPicks[p.id].join(', '))}`;
      if (voters[p.id]) sub = `🗳️ ${esc(voters[p.id].join(', '))}`;
      const target = (night && (night.save === p.id || night.check === p.id || (night.kills && night.kills[me.id] === p.id))) || votes?.[me.id] === p.id;
      return `<li class="pl ${p.alive ? '' : 'dead'} ${isMe ? 'me' : ''} ${target ? 'target' : ''}">
        <div class="av ${p.connected ? 'on' : ''}" style="--h:${hue(p.name)}">${esc(p.name[0].toUpperCase())}</div>
        <div class="info">
          <div class="nm">${esc(p.name)}</div>
          <div class="meta">${tags.map(esc).join(' · ')} ${roleTag}</div>
          ${sub ? `<div class="meta">${sub}</div>` : ''}
        </div>
        ${tally[p.id] ? `<span class="votes-n">${tally[p.id]}</span>` : ''}
        ${actionFor(p)}
      </li>`;
    }).join('');

    $('#players').querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', () => {
      const { act, id } = btn.dataset;
      if (act === 'kick') { if (confirm(`Remove ${nameOf(id)} from the game?`)) emit('kick', { playerId: id }); return; }
      if (act === 'vote') return emit('vote', { targetId: id });
      if (act === 'check' && !confirm(`Investigate ${nameOf(id)}? You get one investigation per night.`)) return;
      emit('night', { kind: act, targetId: id });
    }));
  }

  function actionFor(p) {
    const { game, me, night, votes, doctor } = st;
    const isMe = p.id === me.id;
    const btn = (act, label, sel = false, disabled = false, title = '') =>
      `<button class="btn sm ${sel ? 'sel' : ''}" data-act="${act}" data-id="${p.id}" ${disabled ? 'disabled' : ''} title="${esc(title)}">${label}</button>`;
    if (game.phase === 'lobby' && me.isHost && !isMe) return btn('kick', 'Remove');
    if (!me.alive || !p.alive) return '';
    if (game.phase === 'night' && night) {
      if (me.role === 'mafia' && p.role !== 'mafia') return btn('kill', night.kills?.[me.id] === p.id ? '🔪 Target' : 'Kill', night.kills?.[me.id] === p.id);
      if (me.role === 'doctor') {
        const blockedLast = doctor && doctor.lastSave === p.id;
        const blockedSelf = isMe && doctor && doctor.selfSaveUsed;
        return btn('save', night.save === p.id ? '🩺 Protected' : 'Protect', night.save === p.id, blockedLast || blockedSelf,
          blockedLast ? 'You protected them last night' : blockedSelf ? 'You already protected yourself once' : '');
      }
      if (me.role === 'detective' && !isMe) {
        if (night.check === p.id) return btn('check', '🕵️ Checked', true, true);
        return night.check ? '' : btn('check', 'Investigate');
      }
    }
    if (game.phase === 'vote' && !isMe) return btn('vote', votes?.[me.id] === p.id ? '✔ Voted' : 'Vote', votes?.[me.id] === p.id);
    return '';
  }

  function renderExtra() {
    const { game, me, votes } = st;
    const el = $('#extraActions');
    let html = '';
    if (me.alive && game.phase === 'day') {
      const mine = st.players.find((p) => p.id === me.id)?.ready;
      html = `<button class="btn ${mine ? 'sel' : 'primary'}" id="readyBtn">${mine ? '✅ Ready (tap to undo)' : 'Ready to vote'} · ${game.readyCount}/${game.aliveCount}</button>`;
    }
    if (me.alive && game.phase === 'vote') {
      const skipN = Object.values(votes || {}).filter((v) => v === 'skip').length;
      const voted = Object.keys(votes || {}).length;
      html = `<button class="btn ${votes?.[me.id] === 'skip' ? 'sel' : ''}" id="skipBtn">⏭️ Skip vote${skipN ? ` (${skipN})` : ''}</button>
        <span class="muted" style="align-self:center;font-size:13px">${voted}/${game.aliveCount} voted</span>`;
    }
    if (me.role === 'detective' && st.checks && st.checks.length && game.phase !== 'ended') {
      html += `<div class="checks muted" style="flex-basis:100%">Your findings: ${st.checks.map((c) => `${esc(c.name)} ${c.mafia ? '🔴 Mafia' : '🟢 innocent'}`).join(' · ')}</div>`;
    }
    el.innerHTML = html;
    if ($('#readyBtn')) $('#readyBtn').onclick = () => emit('ready');
    if ($('#skipBtn')) $('#skipBtn').onclick = () => emit('vote', { targetId: 'skip' });
  }

  // ----- timer -----
  function tickTimer() {
    const t = $('#timer');
    if (!st || !st.game.phaseEndsAt) { t.textContent = ''; t.classList.remove('low'); return; }
    const s = Math.max(0, Math.ceil((st.game.phaseEndsAt - (Date.now() + clockOffset)) / 1000));
    t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    t.classList.toggle('low', s <= 10);
  }
  setInterval(tickTimer, 250);

  // ---------- chat ----------
  function readable() { return st ? Object.keys(CHANNEL).filter((c) => st.chat.read[c]) : ['town']; }

  function renderTabs() {
    const chans = readable();
    if (!chans.includes(tab)) tab = 'town';
    $('#chatTabs').innerHTML = chans.map((c) =>
      `<button class="${c} ${c === tab ? 'on' : ''}" data-tab="${c}">${CHANNEL[c]}${unread[c] ? `<span class="badge">${unread[c]}</span>` : ''}</button>`).join('');
    $('#chatTabs').querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab;
      renderChat(true);
    }));
    const total = chans.reduce((a, c) => a + unread[c], 0);
    $('#navBadge').textContent = total;
    $('#navBadge').classList.toggle('hidden', !total);
  }

  function renderChat(forceScroll) {
    if (!st) return;
    if (view === 'chat' || window.innerWidth > 860) unread[tab] = 0;
    renderTabs();
    const log = $('#chatLog');
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const msgs = chat[tab] || [];
    log.innerHTML = msgs.length ? msgs.map((m) => {
      if (m.type === 'sys') return `<div class="m sys">${esc(m.text)}</div>`;
      const mine = m.from === st.me.id;
      const time = new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `<div class="m ${mine ? 'mine' : ''}" style="--h:${hue(m.name)}"><b>${esc(m.name)}</b>${esc(m.text)}<time>${time}</time></div>`;
    }).join('') : `<div class="chat-empty">${tab === 'mafia' ? 'Only the Mafia can see this channel.' : tab === 'dead' ? 'Only eliminated players can see this channel.' : 'No messages yet.'}</div>`;
    if (forceScroll || nearBottom) log.scrollTop = log.scrollHeight;
    renderChatInput();
  }

  function renderChatInput() {
    if (!st) return;
    const can = st.chat.write[tab];
    const input = $('#chatInput');
    const { game, me } = st;
    input.disabled = !can;
    $('#sendBtn').disabled = !can;
    let ph = 'Say something…';
    if (!can) {
      if (tab === 'town' && game.phase === 'night') ph = '🌙 Town chat is closed at night';
      else if (tab === 'town' && !me.alive) ph = '👻 The dead can\'t talk here';
      else if (tab === 'mafia') ph = me.alive ? 'The Mafia channel opens at night' : 'You are out of the game';
      else ph = 'You can\'t write here right now';
    } else if (tab === 'mafia') ph = 'Whisper to the Mafia…';
    else if (tab === 'dead') ph = 'Talk with the other ghosts…';
    input.placeholder = ph;
  }

  $('#chatForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const input = $('#chatInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    const res = await emit('chat', { channel: tab, text });
    if (!res.ok) input.value = text;
    input.focus();
  });

  // ---------- voice UI ----------
  function renderVoice(v) {
    const vb = $('#voiceBtn');
    const mb = $('#muteBtn');
    const bar = $('#voiceBar');
    vb.classList.toggle('live', v.enabled);
    vb.innerHTML = `🎙️<span class="tiny">${v.enabled ? 'Leave' : 'Voice'}</span>`;
    vb.title = v.enabled ? 'Leave voice' : 'Join voice';
    mb.classList.toggle('hidden', !v.enabled || !v.hasMic);
    mb.classList.toggle('off', v.muted);
    mb.innerHTML = v.muted ? '🔇<span class="tiny">Muted</span>' : '🔊<span class="tiny">Mic on</span>';
    if (!v.enabled) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    let text;
    if (!v.room) {
      text = st && st.game.phase === 'night' ? '🌙 Voice is silent at night.' : 'Voice paused.';
    } else {
      const room = v.room === 'mafia' ? '<b>🔪 Mafia voice</b> (private)' : '<b>Town voice</b>';
      const role = v.canSpeak ? (v.muted ? 'you are muted' : 'you can talk') : 'listen only';
      text = `${room} · ${role} · ${v.connected}/${v.peers} connected`;
    }
    bar.innerHTML = text;
  }
  $('#voiceBtn').addEventListener('click', () => (Voice.enabled ? Voice.disable() : Voice.enable()));
  $('#muteBtn').addEventListener('click', () => Voice.toggleMute());

  // ---------- menu, share, rules, mobile nav ----------
  $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').classList.toggle('hidden'); });
  document.addEventListener('click', () => $('#menu').classList.add('hidden'));
  $('#menu').addEventListener('click', async (e) => {
    const a = e.target.closest('[data-menu]')?.dataset.menu;
    if (a === 'share') share();
    if (a === 'rules') $('#rules').classList.remove('hidden');
    if (a === 'leave') {
      const inPlay = st && ['night', 'day', 'vote'].includes(st.game.phase);
      if (!confirm(inPlay ? 'Leave this device? You stay in the game and can rejoin with your name and password.' : 'Leave this game?')) return;
      await emit('leave');
      leaveToLogin();
    }
  });
  $('#rules').addEventListener('click', (e) => { if (e.target.id === 'rules' || e.target.hasAttribute('data-close')) $('#rules').classList.add('hidden'); });
  $('#gidChip').addEventListener('click', share);

  async function share() {
    if (!st) return;
    const url = `${location.origin}/?g=${st.game.id}`;
    const text = `Join my Mafia game! Game ID: ${st.game.id}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'Mafia', text, url });
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast('Invite link copied!');
    } catch { toast(`Game ID: ${st.game.id}`); }
  }

  function setView(v) {
    view = v;
    document.body.dataset.view = v;
    $$('.mobile-nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    if (v === 'chat') renderChat(true);
  }
  $$('.mobile-nav button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  if (!session) showLogin();
})();
