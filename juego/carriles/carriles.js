/* ¡Corre, sonidista! · modo carriles. Falso 3D en Canvas 2D (proyección en perspectiva), sin dependencias. */
(function () {
'use strict';
/* Personaje de espaldas: back.png, 16 cuadros de 58×70, una fila por paleta (Arrayán, Chilco, Campanilla).
   0-7 carrera · 8 impulso · 9 subida · 10 punto alto · 11 caída · 12-13 rodando · 14 inclinado */
var CW = 58, CH = 70, CX = 22;
var LW = 50;                             /* ancho de carril (unidades de mundo = px a la distancia del personaje) */
var D = 170, F = 170;                    /* cámara: distancia detrás del personaje y focal */
var DMAX = 2300;                         /* distancia de dibujo */
var PXM = 38;                            /* unidades por metro */
var W = 180, H = 320, HOR = 110, CAMY = 166, lift = 0, CY = 166, S = 1;
var cv = document.getElementById('cv'), ctx = cv.getContext('2d');
var LOGO = new Image(); LOGO.src = '../../logo.webp';
var chr = new Image(); chr.src = '../back.png';
var K = { best: 'faa26-carril-best', pal: 'faa26-juego-pal', mute: 'faa26-juego-mute' };
function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function $(id) { return document.getElementById(id); }
function show(id) { $(id).hidden = false; }
function hide(id) { $(id).hidden = true; }

var best = lsGet(K.best, 0), pal = lsGet(K.pal, 0), muted = lsGet(K.mute, false), takes = 0;
var LG = window.FAALogros || null, R = null, chkT = 0, pauseAt = 0;
var playT = 0, st = 'menu', p, obs, coins, decos, pups, dist, speed, seed, rowZ, frameT = 0, deadT = 0, shake = 0, camX = 0, nCoins = 0, decoZ = 0, mountains = [];

/* ---------- Tamaño: la resolución interna sigue la forma de la pantalla ---------- */
function resize() {
  var r = cv.parentElement.getBoundingClientRect();
  H = Math.round(Math.max(220, Math.min(340, r.height / 2.2)));
  W = Math.round(Math.max(150, Math.min(640, H * r.width / Math.max(r.height, 1))));
  /* el mundo se calcula en unidades chicas (W×H) pero se dibuja a la resolución real de la pantalla,
     sin redondear posiciones: así nada "tiembla" al moverse y los textos se leen */
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  S = cv.height / H;
  HOR = Math.round(H * 0.34);
  CAMY = (H - 44 - HOR) * D / F;
  draw();
}
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
(function () { var s = 11, n = 64, raw = [], i; for (i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; raw.push((s >>> 16) / 65536); } for (i = 0; i < n; i++) { mountains.push((raw[i] * 2 + raw[(i + 1) % n] + raw[(i + n - 1) % n]) / 4); } })();

/* ---------- Sonido mínimo (WebAudio, sin archivos) ---------- */
var ac = null;
function beep(f1, f2, dur, type, vol) {
  if (muted) { return; }
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type || 'square'; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol || 0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  } catch (e) {}
}

/* ---------- Partida ---------- */
function reset() {
  p = { lane: 0, x: 0, nudge: 0, y: 0, vy: 0, air: false, roll: 0, stumble: -9, land: 0, buf: 0, grace: 0, mag: 0, sj: 0, fly: 0, inv: 0 };
  obs = []; coins = []; pups = []; decos = []; dist = 0; speed = VMIN; nCoins = 0; deadT = 0; shake = 0; camX = 0;
  seed = (Date.now() & 0xffff) || 1; rowZ = 900; decoZ = 0;
  /* contadores para las medallas (los demás se llenan con LG.run) */
  R = LG ? LG.run() : {};
  R.jumpAt = 0; R.laneAt = 0; R.roofRun = 0; R.lastTruck = null; R.chain = 0; R.magCur = 0; R.flyN = 0; R.flyGot = 0; R.flyId = 0;
  R.kinds = {}; R.zigT = []; R.stAt = -1;
  fillWorld();
  $('coins').textContent = '0'; $('score').textContent = '0';
}
function start() { reset(); playT = 0; st = 'play'; takes++; hide('start'); hide('over'); hide('pause'); beep(330, 660, 0.12, 'triangle', 0.05); }
function over() {
  st = 'over'; deadT = 0; shake = 0.35; beep(220, 55, 0.45, 'sawtooth', 0.07);
  if (navigator.vibrate) { try { navigator.vibrate(90); } catch (e) {} }
  var m = Math.floor(dist / PXM), rec = m > best;
  if (LG) { R.dist = m; R.coins = nCoins; R.secs = playT; R.recs = rec ? 1 : 0; LG.end(R, { pal: pal }); }
  if (rec) { best = m; lsSet(K.best, best); }
  $('final').textContent = m; $('fcoins').textContent = nCoins; $('take').textContent = takes; $('best').textContent = best;
  $('rec').textContent = rec ? '¡nuevo récord en este teléfono!' : 'récord ' + best + ' m';
  if (window.FAARank) { FAARank.over({ score: m, coins: nCoins, secs: playT, jumps: R.jumps, rolls: R.rolls, lanes: R.lanes, passed: R.passed }); }
  setTimeout(function () { show('over'); }, 600);
}

/* ---------- Generación procedural ----------
   Los obstáculos vienen en filas. Tipos: low (saltar), duck (rodar), stack y truck (cambiar de carril).
   Cada fila se valida: desde cualquier carril posible tiene que existir un carril libre alcanzable. */
var HARD = { stack: 1, truck: 1 };
function hardAt(lane, z1, z2, extra) {
  var list = extra ? obs.concat(extra) : obs;
  for (var i = 0; i < list.length; i++) { var o = list[i]; if (HARD[o.t] && o.lane === lane && o.z < z2 && o.z + o.len > z1) { return true; } }
  return false;
}
function fair(z, row) {
  /* carriles donde podría estar el jugador justo antes de la fila */
  var from = [-1, 0, 1].filter(function (l) { return !hardAt(l, z - 160, z - 20, row); });
  var to = [-1, 0, 1].filter(function (l) { return !hardAt(l, z - 10, z + 40, row); });
  if (!to.length) { return false; }
  return from.every(function (a) {
    return to.some(function (b) {
      var lo = Math.min(a, b), hi = Math.max(a, b);
      for (var l = lo; l <= hi; l++) { if (hardAt(l, z - 160, z - 10, row) && l !== a) { return false; } }
      return true;
    });
  });
}
function wpick(list) { var tot = 0, i; for (i = 0; i < list.length; i++) { tot += list[i][1]; } var r = rnd() * tot; for (i = 0; i < list.length; i++) { r -= list[i][1]; if (r <= 0) { return list[i][0]; } } return list[0][0]; }
/* Dificultad: arranca más suave y sube de a poco hasta los 5000 m (velocidad, densidad y filas de tres). */
var VMIN = 400, VMAX = 960, DIFM = 5000;
function dif(m) { return Math.pow(Math.max(0, Math.min(1, m / DIFM)), 0.75); }
function speedAt(m) { return VMIN + (VMAX - VMIN) * dif(m); }
function makeRow(z) {
  var m = (z + dist) / PXM, n = 1, f = dif(m);
  if (m > 40 && rnd() < 0.35 + 0.3 * f) { n = 2; }
  if (m > 220 && rnd() < 0.08 + 0.37 * f) { n = 3; }
  /* no poner nada en un carril que todavía está ocupado por un camión */
  var lanes = [-1, 0, 1].filter(function (l) { return !hardAt(l, z - 40, z + 66); }).sort(function () { return rnd() - 0.5; }).slice(0, n), row = [];
  if (!lanes.length) { return; }
  lanes.forEach(function (l, i) {
    var types = [['low', 4]];
    if (m > 20) { types.push(['duck', 3]); }
    if (m > 10 && i < 2) { types.push(['stack', 3]); }
    if (m > 70 && i < 2) { types.push(['truck', 2]); }
    var t = wpick(types), o = { t: t, lane: l, z: z, len: 26, v: rnd() < 0.5 ? 0 : 1 };
    if (t === 'truck') { o.len = Math.round(260 + rnd() * (m > 200 ? 520 : 300)); }
    row.push(o);
  });
  /* si la fila no es justa, los obstáculos duros pasan a ser saltables */
  for (var k = 0; k < 3 && !fair(z, row); k++) { row.forEach(function (o) { if (HARD[o.t] && !fair(z, row)) { o.t = rnd() < 0.5 ? 'low' : 'duck'; o.len = 26; } }); }
  /* nada de fichas metidas dentro de un obstáculo */
  coins = coins.filter(function (c) { return c.y > 90 || !row.some(function (o) { return o.lane === c.lane && c.z > o.z - 40 && c.z < o.z + o.len + 40; }); });
  pups = pups.filter(function (u) { return !row.some(function (o) { return o.lane === u.lane && u.z > o.z - 40 && u.z < o.z + o.len + 40; }); });
  obs = obs.concat(row);
  /* fichas en lugares difíciles: en arco sobre lo que se salta, bajo las pancartas y justo detrás de los obstáculos */
  var placed = 0;
  row.forEach(function (o) {
    if (placed >= 2 || rnd() > (o.t === 'stack' ? 0.4 : 0.7)) { return; }
    var c, mid = o.z + o.len / 2, after = o.z + o.len + 26;
    if (o.t === 'low') {
      /* el arco sigue la curva real del salto a la velocidad que habrá al llegar: más rápido = fichas más separadas */
      var v = speedAt((z + dist) / PXM), ta = JV / G;
      for (c = -2; c <= 2; c++) { var t = ta + c * 0.112; coins.push({ lane: o.lane, z: mid + v * (t - ta), y: 16 + JV * t - G * t * t / 2, ph: c * 0.6 }); }
      after = mid + v * (2 * ta - ta) + 30;
    } else if (o.t === 'duck') {
      for (c = 0; c < 3; c++) { coins.push({ lane: o.lane, z: o.z - 6 + c * 19, y: 9, ph: c * 0.6 }); }
    } else if (o.t !== 'stack') { return; }
    var n2 = o.t === 'stack' ? 4 : 3;
    for (c = 0; c < n2; c++) { coins.push({ lane: o.lane, z: after + c * 30, y: 16, ph: c * 0.6 }); }
    placed++;
  });
  /* fichas en el techo de camiones y pilas (se llega con las zapatillas o desde arriba de otro camión) */
  row.forEach(function (o) {
    if (o.t === 'truck' && rnd() < 0.6) { for (var zc = o.z + 40; zc < o.z + o.len - 30; zc += 42) { coins.push({ lane: o.lane, z: zc, y: TOP.truck + 16, ph: zc * 0.02 }); } }
    else if (o.t === 'stack' && rnd() < 0.3) { coins.push({ lane: o.lane, z: o.z + o.len / 2, y: TOP.stack + 16, ph: 0 }); }
  });
  /* poderes: pocos y en lugares difíciles (detrás de algo duro, en lo alto de un salto o bajo una pancarta) */
  if (m > 35 && !pups.length && !p.mag && !p.sj && !p.fly && rnd() < 0.08) {
    var host = row[Math.floor(rnd() * row.length)], kind = ['mag', 'jump', 'fly'][Math.floor(rnd() * 3)], pu = { k: kind, lane: host.lane, ph: 0 };
    if (HARD[host.t]) { pu.z = host.z + host.len + 22; pu.y = 16; }
    else if (host.t === 'low') { pu.z = host.z + host.len / 2; pu.y = 16 + JV * JV / (2 * G) - 4; }
    else { pu.z = host.z + 13; pu.y = 8; }
    coins = coins.filter(function (c) { return c.lane !== pu.lane || Math.abs(c.z - pu.z) > 28; });
    pups.push(pu);
  }
  /* de vez en cuando, una tira fácil en un carril libre */
  if (!placed && rnd() < 0.3) {
    var free = [-1, 0, 1].filter(function (l) { return !row.some(function (o) { return o.lane === l; }) && !hardAt(l, z + 30, z + 260); });
    if (free.length) {
      var cl = free[Math.floor(rnd() * free.length)];
      for (var k2 = 0; k2 < 4; k2++) { coins.push({ lane: cl, z: z + 70 + k2 * 42, y: 16, ph: k2 * 0.6 }); }
    }
  }
}
function fillWorld() {
  while (rowZ < DMAX) {
    var m = (rowZ + dist) / PXM;
    makeRow(rowZ);
    var gapT = 1.2 - 0.62 * dif(m) + rnd() * 0.45;
    var last = obs[obs.length - 1], extra = last && last.t === 'truck' ? last.len * 0.35 : 0;
    rowZ += Math.max(240, speed * gapT) + extra;
  }
  while (decoZ < DMAX) {
    [-1, 1].forEach(function (side) {
      if (rnd() < 0.3) { return; }
      if (rnd() < 0.12) { decos.push({ k: 'logo', x: side * (1.5 * LW + 60), z: decoZ + rnd() * 40 }); return; }
      decos.push({ k: 'crowd', side: side, x: side * (1.5 * LW + 16 + rnd() * 26), z: decoZ + rnd() * 50, i: Math.floor(rnd() * CROWDS.length) });
    });
    if (rnd() < 0.5) { decos.push({ k: 'flyer', x: (rnd() < 0.5 ? -1 : 1) * (1.5 * LW + 14 + rnd() * 40), y: 40 + rnd() * 50, z: decoZ + 60, ph: rnd() * 6 }); }
    decoZ += 150 + rnd() * 110;
  }
}

/* ---------- Gráfica de la marcha: siluetas simples con carteles, pancartas, banderas y panfletos ----------
   Se dibujan una sola vez al empezar, en alta resolución, y después se usan como imágenes. */
function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
var TXT = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif';
var MPAL = { body: ['#3b1a0b', '#4a2310', '#552a14', '#2e1408'], coat: '#b3a582', sign: '#d2c59c', ink: '#2a1207', cel: '#86aabb', wht: '#d8cfae' };
var SIGNS = ['EDUCACIÓN|PÚBLICA', 'LA UNI|SE DEFIENDE', 'PRESUPUESTO|YA', '1918', 'NI UN PASO|ATRÁS', 'LIBRE Y|GRATUITA', 'UNRN', 'DEFENDAMOS|LA UNI', 'ARTE|PÚBLICO', 'FAA!', 'REFORMA|1918'];
var BANNERS = ['EL MANIFIESTO ES AHORA!', 'UNIVERSIDAD PÚBLICA', 'EDUCACIÓN PÚBLICA', 'LA UNI SE DEFIENDE'];
var CROWDS = [], Q = 4;
function person(g, x, base, col, coat, arm) {
  g.fillStyle = col; g.fillRect(x - 3, base - 10, 2.6, 10); g.fillRect(x + 0.6, base - 10, 2.6, 10);      /* piernas */
  g.fillStyle = coat ? MPAL.coat : col;
  g.beginPath(); g.moveTo(x - 4.5, base - 9); g.lineTo(x - 4, base - 19); g.quadraticCurveTo(x, base - 23, x + 4.2, base - 19); g.lineTo(x + 4.7, base - 9); g.closePath(); g.fill(); /* cuerpo */
  g.fillStyle = col; g.beginPath(); g.arc(x + 0.1, base - 25.5, 3.3, 0, 7); g.fill();                      /* cabeza */
  if (arm) { g.strokeStyle = coat ? MPAL.coat : col; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + arm * 3, base - 19); g.lineTo(x + arm * 5, base - 30); g.stroke(); }
}
function sign(g, x, base, text) {
  var L = text.split('|'); g.font = '800 4.4px ' + TXT;
  var w = Math.max.apply(null, L.map(function (l) { return g.measureText(l).width; })) + 4, h = L.length * 5 + 2.6, top = base - 31 - 6 - h;
  g.fillStyle = MPAL.ink; g.fillRect(x - 0.5, top + h, 1, 9);
  g.fillRect(x - w / 2 - 0.6, top - 0.6, w + 1.2, h + 1.2);
  g.fillStyle = MPAL.sign; g.fillRect(x - w / 2, top, w, h);
  g.fillStyle = MPAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  L.forEach(function (l, i) { g.fillText(l, x, top + 1.3 + 2.5 + i * 5); });
}
function flag(g, x, base) {
  g.fillStyle = MPAL.ink; g.fillRect(x - 0.4, base - 52, 0.9, 24);
  g.fillStyle = MPAL.cel; g.fillRect(x + 0.5, base - 52, 13, 3); g.fillRect(x + 0.5, base - 46, 13, 3);
  g.fillStyle = MPAL.wht; g.fillRect(x + 0.5, base - 49, 13, 3);
}
function makeCrowd(seedC) {
  var sd = seedC, r = function () { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  var W2 = 110, H2 = 64, base = H2 - 2, c = canvas(W2 * Q, H2 * Q), g = c.getContext('2d'), col = function () { return MPAL.body[Math.floor(r() * 4)]; };
  c.uw = W2; c.uh = H2; g.scale(Q, Q);
  /* fila de atrás, más oscura */
  g.fillStyle = '#2a1207';
  for (var x = 6; x < W2 - 4; x += 9 + Math.floor(r() * 6)) { var hb = 24 + r() * 4; g.beginPath(); g.arc(x + 3.5, base - hb, 3, 0, 7); g.fill(); g.fillRect(x + 0.5, base - hb + 2, 6, hb - 2); }
  if (r() < 0.45) {
    /* pancarta sostenida por dos personas */
    var t = BANNERS[Math.floor(r() * BANNERS.length)], fs = 5.4;
    g.font = '800 ' + fs + 'px ' + TXT;
    var tw = g.measureText(t).width;
    if (tw > W2 - 16) { fs = fs * (W2 - 16) / tw; g.font = '800 ' + fs + 'px ' + TXT; tw = g.measureText(t).width; }
    var bw = tw + 8, bx = (W2 - bw) / 2;
    person(g, bx + 3, base, col(), r() < 0.4, 0); person(g, bx + bw - 4, base, col(), r() < 0.4, 0);
    for (var k = 0; k < 2; k++) { person(g, bx + 20 + r() * (bw - 40), base, col(), r() < 0.5, 0); }
    g.fillStyle = MPAL.ink; g.fillRect(bx - 0.7, base - 33.7, bw + 1.4, 10.4);
    g.fillStyle = r() < 0.5 ? MPAL.sign : MPAL.cel; g.fillRect(bx, base - 33, bw, 9);
    g.fillStyle = MPAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, bx + bw / 2, base - 28.4);
  } else {
    var n = 4 + Math.floor(r() * 3), step = (W2 - 16) / (n - 1), signs = 0;
    for (var i = 0; i < n; i++) {
      var hx = 8 + i * step + r() * 4, kind = r();
      if (kind < 0.45 && signs < 2) { person(g, hx, base, col(), r() < 0.4, 1); sign(g, hx + 5, base, SIGNS[Math.floor(r() * SIGNS.length)]); signs++; }
      else if (kind < 0.6) { person(g, hx, base, col(), r() < 0.4, 1); flag(g, hx + 5, base); }
      else { person(g, hx, base, col(), r() < 0.4, r() < 0.3 ? -1 : 0); }
    }
  }
  /* panfletos en el piso */
  g.fillStyle = MPAL.wht;
  for (var f = 0; f < 4; f++) { g.fillRect(r() * (W2 - 4), base - r() * 1.5, 3, 1); }
  return c;
}
for (var ci = 0; ci < 12; ci++) { CROWDS.push(makeCrowd(ci * 7919 + 13)); }
/* pancartas de los obstáculos de agacharse (celestes) */
var DUCKS = ['EDUCACIÓN|PÚBLICA', 'LA UNI|SE DEFIENDE', 'NI UN PASO|ATRÁS'].map(function (t) {
  var q = 6, c = canvas(48 * q, 20 * q), g = c.getContext('2d'), L = t.split('|');
  g.scale(q, q);
  g.fillStyle = '#74C6E8'; g.fillRect(0, 0, 48, 20);
  g.fillStyle = '#F6EFC4'; g.fillRect(0, 0, 48, 1.6); g.fillRect(0, 18.4, 48, 1.6);
  g.fillStyle = '#10283c'; g.font = '900 7.2px ' + TXT; g.textAlign = 'center'; g.textBaseline = 'middle';
  L.forEach(function (l, i) { var w = g.measureText(l).width, k = Math.min(1, 44 / w); g.save(); g.translate(24, 6 + i * 8); g.scale(k, 1); g.fillText(l, 0, 0); g.restore(); });
  return c;
});
/* ficha: el 26 de la identidad del festival */
var N26 = new Image(); N26.src = '../n26.png';

