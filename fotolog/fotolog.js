/* Fotolog FAA: cada persona sube fotos (comprimidas en el teléfono) a un Drive del FAA y suma puntos.
   Lo que se analiza en el teléfono: caras (el mismo método del modo foto de la Cámara FAA: detector en mosaicos +
   confirmación con el modelo pesado), paletas de la identidad (manchas de color vecinas, fuera de las personas)
   y los rasgos de la foto.
   El servidor compara la huella y los rasgos con todas las fotos (repetidas y variedad) y calcula los puntos.
   Nada resta: una foto repetida se publica igual pero no suma. Con el apodo Juancho aparece el botón Debug. */
(function () {
'use strict';
/* dirección del Apps Script del fotolog (proyecto aparte, en la cuenta donde se guardan las fotos) */
var URL = 'https://script.google.com/macros/s/AKfycbwOR6KTRkTwLGHUFU_Yw_Ye_RKy45CLkZb6fz_QtbqjChWq3pMUlcwk6NkBdjMx2LAU/exec';
var MP = '../mascaras/mp/';
var FD_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite';
var LM_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task';
var EM_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/latest/mobilenet_v3_small.tflite';
var $ = function (id) { return document.getElementById(id); };
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

/* ---------- Quién es ---------- */
function nick() { return (lsGet('faa26-nick') || '').trim(); }
function clave() {
  var c = ''; try { c = JSON.parse(lsGet('faa26-clave') || '""'); } catch (e) {}
  if (!c) {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', a = new Uint8Array(8); crypto.getRandomValues(a);
    for (var i = 0; i < 8; i++) { c += abc[a[i] % abc.length]; }
    lsSet('faa26-clave', JSON.stringify(c));
  }
  return c;
}
function isJuan() {
  if (nick().toLowerCase() === 'juancho') { return true; }
  try {
    var me = JSON.parse(lsGet('faa26-state') || '{}').me, d = JSON.parse(lsGet('faa26-data') || '{}'), D = d.data || d;
    return (D.people || []).some(function (p) { return p.id === me && p.n === 'Juan Schor'; });
  } catch (e) { return false; }
}
var DEBUG = isJuan() && lsGet('faa26-foto-debug') === '1';

/* ---------- Servidor ---------- */
var cbN = 0;
function call(q) {
  return new Promise(function (ok, bad) {
    if (!URL) { bad(new Error('sin-url')); return; }
    var cb = '__fl' + (++cbN) + Date.now(), s = document.createElement('script'), done = false;
    var parts = []; q.cb = cb; for (var k in q) { parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(q[k])); }
    var t = setTimeout(function () { if (!done) { fin(); bad(new Error('red')); } }, 25000);
    function fin() { done = true; clearTimeout(t); delete window[cb]; if (s.parentNode) { s.parentNode.removeChild(s); } }
    window[cb] = function (j) { fin(); if (j && j.ok) { ok(j); } else { bad(new Error((j && j.err) || 'error')); } };
    s.onerror = function () { if (!done) { fin(); bad(new Error('red')); } };
    s.src = URL + '?' + parts.join('&'); document.head.appendChild(s);
  });
}
function post(body) {
  /* texto plano: así no hace falta "preflight" y Apps Script lo acepta; si la respuesta no se puede leer, se pregunta por el token */
  return fetch(URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.ok) { throw new Error(j.err || 'error'); } return j;
  }).catch(function (e) {
    if (['apodo-ocupado', 'limite', 'lleno', 'tamaño', 'apodo', 'clave'].indexOf(e.message) > -1) { throw e; }
    var n = 0;
    return new Promise(function (ok, bad) {
      (function ask() {
        setTimeout(function () { call({ op: 'estado', token: body.token }).then(ok).catch(function () { if (++n < 4) { ask(); } else { bad(e); } }); }, 3000);
      })();
    });
  });
}
function thumb(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 400); }

/* ---------- MediaPipe (lo mismo que la Cámara FAA; los modelos se guardan para usarse sin señal) ---------- */
var engineP = null, facesP = null, embP = null;
function engine() {
  if (!engineP) {
    engineP = import(MP + 'vision_bundle.mjs').then(function (mp) {
      return mp.FilesetResolver.forVisionTasks(new window.URL(MP, location.href).href).then(function (files) { return { mp: mp, files: files }; });
    });
    engineP.catch(function () { engineP = null; });
  }
  return engineP;
}
function buf(u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error('modelo'); } return r.arrayBuffer(); }); }
function create(Task, b, extra) {
  return engine().then(function (e) {
    var opts = function (d) { var o = { baseOptions: { modelAssetBuffer: new Uint8Array(b), delegate: d } }; for (var k in extra) { o[k] = extra[k]; } return o; };
    return e.mp[Task].createFromOptions(e.files, opts('GPU')).catch(function () { return e.mp[Task].createFromOptions(e.files, opts('CPU')); });
  });
}
function faceModels() {
  if (!facesP) {
    facesP = Promise.all([buf(FD_MODEL), buf(LM_MODEL)]).then(function (r) {
      return Promise.all([create('FaceDetector', r[0], { runningMode: 'IMAGE', minDetectionConfidence: 0.25 }),
        create('FaceLandmarker', r[1], { runningMode: 'IMAGE', numFaces: 3, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.6 })]);
    }).then(function (t) { return { fd: t[0], lm: t[1] }; });
    facesP.catch(function () { facesP = null; });
  }
  return facesP;
}
function embedder() {
  if (!embP) { embP = buf(EM_MODEL).then(function (b) { return create('ImageEmbedder', b, { runningMode: 'IMAGE', l2Normalize: true }); }); embP.catch(function () { embP = null; }); }
  return embP;
}

