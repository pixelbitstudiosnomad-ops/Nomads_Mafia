/**
 * Hand-drawn vector art for the game: one background scene per theme and a
 * set of character portraits players can pick as their profile picture.
 * Everything is SVG so it stays sharp on any screen and costs nothing to load.
 * Scene colours come from CSS variables (--s1 far, --s2 near, --s3 light, --s4 accent).
 */
window.Art = (() => {
  'use strict';

  // deterministic random, so a scene looks the same on every device
  const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const W = 1440;
  const H = 640;
  const wrap = (inner, defs = '') => `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${defs}</defs>${inner}</svg>`;

  function skyline(r, { base = H, min, max, wMin = 50, wMax = 120, fill, lit = 0, gap = 4 }) {
    let x = -20;
    let out = '';
    while (x < W + 20) {
      const w = wMin + r() * (wMax - wMin);
      const h = min + r() * (max - min);
      out += `<rect x="${x.toFixed(0)}" y="${(base - h).toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="${fill}"/>`;
      if (lit) {
        for (let wy = base - h + 14; wy < base - 20; wy += 22) {
          for (let wx = x + 10; wx < x + w - 14; wx += 16) {
            if (r() < lit) out += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="7" height="10" fill="var(--s3)" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`;
          }
        }
      }
      x += w + gap;
    }
    return out;
  }

  // a figure in a long coat and flat cap, walking
  function capMan(x, y, s, flip) {
    const t = `translate(${x} ${y}) scale(${flip ? -s : s} ${s})`;
    return `<g transform="${t}" fill="var(--s2)">
      <circle cx="0" cy="-92" r="9"/>
      <path d="M-11-97q4-11 15-9q7 1 10 6l6 2q-14 3-31 1z"/>
      <path d="M-14-80q14-7 28 0l4 52q-18 6-36 0z"/>
      <rect x="-9" y="-30" width="7" height="30" rx="2"/><rect x="3" y="-30" width="7" height="30" rx="2" transform="rotate(-8 6 -30)"/>
    </g>`;
  }

  const scenes = {
    noir() {
      const r = rng(7);
      let rain = '';
      for (let i = 0; i < 90; i++) { const x = r() * W; const y = r() * H; rain += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 8).toFixed(0)}" y2="${(y + 26).toFixed(0)}"/>`; }
      return wrap(`
        <circle cx="1180" cy="120" r="46" fill="var(--s3)" opacity=".75"/>
        ${skyline(r, { min: 160, max: 330, fill: 'var(--s1)', wMin: 60, wMax: 140 })}
        ${skyline(r, { min: 90, max: 260, fill: 'var(--s2)', lit: 0.22, wMin: 70, wMax: 150, gap: 10 })}
        <polygon points="250,250 150,${H} 350,${H}" fill="url(#cone)"/>
        <rect x="246" y="250" width="8" height="${H - 250}" fill="var(--s2)"/><rect x="232" y="238" width="36" height="16" rx="4" fill="var(--s2)"/>
        <circle cx="250" cy="258" r="7" fill="var(--s3)"/>
        <g stroke="var(--s3)" stroke-width="1.4" opacity=".35">${rain}</g>`,
      `<linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--s3)" stop-opacity=".55"/><stop offset="1" stop-color="var(--s3)" stop-opacity="0"/></linearGradient>`);
    },

    godfather() {
      const r = rng(21);
      let towers = '';
      for (let i = 0; i < 9; i++) {
        const x = 60 + i * 160 + r() * 40;
        const w = 70 + r() * 50;
        const h = 220 + r() * 230;
        const y = H - h;
        towers += `<g fill="var(--s2)"><rect x="${x}" y="${y}" width="${w}" height="${h}"/>
          <rect x="${x + w * 0.12}" y="${y - 24}" width="${w * 0.76}" height="26"/><rect x="${x + w * 0.26}" y="${y - 44}" width="${w * 0.48}" height="22"/>
          <polygon points="${x + w * 0.42},${y - 44} ${x + w / 2},${y - 120 - r() * 50} ${x + w * 0.58},${y - 44}"/></g>`;
        for (let wy = y + 16; wy < H - 30; wy += 20) if (r() < 0.6) towers += `<rect x="${x + w / 2 - 2}" y="${wy}" width="4" height="10" fill="var(--s3)" opacity=".7"/>`;
      }
      return wrap(`
        <polygon points="300,${H} 360,${H} 700,0 560,0" fill="url(#beam)"/><polygon points="1140,${H} 1190,${H} 900,0 780,0" fill="url(#beam)"/>
        ${skyline(r, { min: 120, max: 240, fill: 'var(--s1)', wMin: 50, wMax: 110 })}
        ${towers}
        <g transform="translate(120 ${H - 18})" fill="var(--s2)">
          <path d="M0 0v-34q0-8 10-10l60-6 22-26h86q10 0 16 10l10 22 70 6q14 2 14 14v24z"/>
          <circle cx="62" cy="2" r="22" stroke="var(--s1)" stroke-width="6"/><circle cx="232" cy="2" r="22" stroke="var(--s1)" stroke-width="6"/>
        </g>`,
      `<linearGradient id="beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="var(--s3)" stop-opacity=".35"/><stop offset="1" stop-color="var(--s3)" stop-opacity="0"/></linearGradient>`);
    },

    flatcap() {
      const r = rng(33);
      let houses = '';
      for (let x = -10; x < W; x += 92) {
        const h = 120 + r() * 30;
        houses += `<g fill="var(--s2)"><rect x="${x}" y="${H - 70 - h}" width="90" height="${h}"/>
          <rect x="${x + 60}" y="${H - 70 - h - 26}" width="14" height="28"/><rect x="${x + 57}" y="${H - 70 - h - 30}" width="20" height="6"/></g>
          <rect x="${x + 16}" y="${H - 70 - h + 30}" width="18" height="24" fill="var(--s3)" opacity="${r() < 0.4 ? 0.65 : 0.12}"/>
          <rect x="${x + 54}" y="${H - 70 - h + 30}" width="18" height="24" fill="var(--s3)" opacity="${r() < 0.3 ? 0.65 : 0.12}"/>`;
      }
      let stacks = '';
      let smoke = '';
      [170, 420, 980, 1250].forEach((x, i) => {
        const h = 300 + r() * 120;
        stacks += `<path d="M${x} ${H} l10 -${h} h26 l10 ${h}z" fill="var(--s1)"/>`;
        for (let k = 0; k < 7; k++) smoke += `<circle cx="${x + 23 + k * 22 + r() * 10}" cy="${H - h - 20 - k * 26}" r="${18 + k * 7}" fill="var(--s1)" opacity="${(0.55 - k * 0.07).toFixed(2)}"/>`;
        if (i === 1) stacks += `<path d="M${x - 260} ${H - 150} l60-40v40l60-40v40l60-40v40l60-40v${150}h-240z" fill="var(--s1)"/>`;
      });
      return wrap(`
        <g filter="url(#blur)">${smoke}</g>${stacks}${houses}
        <rect x="0" y="${H - 70}" width="${W}" height="70" fill="var(--s1)"/>
        <rect x="0" y="${H - 44}" width="${W}" height="3" fill="var(--s3)" opacity=".25"/>
        <path d="M600 ${H - 70} q120 -110 240 0" stroke="var(--s2)" stroke-width="18" fill="none"/>
        ${capMan(1000, H - 64, 1.15, false)}${capMan(1050, H - 66, 1.25, false)}${capMan(1102, H - 63, 1.1, false)}
        <rect x="0" y="${H - 260}" width="${W}" height="260" fill="url(#fog)"/>`,
      `<filter id="blur"><feGaussianBlur stdDeviation="8"/></filter>
       <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--s3)" stop-opacity="0"/><stop offset="1" stop-color="var(--s3)" stop-opacity=".12"/></linearGradient>`);
    },

    famiglia() {
      const r = rng(5);
      let village = '';
      for (let i = 0; i < 16; i++) {
        const x = 420 + i * 38 + r() * 14;
        const y = 330 - Math.sin((i / 15) * Math.PI) * 90 + r() * 20;
        const w = 34 + r() * 18;
        const h = 30 + r() * 26;
        village += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--s2)"/><polygon points="${x - 3},${y} ${x + w / 2},${y - 12} ${x + w + 3},${y}" fill="var(--s4)"/>
          <rect x="${x + w / 2 - 3}" y="${y + h / 2 - 5}" width="6" height="9" fill="var(--s1)" opacity=".7"/>`;
      }
      const cypress = (x, y, s) => `<ellipse cx="${x}" cy="${y - 70 * s}" rx="${14 * s}" ry="${70 * s}" fill="var(--s1)"/>`;
      let lemons = '';
      [[1300, 60], [1360, 110], [1250, 130]].forEach(([x, y]) => { lemons += `<ellipse cx="${x}" cy="${y}" rx="22" ry="16" fill="var(--s3)" transform="rotate(-20 ${x} ${y})"/>`; });
      let leaves = '';
      [[1210, 40, -30], [1280, 20, 20], [1400, 70, -50], [1330, 160, 30], [1190, 110, 60]].forEach(([x, y, a]) => { leaves += `<ellipse cx="${x}" cy="${y}" rx="30" ry="11" fill="var(--s5, #4f6b2c)" transform="rotate(${a} ${x} ${y})"/>`; });
      return wrap(`
        <circle cx="720" cy="300" r="170" fill="var(--s3)" opacity=".35"/>
        <path d="M0 400 Q360 250 760 330 T1440 300 V${H} H0z" fill="var(--s1)" opacity=".7"/>
        ${village}
        <g fill="var(--s2)"><rect x="690" y="220" width="70" height="80"/><path d="M690 222 a35 35 0 0 1 70 0z"/><rect x="722" y="160" width="6" height="30"/><rect x="716" y="170" width="18" height="5"/>
          <rect x="780" y="150" width="30" height="150"/><polygon points="776,150 795,112 814,150"/></g>
        <path d="M0 470 Q400 380 820 470 T1440 440 V${H} H0z" fill="var(--s2)"/>
        ${cypress(160, 520, 1.5)}${cypress(210, 530, 1.1)}${cypress(1180, 500, 1.3)}${cypress(1230, 510, 1)}
        <path d="M1440 20 Q1300 40 1180 120" stroke="var(--s1)" stroke-width="8" fill="none"/>${leaves}${lemons}`);
    },

    funny() {
      const r = rng(11);
      let houses = '';
      const cols = ['var(--s4)', 'var(--s3)', '#5ad1e6', '#7ee081'];
      for (let i = 0; i < 9; i++) {
        const x = 20 + i * 165;
        const h = 150 + r() * 140;
        const tilt = (r() * 10 - 5).toFixed(1);
        const c = cols[i % cols.length];
        houses += `<g transform="rotate(${tilt} ${x + 65} ${H})">
          <rect x="${x}" y="${H - h}" width="130" height="${h}" rx="18" fill="${c}" stroke="#1b0f33" stroke-width="5"/>
          <path d="M${x - 10} ${H - h + 6} L${x + 65} ${H - h - 70} L${x + 140} ${H - h + 6}z" fill="var(--s2)" stroke="#1b0f33" stroke-width="5" stroke-linejoin="round"/>
          <circle cx="${x + 42}" cy="${H - h + 50}" r="13" fill="#fff" stroke="#1b0f33" stroke-width="4"/><circle cx="${x + 88}" cy="${H - h + 50}" r="13" fill="#fff" stroke="#1b0f33" stroke-width="4"/>
          <circle cx="${x + 45}" cy="${H - h + 53}" r="5" fill="#1b0f33"/><circle cx="${x + 85}" cy="${H - h + 53}" r="5" fill="#1b0f33"/>
          <path d="M${x + 45} ${H - h + 82} q20 18 40 0" stroke="#1b0f33" stroke-width="5" fill="none" stroke-linecap="round"/></g>`;
      }
      let balloons = '';
      for (let i = 0; i < 6; i++) {
        const x = 100 + r() * 1240;
        const y = 60 + r() * 160;
        balloons += `<path d="M${x} ${y + 34} q8 30 -4 60" stroke="#fff" stroke-width="2" fill="none" opacity=".6"/><ellipse cx="${x}" cy="${y}" rx="24" ry="30" fill="${cols[i % 4]}" stroke="#1b0f33" stroke-width="4"/>`;
      }
      return wrap(`
        <g transform="translate(1210 120)"><circle r="62" fill="#ffcf5a" stroke="#1b0f33" stroke-width="5"/>
          <circle cx="-20" cy="-18" r="11" fill="#d8432f"/><circle cx="22" cy="-8" r="12" fill="#d8432f"/><circle cx="-4" cy="24" r="10" fill="#d8432f"/><circle cx="28" cy="30" r="7" fill="#d8432f"/></g>
        <g fill="#fff" opacity=".5"><circle cx="300" cy="110" r="34"/><circle cx="340" cy="96" r="44"/><circle cx="385" cy="114" r="30"/><circle cx="860" cy="70" r="28"/><circle cx="895" cy="58" r="36"/><circle cx="932" cy="72" r="26"/></g>
        ${balloons}${houses}`);
    },

    mighty() {
      const r = rng(17);
      let stars = '';
      for (let i = 0; i < 70; i++) stars += `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * 300).toFixed(0)}" r="${(r() * 1.8 + 0.4).toFixed(1)}" fill="var(--s3)" opacity="${(0.3 + r() * 0.7).toFixed(2)}"/>`;
      const tower = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/><polygon points="${x - 6},${y} ${x + w / 2},${y - w * 1.3} ${x + w + 6},${y}" fill="var(--s4)"/>
        <path d="M${x + w / 2} ${y - w * 1.3} v-30 l26 8 -26 8" stroke="var(--s4)" stroke-width="3" fill="var(--s4)"/>`;
      return wrap(`${stars}
        <path d="M0 ${H} L0 380 L180 250 L330 360 L520 170 L720 330 L900 200 L1080 340 L1260 220 L1440 330 V${H}z" fill="var(--s1)"/>
        <g fill="var(--s2)">
          <path d="M380 ${H} L620 330 L760 300 L900 330 L1100 ${H}z"/>
          <rect x="620" y="250" width="280" height="90"/>
          ${tower(600, 210, 50, 140)}${tower(870, 200, 50, 150)}${tower(735, 150, 54, 160)}
          ${Array.from({ length: 9 }, (_, i) => `<rect x="${622 + i * 31}" y="238" width="18" height="14"/>`).join('')}
          <path d="M740 ${H - 0} v-160 q20-26 40 0 v160z" fill="var(--s1)"/>
        </g>
        <path d="M1040 140 q40-40 80-10 q30-30 70 0 q-20 6-30 20 q40 10 60 40 q-50-10-80 0 q-10 20-40 30 q10-20 0-34 q-40 0-60-46z" fill="var(--s2)"/>
        <path d="M0 ${H} L0 520 Q360 460 720 540 T1440 500 V${H}z" fill="var(--s2)"/>`);
    },
  };

  // ---------------- character portraits ----------------
  const HATS = {
    fedora: (c, b) => `<path d="M20 21q1-11 12-12q11 1 12 12q-12 3-24 0z" fill="${c}"/><path d="M12 22q20-6 40 0q-3 4-20 4t-20-4z" fill="${c}"/><rect x="20" y="17.5" width="24" height="3.5" fill="${b}"/>`,
    flatcap: (c) => `<path d="M18 21q2-12 15-12q12 0 14 9q6 2 8 6q-10 1-16-1q-12 1-21-2z" fill="${c}"/><path d="M33 9q-3 6-1 11" stroke="rgba(0,0,0,.25)" fill="none"/>`,
    cloche: (c, b) => `<path d="M18 27q-2-17 14-18q16 1 14 18q-14-4-28 0z" fill="${c}"/><path d="M42 18q8-10 14-12q-4 8-12 14z" fill="${b}"/><rect x="19" y="21" width="26" height="3" fill="${b}"/>`,
    chef: () => `<circle cx="24" cy="12" r="7" fill="#fff"/><circle cx="32" cy="8" r="8" fill="#fff"/><circle cx="40" cy="12" r="7" fill="#fff"/><rect x="21" y="13" width="22" height="9" fill="#fff"/><rect x="21" y="19" width="22" height="3" fill="#ddd"/>`,
    crown: () => `<path d="M20 20l2-11 5 6 5-9 5 9 5-6 2 11z" fill="#f2c94c" stroke="#a8781a"/><circle cx="32" cy="15" r="1.8" fill="#c0283a"/>`,
    beret: (c) => `<ellipse cx="30" cy="16" rx="15" ry="7" fill="${c}" transform="rotate(-10 30 16)"/><circle cx="31" cy="9" r="1.6" fill="${c}"/>`,
  };
  const HAIR = {
    short: (c) => `<path d="M20 28q-1-15 12-16q13 1 12 16q-3-8-12-9q-9 1-12 9z" fill="${c}"/>`,
    slick: (c) => `<path d="M20 27q0-15 13-15q11 0 11 14q-4-9-14-8q-7 1-10 9z" fill="${c}"/><path d="M24 17q8-4 16 0" stroke="rgba(255,255,255,.35)" fill="none"/>`,
    bob: (c) => `<path d="M19 34q-3-22 13-22q16 0 13 22h-4q1-12-9-14q-10 2-9 14z" fill="${c}"/>`,
    bun: (c) => `<circle cx="32" cy="12" r="6" fill="${c}"/><path d="M20 28q-1-14 12-15q13 1 12 15q-3-7-12-8q-9 1-12 8z" fill="${c}"/>`,
    rainbow: () => `<circle cx="21" cy="22" r="7" fill="#ff4f9a"/><circle cx="43" cy="22" r="7" fill="#5ad1e6"/><circle cx="25" cy="15" r="6" fill="#ffd23f"/><circle cx="39" cy="15" r="6" fill="#7ee081"/><circle cx="32" cy="12" r="6" fill="#b06bff"/>`,
    none: () => '',
  };

  function portrait(o) {
    const skin = o.skin;
    let face = `<circle cx="27.5" cy="30" r="1.6" fill="#24170f"/><circle cx="36.5" cy="30" r="1.6" fill="#24170f"/>`;
    face += o.lips ? `<path d="M28.5 37.2q3.5-2 7 0q-3.5 3-7 0z" fill="#c0283a"/>` : `<path d="M28.5 37q3.5 2.6 7 0" stroke="#5a3322" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
    if (o.beard) face += `<path d="M20.5 31q1 13 11.5 13t11.5-13q-2 6-5 7q-6-3-13 0q-3-1-5-7z" fill="${o.beard}"/>`;
    if (o.mustache) face += o.curly
      ? `<path d="M32 34.5q-3-2-6 0q-3 1-4-2q1 4 4 4q3 0 6-1q3 1 6 1q3 0 4-4q-1 3-4 2q-3-2-6 0z" fill="${o.mustache}"/>`
      : `<path d="M26.5 35.2q2.5-2.6 5.5-1q3-1.6 5.5 1q-2.8 1-5.5.3q-2.7.7-5.5-.3z" fill="${o.mustache}"/>`;
    if (o.glasses) face += `<g fill="none" stroke="#1c1c1c" stroke-width="1.2"><circle cx="27.5" cy="30" r="3.6"/><circle cx="36.5" cy="30" r="3.6"/><path d="M31 30h2"/></g>`;
    if (o.mask) face += `<path d="M20 27.5h24v5.5q-6 1-9-1h-6q-3 2-9 1z" fill="#111"/><circle cx="27.5" cy="30" r="1.4" fill="#fff"/><circle cx="36.5" cy="30" r="1.4" fill="#fff"/>`;
    if (o.nose) face += `<circle cx="32" cy="33" r="2.8" fill="#e0242f"/>`;
    if (o.pearls) face += `<g fill="#fff">${[24, 27, 30, 33, 36, 39].map((x, i) => `<circle cx="${x + 0.5}" cy="${49 + Math.abs(i - 2.5) * -0.6 + 1.6}" r="1.3"/>`).join('')}</g>`;
    const body = `<path d="M8 64c2-12 11-17 24-17s22 5 24 17z" fill="${o.suit}"/>`
      + (o.shirt ? `<path d="M26 47.5l6 9 6-9z" fill="${o.shirt}"/>` : '')
      + (o.tie ? `<path d="M31 51h2l1.4 8.5-2.4 3-2.4-3z" fill="${o.tie}"/>` : '')
      + (o.braces ? `<path d="M22 50l4 14M42 50l-4 14" stroke="${o.braces}" stroke-width="2.4"/>` : '');
    return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="${o.bg}"/>${body}
      <rect x="28" y="39" width="8" height="10" rx="3" fill="${skin}"/><ellipse cx="32" cy="30" rx="12" ry="13.5" fill="${skin}"/>
      ${(HAIR[o.hair] || HAIR.none)(o.hairC)}${face}${o.hat ? HATS[o.hat](o.hatC, o.band) : ''}</svg>`;
  }

  const PRESETS = [
    { name: 'The Boss', bg: '#5b1a1f', skin: '#e0b48f', hair: 'short', hairC: '#2a1d16', hat: 'fedora', hatC: '#1b1b1f', band: '#8e1c1c', mustache: '#2a1d16', suit: '#1d1d22', shirt: '#f2efe8', tie: '#a3242c' },
    { name: 'Flat Cap', bg: '#34403f', skin: '#f0c9a5', hair: 'short', hairC: '#3b2a20', hat: 'flatcap', hatC: '#5b5149', beard: '#6b4a33', suit: '#3d3a36', shirt: '#d8d2c4', braces: '#1e1e1e' },
    { name: 'The Lady', bg: '#c9a24a', skin: '#c68e63', hair: 'bob', hairC: '#1b1b1b', hat: 'cloche', hatC: '#7a1f3d', band: '#2b0f18', lips: 1, suit: '#7a1f3d', pearls: 1 },
    { name: 'Detective', bg: '#2c3e50', skin: '#8d5a3b', hair: 'short', hairC: '#1c1410', hat: 'fedora', hatC: '#a07a4a', band: '#5a4024', suit: '#a07a4a', shirt: '#e8e2d4', tie: '#2c3e50' },
    { name: 'Nonna', bg: '#e7c9a1', skin: '#f1d0b3', hair: 'bun', hairC: '#cfcfcf', glasses: 1, suit: '#5e2b4f', shirt: '#2f1a28' },
    { name: 'Lo Chef', bg: '#2e7d32', skin: '#e8b98f', hair: 'short', hairC: '#3b2a20', hat: 'chef', mustache: '#3b2a20', curly: 1, suit: '#f4f1ea', tie: '#c62828' },
    { name: 'Young Gun', bg: '#1f4e5f', skin: '#7a4a2c', hair: 'slick', hairC: '#111', suit: '#f2efe8', braces: '#2b2b2b' },
    { name: 'Showgirl', bg: '#6a1b9a', skin: '#f2c7a8', hair: 'bob', hairC: '#c0392b', hat: 'beret', hatC: '#f2c94c', lips: 1, suit: '#111', pearls: 1 },
    { name: 'Il Re', bg: '#7a5a12', skin: '#d7a27a', hair: 'short', hairC: '#6b4a2b', hat: 'crown', beard: '#6b4a2b', suit: '#2a3c8f', shirt: '#f2c94c' },
    { name: 'The Clown', bg: '#ffd23f', skin: '#fde3cf', hair: 'rainbow', nose: 1, suit: '#ff4f9a', shirt: '#fff', tie: '#5ad1e6' },
    { name: 'Consigliere', bg: '#4e3b2a', skin: '#c58c5e', hair: 'none', glasses: 1, beard: '#9e9e9e', suit: '#3a3a3a', shirt: '#e8e2d4', tie: '#1f5f3a' },
    { name: 'The Mask', bg: '#8e1c1c', skin: '#e9c19d', hair: 'short', hairC: '#2a1d16', hat: 'beret', hatC: '#222', mask: 1, suit: '#111', shirt: '#2a2a2a' },
  ];
  const cache = PRESETS.map(portrait);

  /** HTML for an avatar value: 'p:N' preset, a data: photo, or null (initial letter). */
  function avatar(value, name) {
    if (typeof value === 'string' && /^p:\d+$/.test(value)) return cache[Number(value.slice(2))] || '';
    if (typeof value === 'string' && value.startsWith('data:image/')) return `<img src="${value.replace(/"/g, '')}" alt="">`;
    return `<span class="av-letter">${String(name || '?').slice(0, 1).toUpperCase().replace(/[<>&"]/g, '')}</span>`;
  }

  return { scene: (k) => (scenes[k] || scenes.noir)(), presets: PRESETS, avatar };
})();