/* ---------- Física (paso fijo) ---------- */
var G = 1700, JV = 455, JV2 = 760, STEP = 1 / 120, ROLL = 0.8, GRACE = 12, FLYY = 150;
var TOP = { truck: 86, stack: 96 };
function update(dt) {
  frameT += dt;
  if (shake > 0) { shake = Math.max(0, shake - dt); }
  if (st === 'over') { deadT += dt; return; }
  if (st !== 'play') { return; }
  playT += dt;
  speed = speedAt(dist / PXM);
  var dz = speed * dt; dist += dz;
  if (dist / PXM >= FINM) { fin(); return; }
  rowZ -= dz; decoZ -= dz;
  for (var i = obs.length - 1; i >= 0; i--) { obs[i].z -= dz; if (obs[i].z + obs[i].len < -D + 20) { obs.splice(i, 1); R.passed++; } }
  for (i = coins.length - 1; i >= 0; i--) { coins[i].z -= dz; if (coins[i].z < -60) { coins.splice(i, 1); } }
  for (i = decos.length - 1; i >= 0; i--) { decos[i].z -= dz; if (decos[i].z < -D + 30) { decos.splice(i, 1); } }
  fillWorld();
  for (i = pups.length - 1; i >= 0; i--) { pups[i].z -= dz; if (pups[i].z < -60) { pups.splice(i, 1); } }
  /* personaje */
  p.x += (p.lane * LW - p.x) * Math.min(1, dt * 24);
  p.nudge *= Math.max(0, 1 - dt * 10);
  ['mag', 'sj', 'inv'].forEach(function (k) { if (p[k] > 0) { p[k] = Math.max(0, p[k] - dt); } });
  if (p.fly > 0) {
    /* volando: sube al cielo y no choca; al terminar, cae con unos segundos de protección */
    p.fly = Math.max(0, p.fly - dt);
    p.y += (FLYY - p.y) * Math.min(1, dt * 3); p.vy = 0; p.roll = 0;
    if (p.fly === 0) { p.air = true; p.inv = 2; if (R.flyN && R.flyGot >= R.flyN) { R.flyAll++; } R.flyN = 0; }
  } else {
    /* techo de camiones y pilas: se puede caer encima y correr arriba */
    var floor = 0;
    for (i = 0; i < obs.length; i++) {
      var q = obs[i];
      if (!HARD[q.t] || q.z > 10 || q.z + q.len < -10 || Math.abs(p.x - q.lane * LW) > 30) { continue; }
      if (p.y >= TOP[q.t] - 8) { floor = Math.max(floor, TOP[q.t]); }
    }
    if (!p.air && p.y > floor) { p.air = true; p.vy = 0; }
    if (p.air) {
      p.vy -= G * dt; p.y += p.vy * dt;
      if (p.y <= floor && p.vy <= 0) {
        p.y = floor; p.vy = 0; p.air = false; p.land = 0.07;
        if (floor === TOP.truck) {
          var tr = obs.filter(function (q2) { return q2.t === 'truck' && q2.z <= 10 && q2.z + q2.len >= -10 && Math.abs(p.x - q2.lane * LW) <= 30; })[0];
          if (tr && tr !== R.lastTruck) { R.lastTruck = tr; R.chain++; R.chainMax = Math.max(R.chainMax, R.chain); }
        } else if (floor === 0) { R.chain = 0; R.lastTruck = null; }
        /* salto anticipado: si tocó ↑ justo antes de caer, salta apenas toca el piso */
        if (p.buf > 0) { p.buf = 0; R.buf++; jump(); }
      }
    }
  }
  if (p.buf > 0) { p.buf -= dt; }
  if (p.roll > 0 && !p.air) { p.roll -= dt; }
  if (p.land > 0) { p.land -= dt; }
  /* choques, con margen a favor del jugador: zonas más chicas que el dibujo y un instante de gracia
     (si en ese instante salta, rueda o se corre de carril, se salva) */
  var hitNow = false;
  if (!p.fly && !p.inv) {
    for (i = 0; i < obs.length; i++) {
      var o = obs[i];
      if (o.z > 6 || o.z + o.len < -6) { continue; }
      var dx = Math.abs(p.x - o.lane * LW);
      if (HARD[o.t]) { if (dx < 26 && p.y < TOP[o.t] - 12) { hitNow = true; } continue; }
      if (dx > 24) { continue; }
      if (o.t === 'low' && p.y < 20) { hitNow = true; }
      if (o.t === 'duck' && p.y < 60 && !(p.roll > 0 && p.y < 16)) { hitNow = true; }
    }
  }
  /* la gracia se mide en distancia recorrida (no en tiempo): a cualquier velocidad alcanza para salvarse justo,
     pero nunca para atravesar un obstáculo entero */
  if (hitNow) { p.grace += speed * dt; if (p.grace > GRACE) { over(); return; } } else { if (p.grace > 0) { R.saves++; } p.grace = 0; }
  /* imán (megáfono): las fichas cercanas vienen solas */
  for (i = coins.length - 1; i >= 0; i--) {
    var c = coins[i];
    if (c.x == null) { c.x = c.lane * LW; }
    if (p.mag > 0 && c.z < 330 && c.z > -20) {
      var k = Math.min(1, dt * 9);
      c.x += (p.x - c.x) * k; c.y += (p.y + 16 - c.y) * k; c.z += (0 - c.z) * k;
    }
    if (Math.abs(c.z) < 24 && Math.abs(p.x - c.x) < 28 && Math.abs(c.y - 16 - p.y) < 40) {
      coins.splice(i, 1); nCoins++; $('coins').textContent = nCoins;
      if (p.mag > 0) { R.magCur++; R.magMax = Math.max(R.magMax, R.magCur); }
      if (c.fl && c.fl === R.flyId) { R.flyGot++; }
      beep(880 + (nCoins % 5) * 60, 1320, 0.07, 'square', 0.03);
    }
  }
  for (i = pups.length - 1; i >= 0; i--) {
    var u = pups[i];
    if (Math.abs(u.z) < 24 && Math.abs(p.x - u.lane * LW) < 30 && Math.abs(u.y - 16 - p.y) < 40) { pups.splice(i, 1); power(u.k); }
  }
  $('score').textContent = Math.floor(dist / PXM);
  /* medallas: metros por arriba, rachas sin saltar / sin cambiar de carril, tropezón superado */
  var dm = dz / PXM;
  if (p.y >= 80 && !p.fly) { R.roof += dm; R.roofRun += dm; R.roofMax = Math.max(R.roofMax, R.roofRun); }
  else if (!p.air && p.y === 0) { R.roofRun = 0; }
  R.holdMax = Math.max(R.holdMax, (dist - R.laneAt) / PXM);
  R.noJumpMax = Math.max(R.noJumpMax, (dist - R.jumpAt) / PXM);
  if (R.stAt >= 0 && (dist - R.stAt) / PXM >= 500) { R.stOk = 1; }
  chkT += dt;
  if (LG && chkT > 0.5) { chkT = 0; R.dist = Math.floor(dist / PXM); R.coins = nCoins; R.secs = playT; LG.check(R); }
}
function power(k) {
  beep(520, 1560, 0.25, 'triangle', 0.06); setTimeout(function () { beep(780, 2080, 0.2, 'triangle', 0.05); }, 90);
  R.pups++; R.kinds[k] = dist;
  if (R.kinds.mag != null && R.kinds.jump != null && R.kinds.fly != null) {
    var ds = [R.kinds.mag, R.kinds.jump, R.kinds.fly]; if (Math.max.apply(null, ds) - Math.min.apply(null, ds) <= 500 * PXM) { R.tri = 1; }
  }
  if (k === 'mag') { p.mag = 10; R.magCur = 0; }
  else if (k === 'jump') { p.sj = 15; }
  else {
    p.fly = 10; p.air = false; p.roll = 0;
    /* fichas en el cielo durante todo el vuelo, en zigzag entre carriles */
    var lane = p.lane, n = Math.floor(speed * 9.2 / 46);
    R.flyId++; R.flyN = n; R.flyGot = 0;
    for (var i = 0; i < n; i++) {
      if (i > 6 && i % 9 === 0) { lane = Math.max(-1, Math.min(1, lane + (rnd() < 0.5 ? -1 : 1))); }
      coins.push({ lane: lane, z: 160 + i * 46, y: FLYY + 16, ph: i * 0.5, fl: R.flyId });
    }
  }
}
function move(dir) {
  if (st !== 'play') { return; }
  var nl = p.lane + dir;
  if (nl < -1 || nl > 1) { p.nudge = dir * 8; beep(200, 150, 0.05, 'square', 0.025); return; }
  if (!p.fly && !p.inv && obs.some(function (o) { return HARD[o.t] && o.lane === nl && o.z < 14 && o.z + o.len > -4 && p.y < TOP[o.t] - 12; })) {
    /* tropezón contra el costado: dos seguidos y se corta la toma */
    p.nudge = dir * 14; shake = 0.2; beep(180, 90, 0.15, 'sawtooth', 0.05);
    R.stumbles++; R.stAt = dist;
    if (frameT - p.stumble < 4) { over(); } else { p.stumble = frameT; }
    return;
  }
  p.lane = nl; beep(520, 610, 0.04, 'triangle', 0.025);
  R.lanes++; R.laneAt = dist; R.zigT.push(frameT); if (R.zigT.length > 30) { R.zigT.shift(); }
  if (R.zigT.length === 30 && frameT - R.zigT[0] <= 10) { R.zig = 1; }
}
function jump() {
  if (st !== 'play' || p.fly) { return; }
  if (p.air) { if (p.vy < 0) { p.buf = 0.16; } return; }
  p.air = true; p.vy = p.sj > 0 ? JV2 : JV; p.roll = 0; beep(420, 820, 0.09, 'square', 0.035);
  R.jumps++; R.jumpAt = dist;
}
function roll() {
  if (st !== 'play' || p.fly) { return; }
  p.roll = ROLL; R.rolls++;
  if (p.air) { p.vy = Math.min(p.vy, -900); } /* en el aire: baja de golpe y rueda al tocar el piso */
  beep(300, 160, 0.07, 'square', 0.03);
}

