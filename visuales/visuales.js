/* Visuales FAA: generador automático de visuales audiorreactivas con la gráfica del festival.
   Sin controles: cada 30 a 60 s cambia de efecto y de paleta (las paletas se funden de a poco).
   El micrófono se analiza en el teléfono (graves, medios, agudos y golpes); sin micrófono sigue un pulso fijo de 124 BPM.
   Dos pasadas WebGL: la escena (con realimentación = delay/estelas) y la salida (glitch, separación de color, strobo). */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var cv = $('c'), gl = cv.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });

/* ---------- Paletas de la identidad (de oscuro a claro, así se funden con coherencia) ---------- */
function hex(h) { return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; }
function L(c) { return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; }
function sortP(p) { return p.slice().sort(function (a, b) { return L(a) - L(b); }); }
/* invertida conservando la luz (como los paisajes invertidos del juego) */
function inv(c) { var n = [1 - c[0], 1 - c[1], 1 - c[2]], d = L(c) - L(n); return n.map(function (v) { return Math.max(0, Math.min(1, v + d)); }); }
var BASE = [
  ['Sello', ['#6A2408', '#C0652A', '#8FBABA', '#F6EFC4']],
  ['Cine', ['#3A0550', '#A90EE0', '#FF0055', '#B0141E']],
  ['Diseño', ['#2F5A12', '#C8561A', '#E3C27A', '#F6FFAA']],
  ['Líquido', ['#8A2512', '#E8A817', '#FFF6DC', '#A3C8C6']],
  ['Campanilla', ['#52561E', '#9EA85C', '#D8DE96', '#F2F0CD']],
  ['Arrayán', ['#47200D', '#E2965A', '#F4C978', '#F6EFC4']],
  ['Chilco', ['#401C56', '#96347A', '#E05C8C', '#E280B0']],
  ['FAA!', ['#6A2408', '#FF0055', '#8FBABA', '#F6EFC4']]
];
var PALS = [];
BASE.forEach(function (b) { var p = b[1].map(hex); PALS.push(sortP(p)); PALS.push(sortP(p.map(inv))); });

/* ---------- Efectos ---------- */
/* m: modo del shader · fb: cuánto queda del cuadro anterior (delay) · z/r: zoom y giro de esa estela
   pats: tramas que usa · logos: sellos que usa · strobo / gl (glitch de base) */
var SCENES = [
  { n: 'Calidoscopio', m: 0, fb: 0.55, z: 0.012, r: 0.004, pats: [0, 1, 3, 4, 5] },
  { n: 'Túnel', m: 1, fb: 0.6, z: -0.018, r: 0.01, pats: [2, 0, 5, 1], strobo: 1 },
  { n: 'Chaser', m: 2, fb: 0.82, z: 0, r: 0, strobo: 1 },
  { n: 'Anillos', m: 3, fb: 0.5, z: 0.02, r: 0, logos: [0, 1, 2], gl: 0.08 },
  { n: 'Sellos', m: 4, fb: 0.93, z: 0.025, r: 0.012, logos: [0, 1, 2] },
  { n: 'Franjas', m: 5, fb: 0.3, z: 0, r: 0, pats: [2, 3, 1], strobo: 1, gl: 0.22 },
  { n: 'Líquido', m: 6, fb: 0.45, z: 0.008, r: -0.003, pats: [3, 0, 1] },
  { n: 'Letras', m: 7, fb: 0.25, z: 0, r: 0, logos: [3], strobo: 1, gl: 0.08 }
];
var PATSRC = [['../juego/escenarios/esferas.webp', 512, 512, 1], ['../juego/escenarios/cine.webp', 512, 512, 1], ['../juego/escenarios/franjas.webp', 512, 512, 1],
  ['../juego/escenarios/liquido.webp', 1024, 512, 1], ['../juego/escenarios/faa.webp', 1024, 512, 1], ['../juego/escenarios/ventanas.webp', 4096, 256, 21]];
