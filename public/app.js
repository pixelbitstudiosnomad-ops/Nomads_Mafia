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

  // line icons (take the button's colour)
  const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    create: svg('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M19 8v6M16 11h6"/>'),
    join: svg('<path d="M14 4h5v16h-5"/><path d="M3 12h11M10 8l4 4-4 4"/>'),
    play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
    check: svg('<path d="M4.5 12.5l5 5L20 7"/>'),
    cross: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    vote: svg('<path d="M4 13h16v7H4z"/><path d="M8 13l3-8 5 2-2.4 6"/><path d="M9 17h6"/>'),
    mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
    micOff: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>'),
    menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  };

  // ---------- sound (engine in sfx.js) ----------
  const SFX_KEY = 'mafia.sound.v1';
  Sfx.on = (() => { try { return localStorage.getItem(SFX_KEY) !== 'off'; } catch { return true; } })();
  const sfxIdOf = (text) => Sfx.BY_LABEL[text] || null;   // chat sound messages are their label, e.g. "📯 Air horn"


  // ---------- themes ----------
  // Each theme: role icons, floating background decorations, quick reactions,
  // pop-up moments ([emoji, title, subtitle]) and playful rewording of game messages.
  const SKINS = {
    noir: {
      name: 'Classic Noir', emoji: '🎭', tag: 'Trust no one.', blurb: 'Moody black, red and gold.', sw: ['#0f0d0e', '#c8323c', '#d9a441'],
      icons: { mafia: '🔪', doctor: '🩺', detective: '🕵️', villager: '🧑‍🌾' }, floaters: [],
      react: ['😂', '😱', '🤔', '👀', '🔪', '🙏', '💀', '🤐'],
      fx: { night: ['🌙', 'Night falls…', 'Close your eyes.'], kill: ['🔪', '{n} was killed', 'Their role stays a secret.'], safe: ['🩺', 'Nobody died', 'Someone was saved… or spared.'],
        out: ['⚖️', '{n} was voted out', 'Their role stays a secret.'], none: ['🤷', 'Nobody was voted out', ''], town: ['🏆', 'The Town wins!', ''], mafia: ['🩸', 'The Mafia wins!', ''] },
      say: [],
    },
    godfather: {
      name: 'Old Mafia', emoji: '🎩', tag: 'An offer you can\'t refuse.', blurb: '1920s art deco, gold and jazz.', sw: ['#17100a', '#d8b450', '#8e1c1c'],
      icons: { mafia: '🎩', doctor: '💉', detective: '🔎', villager: '🧺' }, floaters: ['🎩', '🌹', '🥃', '🎻', '💼', '🎲'],
      react: ['😂', '😱', '🤨', '👀', '🎩', '🌹', '🐟', '🤐'],
      fx: { night: ['🌃', 'The city sleeps…', 'Somewhere, a deal is being made.'], kill: ['🌹', '{n} sleeps with the fishes', 'Nothing personal. Just business. 🐟'],
        safe: ['💉', 'The Doc patched someone up', 'Nobody died tonight.'], out: ['🚪', '{n} was run out of town', 'Don\'t come back.'],
        none: ['🤝', 'No deal today', 'Nobody was voted out.'], town: ['🗽', 'The Family is finished!', 'The Town wins.'], mafia: ['🎩', 'The Family runs this town now', 'The Mafia wins.'] },
      say: [[/was killed during the night\./, 'now sleeps with the fishes 🐟'], [/The town voted out (.+)\./, 'The town ran $1 out of town 🚪'], [/Nobody died last night\./, 'Nobody died last night. The Doc was busy 💉']],
    },
    funny: {
      name: 'Epic Funny', emoji: '🤡', tag: 'Lie. Laugh. Repeat.', blurb: 'Cartoon chaos and chunky buttons.', sw: ['#2a1747', '#ffd23f', '#ff4f9a'],
      icons: { mafia: '😈', doctor: '🩹', detective: '🔍', villager: '🐔' }, floaters: ['🍕', '🎈', '🦆', '🍝', '🎉', '🤡', '🐔'],
      react: ['🤣', '😱', '🤡', '👀', '🍝', '🐔', '🙈', '🫠'],
      fx: { night: ['😴', 'Bedtime, everybody!', 'No peeking 👀'], kill: ['🍝', '{n} got spaghettified!', 'Rest in pasta 🕯️'], safe: ['🩹', 'Doc saved the day!', 'Nobody died 🎉'],
        out: ['🚀', '{n} got yeeted!', 'Bye bye 👋'], none: ['🐔', 'Nobody got yeeted', 'The town chickened out'], town: ['🎉', 'Town wins! Party time!', ''], mafia: ['😈', 'Mafia wins! Muahaha!', ''] },
      say: [[/was killed during the night\./, 'got spaghettified overnight 🍝'], [/The town voted out (.+)\./, 'The town yeeted $1 into space 🚀'], [/Nobody died last night\./, 'Nobody died last night! 🎉'], [/No one was voted out\./, 'Nobody got yeeted 🐔']],
    },
    flatcap: {
      name: 'Smoke & Steel', emoji: '🧢', tag: 'No fighting. Unless it\'s for the family.', blurb: '1920s industrial gang: brick, fog, brass.', sw: ['#121416', '#c9a55a', '#a33b2b'],
      icons: { mafia: '🧢', doctor: '⚕️', detective: '🔦', villager: '⚒️' }, floaters: ['🧢', '🥃', '🐎', '🃏', '⚙️'],
      react: ['😂', '😱', '🤨', '👀', '🧢', '🥃', '🃏', '🤐'],
      fx: { night: ['🏭', 'The factory falls silent…', 'Fog rolls over the canal.'], kill: ['🧢', '{n} was done in', 'Nobody saw a thing.'],
        safe: ['⚕️', 'Stitched up and still breathing', 'Nobody died tonight.'], out: ['🚂', '{n} is on the next train out', 'And don\'t come back.'],
        none: ['🃏', 'The town folds', 'Nobody was voted out.'], town: ['🍻', 'The gang is broken!', 'The Town wins.'], mafia: ['🧢', 'The gang owns these streets', 'The Mafia wins.'] },
      say: [[/was killed during the night\./, 'was done in down by the canal 🌫️'], [/The town voted out (.+)\./, 'The town put $1 on the next train out 🚂'], [/Nobody died last night\./, 'Nobody died last night. Stitched up and breathing ⚕️']],
    },
    famiglia: {
      name: 'La Famiglia', emoji: '🍝', tag: 'Family first. Always.', blurb: 'Sicilian village: lemons, wine, gingham.', sw: ['#1c120e', '#f2c94c', '#c23b22'],
      icons: { mafia: '🕴️', doctor: '💊', detective: '🧐', villager: '🍋' }, floaters: ['🍋', '🍝', '🍷', '🫒', '🛵', '🌹'],
      react: ['😂', '😱', '🤌', '👀', '🍝', '🍷', '🍋', '🤐'],
      fx: { night: ['🌙', 'Buonanotte…', 'The village sleeps.'], kill: ['🍷', '{n} won\'t be at Sunday dinner', 'Mamma mia… 🕯️'],
        safe: ['💊', 'Saved by the dottore!', 'Nobody died tonight.'], out: ['🛵', '{n} was sent away on a Vespa', 'Ciao ciao! 👋'],
        none: ['🤌', 'Nobody leaves', 'Che confusione!'], town: ['🍝', 'The village is free!', 'Mangiamo! The Town wins.'], mafia: ['🕴️', 'La Famiglia rules the village', 'The Mafia wins.'] },
      say: [[/was killed during the night\./, 'won\'t be at Sunday dinner 🍷'], [/The town voted out (.+)\./, 'The village sent $1 away on a Vespa 🛵'], [/Nobody died last night\./, 'Nobody died last night. Grazie, dottore 💊'], [/No one was voted out\./, 'Nobody leaves. Che confusione 🤌']],
    },
    mighty: {
      name: 'Mighty Legends', emoji: '⚔️', tag: 'Only the worthy survive.', blurb: 'Epic fantasy, bronze and steel.', sw: ['#0c1016', '#e0a84a', '#b3261e'],
      icons: { mafia: '🗡️', doctor: '🛡️', detective: '👁️', villager: '🏰' }, floaters: ['✨', '⚔️', '🛡️', '👑', '🐉'],
      react: ['😂', '😱', '🤔', '👀', '⚔️', '🛡️', '👑', '💀'],
      fx: { night: ['🌑', 'Darkness rises…', 'The shadows hunt tonight.'], kill: ['⚔️', '{n} has fallen', 'A hero falls in the night.'], safe: ['🛡️', 'The Healer stood guard', 'None fell tonight.'],
        out: ['👑', '{n} is banished!', 'The council has spoken.'], none: ['🛡️', 'The council is divided', 'None are banished.'], town: ['👑', 'The realm is saved!', 'The Town wins.'], mafia: ['🐉', 'Darkness rules the realm', 'The Mafia wins.'] },
      say: [[/was killed during the night\./, 'has fallen in battle ⚔️'], [/The town voted out (.+)\./, 'The council banished $1 👑'], [/Nobody died last night\./, 'None fell last night. The shield held 🛡️']],
    },
  };
  const SKIN_KEY = 'mafia.skin.v1';
  let localSkin = (() => { try { const v = localStorage.getItem(SKIN_KEY); return SKINS[v] ? v : 'godfather'; } catch { return 'godfather'; } })();
  const SKIN_ORDER = ['godfather', 'noir', 'flatcap', 'famiglia', 'funny', 'mighty'];   // Old Mafia is the default
  let appliedSkin = '';
  const skinNow = () => (st && SKINS[st.game.settings.theme] ? st.game.settings.theme : localSkin);
  const S = () => SKINS[skinNow()];
  const ico = (r) => S().icons[r] || ROLE[r].icon;

  // ---------- profile pictures ----------
  const AV_KEY = 'mafia.avatar.v1';
  let myAvatar = (() => { try { return localStorage.getItem(AV_KEY) || null; } catch { return null; } })();
  let avatars = {};   // playerId -> 'p:N' | data:image/...
  const avOf = (id, name) => Art.avatar(avatars[id], name);
  const LW_KEY = 'mafia.lastwords.v1';
  let myLastWords = (() => { try { return localStorage.getItem(LW_KEY) || null; } catch { return null; } })();
  let lastWords = {};   // playerId -> recorded clip (data: URL), played when they die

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
    $('#loginBtn').innerHTML = m === 'create' ? `${IC.create}Create game` : `${IC.join}Join game`;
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
      if (mode === 'create') emit('settings', { theme: localSkin });
      if (res.rejoined) toast(`Welcome back, ${res.name}!`);
      sendAvatar();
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
    fxSeen = -1;
    avatars = {};
    lastWords = {};
    fxQueue.length = 0;
    $('#fxRoot').innerHTML = '';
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
      sendAvatar();
    });
  });
  socket.on('disconnect', () => { if (inGame) $('#connBar').classList.remove('hidden'); });
  socket.on('connect_error', () => {
    if (inGame) $('#connBar').classList.remove('hidden');
    else if (session) showLogin('Connecting to the server… (a free server can take up to a minute to wake up)');
  });
  socket.on('kicked', ({ reason }) => leaveToLogin(reason));
  socket.on('ended', ({ reason }) => leaveToLogin(reason));

  socket.on('lastwords', (map) => { lastWords = map || {}; });
  socket.on('lastword', ({ id, clip }) => { if (clip) lastWords[id] = clip; else delete lastWords[id]; });
  socket.on('avatars', (map) => { avatars = map || {}; if (st) { renderPlayers(); renderChat(); } });
  socket.on('avatar', ({ id, avatar }) => {
    if (avatar) avatars[id] = avatar; else delete avatars[id];
    if (st) { renderPlayers(); renderChat(); }
  });

  let lastChecks = -1;
  socket.on('state', (s) => {
    const prevVote = st && st.votes ? st.votes[st.me.id] : undefined;
    st = s;
    const nChecks = (s.checks || []).length;
    if (lastChecks >= 0 && nChecks > lastChecks && s.game.phase === 'night') Sfx.moment('detective');
    lastChecks = nChecks;
    if (s.votes && s.votes[s.me.id] && s.votes[s.me.id] !== prevVote) Sfx.play('ding');
    clockOffset = s.serverNow - Date.now();
    render();
    Voice.update(s.voice, s.me.id);
  });

  socket.on('chat:sync', (c) => { chat = c; watchFx(c.town || []); renderChat(true); });
  socket.on('chat:new', (m) => {
    const list = (chat[m.ch] ||= []);
    if (list.some((x) => x.id === m.id)) return;   // already received via chat:sync
    list.push(m);
    if (chat[m.ch].length > 200) chat[m.ch].shift();
    if (m.ch === 'town') watchFx([m]);
    if (m.type === 'msg' && sfxIdOf(m.text)) Sfx.play(sfxIdOf(m.text));
    const visible = m.ch === tab && (view === 'chat' || window.innerWidth > 860);
    if (!visible && m.type === 'msg') unread[m.ch]++;
    renderChat(m.from === st?.me?.id);
  });

  Voice.init(socket, renderVoice, toast);

  // ---------- render ----------
  function render() {
    if (!st) return;
    const { game, me } = st;
    applySkin();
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
        <div class="ri">${ico(me.role)}</div>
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
        <div class="sub">${me.isHost ? 'Start a new game, or close the game to delete it now. Otherwise it is deleted in 15 minutes.' : 'The host can start a new game or close it. Otherwise it is deleted in 15 minutes.'}</div>`;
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
    const timed = ['night', 'day', 'vote'].includes(game.phase);
    if (timed && (game.settings.reveal || 'none') !== 'none' && game.deadMafia + game.deadTown > 0) {
      const left = Math.max(0, game.counts.mafia - game.deadMafia);
      html += `<div class="tally"><span class="tag mafia">💀 ${game.deadMafia} Mafia dead</span><span class="tag innocent">💀 ${game.deadTown} Town dead</span><span class="tag">🔪 ${left} Mafia still out there</span></div>`;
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
          <label class="wide">When someone dies, show <select data-k="reveal"><option value="team">Mafia or Town</option><option value="none">Nothing (keep it secret)</option><option value="role">Their exact role</option></select></label>
        </div>
        <div class="roles-sum" id="rolesSum"></div>
        <div class="lobby-actions" id="lobbyActions"></div>`;
      panel.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('change', () => {
        const v = el.type === 'checkbox' ? el.checked : el.dataset.k === 'reveal' ? el.value : Number(el.value);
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
      else if (el.dataset.k === 'reveal') el.value = v || 'none';
      else {
        if (![...el.options].some((o) => Number(o.value) === v)) el.add(new Option(fmtSec(v), v));
        el.value = String(v);
      }
    });
    $('#setupWho').textContent = me.isHost ? 'You are the host' : 'Host decides';
    const c = game.counts;
    const n = st.players.length;
    const chips = [`${ico('mafia')} ${c.mafia} Mafia`];
    if (c.doctor) chips.push(`${ico('doctor')} 1 Doctor`);
    if (c.detective) chips.push(`${ico('detective')} 1 Detective`);
    chips.push(`${ico('villager')} ${Math.max(0, c.villager)} Villager${c.villager === 1 ? '' : 's'}`);
    $('#rolesSum').innerHTML = `With ${n} player${n === 1 ? '' : 's'}: ${chips.map((x) => `<span>${x}</span>`).join('')}`;
    const okCount = n >= game.minPlayers && c.mafia < n - c.mafia && c.villager >= 0;
    $('#lobbyActions').innerHTML = me.isHost
      ? `<button class="btn primary big" id="startBtn" ${okCount ? '' : 'disabled'}>${IC.play}Start game</button>`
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
    if (window.DEMO_MODE) html += '<button class="btn sm primary" data-h="restart">↺ Restart</button>';
    if (game.phase === 'ended') {
      html += '<button class="btn sm ghost" data-h="close">🛑 Close game for everyone</button>';
      html += '<button class="btn sm primary" data-h="again">🔁 New game, same players</button>';
    }
    bar.innerHTML = html;
    bar.querySelectorAll('[data-h]').forEach((btn) => btn.addEventListener('click', () => {
      const a = btn.dataset.h;
      if (a === 'restart') { fxQueue.length = 0; $('#fxRoot').innerHTML = ''; emit('demoRestart'); return; }
      if (a === 'close') {
        if (confirm('Close this game for everyone? All players are sent out and the game data is deleted.')) emit('close');
        return;
      }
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
      if (!p.alive && !p.team) tags.push('💀 out');
      let roleTag = '';
      if (!p.alive && p.team && game.phase !== 'ended') roleTag += p.team === 'mafia' ? '<span class="tag mafia">💀 Mafia</span>' : '<span class="tag innocent">💀 Town</span>';
      if (p.role && (!isMe || game.phase === 'ended')) roleTag += `<span class="tag ${p.role}">${ico(p.role)} ${ROLE[p.role].label}</span>`;
      if (p.id in checks && game.phase !== 'ended') roleTag += checks[p.id] ? '<span class="tag mafia">🕵️ MAFIA</span>' : '<span class="tag innocent">🕵️ innocent</span>';
      let sub = '';
      if (mafiaPicks[p.id]) sub = `🔪 ${esc(mafiaPicks[p.id].join(', '))}`;
      if (voters[p.id]) sub = `🗳️ ${esc(voters[p.id].join(', '))}`;
      const target = (night && (night.save === p.id || night.check === p.id || (night.kills && night.kills[me.id] === p.id))) || votes?.[me.id] === p.id;
      return `<li class="pl ${p.alive ? '' : 'dead'} ${isMe ? 'me' : ''} ${target ? 'target' : ''}">
        <div class="av ${p.connected ? 'on' : ''}" style="--h:${hue(p.name)}" ${isMe ? 'data-myav title="Change your picture"' : ''}>${avOf(p.id, p.name)}</div>
        <div class="info">
          <div class="nm">${esc(p.name)}</div>
          <div class="meta">${tags.map(esc).join(' · ')} ${roleTag}</div>
          ${sub ? `<div class="meta">${sub}</div>` : ''}
        </div>
        ${tally[p.id] ? `<span class="votes-n">${tally[p.id]}</span>` : ''}
        ${actionFor(p)}
      </li>`;
    }).join('');

    const mine = $('#players [data-myav]');
    if (mine) mine.onclick = openAv;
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
    if (game.phase === 'vote' && !isMe) return btn('vote', votes?.[me.id] === p.id ? `${IC.check}Voted` : `${IC.vote}Vote`, votes?.[me.id] === p.id);
    return '';
  }

  function renderExtra() {
    const { game, me, votes } = st;
    const el = $('#extraActions');
    let html = '';
    if (me.alive && game.phase === 'day') {
      const mine = st.players.find((p) => p.id === me.id)?.ready;
      html = `<button class="btn ${mine ? 'sel' : 'primary'}" id="readyBtn">${IC.check}${mine ? 'Ready (tap to undo)' : 'Ready to vote'} · ${game.readyCount}/${game.aliveCount}</button>`;
    }
    if (me.alive && game.phase === 'vote') {
      const skipN = Object.values(votes || {}).filter((v) => v === 'skip').length;
      const voted = Object.keys(votes || {}).length;
      html = `<button class="btn ${votes?.[me.id] === 'skip' ? 'sel' : ''}" id="skipBtn">${IC.cross}Skip vote${skipN ? ` (${skipN})` : ''}</button>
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
  let lastTickS = -1;
  function tickTimer() {
    const t = $('#timer');
    if (!st || !st.game.phaseEndsAt) { t.textContent = ''; t.classList.remove('low'); return; }
    const s = Math.max(0, Math.ceil((st.game.phaseEndsAt - (Date.now() + clockOffset)) / 1000));
    if (s !== lastTickS) { lastTickS = s; if (s > 0 && s <= 5) Sfx.moment('tick'); }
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
      if (m.type === 'sys') return `<div class="m sys ${/Morning|voted out|wins/.test(m.text) ? 'hot' : ''}">${esc(reword(m.text))}</div>`;
      const mine = m.from === st.me.id;
      const time = new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const big = sfxIdOf(m.text) ? 'sfx' : isEmojiOnly(m.text) ? 'big' : '';
      return `<div class="m ${mine ? 'mine' : ''} ${big}" ${big === 'sfx' ? `data-sfx="${esc(m.text)}"` : ''} style="--h:${hue(m.name)}"><b><span class="mav">${avOf(m.from, m.name)}</span>${esc(m.name)}</b>${esc(m.text)}${big ? '' : `<time>${time}</time>`}</div>`;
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
    $$('#quick button[data-e], #quick button[data-s], #sfxPanel button').forEach((b) => { b.disabled = !can; });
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
    vb.innerHTML = `${IC.mic}<span class="tiny">${v.enabled ? 'Leave' : 'Voice'}</span>`;
    vb.title = v.enabled ? 'Leave voice' : 'Join voice';
    mb.classList.toggle('hidden', !v.enabled || !v.hasMic);
    mb.classList.toggle('off', v.muted);
    mb.innerHTML = v.muted ? `${IC.micOff}<span class="tiny">Muted</span>` : `${IC.mic}<span class="tiny">Mic on</span>`;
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
    if (a === 'theme') openSkins();
    if (a === 'avatar') openAv();
    if (a === 'sound') {
      Sfx.on = !Sfx.on;
      try { localStorage.setItem(SFX_KEY, Sfx.on ? 'on' : 'off'); } catch {}
      $('#soundToggle').textContent = Sfx.on ? '🔊 Sounds: on' : '🔇 Sounds: off';
      if (Sfx.on) Sfx.play('ding');
    }
    if (a === 'lastwords') openAv();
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

  // ---------- themes: apply, pick ----------
  function applySkin(force) {
    const name = skinNow();
    if (name === appliedSkin && !force) return;
    appliedSkin = name;
    const sk = SKINS[name];
    document.body.dataset.skin = name;
    Sfx.setSkin(name);
    $('#scene').innerHTML = Art.scene(name);
    $('#brandEmoji').textContent = sk.emoji;
    $('#tagline').textContent = sk.tag;
    $('#floaters').innerHTML = sk.floaters.length ? Array.from({ length: 14 }, (_, i) => {
      const e = sk.floaters[i % sk.floaters.length];
      const st2 = `left:${(i * 7.3 + Math.random() * 6) % 100}%;--fs:${22 + Math.round(Math.random() * 26)}px;--dur:${24 + Math.random() * 22}s;--delay:${-Math.random() * 40}s;--rot:${Math.round(Math.random() * 160 - 80)}deg`;
      return `<span style="${st2}">${e}</span>`;
    }).join('') : '';
    $('#sfxRow').innerHTML = Sfx.QUICK.map((id) => `<button type="button" data-s="${id}" title="${esc(Sfx.LABEL[id])}: everyone hears it">${Sfx.LABEL[id].split(' ')[0]}</button>`).join('');
    $('#reacts').innerHTML = sk.react.map((e) => `<button type="button" data-e="${e}" title="Send ${e}">${e}</button>`).join('');
    const sel = $('#skinSelect');
    if (!sel.options.length) sel.innerHTML = SKIN_ORDER.map((k) => `<option value="${k}">${SKINS[k].emoji} ${SKINS[k].name}${k === 'godfather' ? ' (default)' : ''}</option>`).join('');
    sel.value = name;
    renderSkinGrid();
    if (st) { render(); renderChat(); }
  }

  function renderSkinGrid() {
    const canPick = !st || st.me.isHost;
    $('#skinNote').textContent = !st ? 'Your pick is used when you create a game.' : canPick ? 'You are the host: everyone sees the theme you pick.' : 'The host picks the theme for everyone.';
    $('#skinGrid').innerHTML = SKIN_ORDER.map((k) => [k, SKINS[k]]).map(([k, v]) => `
      <button type="button" class="skin-card ${k === skinNow() ? 'on' : ''}" data-skin="${k}" ${canPick ? '' : 'disabled'}>
        <span class="se">${v.emoji}</span><b>${v.name}</b><small>${esc(v.blurb)}</small>
        <span class="sw">${v.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
      </button>`).join('');
  }

  function pickSkin(k) {
    if (!SKINS[k]) return;
    if (st) {
      if (!st.me.isHost) return toast('The host picks the theme for everyone.');
      emit('settings', { theme: k });
    } else {
      localSkin = k;
      try { localStorage.setItem(SKIN_KEY, k); } catch {}
      applySkin(true);
    }
  }
  function openSkins() { renderSkinGrid(); $('#skins').classList.remove('hidden'); }
  $('#skinSelect').addEventListener('change', (e) => pickSkin(e.target.value));
  $('#skinGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-skin]'); if (b) { pickSkin(b.dataset.skin); $('#skins').classList.add('hidden'); } });
  $('#skins').addEventListener('click', (e) => { if (e.target.id === 'skins' || e.target.hasAttribute('data-close')) $('#skins').classList.add('hidden'); });

  // ---------- quick emoji reactions ----------
  // quick row above the chat box: sound buttons, the full sound menu, emoji reactions
  const sendText = (text) => { if (st && st.chat.write[tab]) emit('chat', { channel: tab, text }); };
  $('#quick').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'sfxMore') { toggleSfxPanel(); return; }
    if (b.dataset.s) sendText(Sfx.LABEL[b.dataset.s]);
    else if (b.dataset.e) sendText(b.dataset.e);
  });
  function toggleSfxPanel(force) {
    const p = $('#sfxPanel');
    const show = force ?? p.classList.contains('hidden');
    if (show && !p.dataset.built) {
      p.innerHTML = Sfx.LIB.map(([cat, items]) => `<h4>${esc(cat)}</h4><div class="sfx-grid">${items.map(([id, label]) => `<button type="button" data-s="${id}">${esc(label)}</button>`).join('')}</div>`).join('')
        + '<p class="muted sfx-note">Everyone in the game hears what you send. Turn sounds off under ☰.</p>';
      p.dataset.built = '1';
      renderChatInput();
    }
    p.classList.toggle('hidden', !show);
    $('#sfxMore').classList.toggle('on', show);
  }
  $('#sfxPanel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    sendText(Sfx.LABEL[b.dataset.s]);
    toggleSfxPanel(false);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#sfxPanel, #sfxMore')) toggleSfxPanel(false); });
  // tap a sound message to hear it again
  $('#chatLog').addEventListener('click', (e) => {
    const m = e.target.closest('[data-sfx]');
    const id = m && sfxIdOf(m.dataset.sfx);
    if (!id) return;
    Sfx.play(id);
    m.classList.remove('playing'); void m.offsetWidth; m.classList.add('playing');
  });
  function isEmojiOnly(t) { return t.length <= 12 && /^[\p{Extended_Pictographic}‍️\s]+$/u.test(t); }

  // ---------- themed wording of game messages ----------
  function reword(text) {
    let t = text;
    for (const [re, to] of S().say) t = t.replace(re, to);
    return t;
  }

  // ---------- pop-up moments ----------
  let fxSeen = -1;           // highest message id already considered
  const fxQueue = [];
  let fxBusy = false;
  const revealed = {};   // player name -> 'mafia' | 'town' | role label, from the reveal messages
  function watchFx(msgs) {
    for (const m of msgs) {
      if (m.type !== 'sys') continue;
      let r;
      if ((r = m.text.match(/^🔪 (.+) was Mafia/))) revealed[r[1]] = 'mafia';
      else if ((r = m.text.match(/^🏘️ (.+) was Town/))) revealed[r[1]] = 'town';
      else if ((r = m.text.match(/^🪦 (.+) was the (.+)\.$/))) revealed[r[1]] = r[2];
    }
    const fresh = msgs.filter((m) => m.type === 'sys' && m.id > fxSeen);
    if (fxSeen < 0) { fxSeen = Math.max(0, ...msgs.map((m) => m.id)); return; }   // don't replay history on join
    for (const m of fresh) {
      fxSeen = Math.max(fxSeen, m.id);
      const t = m.text;
      let k = null; let n = '';
      if (/^🌙 Night \d+/.test(t)) { k = 'night'; if (/^🌙 Night 1\./.test(t)) n = '#first'; }
      else if ((n = (t.match(/Morning\. (.+) was killed/) || [])[1])) k = 'kill';
      else if (/Nobody died last night/.test(t)) k = 'safe';
      else if ((n = (t.match(/The town voted out (.+)\.$/) || [])[1])) k = 'out';
      else if (/No one was voted out/.test(t)) k = 'none';
      else if (/Town wins/.test(t)) k = 'town';
      else if (/Mafia wins/.test(t)) k = 'mafia';
      if (k) fxQueue.push([k, n || '']);
    }
    while (fxQueue.length > 2) fxQueue.shift();
    playFx();
  }

  function playFx() {
    if (fxBusy || !fxQueue.length) return;
    fxBusy = true;
    const [k, n] = fxQueue.shift();
    const sk = S();
    const [emo, title, sub] = sk.fx[k];
    const isMe = st && n && n === st.me.name;
    const victim = n && st ? st.players.find((q) => q.name === n) : null;
    const vClip = victim ? lastWords[victim.id] : null;
    let spoken = '';
    if (k === 'night' && n === '#first') { Sfx.moment('deal'); setTimeout(() => Sfx.moment('night', { skin: skinNow() }), 1100); }
    else spoken = Sfx.moment({ safe: 'saved' }[k] || k, { skin: skinNow(), clip: vClip });
    const rv = (k === 'kill' || k === 'out') && n ? revealed[n] : null;
    const teamLine = rv ? (rv === 'mafia' ? `<div class="fx-team mafia">🔪 ${isMe ? 'You were' : 'They were'} Mafia!</div>`
      : rv === 'town' ? `<div class="fx-team town">🏘️ ${isMe ? 'You were' : 'They were'} Town, not Mafia</div>`
        : `<div class="fx-team town">🪦 ${isMe ? 'You were' : 'They were'} the ${esc(rv)}</div>`) : '';
    const quote = vClip && (k === 'kill' || k === 'out') ? '🎙️ Their last words…' : spoken ? `“${spoken}”` : '';
    const vAv = victim && avatars[victim.id] ? `<div class="fx-av ${k === 'kill' || k === 'out' ? 'gone' : ''}">${avOf(victim.id, victim.name)}</div>` : '';
    const who = isMe ? 'You' : n;
    const fixed = isMe ? title.replace('{n} was', 'You were').replace('{n} is', 'You are').replace('{n} has', 'You have').replace('{n}', 'You') : title.replace('{n}', who);
    const party = k === 'town' || k === 'mafia' || skinNow() === 'funny';
    const pool = sk.floaters.length ? sk.floaters : ['✨', '🎉'];
    const bits = party ? Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const r = 140 + Math.random() * 160;
      return `<span class="bit" style="--x:${Math.round(Math.cos(a) * r)}px;--y:${Math.round(Math.sin(a) * r)}px;--r:${Math.round(Math.random() * 360)}deg">${k === 'town' ? '🎉' : pool[i % pool.length]}</span>`;
    }).join('') : '';
    const root = $('#fxRoot');
    root.innerHTML = `<div class="fx" role="status"><div class="fx-box"><div class="fx-emoji-wrap"><div class="fx-emoji">${emo}</div>${vAv}</div><div class="fx-text">${esc(fixed)}</div>${teamLine}${quote ? `<div class="fx-quote">${esc(quote)}</div>` : ''}${(isMe && k === 'kill') || (isMe && k === 'out') ? '<div class="fx-sub">You can still watch, and chat in the Graveyard 👻</div>' : sub ? `<div class="fx-sub">${esc(sub)}</div>` : ''}</div>${bits}</div>`;
    if (navigator.vibrate && (k === 'kill' || k === 'out')) navigator.vibrate([60, 40, 120]);

    const box = root.firstElementChild;
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      box.classList.add('out');
      setTimeout(() => { if (root.firstElementChild === box) root.innerHTML = ''; fxBusy = false; playFx(); }, 350);
    };
    box.addEventListener('click', close);
    setTimeout(close, k === 'town' || k === 'mafia' ? 3200 : 2400);
  }

  // ---------- profile picture picker ----------
  function renderMyAv() { $('#myAvBtn').innerHTML = Art.avatar(myAvatar, $('#uname').value || session?.name || '?'); }
  function openAv() {
    $('#avGrid').innerHTML = Art.presets.map((p, i) => `
      <div class="av-cell"><button type="button" class="av-pick ${myAvatar === 'p:' + i ? 'on' : ''}" data-av="p:${i}" aria-label="${esc(p.name)}">${Art.avatar('p:' + i)}</button>${esc(p.name)}</div>`).join('');
    renderLW();
    $('#avModal').classList.remove('hidden');
  }
  function setMyAvatar(v) {
    myAvatar = v;
    try { if (v) localStorage.setItem(AV_KEY, v); else localStorage.removeItem(AV_KEY); } catch {}
    renderMyAv();
    sendAvatar();
  }
  function sendAvatar() {
    if (!session) return;
    socket.emit('avatar', { avatar: myAvatar }, () => {});
    socket.emit('lastwords', { clip: myLastWords }, () => {});
  }

  // ---------- last words: a short recording everyone hears when you die ----------
  const LW_MAX = 60000;   // bytes of audio, about 4-5 seconds
  let rec = null;
  function renderLW() {
    const has = !!myLastWords;
    $('#lwState').textContent = rec ? '🔴 Recording… tap Stop when done (4 s max)' : has ? '✅ Saved. Plays to everyone when you die.' : 'None yet. Without one, you get a cartoon scream.';
    $('#lwRec').textContent = rec ? '■ Stop' : (has ? '🎙️ Record again' : '🎙️ Record (4 s)');
    $('#lwPlay').disabled = !has;
    $('#lwDel').disabled = !has;
  }
  function blobToData(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }); }
  async function saveClip(blob) {
    if (!blob || !blob.size) return;
    if (blob.size > LW_MAX) return toast('That clip is too long. Keep it to about 4 seconds.', true);
    const data = await blobToData(blob);
    myLastWords = data;
    try { localStorage.setItem(LW_KEY, data); } catch {}
    sendAvatar();
    renderLW();
    toast('Last words saved 🎙️');
  }
  $('#lwRec').addEventListener('click', async () => {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
      rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const b = new Blob(chunks, { type: rec.mimeType }); rec = null; saveClip(b); renderLW(); };
      rec.start();
      setTimeout(() => { if (rec && rec.state === 'recording') rec.stop(); }, 4000);
      renderLW();
    } catch {
      rec = null;
      toast('No microphone here. Use "Upload a clip" instead.', true);
      renderLW();
    }
  });
  $('#lwFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) saveClip(f); });
  $('#lwPlay').addEventListener('click', () => { if (myLastWords) Sfx.clip(myLastWords); });
  $('#lwDel').addEventListener('click', () => { myLastWords = null; try { localStorage.removeItem(LW_KEY); } catch {} sendAvatar(); renderLW(); });
  $('#avGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-av]');
    if (!b) return;
    setMyAvatar(b.dataset.av);
    $$('#avGrid .av-pick').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#avNone').addEventListener('click', () => { setMyAvatar(null); $$('#avGrid .av-pick').forEach((x) => x.classList.remove('on')); });
  $('#avModal').addEventListener('click', (e) => { if (e.target.id === 'avModal' || e.target.hasAttribute('data-close')) $('#avModal').classList.add('hidden'); });
  $('#myAvBtn').addEventListener('click', openAv);
  $('#uname').addEventListener('input', () => { if (!myAvatar) renderMyAv(); });

  // Photo: crop to a square, shrink to 112 px and compress, so it's tiny to send.
  async function usePhoto(file) {
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = c.height = 112;
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 112, 112);
      URL.revokeObjectURL(url);
      setMyAvatar(c.toDataURL('image/jpeg', 0.8));
      $$('#avGrid .av-pick').forEach((x) => x.classList.remove('on'));
      $('#avModal').classList.add('hidden');
      toast('Looking good! 📸');
    } catch {
      toast('That photo couldn\'t be read. Try another one.', true);
    }
  }
  $('#avCam').addEventListener('change', (e) => { usePhoto(e.target.files[0]); e.target.value = ''; });
  $('#avFile').addEventListener('change', (e) => { usePhoto(e.target.files[0]); e.target.value = ''; });

  $('#voiceBtn').innerHTML = `${IC.mic}<span class="tiny">Voice</span>`;
  $('#menuBtn').innerHTML = IC.menu;
  $('#soundToggle').textContent = Sfx.on ? '🔊 Sounds: on' : '🔇 Sounds: off';
  renderMyAv();
  applySkin(true);
  if (!session) showLogin();
})();