/* ---------- Proyección ---------- */
function sx(x, d) { return W / 2 + (x - camX) * F / d; }
function sy(y, d) { return HOR + (CY - y) * F / d; }

/* ---------- Dibujo ---------- */
/* Paleta del escenario: cambia cada 1000 m. Campanilla → Arrayán → Chilco, después las tres invertidas
   (3000, 4000 y 5000 m) y desde los 6000 m vuelven a rotar las seis. */
var THEMES = [
  { sky: [[242, 240, 205], [216, 222, 150], [158, 168, 92]], mt: [92, 98, 48], sideA: [82, 86, 32], sideB: [92, 96, 38], edge: [214, 202, 112], trA: [50, 52, 22], trB: [44, 46, 18], dash: [196, 190, 136] },
  { sky: [[246, 239, 196], [244, 201, 120], [226, 150, 90]], mt: [150, 74, 40], sideA: [113, 53, 25], sideB: [122, 58, 28], edge: [185, 138, 62], trA: [71, 32, 13], trB: [64, 26, 10], dash: [167, 143, 106] },
  { sky: [[64, 28, 86], [150, 52, 122], [224, 92, 140]], mt: [96, 30, 82], sideA: [88, 28, 70], sideB: [99, 34, 79], edge: [226, 128, 176], trA: [44, 14, 40], trB: [38, 11, 34], dash: [206, 156, 196] }
];
function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function rgb(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
/* invertida: el color opuesto (negativo) pero conservando cuánta luz tiene, para que se siga leyendo igual */
function inv(c) {
  var n = [255 - c[0], 255 - c[1], 255 - c[2]], l0 = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], l1 = 0.3 * n[0] + 0.59 * n[1] + 0.11 * n[2], d = l0 - l1;
  return n.map(function (v) { return Math.max(0, Math.min(255, Math.round(v + d))); });
}
THEMES.slice().forEach(function (T) { var o = {}; Object.keys(T).forEach(function (k) { o[k] = k === 'sky' ? T.sky.map(inv) : inv(T[k]); }); THEMES.push(o); });
var THEME_NAMES = ['Campanilla', 'Arrayán', 'Chilco', 'Campanilla invertida', 'Arrayán invertido', 'Chilco invertido'];
function themeAt(m) {
  /* el cambio se hace de a poco en los últimos 80 m antes de cada mil */
  var k = m / 1000, i = Math.floor(k), f = k - i, t = Math.max(0, Math.min(1, (f - 0.92) / 0.08));
  var A = THEMES[i % THEMES.length], B = THEMES[(i + 1) % THEMES.length], o = {};
  Object.keys(A).forEach(function (key) { o[key] = key === 'sky' ? A.sky.map(function (c, j) { return mix(c, B.sky[j], t); }) : mix(A[key], B[key], t); });
  return o;
}
function box3(x0, x1, y0, y1, d, col) {
  /* rectángulo de frente (plano) a profundidad d */
  var X0 = sx(x0, d), X1 = sx(x1, d), Y0 = sy(y1, d), Y1 = sy(y0, d);
  ctx.fillStyle = col; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
}
var OUT = '#140803';
function shadow(lx, hw, d) {
  if (d < 30) { return; }
  var y = sy(0, d), x0 = sx(lx - hw - 4, d), x1 = sx(lx + hw + 4, d), h = 5 * F / d;
  ctx.fillStyle = 'rgba(15,5,2,.5)'; ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, y, (x1 - x0) / 2, h / 2, 0, 0, 7); ctx.fill();
}
function poly(pts, fill) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (var i = 2; i < pts.length; i += 2) { ctx.lineTo(pts[i], pts[i + 1]); }
  ctx.closePath(); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.7; ctx.lineJoin = 'round'; ctx.stroke();
}
/* caja en 3D: frente, costado visible y techo, con contorno oscuro */
function cuboid(xc, hw, yT, z0, z1, c) {
  var x0 = xc - hw, x1 = xc + hw, d0 = Math.max(30, z0 + D), d1 = Math.min(DMAX + 400, z1 + D);
  if (d1 <= d0) { return false; }
  if (x1 < camX) { poly([sx(x1, d0), sy(0, d0), sx(x1, d0), sy(yT, d0), sx(x1, d1), sy(yT, d1), sx(x1, d1), sy(0, d1)], c.s); }
  if (x0 > camX) { poly([sx(x0, d0), sy(0, d0), sx(x0, d0), sy(yT, d0), sx(x0, d1), sy(yT, d1), sx(x0, d1), sy(0, d1)], c.s); }
  if (CY > yT) { poly([sx(x0, d0), sy(yT, d0), sx(x1, d0), sy(yT, d0), sx(x1, d1), sy(yT, d1), sx(x0, d1), sy(yT, d1)], c.t); }
  if (z0 + D < 30) { return false; }
  box3(x0 - 0.8 * D / d0, x1 + 0.8 * D / d0, -0.8 * D / d0, yT + 0.8 * D / d0, d0, OUT);
  box3(x0, x1, 0, yT, d0, c.f);
  return true;
}
/* logo del festival (el de la guía, en alta resolución) centrado en x, con ancho de mundo w, apoyado en y */
function logo(x, y, d, w) {
  if (!LOGO.complete || !LOGO.naturalWidth || d < 28) { return; }
  var sc = F / d, ww = w * sc, hh = ww * LOGO.naturalHeight / LOGO.naturalWidth;
  ctx.drawImage(LOGO, sx(x, d) - ww / 2, sy(y, d) - hh, ww, hh);
}
function drawObs(o) {
  var d = o.z + D, lx = o.lane * LW, k;
  if (o.t === 'truck') {
    /* camión de sonido: blanco con franja fucsia (se esquiva) */
    if (cuboid(lx, 24, 86, o.z, o.z + o.len, { f: '#F6EFC4', s: '#d6cca3', t: '#fff8dc' })) {
      box3(lx - 20, lx + 20, 52, 78, d, '#1a0e08');
      box3(lx - 24, lx + 24, 30, 38, d, '#E0457B');
      box3(lx - 21, lx - 13, 12, 20, d, '#F4C95C'); box3(lx + 13, lx + 21, 12, 20, d, '#F4C95C');
      logo(lx, 61, d, 36);
    }
    return;
  }
  if (d < 28) { return; }
  if (o.t === 'low') {
    shadow(lx, 22, d);
    if (o.v) {
      /* caja amarilla (se salta) */
      if (cuboid(lx, 22, 32, o.z, o.z + o.len, { f: '#FFD23F', s: '#c99a22', t: '#FFE88C' })) {
        box3(lx - 22, lx + 22, 24, 27, d, '#1a0e08'); box3(lx - 4, lx + 4, 12, 18, d, '#1a0e08');
      }
    } else {
      /* valla rayada amarilla y negra (se salta) */
      box3(lx - 24, lx + 24, 15, 33, d, OUT);
      box3(lx - 23, lx - 19, 0, 32, d, '#1a0e08'); box3(lx + 19, lx + 23, 0, 32, d, '#1a0e08');
      for (k = 0; k < 6; k++) { box3(lx - 23 + k * 7.67, lx - 23 + (k + 1) * 7.67, 16, 32, d, k % 2 ? '#1a0e08' : '#FFD23F'); }
    }
  } else if (o.t === 'duck') {
    /* pancarta celeste en alto (se pasa rodando) */
    shadow(lx, 25, d);
    box3(lx - 26, lx - 22, 0, 66, d, '#1a0e08'); box3(lx + 22, lx + 26, 0, 66, d, '#1a0e08');
    box3(lx - 26, lx + 26, 41, 66, d, OUT);
    var sc = F / d, X = sx(lx - 24, d), Y = sy(65, d), w = 48 * sc, h = 22 * sc;
    if (w > 0.5) { ctx.drawImage(DUCKS[o.v ? 1 : (o.lane + 2) % 3 === 0 ? 2 : 0], X, Y, w, h); }
  } else if (o.t === 'stack') {
    /* pila de bafles blancos con franjas fucsia (se esquiva) */
    shadow(lx, 23, d);
    if (cuboid(lx, 23, 96, o.z, o.z + o.len, { f: '#F6EFC4', s: '#d6cca3', t: '#fff8dc' })) {
      for (k = 0; k < 3; k++) {
        box3(lx - 23, lx + 23, k * 32 + 28, k * 32 + 32, d, '#E0457B');
        box3(lx - 9, lx + 9, k * 32 + 7, k * 32 + 23, d, '#1a0e08');
        box3(lx - 5, lx + 5, k * 32 + 11, k * 32 + 19, d, '#5a4a3a');
      }
    }
  }
}
function drawDeco(o) {
  var d = o.z + D;
  if (d < 40) { return; }
  var sc = F / d;
  if (o.k === 'crowd') {
    var c = CROWDS[o.i], w = c.uw * 2 * sc, h = c.uh * 2 * sc;
    if (w < 2) { return; }
    var X = o.side < 0 ? sx(o.x, d) - w : sx(o.x, d);
    ctx.drawImage(c, X, sy(0, d) - h, w, h);
  } else if (o.k === 'flyer') {
    var fw = 6 * sc * Math.abs(Math.cos(frameT * 3 + o.ph)), fh = 4 * sc;
    ctx.fillStyle = MPAL.wht; ctx.fillRect(sx(o.x, d), sy(o.y + Math.sin(frameT * 2 + o.ph) * 6, d), fw, fh);
  } else if (o.k === 'logo') {
    box3(o.x - 2, o.x + 2, 0, 70, d, '#2a1207');
    box3(o.x - 38, o.x + 38, 62, 98, d, '#4d2410');
    logo(o.x, 72, d, 68);
  }
}
/* Poderes: megáfono (imán), zapatillas (súper salto) y avión de papel (vuelo). Íconos de 14×14 en una ficha redonda. */
var PUPS = {
  mag: { ring: '#E0457B', px: ['..............', '..........##..', '........####..', '......######..', '##..########..', '##.#########..', '##.#########..', '##..########..', '......######..', '.......#.###..', '......##..##..', '..............', '..............', '..............'], c: '#F4C95C' },
  jump: { ring: '#5BD08A', px: ['..............', '..............', '....####......', '...######.....', '...#######....', '..##########..', '.############.', '.############.', '..............', '...#.#.#.#....', '..#.#.#.#.....', '...#.#.#.#....', '..............', '..............'], c: '#F6EFC4' },
  fly: { ring: '#74C6E8', px: ['..............', '............#.', '..........###.', '........#####.', '......######..', '....#######...', '..########....', '#########.....', '....#####.....', '.....####.....', '......##......', '......#.......', '..............', '..............'], c: '#ffffff' }
};
Object.keys(PUPS).forEach(function (k) {
  var P = PUPS[k], c = canvas(88, 88), g = c.getContext('2d');
  g.scale(4, 4);
  g.fillStyle = '#140803'; g.beginPath(); g.arc(11, 11, 11, 0, 7); g.fill();
  g.fillStyle = P.ring; g.beginPath(); g.arc(11, 11, 10, 0, 7); g.fill();
  g.fillStyle = '#3a1606'; g.beginPath(); g.arc(11, 11, 8, 0, 7); g.fill();
  g.fillStyle = P.c;
  P.px.forEach(function (row, y) { for (var x = 0; x < row.length; x++) { if (row[x] === '#') { g.fillRect(4 + x, 4 + y, 1, 1); } } });
  P.img = c;
});
function drawPup(u) {
  var d = u.z + D; if (d < 30) { return; }
  var sc = F / d, pulse = 1 + Math.sin(frameT * 6) * 0.08, w = 22 * 1.5 * sc * pulse, y = u.y + 4 + Math.sin(frameT * 3) * 4;
  var X = sx(u.lane * LW, d) - w / 2, Y = sy(y, d) - w;
  ctx.fillStyle = 'rgba(255,240,180,' + (0.25 + Math.sin(frameT * 8) * 0.1) + ')';
  ctx.beginPath(); ctx.arc(X + w / 2, Y + w / 2, w * 0.7, 0, 7); ctx.fill();
  ctx.drawImage(PUPS[u.k].img, X, Y, w, w);
}
function drawHud() {
  var y = 4, list = [['mag', p.mag, 10], ['jump', p.sj, 15], ['fly', p.fly, 10]];
  list.forEach(function (it) {
    if (it[1] <= 0) { return; }
    ctx.drawImage(PUPS[it[0]].img, 4, y, 16, 16);
    ctx.fillStyle = 'rgba(20,8,3,.6)'; ctx.fillRect(23, y + 5, 42, 6);
    ctx.fillStyle = PUPS[it[0]].ring; ctx.fillRect(24, y + 6, 40 * it[1] / it[2], 4);
    y += 19;
  });
}
function drawCoin(c) {
  var d = c.z + D; if (d < 30) { return; }
  var y = c.y + Math.sin(frameT * 4 + c.ph) * 3, s = Math.abs(Math.cos(frameT * 3 + c.ph));
  if (!N26.complete || !N26.naturalWidth) { return; }
  var sc = F / d, w = 23 * sc, h = w * N26.naturalHeight / N26.naturalWidth, X = sx(c.x == null ? c.lane * LW : c.x, d), ww = w * Math.max(0.15, s);
  ctx.drawImage(N26, X - ww / 2, sy(y, d) - h, ww, h);
}
function drawPlayer() {
  var fr, flip = false, lean = p.lane * LW - p.x;
  if (st === 'play') {
    if (p.roll > 0 && !p.air) { fr = 12 + Math.floor(frameT * 10) % 2; }
    else if (p.fly > 0) { fr = 10; }
    else if (p.air) { fr = p.vy > 170 ? 9 : (p.vy > -170 ? 10 : 11); }
    else if (p.land > 0) { fr = 8; }
    else if (Math.abs(lean) > 7) { fr = 14; flip = lean > 0; }
    else { fr = Math.floor(frameT * (12 + speed / 70)) % 8; }
  } else { fr = st === 'over' ? 11 : 0; }
  if (st === 'play' && p.inv > 0 && Math.floor(frameT * 14) % 2) { return; }
  var px = function (v) { return Math.round(v * S) / S; };
  var x = px(sx(p.x + p.nudge, D)), gy = sy(0, D), y = px(sy(p.y, D) - CH + 1);
  ctx.fillStyle = 'rgba(30,10,4,.35)';
  var sw = Math.max(12, 30 - p.y * 0.15); ctx.beginPath(); ctx.ellipse(x, gy, sw / 2, 2.2, 0, 0, 7); ctx.fill();
  ctx.imageSmoothingEnabled = false;
  if (flip) { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(chr, fr * CW, pal * CH, CW, CH, -CX, y, CW, CH); ctx.restore(); }
  else { ctx.drawImage(chr, fr * CW, pal * CH, CW, CH, x - CX, y, CW, CH); }
  ctx.imageSmoothingEnabled = true;
}
function trap(xa, xb, d0, d1, col) {
  ctx.fillStyle = col; ctx.beginPath();
  ctx.moveTo(sx(xa, d0), sy(0, d0)); ctx.lineTo(sx(xb, d0), sy(0, d0)); ctx.lineTo(sx(xb, d1), sy(0, d1)); ctx.lineTo(sx(xa, d1), sy(0, d1));
  ctx.closePath(); ctx.fill();
}
/* franjas del suelo: cada "periodo" metros alterna; fn(d0, d1) dibuja una franja entre dos distancias */
function bands(period, dA, dB, on, fn) {
  var zA = dist + dA - D, zB = dist + dB - D;
  for (var n = Math.floor(zA / period); n * period < zB; n++) {
    if ((n & 1) !== on) { continue; }
    var z0 = Math.max(n * period, zA), z1 = Math.min((n + 1) * period, zB);
    fn(z0 - dist + D, z1 - dist + D);
  }
}
function draw() {
  if (!chr.complete || !p) { return; }
  ctx.setTransform(S, 0, 0, S, 0, 0); ctx.imageSmoothingEnabled = true;
  var m = dist / PXM, TH = themeAt(m), sky = TH.sky, i;
  var ox = shake > 0 ? (Math.random() - 0.5) * 6 * shake / 0.35 : 0, oy = shake > 0 ? (Math.random() - 0.5) * 4 * shake / 0.35 : 0;
  ctx.save(); ctx.translate(ox, oy);
  /* cielo */
  var sg = ctx.createLinearGradient(0, 0, 0, HOR);
  sg.addColorStop(0, rgb(sky[0])); sg.addColorStop(0.55, rgb(sky[1])); sg.addColorStop(1, rgb(sky[2]));
  ctx.fillStyle = sg; ctx.fillRect(-6, -6, W + 12, HOR + 7);
  var SK = LG && LG.sky();
  if (SK) {
    /* trama del escenario: mosaico que se desliza de a poco, y se funde con el cielo del paisaje cerca del horizonte */
    var fw = SK.img.naturalWidth / SK.f, fh = SK.img.naturalHeight, th = HOR * 0.62 * SK.k, tw = th * fw / fh, fi = SK.f > 1 ? Math.floor(frameT * 10) % SK.f : 0;
    var x0 = -(((frameT * 7 + camX * 0.35) % tw) + tw) % tw - 6;
    for (var ty = -th * 0.25; ty < HOR + 1; ty += th) { for (var tx = x0; tx < W + 6; tx += tw) { ctx.drawImage(SK.img, fi * fw, 0, fw, fh, tx, ty, tw + 0.5, th + 0.5); } }
    var sf = ctx.createLinearGradient(0, HOR * 0.35, 0, HOR);
    sf.addColorStop(0, 'rgba(' + sky[2].join(',') + ',0)'); sf.addColorStop(1, rgb(sky[2]));
    ctx.fillStyle = sf; ctx.fillRect(-6, HOR * 0.35, W + 12, HOR * 0.65 + 1);
  }
  /* cordillera (se corre apenas con la cámara) */
  var off = camX * 0.15;
  ctx.fillStyle = rgb(TH.mt); ctx.beginPath(); ctx.moveTo(-6, HOR + 1);
  for (var x = -6; x <= W + 6; x += 3) {
    var u = (x + off) / 9, i0 = Math.floor(u), fr = u - i0;
    var h0 = mountains[((i0 % 64) + 64) % 64], h1 = mountains[(((i0 + 1) % 64) + 64) % 64];
    ctx.lineTo(x, HOR - (HOR * 0.12 + (h0 + (h1 - h0) * fr) * HOR * 0.3));
  }
  ctx.lineTo(W + 6, HOR + 1); ctx.closePath(); ctx.fill();
  /* suelo con polígonos en perspectiva */
  var fog = rgb(mix(sky[2], TH.sideA, 0.45));
  ctx.fillStyle = fog; ctx.fillRect(-6, HOR, W + 12, H - HOR + 8);
  var y0 = HOR + CY * F / DMAX, dN = CY * F / (H + 8 - HOR);
  ctx.fillStyle = rgb(TH.sideA); ctx.fillRect(-6, y0, W + 12, H - y0 + 8);
  bands(90, dN, DMAX, 1, function (d0, d1) { ctx.fillStyle = rgb(TH.sideB); ctx.fillRect(-6, sy(0, d1), W + 12, sy(0, d0) - sy(0, d1)); });
  var cEdge = rgb(TH.edge), cTrB = rgb(TH.trB), cDash = rgb(TH.dash);
  trap(-1.5 * LW - 7, 1.5 * LW + 7, dN, DMAX, cEdge);
  trap(-1.5 * LW, 1.5 * LW, dN, DMAX, rgb(TH.trA));
  bands(46, dN, DMAX, 1, function (d0, d1) { trap(-1.5 * LW, 1.5 * LW, d0, d1, cTrB); });
  bands(60, dN, DMAX, 0, function (d0, d1) { trap(-LW / 2 - 1.5, -LW / 2 + 1.5, d0, d1, cDash); trap(LW / 2 - 1.5, LW / 2 + 1.5, d0, d1, cDash); });
  /* niebla en el horizonte */
  var gr = ctx.createLinearGradient(0, HOR, 0, y0 + 26);
  gr.addColorStop(0, fog); gr.addColorStop(1, 'rgba(0,0,0,0)');
  var fogDrawn = false;
  /* objetos de atrás hacia adelante */
  var L = [];
  obs.forEach(function (o) {
    var key = o.z + D;
    if (HARD[o.t] && o.z < 6 && o.z + o.len > -6) { key = D + 1; }
    L.push([key, 0, o]);
  });
  coins.forEach(function (c) { L.push([c.z + D, 1, c]); });
  pups.forEach(function (u) { L.push([u.z + D, 4, u]); });
  decos.forEach(function (c) { L.push([c.z + D, 2, c]); });
  L.push([D - 0.5, 3, null]);
  L.sort(function (a, b) { return b[0] - a[0]; });
  for (i = 0; i < L.length; i++) {
    var it = L[i];
    if (!fogDrawn && it[0] < DMAX * 0.62) { ctx.fillStyle = gr; ctx.fillRect(-4, HOR, W + 8, y0 + 26 - HOR); fogDrawn = true; }
    if (it[0] > DMAX + 200) { continue; }
    if (it[1] === 0) { drawObs(it[2]); } else if (it[1] === 1) { drawCoin(it[2]); } else if (it[1] === 2) { drawDeco(it[2]); } else if (it[1] === 4) { drawPup(it[2]); } else { drawPlayer(); }
  }
  if (!fogDrawn) { ctx.fillStyle = gr; ctx.fillRect(-4, HOR, W + 8, y0 + 26 - HOR); }
  ctx.restore();
  if (st === 'play' || st === 'pause') { drawHud(); }
  if (st === 'over') { ctx.fillStyle = 'rgba(58,22,6,' + Math.min(0.35, deadT) + ')'; ctx.fillRect(0, 0, W, H); }
}

