// Embervale — The Lantern Road. An original open-world adventure in one canvas.
// Explore a hand-built valley on foot or horseback, follow the quest chain,
// gather five ember shards from its landmarks, and relight the hill shrine.
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | village | play | end (screenshot staging)
const W = 3400, H = 2500; // world size in units

let vw = 1280, vh = 720, dpr = 1;
function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  vw = innerWidth; vh = innerHeight;
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
}
addEventListener('resize', resize); resize();

// Seeded random so the valley is the same every visit (and in screenshots).
let seed = 20261224;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const rr = (a, b) => a + rnd() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const riverX = y => 1650 + 190 * Math.sin(y / 430) + 60 * Math.sin(y / 173);

// ---- Landmarks & quest ----------------------------------------------------
const LANDMARKS = [
  { id: 'village', name: 'Lantern Village', x: 720, y: 1520 },
  { id: 'bridge', name: 'Willow Bridge', x: 1690, y: 1250 },
  { id: 'windmill', name: 'Gale Windmill', x: 2380, y: 680 },
  { id: 'shrine', name: 'Ember Shrine', x: 1720, y: 330 },
  { id: 'lighthouse', name: 'Mistmere Light', x: 2920, y: 1660 },
  { id: 'ruins', name: 'Sunken Ruins', x: 520, y: 2210 },
  { id: 'grove', name: 'Firefly Grove', x: 620, y: 520 },
  { id: 'farm', name: 'Barley Farm', x: 2520, y: 2080 },
];
const SHARDS = [
  { x: 620, y: 520, place: 'Firefly Grove' },
  { x: 1690, y: 1120, place: 'Willow Bridge' },
  { x: 2380, y: 790, place: 'Gale Windmill' },
  { x: 2920, y: 1780, place: 'Mistmere Light' },
  { x: 520, y: 2210, place: 'Sunken Ruins' },
].map(s => ({ ...s, taken: false }));
const HOUSES = [
  [560, 1400, '#b5533c'], [760, 1360, '#8a5a44'], [920, 1460, '#a9714b'], [600, 1660, '#7d6a4f'],
  [880, 1680, '#b5533c'], [430, 1560, '#96604a'], [1040, 1580, '#8a5a44'], [720, 1240, '#a9714b'],
  [2420, 1990, '#b5533c'], [2640, 2160, '#8a5a44'],
].map(([x, y, roof]) => ({ x, y, roof, w: 118, h: 92 }));
const NPCS = [
  { name: 'Elder Maren', x: 720, y: 1520, hx: 720, hy: 1520, cloak: '#7a4a8c', elder: true, phase: 0 },
  { name: 'Bram the Miller', x: 2310, y: 760, hx: 2310, hy: 760, cloak: '#4a6a8c', phase: 2 },
  { name: 'Wren', x: 840, y: 1560, hx: 840, hy: 1560, cloak: '#c46a3a', phase: 4 },
  { name: 'Old Tobin', x: 2860, y: 1760, hx: 2860, hy: 1760, cloak: '#4f7a5a', phase: 1 },
  { name: 'Pella', x: 2500, y: 2070, hx: 2500, hy: 2070, cloak: '#b54a6a', phase: 3 },
];
const TREES = [];
for (let i = 0; i < 520; i++) {
  const x = rr(60, W - 60), y = rr(60, H - 60);
  if (Math.abs(x - riverX(y)) < 150) continue;
  if (dist(x, y, 720, 1520) < 430 || dist(x, y, 2380, 680) < 240) continue;
  if (dist(x, y, 1720, 330) < 300 || dist(x, y, 2520, 2080) < 330) continue;
  if (((x - 3000) / 430) ** 2 + ((y - 1850) / 330) ** 2 < 1.25) continue; // lake
  const forest = dist(x, y, 620, 520) < 620 || dist(x, y, 3050, 420) < 560;
  if (!forest && rnd() < 0.62) continue;
  TREES.push({ x, y, s: rr(0.75, 1.45), pine: rnd() < 0.45, hue: rr(-14, 14) });
}
TREES.sort((a, b) => a.y - b.y);
const ROCKS = Array.from({ length: 90 }, () => ({ x: rr(50, W - 50), y: rr(50, H - 50), s: rr(0.5, 1.6), a: rr(0, 6.28) }));

// ---- Game state -----------------------------------------------------------
const G = {
  mode: 'title', // title | play | end
  t: 0, dayT: 0.34, // 0 dawn .. 1 dusk, cycles slowly
  px: 720, py: 1620, dir: 1, walk: 0, moving: false, mounted: false,
  camX: 720, camY: 1500, zoom: 1,
  stage: 0, shards: 0, dialog: null, toast: '', toastT: 0,
  target: null, shrineLit: false, wonAt: 0,
};
const keys = new Set();
const particles = [];
let audio = null;
function chime(notes) {
  if (!audio) return;
  const t0 = audio.currentTime;
  notes.forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + i * 0.09);
    g.gain.exponentialRampToValueAtTime(0.12, t0 + i * 0.09 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 0.55);
    o.connect(g).connect(audio.destination); o.start(t0 + i * 0.09); o.stop(t0 + i * 0.09 + 0.6);
  });
}
function burst(x, y, color, n = 26, speed = 130) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = speed * (0.3 + Math.random());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 50, life: 1, color, s: 2 + Math.random() * 3.5 });
  }
}
function toast(msg) { G.toast = msg; G.toastT = 4.2; statusEl.textContent = msg; }