/* ---------- Caras: detector en mosaicos de muchas escalas + confirmación con el modelo pesado (de la Cámara FAA) ---------- */
var DET = { minFace: 14, factor: 0.72, thr: 0.35, sure: 0.6, budget: 500, maxCands: 140 };
function steps(N, t) { if (t >= N - 1) { return [0]; } var n = Math.ceil((N - t) / (t / 2)), out = []; for (var i = 0; i <= n; i++) { out.push(Math.round(i * (N - t) / n)); } return out; }
function overlap(a, b) {
  var ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  var I = ix * iy, sa = a.w * a.h, sb = b.w * b.h; return Math.max(I / (sa + sb - I), I / Math.min(sa, sb) * 0.5);
}
function enhanced(src, W, H) {
  var c = document.createElement('canvas'); c.width = W; c.height = H;
  var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0);
  var im = x.getImageData(0, 0, W, H), d = im.data, n = W * H, hist = new Uint32Array(256), i, v, g = new Uint8Array(n);
  for (i = 0; i < n; i++) { v = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; g[i] = v; hist[v]++; }
  var lut = new Uint8Array(256), acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; lut[i] = Math.round(255 * acc / n); }
  for (i = 0; i < n; i++) { v = (lut[g[i]] * 3 + g[i]) >> 2; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
  x.putImageData(im, 0, 0); return c;
}
function mirrored(src, W, H) { var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d'); x.translate(W, 0); x.scale(-1, 1); x.drawImage(src, 0, 0); return c; }
function tilesFor(W, H) {
  var L = Math.max(W, H), minT = Math.max(96, DET.minFace * 8) * Math.max(1, L / 2048), out;
  do {
    out = [];
    for (var t = L; t >= minT * 0.99; t *= DET.factor) {
      var tw = Math.min(W, Math.round(t)), th = Math.min(H, Math.round(t));
      steps(H, th).forEach(function (y) { steps(W, tw).forEach(function (x) { out.push([x, y, tw, th]); }); });
    }
    minT *= 1.2;
  } while (out.length > DET.budget);
  return out;
}
function pause() { return new Promise(function (ok) { setTimeout(ok, 0); }); }
function findFaces(vars, W, H, fd, onProg) {
  var tl = tilesFor(W, H), jobs = [], cands = [], tc = document.createElement('canvas'), tx = tc.getContext('2d'), i = 0;
  vars.forEach(function (v) { tl.forEach(function (t) { jobs.push([v, t]); }); });
  function run() {
    var t0 = performance.now();
    while (i < jobs.length && performance.now() - t0 < 40) {
      var v = jobs[i][0], t = jobs[i][1], x = t[0], y = t[1], tw = t[2], th = t[3], k = Math.min(1, 256 / Math.max(tw, th));
      var cw = Math.max(1, Math.round(tw * k)), ch = Math.max(1, Math.round(th * k));
      if (tc.width !== cw || tc.height !== ch) { tc.width = cw; tc.height = ch; }
      tx.drawImage(v.c, x, y, tw, th, 0, 0, cw, ch);
      (fd.detect(tc).detections || []).forEach(function (d) {
        var b = d.boundingBox, sc = d.categories && d.categories[0] ? d.categories[0].score : 0;
        if (sc < DET.thr) { return; }
        var bx = x + b.originX / k; if (v.flip) { bx = W - bx - b.width / k; }
        cands.push({ x: bx, y: y + b.originY / k, w: b.width / k, h: b.height / k, sc: sc });
      });
      i++;
    }
    onProg(i / jobs.length);
    if (i < jobs.length) { return pause().then(run); }
    cands.sort(function (a, b) { return b.sc - a.sc; });
    var keep = []; cands.forEach(function (c) { if (keep.length < DET.maxCands && !keep.some(function (q) { return overlap(q, c) > 0.3; })) { keep.push(c); } });
    return keep;
  }
  return run();
}
function crop(src, W, H, c, cc, cx, grow, S) {
  var side = Math.max(c.w, c.h) * grow, x0 = c.x + c.w / 2 - side / 2, y0 = c.y + c.h / 2 - side / 2, k = S / side;
  cc.width = S; cc.height = S; cx.fillStyle = '#000'; cx.fillRect(0, 0, S, S);
  var sx = Math.max(0, x0), sy = Math.max(0, y0), ex = Math.min(W, x0 + side), ey = Math.min(H, y0 + side);
  if (ex <= sx || ey <= sy) { return null; }
  cx.drawImage(src, sx, sy, ex - sx, ey - sy, (sx - x0) * k, (sy - y0) * k, (ex - sx) * k, (ey - sy) * k);
  return { x0: x0, y0: y0, side: side };
}
function refine(src, W, H, c, lm, cc, cx, grow) {
  var side0 = Math.max(c.w, c.h) * (grow || 2.6), g = crop(src, W, H, c, cc, cx, grow || 2.6, Math.round(Math.max(256, Math.min(512, side0))));
  if (!g) { return null; }
  var r = lm.detect(cc), best = null, bd = Infinity;
  (r.faceLandmarks || []).forEach(function (f) { var d = Math.hypot(f[4].x - 0.5, f[4].y - 0.5); if (d < bd) { bd = d; best = f; } });
  if (!best || bd > 0.3) { return null; }
  return best.map(function (q) { return [g.x0 + q.x * g.side, g.y0 + q.y * g.side]; });
}
function recheck(src, W, H, c, fd, cc, cx) {
  var g = crop(src, W, H, c, cc, cx, 3, 192); if (!g) { return 0; }
  var best = 0;
  (fd.detect(cc).detections || []).forEach(function (d) {
    var b = d.boundingBox, sc = d.categories && d.categories[0] ? d.categories[0].score : 0;
    if (Math.hypot(b.originX + b.width / 2 - 96, b.originY + b.height / 2 - 96) < 192 * 0.2) { best = Math.max(best, sc); }
  });
  return best;
}
function colorOf(src, c) {
  var x = Math.max(0, Math.round(c.x)), y = Math.max(0, Math.round(c.y)), w = Math.max(1, Math.min(src.width - x, Math.round(c.w))), h = Math.max(1, Math.min(src.height - y, Math.round(c.h)));
  var d = src.getContext('2d').getImageData(x, y, w, h).data, n = w * h, rb = 0, white = 0;
  for (var i = 0; i < n; i++) { var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; rb += r - b; if (0.3 * r + 0.59 * g + 0.11 * b > 235) { white++; } }
  return { rb: rb / n, white: white / n };
}
function colorFilter(heads) {
  var sure = heads.filter(function (h) { return h.sc >= 0.85; }).map(function (h) { return h.col.rb; }).sort(function (a, b) { return a - b; });
  var ref = sure.length >= 3 ? sure[Math.floor(sure.length / 2)] : null;
  heads = heads.filter(function (h) {
    return !heads.some(function (o) {
      if (o === h || !o.mesh || o.span < h.span * 2) { return false; }
      var big = o.span >= h.span * 4, dx = Math.abs(h.eye[0] - o.eye[0]), dy = h.eye[1] - o.eye[1];
      return dx < o.span * (big ? 1.5 : 1) && dy > o.span * 0.5 && dy < o.span * (big ? 6 : 3);
    });
  });
  return heads.filter(function (h) { if (h.sc >= 0.7) { return true; } if (h.col.white > 0.1) { return false; } return !(ref !== null && ref > 30 && h.col.rb < ref * 0.35); });
}
function faces(src, W, H, m, onProg) {
  var enh = enhanced(src, W, H), vars = [{ c: src }, { c: enh }, { c: mirrored(src, W, H), flip: true }];
  var cc = document.createElement('canvas'), cx = cc.getContext('2d'), heads = [];
  return findFaces(vars, W, H, m.fd, function (p) { onProg(p * 0.75); }).then(function (list) {
    var i = 0;
    function run() {
      var t1 = performance.now();
      while (i < list.length && performance.now() - t1 < 40) {
        var c = list[i++], L, eye;
        if (c.sc < DET.sure) {
          var sc2 = Math.max(recheck(src, W, H, c, m.fd, cc, cx), recheck(enh, W, H, c, m.fd, cc, cx));
          if (sc2 < DET.sure) { continue; }
          c.sc0 = c.sc; c.sc = Math.max(c.sc, sc2);
        }
        L = refine(src, W, H, c, m.lm, cc, cx) || refine(enh, W, H, c, m.lm, cc, cx) || refine(src, W, H, c, m.lm, cc, cx, 3.6);
        if (L) { eye = [(L[33][0] + L[263][0]) / 2, (L[33][1] + L[263][1]) / 2]; }
        else if (c.sc >= 0.85) { eye = [c.x + c.w / 2, c.y + c.h * 0.4]; }
        else { continue; }
        var span = Math.max(c.w, c.h);
        if (heads.some(function (h) { return Math.hypot(h.eye[0] - eye[0], h.eye[1] - eye[1]) < Math.max(span, h.span) * 0.35; })) { continue; }
        heads.push({ eye: eye, mesh: !!L, span: span, sc: c.sc0 === undefined ? c.sc : c.sc0, box: [c.x, c.y, c.w, c.h], col: colorOf(src, c) });
      }
      onProg(0.75 + 0.25 * i / Math.max(1, list.length));
      if (i < list.length) { return pause().then(run); }
      return colorFilter(heads);
    }
    return run();
  });
}

/* ---------- Paletas de la identidad: manchas de color (blob tracker para una foto fija) ---------- */
/* 1) la foto se achica a 160 px y se suaviza; además se arma una versión normalizada (niveles automáticos y balance de
   blancos a medias) para fotos oscuras o con luces de color: un píxel vale si se parece a un color de la identidad en
   cualquiera de las dos; 2) cada píxel se compara con los colores de las paletas en Lab, con menos peso al brillo;
   3) por color se rellenan los agujeritos y se separan las manchas conectadas; 4) no cuentan las manchas con mucha
   textura (piel, follaje) ni las que caen sobre una persona (zona armada con las caras detectadas); 5) las manchas que
   se tocan arman grupos por paleta: más colores distintos, más superficie y más mezcla, más nota; un color solo vale
   poco y solo si es vivo y grande (un banner). La idea es que sobre y no que falte: lo tramposo se anula a mano. */
var PALS = [
  ['Sello', ['#7A3011', '#B55D27', '#96BFBC', '#F9FDB2']], ['Cine', ['#A608E0', '#F20752', '#BA1225', '#D2069E']],
  ['Diseño', ['#375D16', '#C86624', '#D1B973', '#EFF09E']], ['Líquido', ['#933E1D', '#D89422', '#A8C7C4', '#EBEBD9']],
  ['FAA!', ['#FF0357', '#B55D26', '#96BFBC', '#F9FDB2']],
  ['Banner', ['#5E3087', '#45205F', '#F2E9C4', '#D9CDE6']]
];
function rgbOf(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
var LIN = new Float32Array(256);
(function () { for (var i = 0; i < 256; i++) { var c = i / 255; LIN[i] = c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92; } })();
function labF(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
function lab(r, g, b) {
  r = LIN[r]; g = LIN[g]; b = LIN[b];
  var x = labF((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = labF(r * 0.2126 + g * 0.7152 + b * 0.0722), z = labF((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/* colores únicos de todas las paletas (los que se repiten entre paletas son uno solo) */
var COLS = [], CIDX = {};
PALS.forEach(function (p) {
  p[1].forEach(function (h) {
    if (CIDX[h] !== undefined) { return; }
    var c = rgbOf(h), L = lab(c[0], c[1], c[2]), ch = Math.hypot(L[1], L[2]);
    CIDX[h] = COLS.length;
    COLS.push({ h: h, lab: L, ch: ch, sat: Math.min(1, ch / 60), tol: ch > 30 ? 26 : 15 });
  });
});
/* para separar manchas, los colores casi iguales (el marrón de Sello y el de FAA!, los celestes grisáceos) son uno solo */
var SEG = [];
COLS.forEach(function (c, k) {
  var s = k; for (var j = 0; j < k; j++) { var o = COLS[j]; if (Math.hypot(c.lab[0] - o.lab[0], c.lab[1] - o.lab[1], c.lab[2] - o.lab[2]) < 7) { s = SEG[j]; break; } }
  SEG.push(s);
});
/* colores de cada paleta, en Lab */
var PLAB = PALS.map(function (p) { return p[1].map(function (h) { return COLS[CIDX[h]]; }); });
function dLab(l, a, b, c) { return Math.hypot((l - c.lab[0]) * 0.5, a - c.lab[1], b - c.lab[2]); }
function okChroma(ch, c) { return c.ch > 30 || Math.abs(ch - c.ch) <= 14; }

var PW = 160; /* ancho de trabajo: 160 px alcanza para manchas de ~1 % de la foto y es rápido en el teléfono */
/* zona de una persona a partir de su cara [x, y, ancho, alto] (0 a 1): pelo, cuello y torso */
function zonaPersona(f) { return [f[0] - 0.8 * f[2], f[1] - 0.7 * f[3], f[0] + 1.8 * f[2], f[1] + 4 * f[3]]; }
function paletasCore(d, w, h, caras) {
  var zonas = (caras || []).map(zonaPersona);
  var n = w * h, i, k, x, y;
  /* Lab de cada píxel */
  var L0 = new Float32Array(n), A0 = new Float32Array(n), B0 = new Float32Array(n);
  for (i = 0; i < n; i++) { var q = lab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); L0[i] = q[0]; A0[i] = q[1]; B0[i] = q[2]; }
  /* versión normalizada: niveles automáticos (2 % y 98 % del brillo) y balance de blancos a medias (gris medio),
     para fotos oscuras o con una luz de color fuerte. Un píxel vale si se parece a un color de la identidad en la foto
     tal cual O en la normalizada. */
  var hist = new Uint32Array(256), sr = 0, sg = 0, sbb = 0;
  for (i = 0; i < n; i++) { var r0 = d[i * 4], g0 = d[i * 4 + 1], b0 = d[i * 4 + 2]; hist[(r0 * 77 + g0 * 150 + b0 * 29) >> 8]++; sr += r0; sg += g0; sbb += b0; }
  var lo = 0, hi = 255, acc = 0;
  for (k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * 0.02) { lo = k; break; } }
  acc = 0; for (k = 255; k >= 0; k--) { acc += hist[k]; if (acc >= n * 0.02) { hi = k; break; } }
  if (hi - lo < 40) { hi = Math.min(255, lo + 40); }
  var gm = (sr + sg + sbb) / 3 / n, kr = Math.sqrt(gm / Math.max(1, sr / n)), kg = Math.sqrt(gm / Math.max(1, sg / n)), kb = Math.sqrt(gm / Math.max(1, sbb / n));
  var LN = new Float32Array(n), AN = new Float32Array(n), BN = new Float32Array(n);
  var cl = function (v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); };
  for (i = 0; i < n; i++) {
    var q2 = lab(cl((d[i * 4] * kr - lo) * 255 / (hi - lo)), cl((d[i * 4 + 1] * kg - lo) * 255 / (hi - lo)), cl((d[i * 4 + 2] * kb - lo) * 255 / (hi - lo)));
    LN[i] = q2[0]; AN[i] = q2[1]; BN[i] = q2[2];
  }
  /* suavizado 3×3 (las dos versiones) */
  function suave(L, A, B) {
    var Lo = new Float32Array(n), Ao = new Float32Array(n), Bo = new Float32Array(n);
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var sl = 0, sa = 0, sb = 0, cnt = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = y + dy; if (yy < 0 || yy >= h) { continue; }
          for (var dx = -1; dx <= 1; dx++) { var xx = x + dx; if (xx < 0 || xx >= w) { continue; } var j = yy * w + xx; sl += L[j]; sa += A[j]; sb += B[j]; cnt++; }
        }
        i = y * w + x; Lo[i] = sl / cnt; Ao[i] = sa / cnt; Bo[i] = sb / cnt;
      }
    }
    return [Lo, Ao, Bo];
  }
  var S1 = suave(L0, A0, B0), L1 = S1[0], A1 = S1[1], B1 = S1[2], S2 = suave(LN, AN, BN), L2 = S2[0], A2 = S2[1], B2 = S2[2];
  var dy, dx;
  /* cada píxel → el color de la identidad más parecido (si se parece lo suficiente) */
  var lbl = new Int8Array(n).fill(-1), dist = new Float32Array(n), usaN = new Uint8Array(n);
  for (i = 0; i < n; i++) {
    var best = -1, bd = 1e9;
    for (var ver = 0; ver < 2; ver++) {
      var l = ver ? L2[i] : L1[i], a = ver ? A2[i] : A1[i], b = ver ? B2[i] : B1[i], ch = Math.hypot(a, b);
      if (l < 8 || l > 99) { continue; } /* negro o quemado: no hay color */
      for (k = 0; k < COLS.length; k++) {
        var c = COLS[k]; if (!okChroma(ch, c)) { continue; }
        var dd = Math.hypot((l - c.lab[0]) * 0.5, a - c.lab[1], b - c.lab[2]);
        if (dd < c.tol && dd < bd) { bd = dd; best = k; usaN[i] = ver; }
      }
    }
    lbl[i] = best < 0 ? -1 : SEG[best]; dist[i] = bd;
  }
  /* cierre por color: se rellenan los huecos de 1 píxel rodeados del mismo color (ruido, texturas) */
  var lbl2 = lbl.slice();
  for (y = 1; y < h - 1; y++) {
    for (x = 1; x < w - 1; x++) {
      i = y * w + x; if (lbl[i] >= 0) { continue; }
      var cnts = {}, mx = 0, arg = -1;
      for (dy = -1; dy <= 1; dy++) { for (dx = -1; dx <= 1; dx++) { var v = lbl[i + dy * w + dx]; if (v >= 0) { cnts[v] = (cnts[v] || 0) + 1; if (cnts[v] > mx) { mx = cnts[v]; arg = v; } } } }
      if (mx >= 6) { lbl2[i] = arg; }
    }
  }
  lbl = lbl2;
  /* manchas: componentes conectados (8 vecinos) del mismo color */
  var comp = new Int32Array(n).fill(-1), blobs = [], st = new Int32Array(n), minA = Math.max(8, Math.round(n * 0.001));
  for (i = 0; i < n; i++) {
    if (comp[i] >= 0 || lbl[i] < 0) { continue; }
    var col = lbl[i], id = blobs.length, sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sd = 0, ml = 0, ma = 0, mb = 0, sl1 = 0, sl2 = 0, sc2 = 0, sa1 = 0, sb1 = 0, cx = 0, cy = 0;
    st[sp++] = i; comp[i] = id;
    while (sp) {
      var p = st[--sp], px = p % w, py = (p - px) / w; area++; sd += dist[p]; if (usaN[p]) { ml += L2[p]; ma += A2[p]; mb += B2[p]; } else { ml += L1[p]; ma += A1[p]; mb += B1[p]; } sl2 += L0[p] * L0[p]; sl1 += L0[p]; sc2 += A0[p] * A0[p] + B0[p] * B0[p]; sa1 += A0[p]; sb1 += B0[p]; cx += px; cy += py;
      if (px < x0) { x0 = px; } if (px > x1) { x1 = px; } if (py < y0) { y0 = py; } if (py > y1) { y1 = py; }
      for (dy = -1; dy <= 1; dy++) {
        var ny = py + dy; if (ny < 0 || ny >= h) { continue; }
        for (dx = -1; dx <= 1; dx++) {
          var nx = px + dx; if (nx < 0 || nx >= w) { continue; }
          var qq = ny * w + nx; if (comp[qq] < 0 && lbl[qq] === col) { comp[qq] = id; st[sp++] = qq; }
        }
      }
    }
    ml /= area; ma /= area; mb /= area;
    /* de qué paletas puede ser esta mancha, y con cuál de sus colores (por el color medio de la mancha) */
    var pm = PLAB.map(function (cs) {
      var bi = -1, bdd = 1e9, chm = Math.hypot(ma, mb);
      cs.forEach(function (c, ci) { var dd = dLab(ml, ma, mb, c); if (okChroma(chm, c) && dd < c.tol * 1.25 && dd < bdd) { bdd = dd; bi = ci; } });
      return bi;
    });
    var stdL = Math.sqrt(Math.max(0, sl2 / area - (sl1 / area) * (sl1 / area))), stdC = Math.sqrt(Math.max(0, sc2 / area - (sa1 / area) * (sa1 / area) - (sb1 / area) * (sb1 / area)));
    /* una mancha de la identidad (impresa o proyectada) es pareja; piel, ropa con sombras y follaje tienen textura */
    var plano = stdL <= 13 && stdC <= 16;
    /* lo que cae sobre una persona (piel, pelo, ropa) no cuenta: se usa la cara que ya encontró el detector de caras */
    var gx = (cx / area + 0.5) / w, gy = (cy / area + 0.5) / h;
    var persona = zonas.some(function (z) { return gx >= z[0] && gx <= z[2] && gy >= z[1] && gy <= z[3]; });
    if (!plano || persona) { pm = pm.map(function () { return -1; }); }
    blobs.push({ c: col, a: area, b: [x0, y0, x1, y1], ok: area >= minA, pm: pm, lab: [ml, ma, mb], plano: plano, persona: persona });
  }
  /* vecinos: dos manchas se tocan si hay píxeles suyos a 2 px o menos; se cuenta el largo del borde compartido */
  var touch = {};
  for (y = 0; y < h; y++) {
    for (x = 0; x < w; x++) {
      i = y * w + x; var ci = comp[i]; if (ci < 0 || !blobs[ci].ok) { continue; }
      for (var o = 0; o < 4; o++) {
        var ox = [3, 0, 3, -3][o], oy = [0, 3, 3, 3][o], X = x + ox, Y = y + oy;
        if (X < 0 || X >= w || Y >= h) { continue; }
        var cj = comp[Y * w + X]; if (cj < 0 || cj === ci || !blobs[cj].ok || blobs[cj].c === blobs[ci].c) { continue; }
        var key = ci < cj ? ci + ',' + cj : cj + ',' + ci; touch[key] = (touch[key] || 0) + 1;
      }
    }
  }
  var adj = blobs.map(function () { return []; });
  Object.keys(touch).forEach(function (key) {
    var s = key.split(','), a = +s[0], b = +s[1], len = touch[key];
    if (len < 2) { return; } /* un roce de un píxel no es un borde */
    adj[a].push([b, len]); adj[b].push([a, len]);
  });
  /* grupos por paleta: manchas vecinas cuyos colores son todos de esa paleta */
  var groups = [], res = PALS.map(function (p, j) {
    var seen = {}, best = 0, gs = [];
    blobs.forEach(function (bl, s) {
      if (!bl.ok || bl.pm[j] < 0 || seen[s]) { return; }
      var stack = [s], mem = [], cols = {}, area = 0, edge = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; seen[s] = 1;
      while (stack.length) {
        var t = stack.pop(), B = blobs[t]; mem.push(t); cols[B.pm[j]] = (cols[B.pm[j]] || 0) + B.a; area += B.a;
        x0 = Math.min(x0, B.b[0]); y0 = Math.min(y0, B.b[1]); x1 = Math.max(x1, B.b[2]); y1 = Math.max(y1, B.b[3]);
        adj[t].forEach(function (e) { var u = e[0]; if (blobs[u].ok && blobs[u].pm[j] >= 0) { edge += e[1]; if (!seen[u]) { seen[u] = 1; stack.push(u); } } });
      }
      edge /= 2;
      /* un color cuenta si cubre al menos el 5 % del grupo (si no, es un borde o un reflejo) */
      var dist = Object.keys(cols).filter(function (c) { return cols[c] >= 0.05 * area; }).map(Number);
      var fa = area / n, mez = Math.min(1, edge / Math.sqrt(area) / 3);
      /* un solo color vale poco y solo si es vivo y grande (una tela o un banner de un color); con más colores, más */
      if (dist.length === 1 && !(PLAB[j][dist[0]].ch > 30 && fa >= 0.02)) { return; }
      if (!dist.some(function (c) { return PLAB[j][c].ch > 15; })) { return; }
      var base = [0, 0.3, 0.6, 0.85, 1][Math.min(4, dist.length)];
      var s = Math.min(1, base * (0.7 + 0.3 * mez) * Math.min(1, fa / 0.05 + 0.2));
      gs.push({ p: j, cols: dist, a: fa, mez: Math.round(mez * 100) / 100, s: Math.round(s * 100) / 100, b: [x0 / w, y0 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h], mem: mem });
    });
    gs.sort(function (a, b) { return b.s - a.s; });
    /* nota de la paleta: el mejor grupo + un poco por los demás (varias manchas de identidad en la foto) */
    var sc = gs.length ? Math.min(1, gs[0].s + 0.2 * gs.slice(1).reduce(function (t, g) { return t + g.s; }, 0)) : 0;
    groups = groups.concat(gs);
    var cov = 0; blobs.forEach(function (bl) { if (bl.ok && bl.pm[j] >= 0) { cov += bl.a; } });
    return { n: p[0], present: gs.length ? gs[0].cols.length : 0, grupos: gs.length, cov: Math.round(cov / n * 100) / 100, s: Math.round(sc * 100) / 100 };
  });
  var order = res.map(function (r, j) { return j; }).sort(function (a, b) { return res[b].s - res[a].s; });
  return { res: res, order: order, blobs: blobs, groups: groups, comp: comp, lbl: lbl, w: w, h: h };
}

function paletas(src, caras) {
  var w = PW, h = Math.max(8, Math.round(PW * src.height / src.width)), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  /* achicar de a mitades: un solo salto de 1080 a 160 px saltea píxeles y deja ruido que parece textura */
  var cur = src;
  while (cur.width > w * 2) {
    var half = document.createElement('canvas'); half.width = Math.round(cur.width / 2); half.height = Math.round(cur.height / 2);
    var hx = half.getContext('2d'); hx.imageSmoothingEnabled = true; hx.imageSmoothingQuality = 'high'; hx.drawImage(cur, 0, 0, half.width, half.height); cur = half;
  }
  var x = cv.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, w, h);
  var R = paletasCore(x.getImageData(0, 0, w, h).data, w, h, caras), n = w * h, i;
  /* máscara chica para el overlay del Debug: manchas de un grupo en su color, sueltas tenues, el resto transparente */
  var inG = {}; R.groups.forEach(function (g) { g.mem.forEach(function (m) { inG[m] = 1; }); });
  var mk = x.createImageData(w, h);
  for (i = 0; i < n; i++) {
    var b = R.comp[i]; if (b < 0 || !R.blobs[b].ok) { continue; }
    var rgb = rgbOf(COLS[R.blobs[b].c].h); mk.data[i * 4] = rgb[0]; mk.data[i * 4 + 1] = rgb[1]; mk.data[i * 4 + 2] = rgb[2]; mk.data[i * 4 + 3] = inG[b] ? 230 : 70;
  }
  x.putImageData(mk, 0, 0);
  var r3 = function (v) { return Math.round(v * 1000) / 1000; };
  var all = R.order.map(function (j) { return R.res[j]; }), ok = R.blobs.filter(function (b) { return b.ok; });
  var gs = R.groups.slice().sort(function (a, b) { return b.s - a.s; });
  return {
    best: all[0], all: all, pts: Math.round(20 * all[0].s), mask: cv.toDataURL('image/png'),
    /* grupos: [paletas, nota, x, y, ancho, alto, colores]; si dos paletas arman el mismo grupo (comparten colores,
       como Sello y FAA!), va uno solo con las dos */
    groups: gs.reduce(function (acc, g) {
      var key = g.mem.slice().sort().join(','), o = acc.filter(function (a) { return a.key === key; })[0];
      if (o) { o.ps.push(g.p); } else { acc.push({ key: key, ps: [g.p], g: g }); }
      return acc;
    }, []).slice(0, 14).map(function (a) { var g = a.g; return [a.ps, g.s, r3(g.b[0]), r3(g.b[1]), r3(g.b[2]), r3(g.b[3]), g.cols.length]; }),
    nBlobs: ok.length, nDescartadas: ok.filter(function (b) { return !b.plano || b.persona; }).length,
    cols: Object.keys(inG).reduce(function (a, m) { var c = R.blobs[m].c; if (a.indexOf(c) < 0) { a.push(c); } return a; }, [])
  };
}

/* ---------- Huella (64 bits de luces y sombras) y rasgos ---------- */
function huella(src) {
  var c = document.createElement('canvas'); c.width = 9; c.height = 8; var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, 9, 8);
  var d = x.getImageData(0, 0, 9, 8).data, bits = '', hex = '';
  for (var y = 0; y < 8; y++) { for (var i = 0; i < 8; i++) { var a = (y * 9 + i) * 4, b = a + 4; bits += (d[a] + d[a + 1] + d[a + 2]) > (d[b] + d[b + 1] + d[b + 2]) ? '1' : '0'; } }
  for (var j = 0; j < 64; j += 4) { hex += parseInt(bits.slice(j, j + 4), 2).toString(16); }
  return hex;
}
function rasgos(src) {
  return embedder().then(function (e) {
    var r = e.embed(src), v = r.embeddings[0].floatEmbedding, m = 0, i;
    for (i = 0; i < v.length; i++) { m = Math.max(m, Math.abs(v[i])); }
    var q = new Int8Array(v.length); for (i = 0; i < v.length; i++) { q[i] = Math.round(v[i] / (m || 1) * 127); }
    var s = '', u = new Uint8Array(q.buffer); for (i = 0; i < u.length; i++) { s += String.fromCharCode(u[i]); }
    return btoa(s);
  }).catch(function () { return ''; });
}