var LOGOSRC = [['img/sello-faa.webp', 512, 512], ['img/sello-26.webp', 512, 512], ['img/sello.webp', 512, 512], ['img/letras.webp', 1024, 512]];

/* ---------- Shaders ---------- */
var VS = 'attribute vec2 aP;varying vec2 vUv;void main(){vUv=aP*.5+.5;gl_Position=vec4(aP,0.,1.);}';
var FS_SCENE = [
  'precision highp float;varying vec2 vUv;',
  'uniform sampler2D uPrev,uPat,uLogo;uniform vec2 uRes;',
  'uniform float uT,uMode,uBass,uMid,uHigh,uBeat,uBN,uSeg,uFb,uZoom,uRot,uFrames,uFrame,uShift,uSeed;',
  'uniform vec3 uP0,uP1,uP2,uP3;',
  'float h1(float n){return fract(sin(n*127.1+uSeed)*43758.5453);}',
  'float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7))+uSeed)*43758.5453);}',
  'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}',
  'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p=p*2.03+1.7;a*=.5;}return v;}',
  /* paleta de ida y vuelta: oscuro → claro → oscuro, nunca salta de golpe */
  'vec3 pal(float t){float x=(1.-abs(fract(t)*2.-1.))*3.;if(x<1.)return mix(uP0,uP1,x);if(x<2.)return mix(uP1,uP2,x-1.);return mix(uP2,uP3,x-2.);}',
  'float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}',
  'vec3 pat(vec2 p){p=fract(vec2(p.x,-p.y));p.x=(p.x+uFrame)/uFrames;return texture2D(uPat,p).rgb;}',
  'vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}',
  'vec4 logo(vec2 p,float sc){vec2 q=p/sc+.5;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec4(0.);return texture2D(uLogo,vec2(q.x,1.-q.y));}',
  'void main(){',
  ' vec2 uv=(gl_FragCoord.xy-.5*uRes)/min(uRes.x,uRes.y);float r=length(uv),a=atan(uv.y,uv.x),t=uT;vec3 c=vec3(0.);',
  ' if(uMode<.5){', /* calidoscopio */
  '  float sg=6.28318/uSeg;float aa=mod(a+t*.08+uBN*.04,sg);aa=abs(aa-sg*.5);',
  '  vec2 p=rot(vec2(cos(aa),sin(aa))*r,t*.05)*(1.1+.6*uBass)+vec2(t*.04,t*.025);',
  '  vec3 s=pat(p*.9);c=pal(lum(s)*.8+uShift+r*.15)*(.3+.9*smoothstep(.12,.9,lum(s))+.45*uBeat);',
  ' }else if(uMode<1.5){', /* túnel */
  '  float z=.5/(r+.02);vec2 p=vec2(a/6.28318*6.,z*1.6+t*(.6+1.4*uBass));vec3 s=pat(p);',
  '  float ring=smoothstep(.35,.5,abs(fract(p.y*.5)-.5)*2.),sp=smoothstep(.42,.5,abs(fract(p.x)-.5)*2.);',
  '  c=pal(lum(s)*.7+floor(p.y*.5)*.11+uShift)*(.2+.8*ring+.4*sp)*(.35+.8*lum(s))*smoothstep(0.,.3,r)*(1.+uBeat*.8);',
  ' }else if(uMode<2.5){', /* chaser: grilla de esferas que se encienden en secuencia con los golpes */
  '  vec2 q=rot(uv,sin(t*.1)*.25)*4.5;vec2 id=floor(q),f=fract(q)-.5;float d=length(f);',
  '  float m=smoothstep(.43,.39,d);float k=mod(id.x+id.y*3.+floor(uBN),5.);float on=k<1.?1.:(k<2.?.3:.07);',
  '  vec3 col=pal(h2(id)*.35+uShift+floor(uBN)*.06+.25)*(.45+.7*(1.-d*2.2));',
  '  c=col*m*on*(1.+uBeat*1.2)+pal(uShift)*.05;',
  ' }else if(uMode<3.5){', /* anillos con el sello en el centro */
  '  float x=r*3.-t*.4-uBN*.25;float v=fract(x);',
  '  c=pal(floor(x)*.17+uShift)*(.2+.8*smoothstep(0.,.08,v)*smoothstep(1.,.82,v))*(.55+uBass*.9);',
  '  vec4 Lg=logo(rot(uv,-t*.2),.78+.28*uBeat);c=mix(c,pal(lum(Lg.rgb)*.8+uShift+.35)*1.15,Lg.a);',
  ' }else if(uMode<4.5){', /* sellos estampados en cada golpe, con estela */
  '  float b=floor(uBN);vec2 pos=vec2(h1(b)-.5,h1(b+7.)-.5)*vec2(uRes.x/min(uRes.x,uRes.y),1.)*.75;',
  '  vec4 Lg=logo(rot(uv-pos,h1(b+3.)*6.28),.42+uBeat*.18);c=pal(lum(Lg.rgb)*.6+uShift+h1(b)*.5+.25)*Lg.a*(.75+uBeat*.8);',
  ' }else if(uMode<5.5){', /* franjas que se desplazan y se rompen */
  '  float b=floor(uv.y*14.);float off=(h1(b+floor(t*6.))-.5)*(.08+uMid*.8);float dir=mod(b,2.)<1.?1.:-1.;',
  '  vec3 s=pat(vec2(uv.x*.5+off+dir*t*(.05+.25*uBass),uv.y*.4));c=pal(lum(s)*.8+uShift+b*.03)*(.25+.95*lum(s))*(1.+uBeat*.5);',
  ' }else if(uMode<6.5){', /* líquido */
  '  vec2 p=uv*1.4;vec2 w=vec2(fbm(p+t*.15),fbm(p-t*.12+3.));p+=(w-.5)*(1.2+uBass*1.6);',
  '  vec3 s=pat(p*.45);float v=fbm(p*1.5+t*.1);c=pal(lum(s)*.5+v*.6+uShift)*(.3+.85*v+.35*uBeat);',
  ' }else{', /* letras FAA! que alternan figura y fondo con los golpes */
  '  vec2 p=uv*(1.1-.18*uBeat)+vec2(t*.08,-t*.05);p.y+=floor(p.x)*.5*sin(t*.3);',
  '  float ink=texture2D(uLogo,vec2(fract(p.x),1.-fract(p.y))).a;float iv=mod(floor(uBN),2.);',
  '  vec3 A=pal(uShift+.45),B=pal(uShift)*.3;c=iv<.5?mix(B,A,ink):mix(A,B,ink);c*=.8+.5*uBeat;',
  ' }',
  /* delay: el cuadro anterior, un poco agrandado y girado, se queda como estela */
  ' vec2 pv=rot((vUv-.5)*(1.-uZoom),uRot)+.5;vec3 pr=texture2D(uPrev,pv).rgb;',
  ' c=max(c,pr*uFb);gl_FragColor=vec4(c,1.);',
  '}'].join('\n');