// ---- Terrain (pre-rendered once) ------------------------------------------
const terrain = document.createElement('canvas');
terrain.width = W / 2; terrain.height = H / 2; // half-res: painterly softness, far cheaper to blit
(function paintTerrain() {
  const c = terrain.getContext('2d'); c.scale(0.5, 0.5);
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#7fae56'); g.addColorStop(0.45, '#6da34e'); g.addColorStop(1, '#5d9648');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // meadow patches
  for (let i = 0; i < 420; i++) {
    c.fillStyle = `hsla(${95 + rr(-25, 25)},${42 + rr(0, 22)}%,${30 + rr(0, 16)}%,0.35)`;
    c.beginPath(); c.ellipse(rr(0, W), rr(0, H), rr(50, 240), rr(30, 130), rr(0, 3), 0, 6.29); c.fill();
  }
  // barley fields (farm, south-east)
  for (let f = 0; f < 4; f++) {
    const fx = 2240 + (f % 2) * 420, fy = 1900 + Math.floor(f / 2) * 300;
    c.fillStyle = f % 2 ? '#c9a94e' : '#b8933f'; c.fillRect(fx, fy, 380, 260);
    c.strokeStyle = 'rgba(120,90,30,0.45)'; c.lineWidth = 3;
    for (let x = fx + 14; x < fx + 380; x += 26) { c.beginPath(); c.moveTo(x, fy + 6); c.lineTo(x + 8, fy + 254); c.stroke(); }
  }
  // lake (Mistmere)
  const lake = c.createRadialGradient(3000, 1850, 60, 3000, 1850, 460);
  lake.addColorStop(0, '#7fc4d8'); lake.addColorStop(0.75, '#4a93b8'); lake.addColorStop(1, '#35779e');
  c.fillStyle = '#d9c48f'; c.beginPath(); c.ellipse(3000, 1850, 448, 348, 0, 0, 6.29); c.fill();
  c.fillStyle = lake; c.beginPath(); c.ellipse(3000, 1850, 425, 325, 0, 0, 6.29); c.fill();
  // river
  const riverPath = width => {
    c.beginPath();
    for (let y = -40; y <= H + 40; y += 40) { const x = riverX(y); y === -40 ? c.moveTo(x, y) : c.lineTo(x, y); }
    c.lineWidth = width; c.lineCap = 'round'; c.stroke();
  };
  c.strokeStyle = '#d9c48f'; riverPath(196);
  const rg = c.createLinearGradient(1400, 0, 1950, 0);
  rg.addColorStop(0, '#3f86ad'); rg.addColorStop(0.5, '#6db6d4'); rg.addColorStop(1, '#3f86ad');
  c.strokeStyle = rg; riverPath(168);
  c.strokeStyle = 'rgba(255,255,255,0.35)'; c.setLineDash([46, 90]); riverPath(90); c.setLineDash([]);
  // dirt roads: village -> bridge -> windmill/farm, village -> grove/ruins, bridge -> shrine
  const road = pts => {
    c.strokeStyle = '#c8a877'; c.lineWidth = 44; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
    c.strokeStyle = 'rgba(150,115,70,0.5)'; c.lineWidth = 5; c.setLineDash([4, 34]);
    c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); c.setLineDash([]);
  };
  road([[720, 1520], [1150, 1400], [1690, 1250], [2050, 980], [2380, 720]]);
  road([[1690, 1250], [2150, 1500], [2520, 2030], [2860, 1800]]);
  road([[720, 1520], [660, 1050], [620, 560]]);
  road([[720, 1520], [620, 1900], [530, 2180]]);
  road([[1690, 1250], [1700, 800], [1720, 380]]);
  // village green + plaza
  c.fillStyle = '#86b95e'; c.beginPath(); c.ellipse(720, 1520, 360, 270, 0, 0, 6.29); c.fill();
  c.fillStyle = '#d8c096'; c.beginPath(); c.ellipse(720, 1520, 150, 105, 0, 0, 6.29); c.fill();
  c.strokeStyle = 'rgba(160,125,80,0.6)'; c.lineWidth = 4;
  c.beginPath(); c.ellipse(720, 1520, 150, 105, 0, 0, 6.29); c.stroke();
  // shrine hill
  const hill = c.createRadialGradient(1720, 330, 30, 1720, 330, 330);
  hill.addColorStop(0, '#a8c476'); hill.addColorStop(1, 'rgba(120,165,90,0)');
  c.fillStyle = hill; c.beginPath(); c.ellipse(1720, 330, 330, 260, 0, 0, 6.29); c.fill();
  // flowers & grass tufts
  const petals = ['#f6e27a', '#f2a7c3', '#ffffff', '#c3a6e8', '#f6b26b'];
  for (let i = 0; i < 1500; i++) {
    const x = rr(20, W - 20), y = rr(20, H - 20);
    if (Math.abs(x - riverX(y)) < 105) continue;
    c.fillStyle = petals[(rnd() * petals.length) | 0];
    c.beginPath(); c.arc(x, y, rr(1.6, 3.2), 0, 6.29); c.fill();
  }
  c.strokeStyle = 'rgba(50,95,40,0.55)'; c.lineWidth = 2;
  for (let i = 0; i < 900; i++) {
    const x = rr(20, W - 20), y = rr(20, H - 20);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + rr(-4, 4), y - rr(6, 13)); c.stroke();
  }
  // bridge deck
  c.save(); c.translate(1690, 1250);
  c.fillStyle = '#8a6742'; c.fillRect(-150, -52, 300, 104);
  c.fillStyle = '#a37c50';
  for (let x = -146; x < 146; x += 24) c.fillRect(x, -48, 19, 96);
  c.strokeStyle = 'rgba(90,62,36,0.55)'; c.lineWidth = 3; for (let y = -36; y <= 36; y += 18) { c.beginPath(); c.moveTo(-148, y); c.lineTo(148, y); c.stroke(); }
  c.fillStyle = '#6e4f30'; c.fillRect(-150, -58, 300, 12); c.fillRect(-150, 46, 300, 12);
  for (let x = -140; x <= 140; x += 40) { c.fillRect(x, -66, 9, 26); c.fillRect(x, 40, 9, 26); }
  c.restore();
})();

