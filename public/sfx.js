/**
 * Sound engine for the game. Real recordings (voices, screams, gunshots) live in
 * /sfx (see sfx/CREDITS.md for sources and licences); everything else is
 * generated in code with Web Audio and a small room echo. Each theme has its own
 * voice actor: Mobster, British, Default or Singer. Players can also record
 * their own "last words", which play when they die.
 *
 * Sfx.play(id)          one sound from the library
 * Sfx.moment(kind, o)   a full game moment: night | kill | saved | out | none | town | mafia | deal | detective | tick
 * Sfx.clip(dataUrl)     play a recorded clip (someone's last words)
 * Sfx.LIB               the library, by category, for the chat sound menu
 */
window.Sfx = (() => {
  'use strict';
  let C = null;
  let master;
  let verbIn;
  let NOISE;
  let vol = 0.85;
  let on = true;
  const R = Math.random;

  function ctx() {
    if (!C) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      C = new AC();
      const comp = C.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.003;
      master = C.createGain(); master.gain.value = vol; master.connect(comp).connect(C.destination);
      const verb = C.createConvolver(); verb.buffer = impulse(2.4, 2.8);
      verbIn = C.createGain(); verbIn.gain.value = 0.4; verbIn.connect(verb).connect(master);
      NOISE = C.createBuffer(1, C.sampleRate * 3, C.sampleRate);
      const d = NOISE.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1;
    }
    if (C.state === 'suspended') C.resume().catch(() => {});
    return C;
  }
  // Browsers only allow sound after a tap: unlock on the first one.
  let warmed = false;
  document.addEventListener('pointerdown', () => { if (ctx() && !warmed) { warmed = true; preload(); } }, { capture: true });

  function impulse(sec, decay) {
    const len = Math.floor(C.sampleRate * sec);
    const b = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (R() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  function out(node, wet = 0.2, pan = 0, panTo) {
    let n = node;
    if (pan || panTo !== undefined) {
      const p = C.createStereoPanner();
      p.pan.setValueAtTime(pan, C.currentTime);
      if (panTo !== undefined) p.pan.linearRampToValueAtTime(panTo, C.currentTime + 1.2);
      n.connect(p); n = p;
    }
    n.connect(master);
    if (wet) { const g = C.createGain(); g.gain.value = wet; n.connect(g).connect(verbIn); }
  }
  function envelope(g, t, dur, gain, a, hold) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + a);
    if (hold) g.gain.setValueAtTime(gain, t + Math.max(a, dur * hold));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function freqPath(param, t, o, dur) {
    if (o.pts) { param.setValueAtTime(o.pts[0][1], t); for (const [at, f] of o.pts.slice(1)) param.exponentialRampToValueAtTime(f, t + at); }
    else { param.setValueAtTime(o.f || 440, t); if (o.f2) param.exponentialRampToValueAtTime(o.f2, t + dur); }
  }
  function vibrato(param, t, dur, o) {
    if (!o.vib) return;
    const l = C.createOscillator(); const lg = C.createGain();
    l.frequency.value = o.vibRate || 5.5;
    lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(o.vib, t + (o.vibDelay ?? 0.15));
    l.connect(lg).connect(param); l.start(t); l.stop(t + dur + 0.05);
  }
  function noise(t, dur, o = {}) {
    const s = C.createBufferSource(); s.buffer = NOISE; s.loop = true;
    const f = C.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    f.Q.value = o.q || 1;
    const g = C.createGain(); envelope(g, t, dur, o.gain ?? 0.5, o.a ?? 0.002, o.hold);
    s.connect(f).connect(g); out(g, o.wet ?? 0.2, o.pan || 0, o.panTo);
    s.start(t, R() * 2); s.stop(t + dur + 0.05);
  }
  function tone(t, dur, o = {}) {
    const osc = C.createOscillator(); osc.type = o.type || 'sine';
    freqPath(osc.frequency, t, o, dur);
    osc.detune.value = o.detune || 0;
    vibrato(osc.frequency, t, dur, o);
    let node = osc;
    for (const fo of o.filters || (o.filter ? [o.filter] : [])) {
      const fl = C.createBiquadFilter(); fl.type = fo.type || 'lowpass'; fl.frequency.setValueAtTime(fo.f, t);
      if (fo.f2) fl.frequency.exponentialRampToValueAtTime(fo.f2, t + (fo.at || dur));
      fl.Q.value = fo.q || 1; node.connect(fl); node = fl;
    }
    if (o.drive) {
      const ws = C.createWaveShaper(); const k = o.drive; const n = 1024; const c = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
      ws.curve = c; node.connect(ws); node = ws;
    }
    const g = C.createGain(); envelope(g, t, dur, o.gain ?? 0.3, o.a ?? 0.005, o.hold);
    node.connect(g); out(g, o.wet ?? 0.2, o.pan || 0);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  // A wordless voice: a sawtooth "throat" through vowel filters, with a pitch curve that carries the emotion.
  const VOWEL = {
    ah: [[800, 6, 1], [1150, 7, 0.55], [2900, 10, 0.2]], oo: [[330, 7, 1], [870, 8, 0.4], [2400, 10, 0.1]],
    oh: [[520, 6, 1], [880, 7, 0.5], [2600, 10, 0.12]], ee: [[280, 7, 1], [2250, 9, 0.5], [3000, 10, 0.25]], mm: [[250, 5, 1], [1100, 9, 0.08]],
  };
  function vox(t, dur, o) {
    const osc = C.createOscillator(); osc.type = 'sawtooth';
    freqPath(osc.frequency, t, o, dur);
    vibrato(osc.frequency, t, dur, { vibDelay: 0.25, ...o });
    let src = osc;
    if (o.growl) {   // rough throat: fast wobble in volume
      const am = C.createGain(); am.gain.value = 0.6;
      const l = C.createOscillator(); const lg = C.createGain(); l.frequency.value = o.growl; lg.gain.value = 0.4;
      l.connect(lg).connect(am.gain); osc.connect(am); l.start(t); l.stop(t + dur + 0.05); src = am;
    }
    const sum = C.createGain();
    for (const [f, q, a] of VOWEL[o.vowel || 'ah']) {
      const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (o.shift || 1); bp.Q.value = q;
      const g = C.createGain(); g.gain.value = a * 3; src.connect(bp).connect(g).connect(sum);
    }
    const g = C.createGain(); envelope(g, t, dur, o.gain ?? 0.2, o.a ?? 0.06, o.hold ?? 0.75);
    sum.connect(g); out(g, o.wet ?? 0.35, o.pan || 0);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  // ---------- recorded clips ----------
  const BASE = window.SFX_BASE || '/sfx/';
  const buffers = new Map();
  const loading = new Map();
  function load(path) {
    if (buffers.has(path)) return Promise.resolve(buffers.get(path));
    if (loading.has(path)) return loading.get(path);
    const c = ctx(); if (!c) return Promise.resolve(null);
    const p = fetch(`${BASE}${path}?v=3`)   // version tag: bump when clips change so browsers refetch
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((a) => new Promise((res, rej) => c.decodeAudioData(a, res, rej)))
      .then((b) => { buffers.set(path, b); return b; })
      .catch(() => null);
    loading.set(path, p);
    return p;
  }
  function sample(t, path, o = {}) {
    const go = (buf) => {
      if (!buf || !C) return;
      const s = C.createBufferSource(); s.buffer = buf; s.playbackRate.value = o.rate || 1;
      const g = C.createGain(); g.gain.value = o.gain ?? 1;
      s.connect(g); out(g, o.wet ?? 0.12, o.pan || 0);
      s.start(Math.max(t, C.currentTime));
    };
    const b = buffers.get(path);
    if (b) go(b); else load(path).then(go);
  }
  const PACK = { godfather: 'mobster', famiglia: 'mobster', flatcap: 'british', noir: 'default', mighty: 'default', funny: 'singer' };
  let pack = 'mobster';
  const LINE_TEXT = {
    nooo: 'Nooooo!', byebye: 'Bye bye!', solong: 'So long!', ohdear: 'Oh dear…', youllregretthat: 'You’ll regret that!', revenge: 'Revenge!', illgetyou: 'I’ll get you!',
    traitor: 'Traitor!', coward: 'Coward!', whatthe: 'What the…?!', leavemealone: 'Leave me alone!', cutitout: 'Cut it out!', justyouwait: 'Just you wait!', stupid: 'Stupid!',
    laugh: 'Mwahahaha!', oops: 'Oops!', 'uh-oh': 'Uh-oh…', hmm: 'Hmm…', nutter: 'Nutter!', boring: 'Boring…', amazing: 'Amazing!', watchit: 'Watch it!', gonnagetyou: 'Gonna get you!',
    hello: 'Hello!', drat: 'Drat!', whoopsee: 'Whoopsee!', missed: 'Missed!', victory: 'Victory!', flawless: 'Flawless!', perfect: 'Perfect!', brilliant: 'Brilliant!', ow1: 'Ow!', ooff1: 'Ooff!',
  };
  function voice(t, line) { sample(t, `voice/${pack}/${line}.mp3`, { gain: 1.15, wet: 0.1 }); return LINE_TEXT[line] || ''; }
  const FX_FILES = ['duck', 'whistle', 'kiss', 'yoohoo', 'chant', 'ugh', 'eww',
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `scream_m${i}`), ...[0, 1, 2, 3, 4].map((i) => `scream_f${i}`), ...[0, 1, 2, 3].map((i) => `huh${i}`)];
  function preload() {
    for (const f of FX_FILES) load(`fx/${f}.mp3`);
    for (const l of Object.keys(LINE_TEXT)) load(`voice/${pack}/${l}.mp3`);
  }
  const pick = (a) => a[Math.floor(R() * a.length)];

  function bell(t, o) {
    const dur = o.dur || 1.5;
    const car = C.createOscillator(); const mod = C.createOscillator(); const mg = C.createGain(); const g = C.createGain();
    car.frequency.value = o.f; mod.frequency.value = o.f * (o.ratio || 3.5);
    mg.gain.setValueAtTime(o.index || 600, t); mg.gain.exponentialRampToValueAtTime(1, t + dur);
    mod.connect(mg).connect(car.frequency); car.connect(g);
    envelope(g, t, dur, o.gain ?? 0.3, 0.003);
    out(g, o.wet ?? 0.45); car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }
  function brass(t, f, dur, o = {}) {
    for (const d of [-8, 8]) {
      tone(t, dur, { type: 'sawtooth', f, detune: d, gain: (o.gain || 0.2) / 2, a: o.a || 0.04, hold: 0.85, vib: o.vib || 0, vibRate: 5.5, vibDelay: dur * 0.4, wet: 0.35,
        filter: { type: 'lowpass', f: 300, f2: o.bright || 2400, at: 0.1, q: 1.4 } });
    }
  }

  // ---------------- the library ----------------
  const S = {
    shotgun(t) { noise(t, 0.04, { type: 'highpass', f: 1800, gain: 1.5, wet: 0.1 }); noise(t, 0.7, { type: 'lowpass', f: 2200, f2: 180, gain: 1.25, wet: 0.8 }); tone(t, 0.32, { f: 120, f2: 32, gain: 1, wet: 0.3 }); noise(t + 0.45, 0.12, { type: 'bandpass', f: 1500, q: 3, gain: 0.35 }); noise(t + 0.62, 0.1, { type: 'bandpass', f: 1100, q: 3, gain: 0.35 }); },
    gunshot(t) { noise(t, 0.03, { type: 'highpass', f: 2200, gain: 1.4, wet: 0.1 }); noise(t, 0.45, { type: 'lowpass', f: 2600, f2: 260, gain: 1.1, wet: 0.7 }); tone(t, 0.25, { f: 150, f2: 38, gain: 0.9, wet: 0.3 }); },
    tommy(t) { for (let i = 0; i < 11; i++) { const s = t + i * 0.072; noise(s, 0.02, { type: 'highpass', f: 2400, gain: 0.9, wet: 0.05 }); noise(s, 0.14, { type: 'lowpass', f: 2200, f2: 380, gain: 0.65, wet: 0.45 }); tone(s, 0.1, { f: 125 + R() * 15, f2: 48, gain: 0.5 }); } },
    thud(t) { tone(t, 0.24, { f: 95, f2: 36, gain: 1, wet: 0.15 }); noise(t, 0.14, { type: 'lowpass', f: 500, gain: 0.6 }); },
    bonk(t) { tone(t, 0.4, { type: 'triangle', f: 640, f2: 360, gain: 0.7 }); tone(t, 0.3, { f: 1280, f2: 700, gain: 0.18 }); noise(t, 0.03, { type: 'bandpass', f: 2600, q: 2, gain: 0.6 }); tone(t + 0.05, 0.5, { f: 300, gain: 0.15, vib: 40, vibRate: 14, vibDelay: 0.02 }); },
    slide(t) { tone(t, 1.15, { f: 1650, f2: 170, gain: 0.28, a: 0.06, hold: 0.8, vib: 22, vibRate: 6.5 }); noise(t, 1.15, { type: 'bandpass', f: 1650, f2: 170, q: 9, gain: 0.05 }); },
    splat(t) { noise(t, 0.45, { type: 'lowpass', f: 1400, f2: 140, gain: 1.1, wet: 0.3 }); tone(t, 0.25, { f: 230, f2: 55, gain: 0.7 }); for (let i = 0; i < 6; i++) tone(t + 0.06 + R() * 0.35, 0.07, { f: 300 + R() * 300, f2: 900 + R() * 700, gain: 0.14 }); },
    trombone(t) { [311.13, 293.66, 277.18, 261.63].forEach((f, i) => brass(t + i * 0.5, f, i === 3 ? 1.6 : 0.46, { gain: 0.26, vib: i === 3 ? 7 : 0, bright: 1800 })); },
    splash(t) { noise(t, 0.55, { type: 'bandpass', f: 3600, f2: 420, q: 0.9, gain: 1, wet: 0.45 }); noise(t, 0.18, { type: 'lowpass', f: 650, gain: 0.7 }); for (let i = 0; i < 10; i++) tone(t + 0.15 + R() * 0.7, 0.08, { f: 350 + R() * 250, f2: 1000 + R() * 900, gain: 0.1 }); },
    // wordless vocals
    scream(t) { sample(t, `fx/${R() < 0.65 ? `scream_m${Math.floor(R() * 8)}` : `scream_f${Math.floor(R() * 5)}`}.mp3`, { gain: 1, wet: 0.3 }); },
    eek(t) { sample(t, `fx/scream_f${Math.floor(R() * 5)}.mp3`, { gain: 1, wet: 0.3 }); },
    groan(t) { sample(t, 'fx/ugh.mp3', { gain: 1.1, wet: 0.2 }); },
    huh(t) { sample(t, `fx/huh${Math.floor(R() * 4)}.mp3`, { gain: 1.1 }); },
    eww(t) { sample(t, 'fx/eww.mp3', { gain: 1.1 }); },
    duck(t) { sample(t, 'fx/duck.mp3', { gain: 1 }); },
    whistle(t) { sample(t, 'fx/whistle.mp3', { gain: 1 }); },
    kiss(t) { sample(t, 'fx/kiss.mp3', { gain: 1.1 }); },
    yoohoo(t) { sample(t, 'fx/yoohoo.mp3', { gain: 1.1 }); },
    chant(t) { sample(t, 'fx/chant.mp3', { gain: 0.9, wet: 0.3 }); },
    laugh(t) { voice(t, 'laugh'); },
    nooo(t) { voice(t, 'nooo'); },
    screamSynth(t) { vox(t, 1.05, { pts: [[0, 260], [0.08, 520], [0.55, 470], [1.05, 210]], vowel: 'ah', gain: 0.5, growl: 34, vib: 18, vibRate: 7, a: 0.03, hold: 0.55, wet: 0.45 }); noise(t, 0.9, { type: 'bandpass', f: 1300, f2: 700, q: 1.2, gain: 0.12, a: 0.03, hold: 0.5 }); },
    eekSynth(t) { vox(t, 0.75, { pts: [[0, 880], [0.06, 1350], [0.5, 1200], [0.75, 900]], vowel: 'ee', gain: 0.32, vib: 30, vibRate: 9, a: 0.02, hold: 0.6, wet: 0.4 }); },
    groanSynth(t) { vox(t, 1.4, { pts: [[0, 175], [0.5, 150], [1.4, 85]], vowel: 'oo', gain: 0.55, growl: 26, vib: 6, a: 0.12, hold: 0.6, wet: 0.35 }); },
    noooSynth(t) { vox(t, 1.9, { pts: [[0, 360], [0.18, 560], [1.3, 470], [1.9, 260]], vowel: 'oh', gain: 0.4, vib: 13, vibRate: 6, a: 0.06, hold: 0.7, wet: 0.55 }); vox(t, 1.9, { pts: [[0, 180], [0.18, 280], [1.3, 235], [1.9, 130]], vowel: 'oh', gain: 0.14, vib: 7, a: 0.08, wet: 0.55 }); },
    laughSynth(t) { for (let i = 0; i < 7; i++) { const s = t + 0.25 + i * 0.19; const f = 210 - i * 9; vox(s, 0.15, { pts: [[0, f * 1.15], [0.15, f]], vowel: 'ah', gain: 0.5, a: 0.01, hold: 0.4, wet: 0.6, growl: 20 }); noise(s, 0.05, { type: 'bandpass', f: 1400, gain: 0.15 }); } vox(t, 0.3, { pts: [[0, 160], [0.3, 200]], vowel: 'mm', gain: 0.45, a: 0.05, wet: 0.5 }); },
    opera(t) { vox(t, 2.3, { pts: [[0, 700], [0.2, 880], [1.8, 860], [2.3, 640]], vowel: 'oh', gain: 0.3, vib: 14, vibRate: 6.2, a: 0.15, hold: 0.7, wet: 0.6 }); vox(t, 2.3, { pts: [[0, 350], [0.2, 440], [1.8, 430], [2.3, 320]], vowel: 'oh', gain: 0.1, vib: 7, a: 0.2, wet: 0.6 }); },
    hmm(t) { vox(t, 1.3, { pts: [[0, 150], [0.7, 140], [1.3, 190]], vowel: 'mm', gain: 0.5, vib: 3, a: 0.08, hold: 0.8, wet: 0.25 }); },
    // crowd
    gasp(t) { for (let i = 0; i < 12; i++) { const f = 140 + R() * 180; vox(t + R() * 0.08, 1.3, { f, f2: f * 0.78, vowel: 'oh', gain: 0.11, a: 0.1, hold: 0.3, pan: R() * 1.6 - 0.8, wet: 0.5 }); } noise(t, 0.5, { type: 'bandpass', f: 900, q: 0.7, gain: 0.2, a: 0.05 }); },
    aww(t) { for (let i = 0; i < 12; i++) { const f = 170 + R() * 160; vox(t + R() * 0.1, 1.4, { pts: [[0, f * 1.2], [1.4, f * 0.8]], vowel: 'ah', shift: 0.85, gain: 0.09, a: 0.15, hold: 0.4, pan: R() * 1.6 - 0.8, wet: 0.5 }); } },
    boo(t) { for (let i = 0; i < 16; i++) { const f = 95 + R() * 110; vox(t + R() * 0.2, 1.9, { f, f2: f * 0.72, vowel: 'oo', gain: 0.1, a: 0.25, hold: 0.55, pan: R() * 1.6 - 0.8, wet: 0.55 }); } },
    cheer(t) { noise(t, 2.4, { type: 'bandpass', f: 1300, q: 0.55, gain: 0.38, a: 0.3, hold: 0.55, wet: 0.55 }); for (let i = 0; i < 7; i++) tone(t + 0.2 + R() * 1.2, 0.35, { f: 900 + R() * 300, f2: 1600 + R() * 500, gain: 0.05, a: 0.03, pan: R() * 1.6 - 0.8 }); for (let i = 0; i < 45; i++) noise(t + 0.1 + R() * 2, 0.03, { type: 'highpass', f: 1400 + R() * 800, gain: 0.25, pan: R() * 1.6 - 0.8 }); },
    cough(t) { [0, 0.3].forEach((d, i) => { noise(t + d, 0.2, { type: 'bandpass', f: 650 + i * 120, q: 1.1, gain: 1, a: 0.008, wet: 0.5 }); tone(t + d, 0.12, { f: 160, f2: 110, gain: 0.25 }); }); },
    shh(t) { noise(t, 1.25, { type: 'bandpass', f: 3900, q: 0.9, gain: 0.55, a: 0.18, hold: 0.65 }); },
    // funny
    rimshot(t) { noise(t, 0.16, { type: 'highpass', f: 1500, gain: 0.75, wet: 0.25 }); tone(t, 0.11, { type: 'triangle', f: 195, f2: 150, gain: 0.45 }); noise(t + 0.19, 0.2, { type: 'lowpass', f: 900, gain: 0.4 }); tone(t + 0.19, 0.25, { f: 130, f2: 95, gain: 0.55 }); noise(t + 0.42, 1.7, { type: 'highpass', f: 6500, gain: 0.38, a: 0.002, wet: 0.45 }); bell(t + 0.42, { f: 1180, ratio: 1.48, index: 1400, dur: 1.4, gain: 0.07 }); },
    airhorn(t) { [[0, 0.22], [0.3, 0.22], [0.6, 0.95]].forEach(([d, len]) => { for (const [f, dt] of [[415, 0], [418, 9], [830, -6]]) tone(t + d, len, { type: 'sawtooth', f, detune: dt, gain: f > 500 ? 0.06 : 0.12, a: 0.01, hold: 0.92, drive: 3, filter: { f: 3400 }, wet: 0.25 }); }); },
    chicken(t) { const bawk = (s, len, pts) => { tone(s, len, { type: 'sawtooth', pts, gain: 0.6, a: 0.01, filters: [{ type: 'bandpass', f: 1300, q: 2.2 }], wet: 0.2 }); noise(s, 0.04, { type: 'highpass', f: 2500, gain: 0.2 }); }; bawk(t, 0.14, [[0, 470], [0.04, 900], [0.13, 620]]); bawk(t + 0.22, 0.14, [[0, 480], [0.04, 920], [0.13, 640]]); bawk(t + 0.46, 0.5, [[0, 520], [0.08, 1050], [0.25, 980], [0.5, 520]]); },
    whoopee(t) { tone(t, 1.2, { type: 'sawtooth', pts: [[0, 110], [0.5, 90], [1.2, 62]], gain: 0.4, a: 0.02, hold: 0.55, vib: 26, vibRate: 21, vibDelay: 0.02, filter: { f: 700 } }); noise(t, 1.2, { type: 'lowpass', f: 450, gain: 0.18, hold: 0.5 }); },
    honk(t) { [0, 0.3].forEach((d) => { tone(t + d, 0.22, { type: 'square', f: 392, f2: 340, gain: 0.5, a: 0.01, hold: 0.6, filters: [{ type: 'bandpass', f: 1150, q: 1.4 }] }); tone(t + d, 0.22, { type: 'square', f: 784, f2: 680, gain: 0.12, a: 0.01, filters: [{ type: 'bandpass', f: 2200, q: 2 }] }); }); },
    violin(t) { [[880, 0.45], [784, 0.45], [698.46, 0.45], [659.25, 1.4]].reduce((s, [f, d]) => { tone(s, d, { type: 'sawtooth', f, gain: 0.22, a: 0.08, hold: 0.8, vib: 9, vibRate: 6, vibDelay: 0.1, filters: [{ type: 'bandpass', f: 2300, q: 0.9 }, { type: 'lowpass', f: 5200 }], wet: 0.55 }); return s + d * 0.95; }, t); },
    scratch(t) { tone(t, 0.45, { type: 'sawtooth', pts: [[0, 300], [0.08, 1400], [0.16, 210], [0.25, 1250], [0.34, 160], [0.45, 900]], gain: 0.25, a: 0.005, hold: 0.9, filter: { type: 'bandpass', f: 1500, q: 0.8 } }); noise(t, 0.45, { type: 'bandpass', f: 2200, q: 0.6, gain: 0.25, hold: 0.9 }); },
    kaching(t) { noise(t, 0.09, { type: 'highpass', f: 3000, gain: 0.6 }); bell(t + 0.1, { f: 2093, ratio: 2.76, index: 900, dur: 1.5, gain: 0.32 }); bell(t + 0.1, { f: 2637, ratio: 2.76, index: 700, dur: 1.3, gain: 0.2 }); },
    partyhorn(t) { tone(t, 0.75, { type: 'sawtooth', pts: [[0, 300], [0.12, 360], [0.75, 350]], gain: 0.2, hold: 0.8, vib: 30, vibRate: 26, vibDelay: 0.01, filter: { f: 2400 } }); noise(t, 0.75, { type: 'bandpass', f: 1600, q: 1, gain: 0.1, hold: 0.8 }); },
    // suspense and night
    dundun(t) { [[0, 0.24], [0.32, 0.24]].forEach(([d, len]) => [196, 261.63, 311.13].forEach((f) => brass(t + d, f, len, { gain: 0.16, a: 0.015, bright: 3000 }))); [174.61, 233.08, 277.18].forEach((f) => brass(t + 0.68, f, 1.8, { gain: 0.17, a: 0.02, vib: 5, bright: 2800 })); tone(t + 0.68, 1.5, { f: 73, f2: 62, gain: 0.65, wet: 0.4 }); },
    clockbell(t) { [0, 1.7].forEach((d) => { bell(t + d, { f: 196, ratio: 1.41, index: 320, dur: 3.4, gain: 0.55, wet: 0.8 }); bell(t + d, { f: 392, ratio: 2.01, index: 200, dur: 2.4, gain: 0.15, wet: 0.8 }); }); },
    creak(t) { let s = t; while (s < t + 1.4) { const k = (s - t) / 1.4; const rate = 35 + 55 * Math.sin(k * Math.PI) + R() * 12; noise(s, 0.01, { type: 'bandpass', f: 900, q: 14, gain: 0.5, wet: 0.4 }); noise(s, 0.01, { type: 'bandpass', f: 1750, q: 16, gain: 0.25 }); s += 1 / rate; } S.thud(t + 1.55); noise(t + 1.55, 0.4, { type: 'lowpass', f: 900, gain: 0.7, wet: 0.8 }); },
    thunder(t) { noise(t, 3.4, { type: 'lowpass', f: 420, f2: 80, gain: 1.1, a: 0.04, wet: 0.7 }); noise(t, 0.45, { type: 'bandpass', f: 1500, q: 0.7, gain: 0.5 }); },
    organ(t) { [146.83, 174.61, 220, 293.66].forEach((f) => [[1, 0.5], [2, 0.3], [3, 0.15], [4, 0.12], [8, 0.05]].forEach(([h, a]) => tone(t, 2.6, { f: f * h, gain: a * 0.09, a: 0.05, hold: 0.85, wet: 0.75 }))); },
    crickets(t) { for (const c of [0, 1]) for (let k = 0; k < 5; k++) for (let p = 0; p < 3; p++) tone(t + c * 0.27 + k * 0.55 + p * 0.062, 0.045, { f: 4300 + c * 380, gain: 0.22, a: 0.004, pan: c ? 0.6 : -0.6, wet: 0.3 }); },
    snore(t) { noise(t, 1.2, { type: 'bandpass', f: 480, f2: 700, q: 1, gain: 0.5, a: 0.6, hold: 0.5 }); tone(t, 1.2, { type: 'sawtooth', f: 42, gain: 0.14, a: 0.5, hold: 0.6, filter: { f: 280 } }); tone(t + 1.35, 1.05, { f: 980, f2: 700, gain: 0.08, a: 0.2, vib: 35, vibRate: 9, vibDelay: 0.05 }); },
    choir(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => vox(t + i * 0.04, 2.8, { f, vowel: 'ah', gain: 0.14, vib: 4, a: 0.45, hold: 0.65, wet: 0.95, pan: [-0.5, -0.2, 0.2, 0.5][i] })); },
    gavel(t) { [0, 0.3, 0.6].forEach((d) => { noise(t + d, 0.07, { type: 'bandpass', f: 1100, q: 4, gain: 1.3, wet: 0.55 }); tone(t + d, 0.13, { type: 'triangle', f: 250, f2: 160, gain: 0.55, wet: 0.45 }); }); },
    buzzer(t) { tone(t, 0.95, { type: 'square', f: 146, gain: 0.16, hold: 0.9, a: 0.01, filter: { f: 1600 } }); tone(t, 0.95, { type: 'sawtooth', f: 151, gain: 0.12, hold: 0.9, a: 0.01, filter: { f: 1300 } }); },
    whoosh(t) { noise(t, 1.3, { type: 'bandpass', f: 260, f2: 5200, q: 2.2, gain: 1.5, a: 0.15, hold: 0.4, wet: 0.3, pan: -0.9, panTo: 0.9 }); tone(t, 1.1, { f: 180, f2: 2600, gain: 0.12, a: 0.1 }); },
    champagne(t) { noise(t, 0.025, { type: 'highpass', f: 1800, gain: 1 }); tone(t, 0.07, { f: 750, f2: 170, gain: 0.7 }); noise(t + 0.06, 2, { type: 'highpass', f: 5200, gain: 0.12, a: 0.05, hold: 0.3 }); },
    shuffle(t) { for (let k = 0; k < 46; k++) noise(t + k * 0.017 + R() * 0.004, 0.012, { type: 'highpass', f: 3000, gain: 0.4 }); noise(t + 0.82, 0.25, { type: 'bandpass', f: 2200, f2: 800, q: 0.8, gain: 0.45 }); },
    typewriter(t) { for (let i = 0; i < 5; i++) noise(t + i * 0.12 + R() * 0.03, 0.03, { type: 'bandpass', f: 2600, q: 2, gain: 0.75 }); bell(t + 0.75, { f: 2093, ratio: 3.2, index: 500, dur: 1.2, gain: 0.3 }); },
    ding(t) { bell(t, { f: 1568, ratio: 3.5, index: 420, dur: 1.1, gain: 0.55 }); },
    tick(t) { noise(t, 0.025, { type: 'bandpass', f: 3000, q: 6, gain: 0.5, wet: 0.1 }); },
  };

  // Sounds players can send in chat, by category. [id, label]. 'v:' = a line from the theme's voice actor.
  const LIB = [
    ['Voices', [['v:traitor', '🐀 Traitor!'], ['v:nooo', '😫 Nooo!'], ['v:laugh', '😈 Evil laugh'], ['v:youllregretthat', '😤 You’ll regret that!'], ['v:coward', '🐔 Coward!'],
      ['v:whatthe', '😳 What the…?!'], ['v:oops', '🙊 Oops!'], ['v:uh-oh', '😬 Uh-oh'], ['v:hmm', '🤔 Hmm…'], ['v:stupid', '🤦 Stupid!'], ['v:nutter', '🤪 Nutter!'],
      ['v:boring', '🥱 Boring…'], ['v:amazing', '🤩 Amazing!'], ['v:watchit', '☝️ Watch it!'], ['v:gonnagetyou', '😠 Gonna get you!'], ['v:justyouwait', '⏳ Just you wait!'],
      ['v:byebye', '👋 Bye bye!'], ['v:ohdear', '😟 Oh dear'], ['v:revenge', '🗡️ Revenge!'], ['v:hello', '🙋 Hello!'], ['v:drat', '😣 Drat!']]],
    ['Gunfire & death', [['gunshot', '🔫 Bang!'], ['shotgun', '💥 Shotgun'], ['tommy', '🔥 Tommy gun'], ['scream', '😱 Scream'], ['eek', '🙀 Shriek'], ['groan', '😖 Ugh'],
      ['splash', '🐟 Splash'], ['duck', '🦆 Squeak!'], ['splat', '🍅 Splat'], ['trombone', '🎺 Sad trombone']]],
    ['Crowd & reactions', [['huh', '🤨 Huh?'], ['eww', '🤢 Eww'], ['gasp', '😮 Gasp'], ['aww', '🥺 Awww'], ['boo', '👎 Boo'], ['cheer', '🙌 Cheer'], ['chant', '📣 Crowd chant'],
      ['kiss', '😘 Kiss'], ['whistle', '😗 Whistle'], ['yoohoo', '🙋‍♀️ Yoo-hoo!'], ['cough', '😷 Awkward cough'], ['shh', '🤫 Shhh']]],
    ['Funny', [['rimshot', '🥁 Ba-dum-tss'], ['airhorn', '📯 Air horn'], ['chicken', '🐓 Bawk'], ['whoopee', '💨 Whoopee'], ['honk', '🤡 Honk'], ['violin', '🎻 Tiny violin'],
      ['scratch', '💿 Record scratch'], ['bonk', '🔨 Bonk'], ['slide', '📉 Slide whistle'], ['kaching', '💰 Ka-ching'], ['partyhorn', '🥳 Party horn']]],
    ['Suspense & night', [['dundun', '🕵️ Dun-dun-DUNNN'], ['creak', '🚪 Creaky door'], ['thunder', '⛈️ Thunder'], ['organ', '🎹 Evil organ'], ['clockbell', '🔔 Clock bell'],
      ['crickets', '🦗 Crickets'], ['snore', '😴 Snore'], ['opera', '🎭 Opera wail']]],
  ];
  const QUICK = ['gunshot', 'scream', 'v:traitor', 'v:laugh', 'v:nooo', 'rimshot'];
  const LABEL = {};
  const BY_LABEL = {};
  for (const [, items] of LIB) for (const [id, label] of items) { LABEL[id] = label; BY_LABEL[label] = id; }

  // ---------------- game moments ----------------
  const NIGHT = { funny: ['snore'], mighty: ['thunder'], default: ['clockbell', 'crickets@1.2'] };
  const GUN = { godfather: ['tommy'], famiglia: ['gunshot', 'splash@0.5'], flatcap: ['shotgun'], noir: ['gunshot'], mighty: ['thunder', 'groan@0.4'], funny: ['bonk', 'slide@0.25', 'splat@1.3', 'duck@1.6'], default: ['gunshot'] };
  const DEATH_LINES = ['nooo', 'byebye', 'solong', 'ohdear', 'youllregretthat', 'revenge', 'illgetyou'];
  const OUT_LINES = ['traitor', 'coward', 'whatthe', 'leavemealone', 'cutitout', 'justyouwait', 'youllregretthat', 'stupid'];
  function seq(list, t0) {
    for (const item of list) {
      const [id, at] = item.split('@');
      if (S[id]) S[id](t0 + Number(at || 0));
    }
  }
  /**
   * Plays a game moment. Returns the words spoken, if any, for the on-screen caption.
   * @param kind  night | kill | saved | out | none | town | mafia | deal | detective | tick
   * @param o     { skin, clip }  clip = the victim's own recorded last words
   */
  function moment(kind, o = {}) {
    if (!on) return '';
    const c = ctx(); if (!c) return '';
    if (o.skin && PACK[o.skin] && PACK[o.skin] !== pack) { pack = PACK[o.skin]; preload(); }
    const t = c.currentTime + 0.05;
    const skin = o.skin || 'default';
    const tbl = (table) => table[skin] || table.default;
    if (kind === 'night') seq(tbl(NIGHT), t);
    else if (kind === 'deal') seq(['shuffle'], t);
    else if (kind === 'detective') seq(['typewriter'], t);
    else if (kind === 'tick') seq(['tick'], t);
    else if (kind === 'saved') { seq(['gasp', 'choir@0.5'], t); return voice(t + 1.5, pick(['amazing', 'whoopsee', 'brilliant', 'perfect'])); }
    else if (kind === 'none') { seq(['crickets'], t); return voice(t + 1.4, pick(['boring', 'hmm', 'uh-oh'])); }
    else if (kind === 'town') { seq(['partyhorn', 'champagne@0.6', 'cheer@0.9'], t); return voice(t + 0.4, pick(['victory', 'flawless'])); }
    else if (kind === 'mafia') { seq(['organ', 'thunder@0.2'], t); return voice(t + 0.8, 'laugh'); }
    else if (kind === 'kill') {
      seq(tbl(GUN), t);
      const after = { godfather: 1.1, flatcap: 0.9, funny: 2.1, famiglia: 1.2 }[skin] || 0.7;
      if (o.clip) { setTimeout(() => clip(o.clip), after * 1000); return ''; }
      if (skin !== 'funny' && R() < 0.45) { S.scream(t + after); return 'AAAARGH!'; }
      return voice(t + after, pick(DEATH_LINES));
    } else if (kind === 'out') {
      seq(skin === 'funny' ? ['buzzer', 'whoosh@0.9'] : ['gavel', 'boo@0.85'], t);
      if (o.clip) { setTimeout(() => clip(o.clip), 1300); return ''; }
      return voice(t + 1.2, pick(OUT_LINES));
    }
    return '';
  }

  function play(id) {
    if (!on) return;
    const c = ctx(); if (!c) return;
    if (id.startsWith('v:')) { voice(c.currentTime + 0.03, id.slice(2)); return; }
    if (S[id]) S[id](c.currentTime + 0.03);
  }
  function setSkin(skin) { const p = PACK[skin] || 'mobster'; if (p !== pack) { pack = p; if (C) preload(); } }

  let clipEl = null;
  function clip(dataUrl) {
    if (!on || !dataUrl) return;
    try {
      if (clipEl) clipEl.pause();
      clipEl = new Audio(dataUrl);
      clipEl.volume = Math.min(1, vol + 0.15);
      clipEl.play().catch(() => {});
    } catch {}
  }

  return {
    play, moment, clip, LIB, QUICK, LABEL, BY_LABEL, setSkin, preload: () => { if (ctx()) preload(); },
    get on() { return on; }, set on(v) { on = !!v; },
    setVolume(v) { vol = v; if (master) master.gain.value = v; },
    stopAll() { if (clipEl) clipEl.pause(); if (C) { C.close().catch(() => {}); C = null; } },
    _S: S, _ctx: ctx,
  };
})();