/* ---------- Foto: leer, achicar y comprimir ---------- */
function readImage(file) {
  var viaImg = function () { return new Promise(function (ok, bad) { var im = new Image(), u = window.URL.createObjectURL(file); im.onload = function () { ok(im); }; im.onerror = bad; im.src = u; }); };
  if (window.createImageBitmap) { return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(viaImg); }
  return viaImg();
}
function canvasOf(img, max) {
  var W = img.width, H = img.height, k = Math.min(1, max / Math.max(W, H)), c = document.createElement('canvas');
  c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height); return c;
}
/* la foto que se guarda: grande y con buena calidad, para poder usarla después (hasta 2560 px y 1 MB).
   Va bajando la calidad hasta entrar en el tamaño; si ni así entra, la achica un poco y prueba de nuevo.
   Al recomprimir se pierden los datos ocultos, como la ubicación. */
var FOTO_LADO = 2560, FOTO_MAX = 1000000;
function jpegFit(img, lado, max) {
  var qs = [0.92, 0.88, 0.84, 0.8, 0.75, 0.7, 0.64];
  function prueba(side) {
    var c = canvasOf(img, side);
    function go(i) {
      return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', qs[i]); }).then(function (b) {
        if (b.size > max && i < qs.length - 1) { return go(i + 1); }
        if (b.size > max && side > 900) { return prueba(Math.round(side * 0.8)); }
        return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok({ b64: String(r.result).split(',')[1], kb: Math.round(b.size / 1024), q: qs[i], W: c.width, H: c.height }); }; r.readAsDataURL(b); });
      });
    }
    return go(0);
  }
  return prueba(lado);
}