// ---- Drawing helpers --------------------------------------------------------
function shadow(c, x, y, rx, ry) {
  c.fillStyle = 'rgba(20,40,25,0.28)';
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.29); c.fill();
}
function drawTree(c, t) {
  const s = t.s;
  shadow(c, t.x + 14 * s, t.y + 6 * s, 30 * s, 10 * s);
  c.fillStyle = '#6e4a2f'; c.fillRect(t.x - 4 * s, t.y - 26 * s, 8 * s, 30 * s);
  if (t.pine) {
    for (let i = 0; i < 3; i++) {
      const wdt = (46 - i * 11) * s, yb = t.y - (18 + i * 30) * s;
      c.fillStyle = `hsl(${140 + t.hue},42%,${24 + i * 6}%)`;
      c.beginPath(); c.moveTo(t.x - wdt, yb); c.lineTo(t.x + wdt, yb); c.lineTo(t.x, yb - 52 * s); c.closePath(); c.fill();
    }
  } else {
    const blobs = [[0, -62, 40], [-30, -42, 29], [30, -42, 29], [0, -38, 34]];
    blobs.forEach(([dx, dy, r], i) => {
      c.fillStyle = `hsl(${105 + t.hue},48%,${30 + i * 5}%)`;
      c.beginPath(); c.arc(t.x + dx * s, t.y + dy * s, r * s, 0, 6.29); c.fill();
    });
    c.fillStyle = 'rgba(255,240,180,0.35)';
    c.beginPath(); c.arc(t.x - 14 * s, t.y - 74 * s, 15 * s, 0, 6.29); c.fill();
  }
}
function drawHouse(c, h) {
  shadow(c, h.x + 16, h.y + h.h / 2 + 8, h.w * 0.62, 15);
  c.fillStyle = '#f0e2c4'; c.fillRect(h.x - h.w / 2, h.y - h.h / 2 + 18, h.w, h.h - 18);
  c.strokeStyle = 'rgba(120,90,60,0.5)'; c.lineWidth = 3;
  c.strokeRect(h.x - h.w / 2, h.y - h.h / 2 + 18, h.w, h.h - 18);
  // roof
  c.fillStyle = h.roof;
  c.beginPath();
  c.moveTo(h.x - h.w / 2 - 16, h.y - h.h / 2 + 24); c.lineTo(h.x, h.y - h.h / 2 - 46);
  c.lineTo(h.x + h.w / 2 + 16, h.y - h.h / 2 + 24); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.18)';
  c.beginPath(); c.moveTo(h.x, h.y - h.h / 2 - 46); c.lineTo(h.x + h.w / 2 + 16, h.y - h.h / 2 + 24);
  c.lineTo(h.x + 10, h.y - h.h / 2 + 24); c.closePath(); c.fill();
  c.fillStyle = '#7a5a3a'; c.fillRect(h.x + h.w / 4, h.y - h.h / 2 - 38, 15, 30); // chimney
  // door + glowing windows
  c.fillStyle = '#6e4a2f';
  c.beginPath(); c.roundRect(h.x - 13, h.y + h.h / 2 - 46, 26, 46, [12, 12, 0, 0]); c.fill();
  c.fillStyle = '#ffd873';
  [-h.w / 3.2, h.w / 3.2].forEach(dx => {
    c.fillRect(h.x + dx - 11, h.y - 6, 22, 24);
    c.strokeStyle = '#7a5a3a'; c.lineWidth = 3; c.strokeRect(h.x + dx - 11, h.y - 6, 22, 24);
    c.beginPath(); c.moveTo(h.x + dx, h.y - 6); c.lineTo(h.x + dx, h.y + 18); c.stroke();
  });
  // flower boxes
  c.fillStyle = '#c45a7a';
  [-h.w / 3.2, h.w / 3.2].forEach(dx => { for (let i = -8; i <= 8; i += 8) { c.beginPath(); c.arc(h.x + dx + i, h.y + 24, 4, 0, 6.29); c.fill(); } });
}
function drawWindmill(c, t) {
  const x = 2380, y = 680;
  shadow(c, x + 30, y + 96, 86, 18);
  const g = c.createLinearGradient(x - 55, y, x + 55, y);
  g.addColorStop(0, '#e8dcc0'); g.addColorStop(1, '#c9b48c');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(x - 58, y + 96); c.lineTo(x - 34, y - 96); c.lineTo(x + 34, y - 96); c.lineTo(x + 58, y + 96); c.closePath(); c.fill();
  c.fillStyle = '#8a4a3a';
  c.beginPath(); c.moveTo(x - 46, y - 92); c.lineTo(x, y - 152); c.lineTo(x + 46, y - 92); c.closePath(); c.fill();
  c.fillStyle = '#ffd873'; c.fillRect(x - 12, y - 40, 24, 28);
  c.strokeStyle = '#7a5a3a'; c.lineWidth = 3; c.strokeRect(x - 12, y - 40, 24, 28);
  c.fillStyle = '#6e4a2f'; c.beginPath(); c.roundRect(x - 14, y + 48, 28, 48, [13, 13, 0, 0]); c.fill();
  // sails
  c.save(); c.translate(x, y - 104); c.rotate(t * 0.55);
  for (let i = 0; i < 4; i++) {
    c.rotate(Math.PI / 2);
    c.strokeStyle = '#6e4f30'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -128); c.stroke();
    c.fillStyle = 'rgba(250,244,224,0.95)';
    c.beginPath(); c.moveTo(4, -34); c.lineTo(40, -44); c.lineTo(40, -122); c.lineTo(4, -126); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(140,110,70,0.6)'; c.lineWidth = 2; c.stroke();
  }
  c.restore();
  c.fillStyle = '#5a3d24'; c.beginPath(); c.arc(x, y - 104, 11, 0, 6.29); c.fill();
}
function drawLighthouse(c, t) {
  const x = 2920, y = 1660;
  shadow(c, x + 26, y + 84, 70, 15);
  for (let i = 0; i < 5; i++) {
    c.fillStyle = i % 2 ? '#d95f4b' : '#f4ead2';
    const wTop = 30 - i * 2.4, wBot = 32.4 - i * 2.4, yTop = y - 118 + i * 40;
    c.beginPath();
    c.moveTo(x - wBot, yTop + 40); c.lineTo(x - wTop, yTop); c.lineTo(x + wTop, yTop); c.lineTo(x + wBot, yTop + 40);
    c.closePath(); c.fill();
  }
  c.fillStyle = '#3a4a5a'; c.fillRect(x - 30, y - 148, 60, 12);
  c.fillStyle = '#ffe9a3'; c.fillRect(x - 17, y - 136, 34, 20);
  c.fillStyle = '#2c3a48';
  c.beginPath(); c.moveTo(x - 34, y - 148); c.lineTo(x, y - 182); c.lineTo(x + 34, y - 148); c.closePath(); c.fill();
  // rotating beam (stronger at dusk)
  const beamA = 0.10 + 0.30 * Math.max(0, G.dayT - 0.55);
  c.save(); c.translate(x, y - 126); c.rotate(Math.sin(t * 0.4) * 0.9 - 0.4);
  const bg = c.createLinearGradient(0, 0, 520, 0);
  bg.addColorStop(0, `rgba(255,236,170,${beamA})`); bg.addColorStop(1, 'rgba(255,236,170,0)');
  c.fillStyle = bg;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(520, -86); c.lineTo(520, 86); c.closePath(); c.fill();
  c.restore();
}
function drawShrine(c, t) {
  const x = 1720, y = 330;
  shadow(c, x + 20, y + 66, 110, 18);
  // stone platform + steps
  c.fillStyle = '#b9b2a0'; c.beginPath(); c.ellipse(x, y + 44, 128, 42, 0, 0, 6.29); c.fill();
  c.fillStyle = '#cbc3ae'; c.beginPath(); c.ellipse(x, y + 34, 104, 34, 0, 0, 6.29); c.fill();
  // pillars
  [-78, -40, 40, 78].forEach(dx => {
    c.fillStyle = '#d8d0ba'; c.fillRect(x + dx - 10, y - 78, 20, 118);
    c.fillStyle = '#b3aa92'; c.fillRect(x + dx - 14, y - 88, 28, 12); c.fillRect(x + dx - 14, y + 32, 28, 10);
  });
  // roof
  c.fillStyle = '#5a6e7a';
  c.beginPath(); c.moveTo(x - 118, y - 82); c.lineTo(x, y - 140); c.lineTo(x + 118, y - 82); c.closePath(); c.fill();
  c.fillStyle = '#485c68'; c.fillRect(x - 118, y - 86, 236, 10);
  // ember crystal
  const pulse = 1 + Math.sin(t * 2.6) * 0.08;
  const lit = G.shrineLit;
  if (lit) {
    const glow = c.createRadialGradient(x, y - 28, 4, x, y - 28, 190);
    glow.addColorStop(0, 'rgba(255,190,90,0.75)'); glow.addColorStop(1, 'rgba(255,140,60,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(x, y - 28, 190, 0, 6.29); c.fill();
  }
  c.save(); c.translate(x, y - 30); c.scale(pulse, pulse);
  c.fillStyle = lit ? '#ffb84d' : '#9aa7ad';
  c.beginPath(); c.moveTo(0, -52); c.lineTo(24, -8); c.lineTo(12, 34); c.lineTo(-12, 34); c.lineTo(-24, -8); c.closePath(); c.fill();
  c.fillStyle = lit ? '#ffe3a3' : '#c3ced2';
  c.beginPath(); c.moveTo(0, -52); c.lineTo(24, -8); c.lineTo(0, 6); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = '#8a8272'; c.fillRect(x - 30, y + 2, 60, 34); // pedestal
  // lanterns
  [-104, 104].forEach(dx => {
    c.fillStyle = '#6e5a44'; c.fillRect(x + dx - 3, y - 6, 6, 48);
    c.fillStyle = lit ? '#ffd873' : '#a8b0a4'; c.fillRect(x + dx - 10, y - 26, 20, 22);
    c.strokeStyle = '#5a4632'; c.lineWidth = 2.5; c.strokeRect(x + dx - 10, y - 26, 20, 22);
  });
}
function drawRuins(c) {
  const x = 520, y = 2210;
  shadow(c, x + 18, y + 58, 120, 18);
  c.fillStyle = '#a9a28e';
  [[-92, -70, 26, 128], [-34, -96, 26, 154], [30, -52, 26, 110], [88, -84, 26, 142]].forEach(([dx, dy, w, h]) => {
    c.fillRect(x + dx, y + dy, w, h);
    c.fillStyle = '#8f8875'; c.fillRect(x + dx - 4, y + dy - 10, w + 8, 12); c.fillStyle = '#a9a28e';
  });
  c.fillStyle = '#98917c'; c.fillRect(x - 70, y - 116, 150, 20); // fallen lintel, tilted look via offset
  c.fillStyle = '#7d9683';
  for (let i = 0; i < 26; i++) { c.beginPath(); c.arc(x + rr(-120, 130), y + rr(-90, 50), rr(4, 11), 0, 6.29); c.fill(); }
}
function drawCharacter(c, x, y, cloak, dir, walkPhase, moving, opts = {}) {
  const bob = moving ? Math.abs(Math.sin(walkPhase)) * 4 : Math.sin(G.t * 2 + x) * 1.2;
  shadow(c, x, y + 4, 17, 6);
  const step = moving ? Math.sin(walkPhase) * 9 : 0;
  c.strokeStyle = '#4a3a2c'; c.lineWidth = 6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x - 5, y - 16 - bob); c.lineTo(x - 5 + step, y - 1); c.stroke();
  c.beginPath(); c.moveTo(x + 5, y - 16 - bob); c.lineTo(x + 5 - step, y - 1); c.stroke();
  // cloak body
  c.fillStyle = cloak;
  c.beginPath();
  c.moveTo(x - 14, y - 12 - bob); c.quadraticCurveTo(x - 16, y - 44 - bob, x, y - 46 - bob);
  c.quadraticCurveTo(x + 16, y - 44 - bob, x + 14, y - 12 - bob);
  c.quadraticCurveTo(x, y - 6 - bob, x - 14, y - 12 - bob); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.20)';
  c.beginPath(); c.ellipse(x - 5, y - 34 - bob, 6, 12, 0.3, 0, 6.29); c.fill();
  // belt + satchel
  c.fillStyle = '#5a3d24'; c.fillRect(x - 13, y - 24 - bob, 26, 5);
  c.fillStyle = '#a37c50'; c.fillRect(x + dir * 10 - 6, y - 20 - bob, 12, 11);
  // head + hood/hair
  c.fillStyle = '#f2c49b'; c.beginPath(); c.arc(x, y - 54 - bob, 11.5, 0, 6.29); c.fill();
  c.fillStyle = opts.hair || '#5a3a26';
  c.beginPath(); c.arc(x, y - 58 - bob, 11.5, Math.PI * 0.95, Math.PI * 2.05); c.fill();
  if (opts.elder) { // grey bun + staff
    c.fillStyle = '#e8e4da'; c.beginPath(); c.arc(x, y - 67 - bob, 6, 0, 6.29); c.fill();
    c.strokeStyle = '#6e4f30'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(x + 18, y - 62 - bob); c.lineTo(x + 20, y); c.stroke();
    c.fillStyle = '#ffd873'; c.beginPath(); c.arc(x + 18, y - 66 - bob, 6, 0, 6.29); c.fill();
  }
  if (opts.scarf) {
    c.fillStyle = '#e8b84b'; c.fillRect(x - 10, y - 46 - bob, 20, 7);
    c.beginPath(); c.moveTo(x - dir * 8, y - 42 - bob);
    c.quadraticCurveTo(x - dir * (24 + Math.sin(G.t * 5) * 4), y - 34 - bob, x - dir * 20, y - 24 - bob);
    c.lineTo(x - dir * 8, y - 36 - bob); c.fill();
  }
  // eyes
  c.fillStyle = '#33302a';
  c.beginPath(); c.arc(x + dir * 4 - 3.4, y - 53 - bob, 1.7, 0, 6.29); c.fill();
  c.beginPath(); c.arc(x + dir * 4 + 3.4, y - 53 - bob, 1.7, 0, 6.29); c.fill();
}
function drawHorse(c, x, y, dir, walkPhase, moving) {
  const bob = moving ? Math.abs(Math.sin(walkPhase * 1.4)) * 3 : 0;
  shadow(c, x, y + 6, 46, 11);
  c.save(); c.translate(x, y - bob); c.scale(dir, 1);
  const leg = moving ? Math.sin(walkPhase * 1.4) * 13 : 0;
  c.strokeStyle = '#7a5233'; c.lineWidth = 8; c.lineCap = 'round';
  [[-30, leg], [-20, -leg], [26, -leg], [36, leg]].forEach(([lx, sw]) => {
    c.beginPath(); c.moveTo(lx, -34); c.lineTo(lx + sw, -2); c.stroke();
  });
  c.fillStyle = '#96683f';
  c.beginPath(); c.ellipse(0, -48, 46, 21, 0, 0, 6.29); c.fill(); // body
  c.beginPath(); // neck + head
  c.moveTo(30, -60); c.quadraticCurveTo(52, -86, 66, -84); c.lineTo(84, -70);
  c.quadraticCurveTo(86, -60, 74, -58); c.lineTo(54, -60); c.quadraticCurveTo(44, -44, 34, -38);
  c.closePath(); c.fill();
  c.fillStyle = '#5a3d24'; // mane + tail
  c.beginPath(); c.moveTo(34, -62); c.quadraticCurveTo(50, -92, 64, -88); c.quadraticCurveTo(48, -70, 44, -50); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(-44, -58); c.quadraticCurveTo(-62, -34, -54, -8); c.quadraticCurveTo(-44, -30, -38, -46); c.closePath(); c.fill();
  c.fillStyle = '#c45a4a'; c.fillRect(-18, -72, 36, 14); // saddle blanket
  c.fillStyle = '#6e4a2f'; c.beginPath(); c.roundRect(-13, -78, 26, 12, 5); c.fill();
  c.fillStyle = '#2c2118'; c.beginPath(); c.arc(68, -74, 3, 0, 6.29); c.fill();
  c.restore();
}
function drawShard(c, s, t) {
  if (s.taken) return;
  const bobY = Math.sin(t * 2.4 + s.x) * 7;
  const glow = c.createRadialGradient(s.x, s.y - 34 + bobY, 2, s.x, s.y - 34 + bobY, 74);
  glow.addColorStop(0, 'rgba(255,196,92,0.85)'); glow.addColorStop(1, 'rgba(255,150,60,0)');
  c.fillStyle = glow; c.beginPath(); c.arc(s.x, s.y - 34 + bobY, 74, 0, 6.29); c.fill();
  shadow(c, s.x, s.y + 4, 15, 5);
  c.save(); c.translate(s.x, s.y - 34 + bobY); c.rotate(Math.sin(t * 1.7 + s.x) * 0.16);
  c.fillStyle = '#ffb84d';
  c.beginPath(); c.moveTo(0, -27); c.lineTo(14, -3); c.lineTo(7, 20); c.lineTo(-7, 20); c.lineTo(-14, -3); c.closePath(); c.fill();
  c.fillStyle = '#ffe9b0';
  c.beginPath(); c.moveTo(0, -27); c.lineTo(14, -3); c.lineTo(0, 5); c.closePath(); c.fill();
  c.restore();
  // light pillar so shards read from afar
  const pg = c.createLinearGradient(0, s.y - 230, 0, s.y);
  pg.addColorStop(0, 'rgba(255,205,110,0)'); pg.addColorStop(1, 'rgba(255,205,110,0.34)');
  c.fillStyle = pg; c.fillRect(s.x - 7, s.y - 230, 14, 230);
}

