/**
 * Voice chat: peer-to-peer WebRTC audio between players in the same voice room.
 * The server decides who is in which room (town by day, Mafia-only at night,
 * nobody else at night) and only relays signaling between allowed pairs.
 * When a player's room changes, every connection is torn down and rebuilt,
 * so audio can never leak from one channel into another.
 */
window.Voice = (() => {
  let socket = null;
  let myId = null;
  let onStatus = () => {};
  let toast = () => {};
  let enabled = false;     // currently in voice
  let wanted = false;      // user wants voice (survives reconnects)
  let muted = false;
  let stream = null;       // local microphone
  let ice = null;          // ICE servers from /api/ice
  let cur = { room: null, canSpeak: false, ver: -1 };
  const peers = new Map(); // peerId -> { pc, ver, audio, pending, offerer }

  const sink = () => document.getElementById('audioSink');

  function init(s, statusCb, toastFn) {
    socket = s;
    onStatus = statusCb;
    toast = toastFn;
    socket.on('voice:signal', onSignal);
    // Mobile browsers block audio until a tap; retry playback on every tap.
    document.addEventListener('click', () => {
      for (const e of peers.values()) if (e.audio && e.audio.paused) e.audio.play().catch(() => {});
    }, true);
  }

  async function getIce() {
    if (ice) return ice;
    try { ice = await (await fetch('/api/ice')).json(); } catch { ice = [{ urls: 'stun:stun.l.google.com:19302' }]; }
    return ice;
  }

  async function enable() {
    if (enabled) return;
    if (!window.RTCPeerConnection || !navigator.mediaDevices) {
      toast('Voice is not supported in this browser.', true);
      return;
    }
    wanted = true;
    await getIce();
    if (!stream) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
      } catch {
        stream = null;
        toast('No microphone access. You can listen, but others won\'t hear you.', true);
      }
    }
    applyMute();
    enabled = true;
    socket.emit('voice:on', { mic: !!stream });
    status();
  }

  function disable() {
    wanted = false;
    enabled = false;
    closeAll();
    cur = { room: null, canSpeak: false, ver: -1 };
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (socket && socket.connected) socket.emit('voice:off', {});
    status();
  }

  /** After a reconnect the server forgets voice; join again if the user had it on. */
  function rejoin() {
    closeAll();
    cur = { room: null, canSpeak: false, ver: -1 };
    if (wanted) { enabled = false; enable(); }
  }

  function toggleMute() { muted = !muted; applyMute(); status(); }
  function applyMute() { if (stream) stream.getAudioTracks().forEach((t) => { t.enabled = !muted; }); }

  /** Called with state.voice on every state update. */
  function update(v, me) {
    myId = me;
    if (!enabled) return;
    if (!v || !v.room) {
      closeAll();
      cur = { room: null, canSpeak: false, ver: v ? v.ver : -1 };
      status();
      return;
    }
    if (v.room !== cur.room || v.ver !== cur.ver || v.canSpeak !== cur.canSpeak) {
      closeAll();
      cur = { room: v.room, canSpeak: v.canSpeak, ver: v.ver };
    }
    const want = new Map(v.peers.map((p) => [p.id, p]));
    for (const [id, e] of [...peers]) if (!want.has(id) || want.get(id).ver !== e.ver) close(id);
    for (const p of v.peers) if (!peers.has(p.id)) create(p);
    status();
  }

  function create(p) {
    const pc = new RTCPeerConnection({ iceServers: ice || [] });
    const e = { id: p.id, ver: p.ver, pc, pending: [], audio: null, offerer: myId < p.id };
    peers.set(p.id, e);
    pc.onicecandidate = (ev) => { if (ev.candidate) send(e, { candidate: ev.candidate.toJSON() }); };
    pc.ontrack = (ev) => {
      if (!e.audio) {
        const a = document.createElement('audio');
        a.autoplay = true;
        a.playsInline = true;
        a.setAttribute('playsinline', '');
        sink().appendChild(a);
        e.audio = a;
      }
      e.audio.srcObject = ev.streams[0] || new MediaStream([ev.track]);
      e.audio.play().catch(() => toast('Tap anywhere to hear voice chat.'));
    };
    pc.onconnectionstatechange = () => {
      status();
      if (pc.connectionState === 'failed' && e.offerer && peers.get(e.id) === e) makeOffer(e, true);
    };
    if (e.offerer) {
      if (cur.canSpeak && stream) stream.getAudioTracks().forEach((t) => pc.addTrack(t, stream));
      else pc.addTransceiver('audio', { direction: 'recvonly' });
      makeOffer(e, false);
    }
  }

  async function makeOffer(e, restart) {
    try {
      const offer = await e.pc.createOffer(restart ? { iceRestart: true } : undefined);
      await e.pc.setLocalDescription(offer);
      send(e, { sdp: e.pc.localDescription.toJSON() });
    } catch (err) { console.warn('voice offer', err); }
  }

  function send(e, data) {
    socket.emit('voice:signal', { to: e.id, fromVer: cur.ver, toVer: e.ver, data });
  }

  async function onSignal({ from, fromVer, toVer, data }) {
    if (!enabled || toVer !== cur.ver) return;
    const e = peers.get(from);
    if (!e || e.ver !== fromVer) return;
    const pc = e.pc;
    try {
      if (data.sdp) {
        if (data.sdp.type === 'offer' && pc.signalingState !== 'stable') return;
        await pc.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') {
          const sending = pc.getSenders().some((s) => s.track);
          if (cur.canSpeak && stream && !sending) stream.getAudioTracks().forEach((t) => pc.addTrack(t, stream));
          await pc.setLocalDescription(await pc.createAnswer());
          send(e, { sdp: pc.localDescription.toJSON() });
        }
        for (const c of e.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
        else e.pending.push(data.candidate);
      }
    } catch (err) { console.warn('voice signal', err); }
  }

  function close(id) {
    const e = peers.get(id);
    if (!e) return;
    peers.delete(id);
    try { e.pc.close(); } catch {}
    if (e.audio) { e.audio.srcObject = null; e.audio.remove(); }
  }
  function closeAll() { for (const id of [...peers.keys()]) close(id); }

  function status() {
    let connected = 0;
    for (const e of peers.values()) if (e.pc.connectionState === 'connected') connected++;
    onStatus({ enabled, wanted, muted, hasMic: !!stream, room: cur.room, canSpeak: cur.canSpeak, peers: peers.size, connected });
  }

  return {
    init, enable, disable, rejoin, update, toggleMute,
    get enabled() { return enabled; },
    get wanted() { return wanted; },
  };
})();