var FS_OUT = [
  'precision highp float;varying vec2 vUv;uniform sampler2D uTex;uniform float uT,uGl,uFlash,uHigh,uSeed;',
  'float h(float n){return fract(sin(n*91.3+uSeed)*43758.5453);}',
  'void main(){vec2 uv=vUv;float g=uGl;',
  ' if(g>.01){float b=floor(uv.y*28.);if(h(b+floor(uT*18.))<g*.6)uv.x+=(h(b*1.3+floor(uT*30.))-.5)*.25*g;}',
  ' float o=.005*g+.003*uHigh;',
  ' vec3 c=vec3(texture2D(uTex,uv+vec2(o,0.)).r,texture2D(uTex,uv).g,texture2D(uTex,uv-vec2(o,0.)).b);',
  ' vec2 d=vUv-.5;c*=1.-dot(d,d)*.8;c=mix(c,vec3(1.,.97,.86),uFlash);gl_FragColor=vec4(c,1.);}'].join('\n');

function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(s)); } return s; }
function prog(fs) {
  var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { throw new Error(gl.getProgramInfoLog(p)); }
  var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
  return { p: p, u: u };
}
var P1, P2, quad, fbo = [], W = 0, H = 0, texP = [], texL = [];
function initGL() {
  P1 = prog(FS_SCENE); P2 = prog(FS_OUT);
  quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}