// ---- Quest ------------------------------------------------------------------
const QUESTS = [
  { title: 'The Cold Shrine', text: 'Speak with Elder Maren in Lantern Village', x: 720, y: 1520 },
  { title: 'Five Ember Shards', text: 'Gather the ember shards at the valley landmarks', x: 0, y: 0 },
  { title: 'Relight the Shrine', text: 'Carry the shards to the Ember Shrine (north)', x: 1720, y: 330 },
  { title: 'Word to the Village', text: 'Return to Elder Maren', x: 720, y: 1520 },
  { title: 'Lantern Road Lit', text: 'The valley glows again. Free roam — thank you for playing!', x: 720, y: 1520 },
];
function objective() {
  if (G.stage === 1) {
    const left = SHARDS.filter(s => !s.taken);
    if (!left.length) return QUESTS[2];
    left.sort((a, b) => dist(G.px, G.py, a.x, a.y) - dist(G.px, G.py, b.x, b.y));
    return { ...QUESTS[1], x: left[0].x, y: left[0].y, text: `Gather ember shards (${G.shards}/5) — nearest: ${left[0].place}` };
  }
  return QUESTS[G.stage];
}
const DIALOGS = {
  start: ['Elder Maren', 'The shrine ember has gone cold, and mist creeps over Mistmere. Five ember shards sleep at our landmarks — grove, bridge, windmill, lighthouse and ruins. Gather them, relight the shrine, and the Lantern Road will glow again. Take my horse with M when the road is long.'],
  mid: ['Elder Maren', 'The shards hum when you near them — follow their light pillars. The bridge crosses the river at Willow Bridge; the shrine waits north of it.'],
  done: ['Elder Maren', 'Look at that light! You have given the whole valley its evening back. Embervale thanks you, Lantern-bearer.'],
  miller: ['Bram the Miller', 'Wind is good today. Mind the sails, and if you see a glowing shard by my door, it is yours — it has been humming all week.'],
  wren: ['Wren', 'I race the fireflies at the grove. Press Shift to sprint — bet you cannot beat my horse, though. M, if you want to try.'],
  tobin: ['Old Tobin', 'Forty years I have kept this light. The shard by the shore rocks sings to the lake. Take it to the shrine, eh?'],
  pella: ['Pella', 'Barley is in, sky is kind. The farm road runs from the bridge — fastest way east if your feet are tired.'],
};
function talkTo(npc) {
  let key = npc.elder ? (G.stage === 0 ? 'start' : G.stage >= 3 ? 'done' : 'mid')
    : npc.name.startsWith('Bram') ? 'miller' : npc.name === 'Wren' ? 'wren'
    : npc.name.startsWith('Old') ? 'tobin' : 'pella';
  G.dialog = { name: DIALOGS[key][0], text: DIALOGS[key][1] };
  if (npc.elder && G.stage === 0) { G.stage = 1; toast('Quest updated: gather 5 ember shards'); chime([523, 659, 784]); }
  else if (npc.elder && G.stage === 3) { G.stage = 4; G.mode = 'end'; G.wonAt = G.t; burst(G.px, G.py - 60, '#ffd873', 60, 220); chime([523, 659, 784, 1047, 1319]); }
}
function blocked(x, y) {
  if (x < 46 || y < 70 || x > W - 46 || y > H - 30) return true;
  if (Math.abs(x - riverX(y)) < 92 && !(y > 1186 && y < 1314)) return true; // river, bridge crosses
  if (((x - 3000) / 415) ** 2 + ((y - 1850) / 315) ** 2 < 1) return true; // lake
  for (const h of HOUSES) if (Math.abs(x - h.x) < h.w / 2 + 8 && y > h.y - 6 && y < h.y + h.h / 2 + 12) return true;
  if (dist(x, y, 2380, 700) < 62 || dist(x, y, 2920, 1680) < 48) return true;
  return false;
}
function update(dt) {
  G.t += dt;
  if (!SHOT) G.dayT = (G.dayT + dt / 420) % 1; // slow day cycle
  if (G.toastT > 0) G.toastT -= dt;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; p.life -= dt * 0.85;
    if (p.life <= 0) particles.splice(i, 1);
  }
  NPCS.forEach(n => {
    n.x = n.hx + Math.sin(G.t * 0.24 + n.phase * 2.1) * 46;
    n.y = n.hy + Math.cos(G.t * 0.19 + n.phase * 1.7) * 26;
  });
  if (G.mode !== 'play') return;
  let mx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let my = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  if ((mx || my) && G.dialog) G.dialog = null;
  if (!mx && !my && G.target) {
    const d = dist(G.px, G.py, G.target.x, G.target.y);
    if (d < 14) G.target = null;
    else { mx = (G.target.x - G.px) / d; my = (G.target.y - G.py) / d; }
  }
  G.moving = !!(mx || my);
  if (G.moving) {
    const len = Math.hypot(mx, my); mx /= len; my /= len;
    if (mx) G.dir = mx > 0 ? 1 : -1;
    const speed = (G.mounted ? 430 : keys.has('shift') ? 330 : 225);
    const nx = G.px + mx * speed * dt, ny = G.py + my * speed * dt;
    if (!blocked(nx, G.py)) G.px = nx; else G.target = null;
    if (!blocked(G.px, ny)) G.py = ny; else G.target = null;
    G.walk += dt * (G.mounted ? 11 : 10);
    if (G.mounted && Math.random() < 0.35)
      particles.push({ x: G.px - G.dir * 40, y: G.py + 2, vx: -G.dir * 40, vy: -24, life: 0.55, color: 'rgba(216,192,150,0.8)', s: 3.4 });
  }
  // shard pickup
  if (G.stage >= 1) for (const s of SHARDS) {
    if (!s.taken && dist(G.px, G.py, s.x, s.y) < 58) {
      s.taken = true; G.shards++;
      burst(s.x, s.y - 36, '#ffcf7a', 42, 190); chime([784, 988, 1175]);
      toast(`Ember shard gathered at ${s.place} (${G.shards}/5)`);
      if (G.shards === 5 && G.stage === 1) { G.stage = 2; toast('All five shards! Carry them to the Ember Shrine'); }
    }
  }
  // shrine
  if (G.stage === 2 && dist(G.px, G.py, 1720, 360) < 130) {
    G.shrineLit = true; G.stage = 3;
    burst(1720, 300, '#ffb84d', 90, 300); burst(1720, 300, '#ffe9b0', 50, 200);
    chime([392, 523, 659, 784, 1047]);
    toast('The Ember Shrine blazes back to life! Return to Elder Maren');
  }
  // camera follow
  G.camX += (G.px - G.camX) * Math.min(1, dt * 4.2);
  G.camY += (G.py - 40 - G.camY) * Math.min(1, dt * 4.2);
}
function interact() {
  if (G.mode === 'title') { startGame(); return; }
  if (G.mode === 'end') { G.mode = 'play'; return; }
  if (G.dialog) { G.dialog = null; return; }
  const npc = NPCS.find(n => dist(G.px, G.py, n.x, n.y) < 96);
  if (npc) talkTo(npc);
}
function startGame() {
  G.mode = 'play'; G.dialog = null;
  toast('Speak with Elder Maren — WASD to walk, E to talk');
  chime([523, 659]);
}

