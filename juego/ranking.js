/* Ranking compartido de ¡Corre, sonidista! — guarda los puntajes en una planilla de Google (Apps Script).
   Para activarlo, pegá abajo la URL de la implementación ("…/exec"). Vacía = el ranking no se muestra. */
(function () {
'use strict';
var URL = 'https://script.google.com/macros/s/AKfycbwxL9zxyDG1T9gg9pPqzpRNzI5wFGNc9XR6aMMdax-PdUywFKKR-ace5_Biw4nfhT_MkA/exec';

var VER = '19/12 c', NICK = 'faa26-nick', POZO = 'faa26-pozo-pend', game = '', last = null, sent = false;
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function clean(n) { return String(n || '').replace(/[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ _.]/g, '').replace(/^[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ]+/, '').slice(0, 12); }
function getNick() { try { return localStorage.getItem(NICK) || ''; } catch (e) { return ''; } }
function setNick(n) { try { localStorage.setItem(NICK, n); } catch (e) {} }

/* Pedido al script de Google como JSONP: se carga como <script>, así no depende de los permisos entre sitios (CORS). */
var seq = 0;
function call(params) {
  return new Promise(function (resolve, reject) {
    var cb = 'faarank' + Date.now().toString(36) + (seq++), el = document.createElement('script'), done = false;
    params.cb = cb;
    var q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    function fin() { done = true; clearTimeout(to); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (el.parentNode) { el.parentNode.removeChild(el); } }
    function fail(name) { if (done) { return; } fin(); var e = new Error(name); e.name = name; reject(e); }
    var to = setTimeout(function () { fail('Timeout'); }, 25000); /* el script de Google puede tardar en "despertarse" */
    window[cb] = function (j) { if (done) { return; } fin(); if (!j || !j.ok) { reject(new Error((j && j.err) || 'error')); } else { resolve(j); } };
    el.onerror = function () { fail('NetworkError'); };
    el.src = URL + '?' + q;
    document.head.appendChild(el);
  });
}
function list(el, rows, me, myScore) {
  if (!rows || !rows.length) { el.innerHTML = '<li class="rk-empty">Todavía no hay tomas. ¡Sé la primera!</li>'; return; }
  el.innerHTML = rows.map(function (r, i) {
    var mine = me && r.n.toLowerCase() === me.toLowerCase();
    return '<li' + (mine ? ' class="me"' : '') + '><b>' + (i + 1) + '</b><span>' + esc(r.n) + '</span>' + (r.l ? '<i class="rk-lv" title="Nivel de medallas">Nv ' + r.l + '</i>' : '') + '<em>' + r.s + ' m</em></li>';
  }).join('');
}
/* ranking de coleccionistas: puntos de medallas de todos los juegos */
function colList(box, rows) {
  var el = box.querySelector('.rk-col'), h = box.querySelector('.rk-colh');
  if (!el) { return; }
  el.hidden = h.hidden = !(rows && rows.length);
  if (!rows || !rows.length) { return; }
  var me = getNick().toLowerCase();
  el.innerHTML = rows.map(function (r, i) {
    return '<li' + (me && r.n.toLowerCase() === me ? ' class="me"' : '') + '><b>' + (i + 1) + '</b><span>' + esc(r.n) + '</span><i class="rk-lv">Nv ' + r.l + '</i><em>' + fmt(r.p) + ' pts</em></li>';
  }).join('');
}
function remote(j) { if (window.FAALogros && j && j.rar) { FAALogros.setRemote(j.rar, j.jug); } }
function css() {
  var s = document.createElement('style');
  s.textContent = '.rk{display:grid;gap:8px;text-align:left}.rk[hidden]{display:none}' +
    '.rk-row{display:flex;gap:6px}.rk-row input{flex:1;min-width:0;border:2px solid #F4C95C;border-radius:999px;background:#3a1606;color:#F6EFC4;padding:9px 13px;font:700 15px system-ui;-webkit-user-select:text;user-select:text}' +
    '.rk-row button{border:0;border-radius:999px;background:#8FBABA;color:#3a1606;font:900 14px system-ui;padding:9px 14px}' +
    '.rk ol{list-style:none;padding:0;margin:0;display:grid;gap:2px;font:600 14px system-ui}' +
    '.rk li{display:flex;gap:8px;align-items:baseline;padding:4px 8px;border-radius:8px;background:rgba(246,239,196,.07)}' +
    '.rk li b{width:20px;color:#F4C95C;font-variant-numeric:tabular-nums}.rk li span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.rk li em{font-style:normal;font-variant-numeric:tabular-nums;opacity:.9}.rk li i.rk-lv{font:800 10.5px system-ui;font-style:normal;background:#8FBABA;color:#3a1606;border-radius:999px;padding:1px 6px;align-self:center}.rk li.me i.rk-lv{background:#3a1606;color:#F4C95C}.rk ol[hidden],.rk h2[hidden]{display:none}.rk li.me{background:#F4C95C;color:#3a1606}.rk li.me b{color:#3a1606}' +
    '.rk-msg{font-size:12.5px;opacity:.8;min-height:1em;text-align:center}.rk-empty{opacity:.7}.rk h2{font:900 15px system-ui;text-align:center;color:#F4C95C;letter-spacing:.04em;text-transform:uppercase;border-top:1px solid rgba(246,239,196,.25);padding-top:10px}' +
    '.rk-hof{border:2px solid #F4C95C;border-radius:14px;padding:8px 10px 10px;background:linear-gradient(160deg,rgba(244,201,92,.22),rgba(224,69,123,.12));display:grid;gap:8px}' +
    '.rk-hof h3{margin:0;text-align:center;font:900 14px system-ui;letter-spacing:.12em;text-transform:uppercase;color:#F4C95C}' +
    '.rk-hof div{display:flex;gap:10px;align-items:center}.rk-hof img{width:44px;height:44px;flex:none}.rk-hof p{margin:0;display:grid;gap:1px;text-align:left}' +
    '.rk-hof b{font:900 17px system-ui;color:#F6EFC4}.rk-hof span{font:800 12.5px system-ui;color:#F4C95C}.rk-hof small{font:600 12px/1.3 system-ui;opacity:.85}.rk-hof p.rk-premio{display:block;text-align:center;font:900 13px/1.35 system-ui;color:#3a1606;background:#F4C95C;border-radius:10px;padding:6px 8px;margin:0}.rk-hof p.rk-basta{display:block;text-align:center;font:italic 800 13px system-ui;color:#E0457B;margin:-4px 0 0}.rk-hof q{font:italic 700 12.5px/1.3 system-ui;color:#E0457B;margin-top:2px}' +
    '.rk-pozo{margin:0;padding:8px 12px;border-radius:12px;background:rgba(116,198,232,.14);border:1px solid rgba(116,198,232,.55);color:#F6EFC4;font:600 13.5px/1.3 system-ui;text-align:center}.rk-pozo b{color:#74C6E8;font:900 17px ui-monospace,Menlo,monospace}.rk-pozo small{display:block;opacity:.8;font-size:12px;margin-top:2px}';
  document.head.appendChild(s);
}
/* Hall of Fame: marcas históricas de cada juego (se cargan a mano acá) */
var HOF = {
  carriles: [
    { n: 'Lucio', t: 'Récord absoluto', d: '96.717 m en una sola toma: 1 h 5 min sin chocar (19/12/2026, a las 2 de la mañana). Antes, el primero en pasar los 18 y los 35 km.', q: '¿A vos te parece? Así no se saca adelante el país.' },
    { n: 'Jujarda', t: 'Primera marca de más de 20 y de 40 km', d: '44.565 m en una sola toma: 30 min 44 s sin chocar (18/12/2026).' }
  ]
};
function hofHtml() {
  var L = HOF[game]; if (!L) { return ''; }
  return '<div class="rk-hof"><h3>★ Hall of Fame ★</h3><p class="rk-basta">Basta, por favor.</p><p class="rk-premio">Le primerx en superar los 99.999 m se gana $2027 (y ve el final del juego). Pierdan su tiempo para mi placer.</p>' + L.map(function (h) {
    return '<div><img src="../escenarios/sello-faa.webp" alt=""><p><b>' + esc(h.n) + '</b><span>' + esc(h.t) + '</span><small>' + esc(h.d) + '</small>' + (h.q ? '<q>' + esc(h.q) + '</q>' : '') + '</p></div>';
  }).join('') + '</div>';
}
function block(id) {
  var d = document.createElement('div'); d.className = 'rk'; d.id = id;
  d.innerHTML = hofHtml() + '<h2>Ranking del staff</h2>' +
    (id === 'rk-over' ? '<div class="rk-row"><input id="rk-nick" maxlength="12" placeholder="Tu apodo" autocomplete="nickname" enterkeyhint="send"><button type="button" id="rk-send">Subir</button></div>' : '') +
    '<ol></ol><p class="rk-msg"></p><h2 class="rk-colh" hidden>Coleccionistas de medallas</h2><ol class="rk-col" hidden></ol>';
  return d;
}
/* ---------- Pozo común: todas las fichas de todas las partidas van a la universidad pública ----------
   Se mandan solas al terminar cada partida. Sin señal quedan guardadas en el teléfono y se mandan después. */
function pend() { try { return JSON.parse(localStorage.getItem(POZO)) || { f: 0, s: 0, k: 0 }; } catch (e) { return { f: 0, s: 0, k: 0 }; } }
function setPend(o) { try { localStorage.setItem(POZO, JSON.stringify(o)); } catch (e) {} }
function fmt(n) { try { return Number(n).toLocaleString('es-AR'); } catch (e) { return String(n); } }
function showPozo(n) { if (n == null) { return; } document.querySelectorAll('.rk-pozo b').forEach(function (b) { b.textContent = fmt(n); }); }
var flushing = false, flushP = null;
function flush() {
  var q = pend();
  if (flushing) { return flushP.then(function () { return pend().f > 0 ? flush() : true; }); }
  if (!(q.f > 0)) { return Promise.resolve(true); }
  flushing = true;
  var sent = { f: q.f, s: q.s, k: q.k || 1 };
  flushP = call({ op: 'pozo', juego: game, fichas: sent.f, seg: Math.max(1, Math.round(sent.s)), partidas: sent.k })
    .then(function (j) {
      if (j.pozo == null) { throw new Error('sin-pozo'); } /* el script todavía no tiene el pozo: se guarda para después */
      var now = pend(); setPend({ f: Math.max(0, now.f - sent.f), s: Math.max(0, now.s - sent.s), k: Math.max(0, (now.k || 0) - sent.k) });
      flushing = false; showPozo(j.pozo); return true;
    })
    .catch(function (e) { flushing = false; if (e.message === 'fichas') { setPend({ f: 0, s: 0, k: 0 }); } return false; });
  return flushP;
}
function pozoLine(id) {
  var d = document.createElement('p'); d.className = 'rk-pozo'; d.id = id;
  d.innerHTML = 'Pozo común para la universidad pública: <b>…</b> fichas<small></small>';
  return d;
}
function load(box, hint) {
  var msg = box.querySelector('.rk-msg'), ol = box.querySelector('ol');
  msg.textContent = 'Cargando…';
  call({ op: 'top', juego: game }).then(function (j) { showPozo(j.pozo); remote(j); colList(box, j.col); if (box.id === 'rk-over' && sent) { return; } list(ol, j.top, getNick()); msg.textContent = hint || ''; })
    .catch(function () { msg.textContent = navigator.onLine === false ? 'Sin conexión: el ranking se ve con internet.' : 'No se pudo cargar el ranking.'; });
}
function send() {
  var inp = $('rk-nick'), box = $('rk-over'), msg = box.querySelector('.rk-msg'), n = clean(inp.value);
  inp.value = n;
  if (!n) { msg.textContent = 'Poné un apodo (hasta 12 letras).'; inp.focus(); return; }
  if (sent || !last) { return; }
  setNick(n); sent = true; $('rk-send').disabled = true; msg.textContent = 'Subiendo…';
  var q = { op: 'anotar', juego: game, apodo: n, metros: last.score, fichas: last.coins || 0, seg: Math.round(last.secs * 10) / 10 };
  /* cuántas acciones tuvo la toma: la planilla marca para revisar las que no cierran */
  ['jumps', 'rolls', 'lanes', 'passed'].forEach(function (k, i) { if (last[k] != null) { q[['saltos', 'rodadas', 'carriles', 'obstaculos'][i]] = last[k]; } });
  call(q)
    .then(function (j) {
      showPozo(j.pozo); list(box.querySelector('ol'), j.top, n); remote(j); colList(box, j.col); msg.textContent = 'Quedaste en el puesto ' + j.pos + '.';
      if (window.FAALogros) { FAALogros.sync(); }
    })
    .catch(function (e) {
      sent = false; $('rk-send').disabled = false;
      msg.textContent = e.message === 'puntaje' || e.message === 'tiempo' ? 'Ese puntaje no se pudo validar.' :
        navigator.onLine === false ? 'Sin señal: probá de nuevo cuando vuelva.' :
        e.name === 'Timeout' ? 'El ranking tardó demasiado en responder. Probá de nuevo.' :
        /^script: /.test(e.message) ? 'Error del ranking: ' + e.message.slice(8) :
        'No se pudo conectar con el ranking (' + (e.name || 'error') + ').';
    });
}

/* medallas: la planilla guarda las de cada apodo (con un código por teléfono) y arma el ranking de coleccionistas */
if (window.FAALogros && URL) {
  FAALogros.server = {
    sync: function (d) {
      return call({ op: 'logros', juego: game || 'carriles', apodo: d.apodo, clave: d.clave, med: d.med, pts: d.pts, nivel: d.nivel, datos: d.datos })
        .then(function (j) { if (!j.sync) { throw new Error('viejo'); } remote(j); return j; });
    },
    recover: function (apodo, clave) {
      return call({ op: 'recuperar', juego: game || 'carriles', apodo: apodo, clave: clave }).then(function (j) { if (!j.sync) { throw new Error('viejo'); } return j; });
    }
  };
}

window.FAARank = {
  /* game: 'carriles' o 'clasico'. Agrega el ranking a los cuadros de inicio y de fin de partida. */
  mount: function (g) {
    if (!URL) { return; }
    game = g; css();
    var startBox = document.querySelector('#start .box'), overBox = document.querySelector('#over .box');
    var see = document.createElement('button'); see.type = 'button'; see.className = 'lnk rk-see'; see.textContent = 'Ver ranking del staff';
    see.style.cssText = 'background:transparent;border:0;color:#F4C95C;font:800 14px system-ui;text-decoration:underline';
    var sb = block('rk-start'); sb.hidden = true;
    see.addEventListener('click', function () { sb.hidden = !sb.hidden; see.textContent = sb.hidden ? 'Ver ranking del staff' : 'Ocultar ranking'; if (!sb.hidden) { load(sb); } });
    var ps = pozoLine('rk-pozo-start'); startBox.insertBefore(ps, startBox.querySelector('.go').nextSibling);
    startBox.appendChild(see); startBox.appendChild(sb);
    var ver = document.createElement('p'); ver.textContent = 'versión ' + VER; ver.style.cssText = 'font-size:11px;opacity:.45;margin:0'; startBox.appendChild(ver);
    var ob = block('rk-over');
    overBox.insertBefore(ob, overBox.querySelector('.go'));
    overBox.insertBefore(pozoLine('rk-pozo-over'), ob);
    /* al abrir el juego: muestra el total y manda lo que haya quedado pendiente */
    call({ op: 'top', juego: game }).then(function (j) { showPozo(j.pozo); }).catch(function () {});
    flush();
    window.addEventListener('online', flush);
    $('rk-send').addEventListener('click', send);
    $('rk-nick').addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { send(); } });
  },
  /* llamar al terminar cada partida */
  over: function (r) {
    if (!URL) { return; }
    last = r; sent = false;
    var po = $('rk-pozo-over'), note = po.querySelector('small'), c = Math.max(0, Math.floor(r.coins || 0));
    if (c > 0) {
      var q = pend(); q.f += c; q.s += r.secs || 0; q.k = (q.k || 0) + 1; setPend(q);
      note.textContent = 'Tus ' + fmt(c) + ' fichas se están sumando…';
      flush().then(function (ok) { note.textContent = ok ? 'Tus ' + fmt(c) + ' fichas ya se sumaron. ¡Gracias!' : 'Tus ' + fmt(c) + ' fichas se suman cuando haya señal.'; });
    } else { note.textContent = 'Juntá fichas 26 para sumar al pozo.'; }
    var inp = $('rk-nick'); inp.value = getNick(); $('rk-send').disabled = !(r.score > 0);
    /* el final de carriles no muestra la pantalla de fin: si ya hay apodo, la toma se sube sola */
    if (r.fin && getNick()) { send(); return; }
    load($('rk-over'), r.score > 0 ? (getNick() ? 'Tocá Subir para anotar esta toma.' : 'Poné tu apodo para anotar esta toma.') : '');
  }
};
})();