/* ---------- El final: pasar los 99.999 m termina el juego ----------
   La imagen se congela, un agujero negro se traga el mundo píxel por píxel y queda un texto en negro.
   La toma se anota como 99.999 m (el tope que acepta el ranking). Al tocar, se sale. */
var FINM = 100000, FINTXT = 'listo, se terminó, ganaste, ya no hay nada más que hacer acá, podés hacer otra cosa, hablá con tu familia, tirate al lago, escribí en tu diario, lo que sea. Solo, dejáme en paz. Te deseo una vida feliz, seas quién seas.';
function fin() {
  st = 'fin'; dist = (FINM - 1) * PXM;
  var m = FINM - 1;
  if (LG) { R.dist = m; R.coins = nCoins; R.secs = playT; R.recs = m > best ? 1 : 0; LG.end(R, { pal: pal }); }
  if (m > best) { best = m; lsSet(K.best, best); }
  if (window.FAARank) { FAARank.over({ score: m, coins: nCoins, secs: playT, jumps: R.jumps, rolls: R.rolls, lanes: R.lanes, passed: R.passed, fin: true }); }
  beep(95, 22, 9, 'sawtooth', 0.05);
  if (navigator.vibrate) { try { navigator.vibrate([60, 120, 200, 300, 500]); } catch (e) {} }
  /* foto del último cuadro, en una grilla de píxeles grandes */
  var gw = 96, gh = Math.max(96, Math.round(gw * cv.height / Math.max(cv.width, 1))), snap = canvas(gw, gh), sg = snap.getContext('2d');
  sg.drawImage(cv, 0, 0, gw, gh);
  var src = new Uint32Array(sg.getImageData(0, 0, gw, gh).data.buffer);
  var ov = canvas(gw, gh), og = ov.getContext('2d'), img = og.createImageData(gw, gh), buf = new Uint32Array(img.data.buffer);
  ov.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:9999;image-rendering:pixelated;background:#000;touch-action:none;cursor:default';
  var txt = document.createElement('div');
  txt.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:28px;box-sizing:border-box;color:#F6EFC4;font:600 clamp(17px,4.6vw,24px)/1.5 ui-monospace,Menlo,Consolas,monospace;text-align:left;white-space:pre-wrap;pointer-events:none';
  var tx = document.createElement('p'); tx.style.cssText = 'margin:0;max-width:30em'; txt.appendChild(tx);
  document.body.appendChild(ov); document.body.appendChild(txt);
  var cx = gw / 2, cy = gh * 0.42, rmax = 0, P = [], i, x, y, dx, dy, r;
  for (y = 0; y < gh; y++) { for (x = 0; x < gw; x++) { dx = x + 0.5 - cx; dy = y + 0.5 - cy; r = Math.sqrt(dx * dx + dy * dy); if (r > rmax) { rmax = r; } P.push({ c: src[y * gw + x], r: r, a: Math.atan2(dy, dx), t: 0 }); } }
  /* cada píxel cae en su momento: los de cerca primero, con algo de azar para que se desarme de a poco */
  var EAT = 9, FALL = 1.5;
  P.forEach(function (q) { q.t = 0.8 + Math.pow(q.r / rmax, 0.9) * EAT + Math.random() * 0.9; });
  var BLACK = 0xFF000000, RING = [0xFF7B45E0, 0xFF5CC9F4, 0xFFC4EFF6, 0xFF3E2BB0], t0 = performance.now(), done = false, typed = 0, typeT = null;
  function put(px, py, c) { px = px | 0; py = py | 0; if (px >= 0 && py >= 0 && px < gw && py < gh) { buf[py * gw + px] = c; } }
  function dark(c, k) { var r2 = (c & 255) * k, g2 = ((c >> 8) & 255) * k, b2 = ((c >> 16) & 255) * k; return (0xFF000000 | (b2 << 16) | (g2 << 8) | r2) >>> 0; }
  function frame() {
    var t = (performance.now() - t0) / 1000, k, q, u, rr, aa;
    /* radio del horizonte: crece mientras come y al final se expande hasta tapar todo */
    var rh = 1.5 + 7 * Math.min(1, t / (EAT + 1)) + (t > EAT + 2 ? Math.pow(t - EAT - 2, 2) * rmax : 0);
    buf.fill(BLACK);
    for (k = 0; k < P.length; k++) {
      q = P[k]; u = (t - q.t) / FALL;
      if (u >= 1) { continue; }
      if (u < 0) {
        /* lo que todavía no cae se curva hacia el agujero: se busca de qué píxel viene cada lugar (sin agujeros) */
        if (q.r < rh) { continue; }
        rr = q.r + rh * rh * 0.5 / Math.max(q.r, 2); aa = q.a - 0.6 * rh / Math.max(rr, 2);
        x = Math.floor(cx + Math.cos(aa) * rr); y = Math.floor(cy + Math.sin(aa) * rr);
        if (x >= 0 && y >= 0 && x < gw && y < gh && P[y * gw + x].t > t) { buf[k] = P[y * gw + x].c; }
        continue;
      }
      rr = q.r * (1 - u) * (1 - u); aa = q.a + u * u * 5;
      if (rr < rh) { continue; }
      put(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr, dark(q.c, 1 - u * 0.6));
    }
    /* disco de acreción */
    if (t < EAT + 3) {
      var n = Math.ceil(rh * 9) + 12;
      for (k = 0; k < n; k++) {
        aa = k / n * Math.PI * 2 + t * 3; rr = rh + 0.6 + Math.abs(Math.sin(k * 7.3 + t * 9)) * (1 + rh * 0.15);
        put(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr * 0.55, RING[(k + (t * 12 | 0)) % 4]);
      }
    }
    for (y = Math.max(0, Math.floor(cy - rh)); y <= Math.min(gh - 1, Math.ceil(cy + rh)); y++) {
      dy = y + 0.5 - cy;
      for (x = Math.max(0, Math.floor(cx - rh)); x <= Math.min(gw - 1, Math.ceil(cx + rh)); x++) { dx = x + 0.5 - cx; if (dx * dx + dy * dy < rh * rh) { buf[y * gw + x] = BLACK; } }
    }
    og.putImageData(img, 0, 0);
    if (rh < rmax * 1.5) { requestAnimationFrame(frame); } else { setTimeout(type, 1200); }
  }
  function type() {
    typeT = setInterval(function () {
      typed++; tx.textContent = FINTXT.slice(0, typed) + (typed < FINTXT.length ? '▌' : '');
      var ch = FINTXT.charAt(typed - 1);
      if (ch !== ' ') { beep(1500, 1100, 0.018, 'square', 0.012); }
      if (typed >= FINTXT.length) { clearInterval(typeT); done = true; }
    }, 55);
  }
  function salir() {
    if (!done) { return; }
    try { window.close(); } catch (e) {}
    setTimeout(function () { location.replace('../../'); }, 250);
  }
  ov.addEventListener('pointerup', salir);
  document.addEventListener('keydown', function (e) { if (st === 'fin') { e.stopImmediatePropagation(); e.preventDefault(); salir(); } }, true);
  requestAnimationFrame(frame);
}