/* ---------- Interfaz: galería y ranking ---------- */
var LIST = null, tab = 'fotos', admin = lsGet('faa26-foto-admin') || '';
function render() {
  var m = $('main');
  if (!URL) { m.innerHTML = '<p class="msg">El fotolog todavía no está conectado. Muy pronto vas a poder subir fotos acá.</p>'; return; }
  if (!LIST) { m.innerHTML = '<p class="msg">Cargando…</p>'; return; }
  if (tab === 'fotos') {
    if (!LIST.fotos.length) { m.innerHTML = '<p class="msg">Todavía no hay fotos. ¡Subí la primera!</p>'; return; }
    m.innerHTML = '<div class="grid">' + LIST.fotos.map(function (f) {
      return '<button type="button" data-id="' + esc(f.id) + '"' + (f.st !== 'ok' ? ' class="off"' : '') + ' style="background-image:url(\'' + thumb(f.file, 300) + '\')"><span>' + esc(f.n) + '</span>' + (f.likes ? '<i class="lk' + (f.yo ? ' on' : '') + '">♥ ' + f.likes + '</i>' : '') + '</button>';
    }).join('') + '</div>';
  } else {
    var me = nick().toLowerCase(), rk = function (rows, unit, empty) {
      return rows && rows.length ? '<ol class="rk">' + rows.map(function (r, i) {
        return '<li' + (r.n.toLowerCase() === me ? ' class="me"' : '') + '><b>' + (i + 1) + '</b><span>' + esc(r.n) + ' <small>· ' + r.c + (r.c === 1 ? ' foto' : ' fotos') + '</small></span><em>' + r.p + unit + '</em></li>';
      }).join('') + '</ol>' : '<p class="msg">' + empty + '</p>';
    };
    var sub = lsGet('faa26-foto-rk') || 'pts';
    m.innerHTML = '<div class="tabs sub"><button type="button" data-rk="pts" aria-pressed="' + (sub === 'pts') + '">Por puntos</button><button type="button" data-rk="likes" aria-pressed="' + (sub === 'likes') + '">Elegidas por la gente</button></div>' +
      (sub === 'pts' ? '<p class="small">Puntos que da cada foto según lo que se detecta en ella.</p>' + rk(LIST.top, ' pts', 'Todavía no hay puntos.')
        : '<p class="small">Likes que recibió cada persona en sus fotos.</p>' + rk(LIST.topLikes, ' ♥', 'Todavía nadie dio likes.') +
          ((LIST.masVotadas || []).length ? '<h3 class="h3">Las más votadas</h3><div class="grid">' + LIST.masVotadas.map(function (f) {
            return '<button type="button" data-id="' + esc(f.id) + '" style="background-image:url(\'' + thumb(f.file, 300) + '\')"><span>' + esc(f.n) + '</span><i class="lk">♥ ' + f.likes + '</i></button>';
          }).join('') + '</div>' : ''));
    m.querySelectorAll('[data-rk]').forEach(function (b) { b.addEventListener('click', function () { lsSet('faa26-foto-rk', b.getAttribute('data-rk')); render(); }); });
  }
}
function load() {
  if (!URL) { render(); return; }
  var q = { op: 'lista', clave: clave() }; if (DEBUG && admin) { q.admin = admin; }
  call(q).then(function (j) { LIST = j; render(); }).catch(function (e) {
    /* el detalle del error ayuda a encontrar el problema (si Google devuelve una página en vez de datos, llega como "red") */
    $('main').innerHTML = '<p class="msg">No se pudo cargar. Revisá la conexión.</p><p class="small" style="text-align:center">Detalle: ' + esc(e.message) + '</p>';
  });
}
document.querySelectorAll('.tabs button').forEach(function (b) {
  b.addEventListener('click', function () { tab = b.getAttribute('data-t'); document.querySelectorAll('.tabs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); render(); });
});
$('main').addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) { openPhoto(b.getAttribute('data-id')); } });
if (isJuan()) {
  $('dbgBtn').hidden = false; $('dbgBtn').textContent = DEBUG ? 'Debug ✓' : 'Debug';
  $('dbgBtn').addEventListener('click', function () { DEBUG = !DEBUG; lsSet('faa26-foto-debug', DEBUG ? '1' : '0'); this.textContent = DEBUG ? 'Debug ✓' : 'Debug'; load(); });
}