function mkFbo(w, h) {
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); });
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); });
  var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { f: f, t: t };
}
function resize() {
  var dpr = Math.min(window.devicePixelRatio || 1, 2), w = innerWidth * dpr, h = innerHeight * dpr, k = Math.min(1, 900 / Math.max(w, h));
  w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  if (w === W && h === H) { return; }
  W = w; H = h; cv.width = w; cv.height = h;
  fbo.forEach(function (x) { gl.deleteFramebuffer(x.f); gl.deleteTexture(x.t); });
  fbo = [mkFbo(w, h), mkFbo(w, h)];
}
/* las tramas pasan por un lienzo de medida potencia de 2 para poder repetirse y suavizarse */
function texFrom(img, w, h) {
  var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
  var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT); });
  return t;
}
function load(src) { return new Promise(function (ok) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = function () { ok(null); }; im.src = src; }); }
function loadAll() {
  var blank = document.createElement('canvas'); blank.width = blank.height = 2;
  return Promise.all(PATSRC.concat(LOGOSRC).map(function (s) { return load(s[0]); })).then(function (ims) {
    PATSRC.forEach(function (s, i) { texP.push({ t: texFrom(ims[i] || blank, s[1], s[2]), f: s[3] }); });
    LOGOSRC.forEach(function (s, i) { texL.push(texFrom(ims[PATSRC.length + i] || blank, s[1], s[2])); });
  });
}

/* ---------- Audio ---------- */
var A = { ctx: null, an: null, buf: null, mic: false, bass: 0, mid: 0, high: 0, pk: [0.05, 0.05, 0.05], avgB: 0, last: 0, beat: 0, bn: 0, strong: false };
function startAudio(useMic) {
  if (!useMic) { return Promise.resolve(false); }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { return Promise.resolve(false); }
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (st) {
    var AC = window.AudioContext || window.webkitAudioContext; A.ctx = new AC();
    var src = A.ctx.createMediaStreamSource(st); A.an = A.ctx.createAnalyser(); A.an.fftSize = 1024; A.an.smoothingTimeConstant = 0.55;
    src.connect(A.an); A.buf = new Uint8Array(A.an.frequencyBinCount); A.mic = true; if (A.ctx.resume) { A.ctx.resume(); }
    return true;
  }).catch(function () { return false; });
}
function band(a, b) { var s = 0; for (var i = a; i < b; i++) { s += A.buf[i]; } return s / ((b - a) * 255); }
function audio(now, dt) {
  var raw;
  if (A.mic && A.an) {
    A.an.getByteFrequencyData(A.buf);
    raw = [band(1, 5), band(5, 60), band(60, 220)];
  } else {
    /* pulso fijo de 124 BPM */
    var ph = (now / 1000) / (60 / 124) % 1;
    raw = [Math.exp(-ph * 7), 0.45 + 0.25 * Math.sin(now / 900), 0.3 + 0.2 * Math.sin(now / 370)];
  }
  /* control de ganancia: cada banda se compara con su propio pico reciente */
  var n = raw.map(function (v, i) { A.pk[i] = Math.max(v, A.pk[i] * Math.pow(0.5, dt / 4), 0.04); return Math.min(1, v / A.pk[i]); });
  A.bass += (n[0] - A.bass) * Math.min(1, dt * 18); A.mid += (n[1] - A.mid) * Math.min(1, dt * 10); A.high += (n[2] - A.high) * Math.min(1, dt * 14);
  A.avgB += (raw[0] - A.avgB) * Math.min(1, dt * 1.5);
  A.beat *= Math.exp(-dt * 6); A.strong = false;
  var gap = now - A.last;
  if (n[0] > 0.62 && raw[0] > A.avgB * 1.25 && gap > 280) {
    A.last = now; A.beat = 1; A.bn++; A.strong = n[0] > 0.88;
  }
}