/* ---------- Bucle ---------- */
var last = 0, acc = 0;
function loop(ts) {
  var dt = Math.min(0.1, (ts - last) / 1000 || 0); last = ts; acc += dt;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  /* la cámara sigue al personaje a medias, para que se vea el carril de al lado */
  if (p) {
    camX += (p.x * 0.6 - camX) * Math.min(1, dt * 8);
    /* la cámara sube cuando el personaje vuela o corre arriba de los camiones */
    var want = (p.fly > 0 || p.y > 70) ? p.y * 0.75 : 0;
    lift += (want - lift) * Math.min(1, dt * 3);
  }
  CY = CAMY + lift;
  draw(); requestAnimationFrame(loop);
}

/* ---------- Controles: flechas / WASD y deslizar el dedo ---------- */
function pause() { if (st === 'play') { st = 'pause'; show('pause'); pauseAt = performance.now(); } }
function resume() {
  if (st === 'pause') {
    st = 'play'; hide('pause'); last = performance.now(); acc = 0;
    if (R) { R.pauseMax = Math.max(R.pauseMax || 0, (last - pauseAt) / 1000); }
  }
}
document.addEventListener('keydown', function (e) {
  if (e.target && e.target.tagName === 'INPUT') { return; }
  var k = e.key;
  if (/^Arrow/.test(k) || k === ' ') { e.preventDefault(); }
  if (e.repeat) { return; }
  if (st === 'menu' && (k === 'Enter' || k === ' ' || k === 'ArrowUp')) { start(); return; }
  if (st === 'over') { if ((k === 'Enter' || k === ' ' || k === 'ArrowUp') && deadT > 0.7) { start(); } return; }
  if (st === 'pause') { if (k === 'Enter' || k === ' ' || k === 'Escape' || k === 'p') { resume(); } return; }
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { move(-1); }
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') { move(1); }
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') { jump(); }
  else if (k === 'ArrowDown' || k === 's' || k === 'S') { roll(); }
  else if (k === 'Escape' || k === 'p') { pause(); }
});
/* gestos: se reconocen apenas el dedo recorre unos px (sin esperar a que se levante) y se pueden encadenar
   sin levantar el dedo: deslizar ← y después ↑ hace las dos cosas */