/* ---------- Debug: lo que se detectó, dibujado sobre la foto ---------- */
function drawDet(cv, det, W, H) {
  cv.width = W; cv.height = H; var x = cv.getContext('2d'); x.clearRect(0, 0, W, H);
  var lw = Math.max(2, W / 300), fs = Math.max(12, W / 50);
  /* tocar la foto muestra u oculta el overlay */
  cv.onclick = function () { cv.style.opacity = cv.style.opacity === '0' ? '' : '0'; };
  function etiqueta(t, X, Y, col) {
    x.font = '800 ' + fs + 'px system-ui'; var tw = x.measureText(t).width;
    x.fillStyle = 'rgba(0,0,0,.75)'; x.fillRect(X, Y, tw + 8, fs + 6); x.fillStyle = col; x.fillText(t, X + 4, Y + fs);
  }
  function resto() {
    /* fotos viejas (antes del detector de manchas): recuadros de las manchas de color */
    if (!det.mask) {
      (det.blobs || []).forEach(function (b) {
        var col = COLS[b[0]] ? COLS[b[0]].h : '#fff';
        x.strokeStyle = col; x.lineWidth = lw; x.setLineDash([lw * 3, lw * 2]); x.strokeRect(b[1] * W, b[2] * H, b[3] * W, b[4] * H);
        x.fillStyle = col; x.fillRect(b[1] * W, b[2] * H, lw * 6, lw * 6);
      });
    }
    /* zona de cada persona (lo que no cuenta para las paletas), punteada */
    x.setLineDash([lw * 3, lw * 3]); x.strokeStyle = 'rgba(0,255,102,.55)'; x.lineWidth = lw;
    if (det.mask) { (det.faces || []).forEach(function (f) { var z = zonaPersona(f); x.strokeRect(z[0] * W, z[1] * H, (z[2] - z[0]) * W, (z[3] - z[1]) * H); }); }
    x.setLineDash([]);
    /* grupos de manchas de una paleta: recuadro blanco con paleta(s), nota y cantidad de colores */
    (det.groups || []).forEach(function (g) {
      x.strokeStyle = '#fff'; x.lineWidth = lw; x.strokeRect(g[2] * W, g[3] * H, g[4] * W, g[5] * H);
      etiqueta([].concat(g[0]).map(function (j) { return PALS[j][0]; }).join('/') + ' ' + g[1] + ' · ' + g[6] + ' col.', g[2] * W, g[3] * H, '#fff');
    });
    (det.faces || []).forEach(function (f) {
      x.strokeStyle = '#00FF66'; x.lineWidth = lw * 1.5; x.strokeRect(f[0] * W, f[1] * H, f[2] * W, f[3] * H);
      x.fillStyle = '#00FF66'; x.font = '800 ' + fs + 'px system-ui'; x.fillText(Math.round(f[4] * 100) + '%', f[0] * W, f[1] * H - 4);
    });
  }
  if (!det.mask) { resto(); return; }
  /* manchas: en su color si forman parte de un grupo, tenues si quedaron sueltas o se descartaron */
  var im = new Image();
  im.onload = function () { x.imageSmoothingEnabled = false; x.globalAlpha = 0.85; x.drawImage(im, 0, 0, W, H); x.globalAlpha = 1; x.imageSmoothingEnabled = true; resto(); };
  im.onerror = resto; im.src = det.mask;
}
function dbgText(det, extra) {
  var s = det.server || {}, p = s.partes || det.partes || {}, b = det.pal || {};
  var lines = ['<b>Puntos</b> ' + (extra && extra.pts != null ? extra.pts : '(se calculan al subir)') + (extra && extra.rep ? ' · REPETIDA (no suma)' : ''),
    'base ' + (p.base != null ? p.base : 5) + ' · caras ' + (p.caras != null ? p.caras : '?') + ' · paleta ' + (p.paleta != null ? p.paleta : '?') +
      (p.variedadTodos != null ? ' · variedad vs todas ' + p.variedadTodos + ' · vs propias ' + p.variedadPropias : ''),
    '<b>Caras</b> ' + (det.faces || []).length + ' (3 pts c/u, tope 24)' + (det.facesErr ? ' · NO SE PUDO CARGAR EL DETECTOR' : ''),
    det.palV ? '<b>Paleta</b> ' + (b.n || '-') + ': ' + (b.present || 0) + '/4 colores en su mejor grupo, ' + (b.grupos || 0) + ' grupo(s), ' + Math.round((b.cov || 0) * 100) + '% de la foto, nota ' + (b.s || 0) + ' → ' + (det.palPts || 0) + ' pts'
      : '<b>Paleta</b> ' + (b.n || '-') + ': ' + (b.present || 0) + '/4 colores, ' + Math.round((b.cov || 0) * 100) + '% de la foto, nota ' + (b.s || 0) + ' → ' + (det.palPts || 0) + ' pts',
    det.palV ? '<b>Manchas</b> ' + (det.nBlobs || 0) + ' de colores de la identidad · ' + (det.nDesc || 0) + ' descartadas (con textura o sobre una persona) · grupos con recuadro blanco · tocá la foto para ver u ocultar' : '',
    '<b>Otras paletas</b> ' + (det.palAll || []).slice(1, 4).map(function (r) { return r.n + ' ' + r.s; }).join(' · ')];
  if (s.parecidoTodos != null) { lines.push('<b>Parecido</b> máx. con todas ' + s.parecidoTodos + ' · con las propias ' + s.parecidoPropias + (s.repetidaDe ? ' · repetida de ' + s.repetidaDe : '')); }
  if (det.kb) { lines.push('<b>Archivo</b> ' + (det.fW || det.W) + '×' + (det.fH || det.H) + ' · ' + det.kb + ' KB · calidad ' + det.q + ' · huella ' + (det.hash || '')); }
  var legend = '<div class="legend">' + (det.palCols || (det.blobs || []).reduce(function (a, b) { if (a.indexOf(b[0]) < 0) { a.push(b[0]); } return a; }, [])).map(function (c) { return '<span><i style="background:' + COLS[c].h + '"></i>' + COLS[c].h + '</span>'; }).join('') + '</div>';
  return '<div class="dbg">' + lines.filter(Boolean).join('\n') + '</div>' + legend;
}