/* ---------- Programación de efectos y paletas ---------- */
var S = { sc: null, end: 0, patI: 0, patT: 0, logoI: 0, pal: 0, palFrom: 0, palT: 1, shift: 0, seg: 8, gl: 0, flash: 0, bag: [], seed: Math.random() * 100, lastStrobe: 0 };
function nextScene(now) {
  if (!S.bag.length) { S.bag = SCENES.map(function (_, i) { return i; }).sort(function () { return Math.random() - 0.5; }); if (S.sc && S.bag[0] === SCENES.indexOf(S.sc)) { S.bag.push(S.bag.shift()); } }
  S.sc = SCENES[S.bag.shift()];
  S.end = now + 30000 + Math.random() * 30000;
  S.patI = S.sc.pats ? S.sc.pats[Math.floor(Math.random() * S.sc.pats.length)] : 0; S.patT = now + 15000 + Math.random() * 10000;
  S.logoI = S.sc.logos ? S.sc.logos[Math.floor(Math.random() * S.sc.logos.length)] : 0;
  /* paleta nueva: se funde desde la actual en unos 6 segundos */
  S.palFrom = curPal(); S.palT = 0; var np; do { np = Math.floor(Math.random() * PALS.length); } while (np === S.pal && PALS.length > 1); S.pal = np;
  S.seg = [6, 8, 10, 12][Math.floor(Math.random() * 4)];
  S.seed = Math.random() * 100; S.gl = 1;
  $('st').textContent = S.sc.n + ' · ' + BASE[Math.floor(S.pal / 2)][0] + (S.pal % 2 ? ' invertida' : '') + ' · ' + (A.mic ? 'micrófono' : 'pulso fijo');
}
var palNow = PALS[0];
function curPal() { return palNow; }
function blendPal(dt) {
  S.palT = Math.min(1, S.palT + dt / 6);
  var from = Array.isArray(S.palFrom[0]) ? S.palFrom : PALS[0], to = PALS[S.pal], e = S.palT * S.palT * (3 - 2 * S.palT);
  palNow = to.map(function (c, i) { return c.map(function (v, k) { return from[i][k] + (v - from[i][k]) * e; }); });
}