var g0 = null, stage = $('stage');
function gest(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy)) { move(dx > 0 ? 1 : -1); return dx > 0 ? 'r' : 'l'; }
  if (dy < 0) { jump(); return 'u'; }
  roll(); return 'd';
}
stage.addEventListener('pointerdown', function (e) {
  if (e.target !== cv) { return; }
  var now = performance.now();
  g0 = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: now, used: false, last: '', lt: 0 };
  try { cv.setPointerCapture(e.pointerId); } catch (er) {}
});
stage.addEventListener('pointermove', function (e) {
  if (!g0) { return; }
  var dx = e.clientX - g0.x, dy = e.clientY - g0.y, th = 12, now = performance.now();
  if (Math.abs(dx) < th && Math.abs(dy) < th) { return; }
  var dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy < 0 ? 'u' : 'd');
  /* el mismo gesto seguido no se repite enseguida (un deslizamiento largo no cuenta como dos) */
  if (dir === g0.last && now - g0.lt < 260) { g0.x = e.clientX; g0.y = e.clientY; return; }
  gest(dx, dy); g0.used = true; g0.last = dir; g0.lt = now; g0.x = e.clientX; g0.y = e.clientY;
});
['pointerup', 'pointercancel'].forEach(function (ev) {
  stage.addEventListener(ev, function (e) {
    /* un toque corto sin deslizar: salta */
    if (g0 && !g0.used && ev === 'pointerup' && performance.now() - g0.t0 < 300 && Math.abs(e.clientX - g0.sx) < 10 && Math.abs(e.clientY - g0.sy) < 10) { jump(); }
    g0 = null;
  });
});
document.addEventListener('visibilitychange', function () { if (document.hidden) { pause(); } });