/* ---------- Ver una foto ---------- */
function openPhoto(id) {
  var f = LIST.fotos.concat(LIST.masVotadas || []).filter(function (x) { return x.id === id; })[0]; if (!f) { return; }
  var d = new Date(f.t), when = f.t ? d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';
  var h = '<div class="pic"><img id="vImg" src="' + thumb(f.file, 1080) + '" alt=""><canvas class="ov" id="vOv"></canvas></div>' +
    '<div class="row"><b style="font-size:18px;flex:1">' + esc(f.n) + '</b><span>' + f.pts + ' pts</span>' +
      (f.st === 'ok' ? '<button type="button" class="heart' + (f.yo ? ' on' : '') + '" id="vLike"' + (f.propia ? ' disabled title="Es tu foto"' : '') + '>♥ <b>' + (f.likes || 0) + '</b></button>' : '') + '</div><p class="small">' + esc(when) + (f.st !== 'ok' ? ' · <b style="color:#E0457B">ANULADA</b> ' + esc(f.motivo) : '') + '</p>';
  if (DEBUG) {
    h += '<div id="vDbg"><p class="small">Cargando el detalle…</p></div>';
    h += '<div class="dbg" style="display:grid;gap:8px"><b>Moderación</b>' + (admin ? '' : '<div class="row"><input type="text" id="adm" placeholder="Código de administración"><button class="alt" type="button" id="admOk">Guardar</button></div>') +
      (f.st === 'ok' ? '<input type="text" id="mot" placeholder="Motivo (para avisarle a la persona)"><div class="row"><button class="go warn" type="button" data-a="anular">Anular</button><button class="alt" type="button" data-a="borrar">Anular y borrar del Drive</button></div>'
        : '<button class="alt" type="button" data-a="restaurar">Restaurar</button>') + '<span id="admMsg" class="small"></span></div>';
  }
  h += '<button class="alt" type="button" id="vClose">Volver</button>';
  $('viewBox').innerHTML = h; $('view').hidden = false; $('view').scrollTop = 0;
  $('vClose').addEventListener('click', function () { $('view').hidden = true; render(); });
  if ($('vLike') && !f.propia) {
    $('vLike').addEventListener('click', function () {
      var b = this; if (b.dataset.busy) { return; } b.dataset.busy = '1';
      /* se muestra al toque y después se confirma con la planilla */
      f.yo = f.yo ? 0 : 1; f.likes = (f.likes || 0) + (f.yo ? 1 : -1); b.classList.toggle('on', !!f.yo); b.querySelector('b').textContent = f.likes;
      call({ op: 'like', id: f.id, clave: clave() }).then(function (j) { f.likes = j.likes; f.yo = j.yo ? 1 : 0; })
        .catch(function () { f.yo = f.yo ? 0 : 1; f.likes += f.yo ? 1 : -1; })
        .then(function () { delete b.dataset.busy; b.classList.toggle('on', !!f.yo); b.querySelector('b').textContent = f.likes; });
    });
  }
  if (!DEBUG) { return; }
  call({ op: 'debug', id: id }).then(function (j) {
    var det = {}; try { det = JSON.parse(j.det || '{}'); } catch (e) {}
    $('vDbg').innerHTML = dbgText(det, { pts: j.pts, rep: j.rep });
    var im = $('vImg'), draw = function () { drawDet($('vOv'), det, im.naturalWidth, im.naturalHeight); };
    if (im.complete && im.naturalWidth) { draw(); } else { im.onload = draw; }
  }).catch(function () { $('vDbg').innerHTML = '<p class="small">No se pudo cargar el detalle.</p>'; });
  if ($('admOk')) { $('admOk').addEventListener('click', function () { admin = $('adm').value.trim(); lsSet('faa26-foto-admin', admin); openPhoto(id); }); }
  $('viewBox').querySelectorAll('[data-a]').forEach(function (b) {
    b.addEventListener('click', function () {
      var a = b.getAttribute('data-a'), m = $('admMsg');
      if (!admin) { m.textContent = 'Primero poné el código de administración.'; return; }
      m.textContent = 'Guardando…';
      var q = { op: a === 'restaurar' ? 'restaurar' : 'anular', id: id, admin: admin }; if (a !== 'restaurar') { q.motivo = $('mot').value; } if (a === 'borrar') { q.borrar = '1'; }
      call(q).then(function () { m.textContent = 'Listo.'; $('view').hidden = true; load(); })
        .catch(function (e) { m.textContent = e.message === 'admin' ? 'Código de administración incorrecto.' : 'No se pudo. Probá de nuevo.'; if (e.message === 'admin') { admin = ''; lsSet('faa26-foto-admin', ''); } });
    });
  });
}