/* ---------- Bucle ---------- */
var t0 = 0, last = 0, ping = 0;
function frame(now) {
  requestAnimationFrame(frame);
  var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  resize(); audio(now, dt);
  if (!S.sc || now > S.end) { nextScene(now); }
  if (S.sc.pats && now > S.patT) { S.patI = S.sc.pats[Math.floor(Math.random() * S.sc.pats.length)]; S.patT = now + 15000 + Math.random() * 10000; }
  if (A.beat === 1 && A.bn % 16 === 0) { S.seg = [6, 8, 10, 12][Math.floor(Math.random() * 4)]; }
  blendPal(dt);
  S.shift += dt * 0.02 + (A.beat === 1 ? 0.035 : 0);
  /* glitch: fuerte al cambiar de efecto, y en los golpes de los efectos que lo usan */
  S.gl = Math.max((S.sc.gl || 0) * (0.5 + A.mid), S.gl * Math.exp(-dt * 3.5));
  if (A.beat === 1 && S.sc.gl) { S.gl = Math.max(S.gl, 0.35 + S.sc.gl); }
  /* strobo: solo en golpes fuertes, como mucho unas 3 veces por segundo y nunca a pleno blanco */
  S.flash *= Math.exp(-dt * 22);
  if (S.sc.strobo && A.beat === 1 && A.strong && now - S.lastStrobe > 330) { S.flash = 0.75; S.lastStrobe = now; }
  if (A.beat === 1) { A.beat = 0.999; }
  var t = (now - t0) / 1000, src = fbo[ping], dst = fbo[1 - ping], pt = texP[S.patI], u;
  /* pasada 1: escena + estela */
  gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, W, H); gl.useProgram(P1.p); u = P1.u;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(u.uPrev, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pt.t); gl.uniform1i(u.uPat, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texL[S.logoI]); gl.uniform1i(u.uLogo, 2);
  gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uT, t); gl.uniform1f(u.uMode, S.sc.m);
  gl.uniform1f(u.uBass, A.bass); gl.uniform1f(u.uMid, A.mid); gl.uniform1f(u.uHigh, A.high); gl.uniform1f(u.uBeat, A.beat); gl.uniform1f(u.uBN, A.bn);
  gl.uniform1f(u.uSeg, S.seg); gl.uniform1f(u.uFb, S.sc.fb * (0.9 + 0.1 * A.mid)); gl.uniform1f(u.uZoom, S.sc.z * (1 + A.bass)); gl.uniform1f(u.uRot, S.sc.r * (1 + A.mid));
  gl.uniform1f(u.uFrames, pt.f); gl.uniform1f(u.uFrame, Math.floor(t * 10) % pt.f); gl.uniform1f(u.uShift, S.shift); gl.uniform1f(u.uSeed, S.seed);
  gl.uniform3fv(u.uP0, palNow[0]); gl.uniform3fv(u.uP1, palNow[1]); gl.uniform3fv(u.uP2, palNow[2]); gl.uniform3fv(u.uP3, palNow[3]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  /* pasada 2: a la pantalla, con glitch y strobo */
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(P2.p); u = P2.u;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.t); gl.uniform1i(u.uTex, 0);
  gl.uniform1f(u.uT, t); gl.uniform1f(u.uGl, Math.min(1, S.gl)); gl.uniform1f(u.uFlash, S.flash); gl.uniform1f(u.uHigh, A.high); gl.uniform1f(u.uSeed, S.seed);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  ping = 1 - ping;
}

/* ---------- Arranque, pantalla encendida y botones que aparecen al tocar ---------- */
var lock = null;
function wake() { if (navigator.wakeLock && document.visibilityState === 'visible') { navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); } }
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { wake(); if (A.ctx && A.ctx.state === 'suspended') { A.ctx.resume(); } } });
function full() { var d = document.documentElement; if (!document.fullscreenElement && d.requestFullscreen) { d.requestFullscreen().catch(function () {}); } else if (document.exitFullscreen && document.fullscreenElement) { document.exitFullscreen(); } }
var barT = null;
function showBar() { $('bar').classList.remove('off'); clearTimeout(barT); barT = setTimeout(function () { $('bar').classList.add('off'); }, 3500); }
function go(useMic) {
  if (!gl) { $('start').querySelector('p').textContent = 'Este teléfono no puede mostrar las visuales (no tiene WebGL).'; return; }
  $('go').disabled = $('nomic').disabled = true;
  if (useMic) { full(); }
  startAudio(useMic).then(function (ok) {
    if (useMic && !ok) { $('st').textContent = 'Sin permiso de micrófono: sigue un pulso fijo.'; }
    if (!useMic) { full(); }
    return loadAll();
  }).then(function () {
    $('start').hidden = true; wake(); t0 = performance.now(); last = t0;
    requestAnimationFrame(frame); showBar();
  });
}
if (gl) { try { initGL(); } catch (e) { gl = null; } }
$('go').addEventListener('click', function () { go(true); });
$('nomic').addEventListener('click', function () { go(false); });
cv.addEventListener('click', showBar);
$('fs').addEventListener('click', function (e) { e.stopPropagation(); full(); showBar(); });
})();