/* ---------- Menús ---------- */
function setPal(i) { pal = i; lsSet(K.pal, i); document.querySelectorAll('.pick').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-p') === i)); }); }
document.querySelectorAll('.pick').forEach(function (b) { b.addEventListener('click', function () { setPal(+b.getAttribute('data-p')); beep(500, 700, 0.05, 'triangle', 0.04); }); });
$('play').addEventListener('click', start);
$('again').addEventListener('click', start);
$('resume').addEventListener('click', resume);
$('change').addEventListener('click', function () { st = 'menu'; hide('over'); show('start'); });
function setMute(v) { muted = v; lsSet(K.mute, v); $('mute').textContent = v ? '♪̸' : '♪'; $('mute').setAttribute('aria-pressed', String(!v)); }
$('mute').addEventListener('click', function () { setMute(!muted); });
if (LG) {
  LG.mount('carriles', { base: '../escenarios/', stage: $('stage'), startBox: document.querySelector('#start .box'), overBox: document.querySelector('#over .box'), best: best,
    retro: ['dist', 'dist2', 'd20', 'pa1', 'pa2', 'pa3', 'pa4', 'pa5', 'pa6'],
    onUnlock: function () { beep(660, 1320, 0.12, 'triangle', 0.05); setTimeout(function () { beep(990, 1980, 0.16, 'triangle', 0.05); }, 110); } });
}
if (window.FAARank) { FAARank.mount('carriles'); }
setMute(muted); setPal(pal); $('best').textContent = best;
reset();
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', function () { setTimeout(resize, 200); });
var started = false;
function ready() { if (started || !chr.complete) { return; } started = true; resize(); requestAnimationFrame(loop); }
chr.onload = ready; LOGO.onload = function () { draw(); }; ready();
})();