// ---- Rendering ---------------------------------------------------------------
function roundPanel(c, x, y, w, h, r, fill) {
  c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
}
function wrapText(c, text, x, y, maxW, lineH) {
  const words = text.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (c.measureText(line + w).width > maxW && line) { c.fillText(line, x, yy); line = ''; yy += lineH; }
    line += w + ' ';
  }
  c.fillText(line.trim(), x, yy); return yy;
}
function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const scale = Math.min(vw / 1280, vh / 720) * G.zoom;
  const viewW = vw / scale, viewH = vh / scale;
  const camX = clamp(G.camX, viewW / 2 - 60, W - viewW / 2 + 60);
  const camY = clamp(G.camY, viewH / 2 - 60, H - viewH / 2 + 60);
  const ox = vw / 2 - camX * scale, oy = vh / 2 - camY * scale;
  ctx.fillStyle = '#4a7a42'; ctx.fillRect(0, 0, vw, vh);
  ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale);
  const tx0 = Math.max(0, camX - viewW / 2 - 40), ty0 = Math.max(0, camY - viewH / 2 - 40);
  const tx1 = Math.min(W, camX + viewW / 2 + 40), ty1 = Math.min(H, camY + viewH / 2 + 40);
  ctx.drawImage(terrain, tx0 / 2, ty0 / 2, (tx1 - tx0) / 2, (ty1 - ty0) / 2, tx0, ty0, tx1 - tx0, ty1 - ty0);
  // animated water sparkles
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 46; i++) {
    const y = ((i * 173 + G.t * 42) % H);
    const x = riverX(y) + Math.sin(i * 7.3) * 52;
    ctx.beginPath(); ctx.ellipse(x, y, 13, 2.6, 0, 0, 6.29); ctx.fill();
  }
  // route to objective (dotted guide)
  if (G.mode === 'play') {
    const o = objective();
    ctx.strokeStyle = 'rgba(255,216,115,0.75)'; ctx.lineWidth = 4; ctx.setLineDash([2, 17]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(G.px, G.py - 8); ctx.lineTo(o.x, o.y - 8); ctx.stroke(); ctx.setLineDash([]);
    const pulse = 1 + Math.sin(G.t * 3.4) * 0.16;
    ctx.strokeStyle = 'rgba(255,216,115,0.95)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(o.x, o.y + 6, 40 * pulse, 15 * pulse, 0, 0, 6.29); ctx.stroke();
    ctx.fillStyle = '#ffd873';
    ctx.save(); ctx.translate(o.x, o.y - 86 + Math.sin(G.t * 3) * 6);
    ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(-13, -6); ctx.lineTo(13, -6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ROCKS.forEach(r => { if (Math.abs(r.x - camX) > viewW / 2 + 60 || Math.abs(r.y - camY) > viewH / 2 + 60) return;
    ctx.fillStyle = '#9aa08e';
    ctx.beginPath(); ctx.ellipse(r.x, r.y, 17 * r.s, 11 * r.s, r.a, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.ellipse(r.x - 5 * r.s, r.y - 4 * r.s, 8 * r.s, 5 * r.s, r.a, 0, 6.29); ctx.fill();
  });
  // y-sorted world objects
  const drawables = [];
  TREES.forEach(t => { if (Math.abs(t.x - camX) < viewW / 2 + 130 && Math.abs(t.y - camY) < viewH / 2 + 170) drawables.push({ y: t.y, f: () => drawTree(ctx, t) }); });
  HOUSES.forEach(h => drawables.push({ y: h.y + 40, f: () => drawHouse(ctx, h) }));
  drawables.push({ y: 780, f: () => drawWindmill(ctx, G.t) });
  drawables.push({ y: 1760, f: () => drawLighthouse(ctx, G.t) });
  drawables.push({ y: 400, f: () => drawShrine(ctx, G.t) });
  drawables.push({ y: 2270, f: () => drawRuins(ctx) });
  SHARDS.forEach(s => drawables.push({ y: s.y, f: () => drawShard(ctx, s, G.t) }));
  NPCS.forEach(n => drawables.push({
    y: n.y, f: () => {
      drawCharacter(ctx, n.x, n.y, n.cloak, G.px >= n.x ? 1 : -1, 0, false, { elder: n.elder });
      if (G.mode === 'play' && dist(G.px, G.py, n.x, n.y) < 150) {
        ctx.font = '600 19px Georgia, serif'; ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(24,36,28,0.72)';
        const wdt = ctx.measureText(n.name).width + 22;
        ctx.beginPath(); ctx.roundRect(n.x - wdt / 2, n.y - 104, wdt, 28, 14); ctx.fill();
        ctx.fillStyle = '#ffe9b0'; ctx.fillText(n.name, n.x, n.y - 84);
      }
    }
  }));
  drawables.push({
    y: G.py + 2, f: () => {
      if (G.mounted) {
        drawHorse(ctx, G.px, G.py, G.dir, G.walk, G.moving);
        drawCharacter(ctx, G.px - G.dir * 2, G.py - 62, '#3f7a6a', G.dir, G.walk, false, { scarf: true });
      } else drawCharacter(ctx, G.px, G.py, '#3f7a6a', G.dir, G.walk, G.moving, { scarf: true });
    }
  });
  drawables.sort((a, b) => a.y - b.y).forEach(d => d.f());
  // particles + fireflies
  particles.forEach(p => {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.29); ctx.fill();
  });
  ctx.globalAlpha = 1;
  const dusk = clamp((G.dayT - 0.52) * 2.4, 0, 1);
  if (dusk > 0.05) for (let i = 0; i < 60; i++) {
    const fx = 620 + Math.sin(i * 12.9 + G.t * 0.7) * 420, fy = 520 + Math.cos(i * 7.7 + G.t * 0.5) * 300;
    ctx.globalAlpha = dusk * (0.35 + 0.65 * Math.abs(Math.sin(G.t * 2 + i)));
    ctx.fillStyle = '#ffe98a'; ctx.beginPath(); ctx.arc(fx, fy, 3, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // drifting cloud shadows
  ctx.fillStyle = 'rgba(30,55,45,0.13)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 613 + G.t * 26) % (W + 700)) - 350, cy = 260 + (i * 337) % 2000;
    ctx.beginPath(); ctx.ellipse(cx, cy, 300, 92, 0.2, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 180, cy + 40, 210, 70, 0.2, 0, 6.29); ctx.fill();
  }
  ctx.restore();
  // day-cycle tint + vignette
  const tint = G.dayT < 0.18 ? `rgba(255,170,110,${(0.18 - G.dayT) * 1.1})`
    : dusk > 0 ? `rgba(52,52,110,${dusk * 0.30})` : 'rgba(255,240,200,0.05)';
  ctx.fillStyle = tint; ctx.fillRect(0, 0, vw, vh);
  const vg = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.42, vw / 2, vh / 2, Math.max(vw, vh) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(16,28,22,0.38)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, vw, vh);
  if (G.mode === 'title') drawTitle();
  else { drawHUD(); if (G.mode === 'end') drawEnd(); }
}
function drawHUD() {
  const o = objective();
  // quest tracker
  roundPanel(ctx, 18, 18, 348, 122, 16, 'rgba(22,36,28,0.78)');
  ctx.strokeStyle = 'rgba(255,216,115,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(18, 18, 348, 122, 16); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd873'; ctx.font = '700 15px Georgia, serif';
  ctx.fillText('✦ ' + o.title.toUpperCase(), 36, 46);
  ctx.fillStyle = '#f4ecd8'; ctx.font = '17px Georgia, serif';
  wrapText(ctx, o.text, 36, 72, 316, 21);
  // shard pips
  for (let i = 0; i < 5; i++) {
    ctx.save(); ctx.translate(46 + i * 30, 120);
    ctx.fillStyle = i < G.shards ? '#ffb84d' : 'rgba(244,236,216,0.28)';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 0); ctx.lineTo(3, 9); ctx.lineTo(-3, 9); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#cfd8c2'; ctx.font = '14px Georgia, serif';
  ctx.fillText(G.mounted ? '🐴 riding — M to dismount' : 'on foot — M to ride', 212, 125);
  // minimap
  const mw = 232, mh = 171, mx0 = vw - mw - 18, my0 = 18;
  roundPanel(ctx, mx0, my0, mw, mh, 14, 'rgba(22,36,28,0.78)');
  ctx.save();
  ctx.beginPath(); ctx.roundRect(mx0 + 6, my0 + 6, mw - 12, mh - 12, 10); ctx.clip();
  ctx.fillStyle = '#6da34e'; ctx.fillRect(mx0, my0, mw, mh);
  const sx = (mw - 12) / W, sy = (mh - 12) / H;
  ctx.strokeStyle = '#5aa7c9'; ctx.lineWidth = 7; ctx.beginPath();
  for (let y = 0; y <= H; y += 120) { const px = mx0 + 6 + riverX(y) * sx, py = my0 + 6 + y * sy; y ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.stroke();
  ctx.fillStyle = '#5aa7c9';
  ctx.beginPath(); ctx.ellipse(mx0 + 6 + 3000 * sx, my0 + 6 + 1850 * sy, 425 * sx, 325 * sy, 0, 0, 6.29); ctx.fill();
  ctx.font = '600 10.5px Georgia, serif'; ctx.textAlign = 'center';
  LANDMARKS.forEach(l => {
    const px = mx0 + 6 + l.x * sx, py = my0 + 6 + l.y * sy;
    ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(px, py, 3.4, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(20,34,26,0.9)';
    ctx.fillText(l.name.replace('Lantern ', '').replace('Willow ', ''), clamp(px, mx0 + 42, mx0 + mw - 42), py - 6);
  });
  SHARDS.forEach(s => { if (!s.taken) { ctx.fillStyle = '#ffb84d'; ctx.beginPath(); ctx.arc(mx0 + 6 + s.x * sx, my0 + 6 + s.y * sy, 4, 0, 6.29); ctx.fill(); } });
  const px = mx0 + 6 + G.px * sx, py = my0 + 6 + G.py * sy;
  ctx.fillStyle = '#ff5f4d'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(px, py, 5.5, 0, 6.29); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,216,115,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(mx0, my0, mw, mh, 14); ctx.stroke();
  // controls hint
  ctx.textAlign = 'center'; ctx.font = '15px Georgia, serif';
  const hint = 'WASD / click — move · Shift — sprint · M — horse · E — talk · wheel — zoom';
  const hw = ctx.measureText(hint).width + 36;
  roundPanel(ctx, vw / 2 - hw / 2, vh - 44, hw, 32, 16, 'rgba(22,36,28,0.66)');
  ctx.fillStyle = '#e8e0c8'; ctx.fillText(hint, vw / 2, vh - 23);
  // toast
  if (G.toastT > 0 && G.toast) {
    ctx.globalAlpha = clamp(G.toastT, 0, 1);
    ctx.font = '600 19px Georgia, serif';
    const tw = ctx.measureText(G.toast).width + 44;
    roundPanel(ctx, vw / 2 - tw / 2, 26, tw, 40, 20, 'rgba(58,42,22,0.86)');
    ctx.fillStyle = '#ffe9b0'; ctx.fillText(G.toast, vw / 2, 52);
    ctx.globalAlpha = 1;
  }
  // dialog
  if (G.dialog) {
    const dw = Math.min(760, vw - 60), dx = vw / 2 - dw / 2, dy = vh - 196;
    roundPanel(ctx, dx, dy, dw, 132, 18, 'rgba(26,38,30,0.92)');
    ctx.strokeStyle = 'rgba(255,216,115,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(dx, dy, dw, 132, 18); ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd873'; ctx.font = '700 20px Georgia, serif';
    ctx.fillText(G.dialog.name, dx + 26, dy + 36);
    ctx.fillStyle = '#f4ecd8'; ctx.font = '18px Georgia, serif';
    wrapText(ctx, G.dialog.text, dx + 26, dy + 66, dw - 52, 24);
    ctx.fillStyle = '#b9c4a8'; ctx.font = '14px Georgia, serif'; ctx.textAlign = 'right';
    ctx.fillText('E / click to continue ▸', dx + dw - 22, dy + 116);
  }
}
function drawTitle() {
  const g = ctx.createLinearGradient(0, 0, 0, vh);
  g.addColorStop(0, 'rgba(18,34,30,0.42)'); g.addColorStop(0.55, 'rgba(18,34,30,0.10)'); g.addColorStop(1, 'rgba(18,34,30,0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#ffe9b0'; ctx.font = `700 ${Math.min(96, vw * 0.085)}px Georgia, serif`;
  ctx.fillText('EMBERVALE', vw / 2, vh * 0.30);
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#f4ecd8'; ctx.font = `italic ${Math.min(30, vw * 0.03)}px Georgia, serif`;
  ctx.fillText('— The Lantern Road —', vw / 2, vh * 0.30 + 48);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.font = '19px Georgia, serif'; ctx.fillStyle = '#eef3df';
  wrapTextCentered('An open valley of villages, rivers and old shrines. Gather five ember shards,', vw / 2, vh * 0.30 + 96);
  wrapTextCentered('ride the Lantern Road, and bring the evening light back home.', vw / 2, vh * 0.30 + 124);
  // start button
  const bw = 300, bh = 58, bx = vw / 2 - bw / 2, by = vh * 0.66;
  const pulse = 1 + Math.sin(G.t * 2.6) * 0.02;
  ctx.save(); ctx.translate(vw / 2, by + bh / 2); ctx.scale(pulse, pulse); ctx.translate(-vw / 2, -(by + bh / 2));
  roundPanel(ctx, bx, by, bw, bh, 29, '#c96a35');
  ctx.strokeStyle = '#ffd873'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 29); ctx.stroke();
  ctx.fillStyle = '#fff6e0'; ctx.font = '700 24px Georgia, serif';
  ctx.fillText('▶  Begin the Journey', vw / 2, by + 38);
  ctx.restore();
  ctx.font = '16px Georgia, serif'; ctx.fillStyle = 'rgba(244,236,216,0.92)';
  ctx.fillText('WASD / click to move · Shift sprint · M horse · E talk · wheel zoom', vw / 2, by + bh + 38);
}
function wrapTextCentered(text, x, y) { ctx.textAlign = 'center'; ctx.fillText(text, x, y); }
function drawEnd() {
  ctx.fillStyle = 'rgba(20,30,34,0.42)'; ctx.fillRect(0, 0, vw, vh);
  const pw = Math.min(620, vw - 60), ph = 300, px = vw / 2 - pw / 2, py = vh / 2 - ph / 2;
  roundPanel(ctx, px, py, pw, ph, 24, 'rgba(28,42,34,0.94)');
  ctx.strokeStyle = '#ffd873'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 24); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd873'; ctx.font = '52px Georgia, serif';
  ctx.fillText('✦', vw / 2, py + 76);
  ctx.font = '700 40px Georgia, serif'; ctx.fillStyle = '#ffe9b0';
  ctx.fillText('The Lantern Road Is Lit', vw / 2, py + 132);
  ctx.font = '19px Georgia, serif'; ctx.fillStyle = '#f4ecd8';
  wrapTextCentered('Five shards gathered, one shrine rekindled,', vw / 2, py + 172);
  wrapTextCentered('and a whole valley glowing for the night ahead.', vw / 2, py + 200);
  ctx.font = '600 18px Georgia, serif'; ctx.fillStyle = '#cfd8c2';
  ctx.fillText('Press E or click to keep exploring Embervale', vw / 2, py + 252);
}

// ---- Input --------------------------------------------------------------------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ } }
  if (k === 'e' || k === 'enter' || k === ' ') { interact(); return; }
  if (k === 'm' && G.mode === 'play') {
    G.mounted = !G.mounted;
    toast(G.mounted ? 'You saddle up — ride!' : 'You dismount.');
    if (G.mounted) burst(G.px, G.py - 30, '#d8c096', 14, 90);
    return;
  }
  keys.add(k === 'shift' ? 'shift' : k);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', e => {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ } }
  if (G.mode !== 'play' || G.dialog) { interact(); return; }
  const scale = Math.min(vw / 1280, vh / 720) * G.zoom;
  const camX = clamp(G.camX, vw / scale / 2 - 60, W - vw / scale / 2 + 60);
  const camY = clamp(G.camY, vh / scale / 2 - 60, H - vh / scale / 2 + 60);
  const wx = camX + (e.clientX - vw / 2) / scale, wy = camY + (e.clientY - vh / 2) / scale;
  const npc = NPCS.find(n => dist(wx, wy, n.x, n.y) < 70);
  if (npc && dist(G.px, G.py, npc.x, npc.y) < 130) { talkTo(npc); return; }
  G.target = { x: clamp(wx, 50, W - 50), y: clamp(wy, 70, H - 40) };
  burst(G.target.x, G.target.y, '#ffd873', 8, 60);
});
addEventListener('wheel', e => { G.zoom = clamp(G.zoom - Math.sign(e.deltaY) * 0.09, 0.78, 1.45); }, { passive: true });

// ---- Screenshot staging (?shot=start|village|play|end) ------------------------
if (SHOT === 'start') {
  G.mode = 'title'; G.dayT = 0.62; G.camX = 760; G.camY = 1450; G.px = 720; G.py = 1620; G.t = 3.2;
} else if (SHOT === 'village') {
  G.mode = 'play'; G.dayT = 0.30; G.px = 664; G.py = 1566; G.dir = 1; G.camX = 720; G.camY = 1480; G.t = 5.1;
  G.dialog = { name: DIALOGS.start[0], text: DIALOGS.start[1] };
} else if (SHOT === 'play') {
  G.mode = 'play'; G.dayT = 0.58; G.stage = 1; G.shards = 2;
  SHARDS[0].taken = SHARDS[1].taken = true;
  G.px = 2020; G.py = 960; G.dir = 1; G.mounted = true; G.moving = true; G.walk = 2.2;
  G.camX = 2120; G.camY = 880; G.t = 7.4;
  G.toast = 'Ember shard gathered at Willow Bridge (2/5)'; G.toastT = 4;
} else if (SHOT === 'end') {
  G.mode = 'end'; G.dayT = 0.86; G.stage = 4; G.shards = 5; G.shrineLit = true;
  SHARDS.forEach(s => s.taken = true);
  G.px = 1630; G.py = 420; G.dir = 1; G.camX = 1720; G.camY = 580; G.t = 9.3;
  for (let i = 0; i < 46; i++)
    particles.push({ x: 1720 + Math.sin(i * 2.4) * 190, y: 330 + Math.cos(i * 1.9) * 110, vx: 0, vy: -16, life: 1, color: '#ffcf7a', s: 3.2 });
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__embervale = G; // handy for automated checks