/* ---------- Subir ---------- */
var cur = null;
$('fab').addEventListener('click', function () { if (!URL) { render(); return; } $('file').value = ''; $('file').click(); });
$('file').addEventListener('change', function () { var f = this.files && this.files[0]; if (f) { prepare(f); } });
function upHtml(inner) { $('upBox').innerHTML = inner; $('up').hidden = false; $('up').scrollTop = 0; }
function prepare(file) {
  cur = null;
  upHtml('<h2>Nueva foto</h2><div class="pic"><canvas id="uCv"></canvas><canvas class="ov" id="uOv"></canvas></div><p id="uSt">Analizando la foto…</p><div class="prog"><u id="uPr"></u></div>');
  var prog = function (p) { var u = $('uPr'); if (u) { u.style.width = Math.round(p * 100) + '%'; } };
  readImage(file).then(function (img) {
    var up = canvasOf(img, 1080), work = canvasOf(img, 1600), show = $('uCv');
    show.width = up.width; show.height = up.height; show.getContext('2d').drawImage(up, 0, 0);
    var det = { W: up.width, H: up.height };
    det.hash = huella(up); prog(0.05);
    return Promise.all([
      faceModels().then(function (m) { return faces(work, work.width, work.height, m, function (p) { prog(0.05 + p * 0.8); }); })
        .catch(function () { det.facesErr = 1; return []; }), /* sin el detector (p. ej. sin señal la primera vez) la foto se sube igual */
      rasgos(up), jpegFit(img, FOTO_LADO, FOTO_MAX)
    ]).then(function (r) {
      var k = up.width / work.width;
      det.faces = r[0].map(function (h) { return [Math.round(h.box[0] * k) / up.width, Math.round(h.box[1] * k) / up.height, Math.round(h.box[2] * k) / up.width, Math.round(h.box[3] * k) / up.height, Math.round(h.sc * 100) / 100]; });
      /* las paletas van después de las caras: lo que cae sobre una persona (piel, pelo, ropa) no cuenta */
      var pal = paletas(up, det.faces);
      det.pal = pal.best; det.palAll = pal.all; det.palPts = pal.pts; det.groups = pal.groups; det.mask = pal.mask; det.palCols = pal.cols;
      det.nBlobs = pal.nBlobs; det.nDesc = pal.nDescartadas; det.palV = 2;
      det.partes = { base: 5, caras: Math.min(24, det.faces.length * 3), paleta: det.palPts };
      det.kb = r[2].kb; det.q = r[2].q; det.fW = r[2].W; det.fH = r[2].H; prog(1);
      cur = { det: det, emb: r[1], img: r[2].b64, src: img };
      ready();
    });
  }).catch(function (e) {
    upHtml('<h2>No se pudo leer la foto</h2><p>' + (navigator.onLine ? 'Probá con otra foto.' : 'La primera vez hace falta conexión para bajar los detectores.') + '</p><button class="alt" type="button" id="uX">Volver</button>');
    $('uX').addEventListener('click', function () { $('up').hidden = true; });
  });
}
function ready() {
  var st = $('uSt'), n = nick();
  $('uPr').parentNode.hidden = true;
  st.outerHTML = (DEBUG ? dbgText(cur.det) : '<p class="small">Lista para subir. Los puntos se calculan al subirla.</p>') +
    (n ? '<p>Se sube como <b>' + esc(n) + '</b>.</p>' : '<div class="row"><input type="text" id="uNick" maxlength="12" placeholder="Tu apodo"></div>') +
    '<label class="ok"><input type="checkbox" id="uOk"><span>Las personas que aparecen están de acuerdo con que se publique.</span></label>' +
    '<p class="small">Hasta 10 fotos por día. Las fotos repetidas se publican pero no suman puntos.</p>' +
    '<div class="row"><button class="go" type="button" id="uGo" disabled>Subir</button><button class="alt" type="button" id="uX">Cancelar</button></div><p id="uMsg"></p>';
  if (DEBUG) { drawDet($('uOv'), cur.det, cur.det.W, cur.det.H); }
  var chk = function () { $('uGo').disabled = !$('uOk').checked || (!nick() && !($('uNick') && $('uNick').value.trim())); };
  $('uOk').addEventListener('change', chk); if ($('uNick')) { $('uNick').addEventListener('input', chk); }
  $('uX').addEventListener('click', function () { $('up').hidden = true; cur = null; });
  $('uGo').addEventListener('click', send);
}
function send() {
  if ($('uNick') && $('uNick').value.trim()) { lsSet('faa26-nick', $('uNick').value.trim().slice(0, 12)); }
  var btn = $('uGo'), msg = $('uMsg'); btn.disabled = true; msg.textContent = 'Subiendo…';
  enviar(btn, msg);
}
function enviar(btn, msg) {
  var tok = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  post({ op: 'subir', apodo: nick(), clave: clave(), img: cur.img, hash: cur.det.hash, emb: cur.emb, token: tok,
    cli: { caras: cur.det.faces.length, paleta: cur.det.palPts }, det: cur.det }).then(function (j) {
    upHtml('<h2>¡Subida!</h2>' + (j.rep ? '<p>Esa foto ya estaba en el fotolog: se publica igual, pero no suma puntos.</p>' : '<p style="font-size:20px">Sumaste <b style="color:#F4C95C">' + j.pts + ' puntos</b>.</p>') +
      '<button class="go" type="button" id="uX">Ver el fotolog</button>');
    $('uX').addEventListener('click', function () { $('up').hidden = true; }); load();
  }).catch(function (e) {
    /* si el servidor rechaza el tamaño (todavía con el límite viejo), se manda una versión más chica, una sola vez */
    if (e.message === 'tamaño' && cur && cur.src && !cur.chica) {
      cur.chica = 1; msg.textContent = 'Subiendo una versión más chica…';
      return jpegFit(cur.src, 1600, 440000).then(function (j2) { cur.img = j2.b64; cur.det.kb = j2.kb; cur.det.q = j2.q; cur.det.fW = j2.W; cur.det.fH = j2.H; enviar(btn, msg); });
    }
    btn.disabled = false;
    msg.textContent = { 'apodo-ocupado': 'Ese apodo ya lo usa otro teléfono. Elegí otro apodo.', limite: 'Llegaste a las 10 fotos de hoy. ¡Mañana más!', lleno: 'El fotolog llegó a su tope de fotos.', 'tamaño': 'La foto es demasiado grande.' }[e.message] || 'No se pudo subir. Revisá la conexión y probá de nuevo.';
  });
}

render(); load();
})();
