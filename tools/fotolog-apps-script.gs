// FAA! 2026 · Fotolog
// Proyecto aparte: va pegado en el Apps Script de una planilla de la cuenta donde se guardan las fotos.
// Las fotos llegan ya comprimidas desde el teléfono (JPEG de hasta 2560 px y 1 MB, para poder usarlas después) y se
// guardan en la carpeta "FAA Fotolog" de este Drive.
// Configuración (Configuración del proyecto → Propiedades de la secuencia de comandos):
//   ADMIN = código para anular fotos desde la app (elegilo vos, no lo compartas)
// Importante: no usar parámetros de una sola letra (Google rechaza algunos cuando no hay cuenta iniciada).

var CONF = {
  carpeta: 'FAA Fotolog',
  maxKB: 1050,       // tamaño máximo aceptado por foto (el teléfono manda hasta 1 MB)
  porDia: 10,        // fotos por teléfono por día
  likesPorDia: 300,  // likes por teléfono por día
  total: 5000,       // tope total de fotos (para no llenar el Drive)
  topes: { caras: 24, paleta: 20 }   // máximo de puntos que puede declarar el teléfono en cada rubro
};

function doGet(e) {
  var q = (e && e.parameter) || {}, out;
  try {
    if (q.op === 'lista') out = lista(q);
    else if (q.op === 'debug') out = debug(q);
    else if (q.op === 'anular') out = anular(q, true);
    else if (q.op === 'restaurar') out = anular(q, false);
    else if (q.op === 'estado') out = estado(q);
    else if (q.op === 'like') out = like(q);
    else out = { ok: false, err: 'op' };
  } catch (err) {
    out = { ok: false, err: 'script: ' + (err && err.message ? err.message : String(err)) };
  }
  return salida(out, q.cb);
}

function doPost(e) {
  var out;
  try {
    var b = JSON.parse(e.postData.contents);
    out = b.op === 'subir' ? subir(b) : { ok: false, err: 'op' };
  } catch (err) {
    out = { ok: false, err: 'script: ' + (err && err.message ? err.message : String(err)) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Planilla ----------
// Si el proyecto está adentro de una planilla (Extensiones → Apps Script), usa esa. Si se creó suelto desde
// script.google.com, crea una planilla "FAA Fotolog (datos)" en este Drive y la recuerda.
function libro() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('PLANILLA');
  if (id) return SpreadsheetApp.openById(id);
  ss = SpreadsheetApp.create('FAA Fotolog (datos)'); P.setProperty('PLANILLA', ss.getId());
  return ss;
}
var COLS = ['ID', 'Fecha', 'Apodo', 'Archivo', 'Puntos', 'Caras', 'Paleta', 'Variedad', 'Repetida', 'Estado', 'Motivo', 'Huella', 'Rasgos', 'Detalle', 'Token', 'Teléfono'];
function hoja() {
  var ss = libro(), sh = ss.getSheetByName('fotos');
  if (!sh) { sh = ss.insertSheet('fotos'); sh.appendRow(COLS); sh.setFrozenRows(1); }
  return sh;
}
function hojaApodos() {
  var ss = libro(), sh = ss.getSheetByName('apodos');
  if (!sh) { sh = ss.insertSheet('apodos'); sh.appendRow(['Apodo', 'Clave (cifrada)']); sh.setFrozenRows(1); }
  return sh;
}
function filas() {
  var v = hoja().getDataRange().getValues().slice(1);
  return v.filter(function (f) { return f[0]; }).map(function (f, i) {
    return { id: String(f[0]), fecha: f[1], n: String(f[2]), file: String(f[3]), pts: Number(f[4]) || 0, caras: Number(f[5]) || 0, pal: Number(f[6]) || 0,
      vari: Number(f[7]) || 0, rep: String(f[8]) === 'sí', st: String(f[9] || 'ok'), motivo: String(f[10] || ''), hash: String(f[11] || ''), emb: String(f[12] || ''),
      det: String(f[13] || ''), tok: String(f[14] || ''), tel: String(f[15] || ''), fila: i + 2 };
  });
}
function carpeta() {
  var it = DriveApp.getFoldersByName(CONF.carpeta);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONF.carpeta);
}
function limpiar(n) {
  return String(n || '').replace(/[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ _.]/g, '').replace(/^[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ]+/, '').slice(0, 12);
}
function cifrar(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  return 'h' + b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('').slice(0, 24);
}

// ---------- Huella y rasgos ----------
// Huella: 64 bits de luces y sombras (16 caracteres hexadecimales). Dos fotos casi iguales difieren en pocos bits.
function distHuella(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  var d = 0;
  for (var i = 0; i < a.length; i++) { var x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}
// Rasgos: lo que el modelo "ve" en la foto (1024 números, comprimidos). Fotos de la misma escena dan rasgos parecidos.
function rasgos(s) {
  if (!s) return null;
  var b = Utilities.base64Decode(s), v = [], n = 0;
  for (var i = 0; i < b.length; i++) { v.push(b[i]); n += b[i] * b[i]; }
  n = Math.sqrt(n) || 1;
  return v.map(function (x) { return x / n; });
}
function coseno(a, b) { var s = 0; for (var i = 0; i < a.length && i < b.length; i++) s += a[i] * b[i]; return s; }
function clamp(x) { return Math.max(0, Math.min(1, x)); }

// ---------- Subir ----------
function subir(b) {
  var n = limpiar(b.apodo), k = String(b.clave || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), img = String(b.img || '');
  if (!n) return { ok: false, err: 'apodo' };
  if (k.length !== 8) return { ok: false, err: 'clave' };
  if (!img || img.length > CONF.maxKB * 1400) return { ok: false, err: 'tamaño' };
  var tok = String(b.token || '').slice(0, 20), tel = cifrar(k);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, err: 'ocupado' };
  try {
    // el apodo queda atado al primer teléfono que lo usa
    var ap = hojaApodos(), A = ap.getDataRange().getValues().slice(1), hn = cifrar(k + '|' + n.toLowerCase());
    var mine = A.filter(function (r) { return String(r[0]).toLowerCase() === n.toLowerCase(); })[0];
    if (mine && String(mine[1]) !== hn) return { ok: false, err: 'apodo-ocupado' };
    if (!mine) ap.appendRow([n, hn]);

    var F = filas();
    if (tok && F.some(function (f) { return f.tok === tok; })) { var ya = F.filter(function (f) { return f.tok === tok; })[0]; return { ok: true, id: ya.id, pts: ya.pts }; }
    if (F.length >= CONF.total) return { ok: false, err: 'lleno' };
    var hoy = Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd');
    var hoyN = F.filter(function (f) { return f.tel === tel && f.fecha && Utilities.formatDate(new Date(f.fecha), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd') === hoy; }).length;
    if (hoyN >= CONF.porDia) return { ok: false, err: 'limite' };

    // puntos: nada resta; una foto repetida simplemente no suma
    var cli = b.cli || {}, caras = Math.max(0, Math.min(40, Math.floor(Number(cli.caras) || 0)));
    var pCaras = Math.min(CONF.topes.caras, caras * 3), pPal = Math.max(0, Math.min(CONF.topes.paleta, Math.round(Number(cli.paleta) || 0)));
    var hash = String(b.hash || '').replace(/[^0-9a-f]/gi, '').slice(0, 16), E = rasgos(String(b.emb || '').slice(0, 2000));
    var maxAll = 0, maxOwn = 0, dup = null;
    F.forEach(function (f) {
      if (f.st !== 'ok') return;
      if (distHuella(hash, f.hash) <= 6) dup = f;
      if (E && f.emb) {
        var c = coseno(E, rasgos(f.emb));
        if (c > 0.97) dup = dup || f;
        maxAll = Math.max(maxAll, c);
        if (f.n.toLowerCase() === n.toLowerCase()) maxOwn = Math.max(maxOwn, c);
      }
    });
    var vTodos = E ? Math.round(15 * clamp((0.92 - maxAll) / 0.5)) : 0, vPropias = E ? Math.round(10 * clamp((0.92 - maxOwn) / 0.5)) : 0;
    var partes = { base: 5, caras: pCaras, paleta: pPal, variedadTodos: vTodos, variedadPropias: vPropias };
    var pts = dup ? 0 : partes.base + pCaras + pPal + vTodos + vPropias;

    var id = 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    var blob = Utilities.newBlob(Utilities.base64Decode(img), 'image/jpeg', id + '-' + n + '.jpg');
    var file = carpeta().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var det = b.det || {};
    det.server = { partes: partes, repetidaDe: dup ? dup.id : '', parecidoTodos: Math.round(maxAll * 100) / 100, parecidoPropias: Math.round(maxOwn * 100) / 100 };
    hoja().appendRow([id, new Date(), n, file.getId(), pts, caras, pPal, vTodos + vPropias, dup ? 'sí' : '', 'ok', '', hash, String(b.emb || '').slice(0, 2000), JSON.stringify(det).slice(0, 45000), tok, tel]);
    return { ok: true, id: id, pts: pts, rep: !!dup };
  } finally {
    lock.releaseLock();
  }
}

// ---------- Galería y ranking ----------
function pub(f) { return { id: f.id, n: f.n, file: f.file, pts: f.pts, t: f.fecha ? new Date(f.fecha).getTime() : 0, st: f.st, motivo: f.motivo }; }
// ---------- Likes: uno por teléfono por foto (se puede sacar); las fotos propias no se pueden votar ----------
function hojaLikes() {
  var ss = libro(), sh = ss.getSheetByName('likes');
  if (!sh) { sh = ss.insertSheet('likes'); sh.appendRow(['Foto', 'Teléfono', 'Fecha']); sh.setFrozenRows(1); }
  return sh;
}
function likes() {
  return hojaLikes().getDataRange().getValues().slice(1).map(function (r, i) { return { id: String(r[0]), tel: String(r[1]), fecha: r[2], fila: i + 2 }; }).filter(function (l) { return l.id; });
}
function like(q) {
  var k = String(q.clave || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (k.length !== 8) return { ok: false, err: 'clave' };
  var tel = cifrar(k), lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, err: 'ocupado' };
  try {
    var f = filas().filter(function (x) { return x.id === q.id && x.st === 'ok'; })[0];
    if (!f) return { ok: false, err: 'no' };
    if (f.tel === tel) return { ok: false, err: 'propia' };
    var L = likes(), mio = L.filter(function (l) { return l.id === f.id && l.tel === tel; })[0], sh = hojaLikes();
    if (mio) { sh.deleteRow(mio.fila); }
    else {
      var hoy = new Date().toDateString();
      if (L.filter(function (l) { return l.tel === tel && l.fecha && new Date(l.fecha).toDateString() === hoy; }).length >= CONF.likesPorDia) return { ok: false, err: 'limite' };
      sh.appendRow([f.id, tel, new Date()]);
    }
    var n = L.filter(function (l) { return l.id === f.id; }).length + (mio ? -1 : 1);
    return { ok: true, id: f.id, likes: n, yo: !mio };
  } finally {
    lock.releaseLock();
  }
}

function lista(q) {
  var F = filas(), adm = esAdmin(q.admin), L = likes(), cnt = {}, mios = {};
  var tel = q.clave ? cifrar(String(q.clave).toUpperCase().replace(/[^A-Z0-9]/g, '')) : '';
  L.forEach(function (l) { cnt[l.id] = (cnt[l.id] || 0) + 1; if (tel && l.tel === tel) mios[l.id] = 1; });
  F.forEach(function (f) { f.likes = cnt[f.id] || 0; });
  var vis = F.filter(function (f) { return adm || f.st === 'ok'; }).reverse().slice(0, 300).map(function (f) {
    var o = pub(f); o.likes = f.likes; if (mios[f.id]) o.yo = 1; if (tel && f.tel === tel) o.propia = 1; return o;
  });
  // ranking de la gente: likes recibidos por cada apodo, y las fotos más votadas
  var lk = {};
  F.forEach(function (f) {
    if (f.st !== 'ok') return;
    var k = f.n.toLowerCase(); if (!lk[k]) lk[k] = { n: f.n, p: 0, c: 0 };
    lk[k].p += f.likes; lk[k].c++;
  });
  var topLikes = Object.keys(lk).map(function (k) { return lk[k]; }).filter(function (r) { return r.p > 0; }).sort(function (a, b) { return b.p - a.p; }).slice(0, 20);
  var masVotadas = F.filter(function (f) { return f.st === 'ok' && f.likes > 0; }).sort(function (a, b) { return b.likes - a.likes; }).slice(0, 12)
    .map(function (f) { var o = pub(f); o.likes = f.likes; return o; });
  var tot = {};
  F.forEach(function (f) {
    if (f.st !== 'ok') return;
    var k = f.n.toLowerCase(); if (!tot[k]) tot[k] = { n: f.n, p: 0, c: 0 };
    tot[k].p += f.pts; tot[k].c++;
  });
  var rk = Object.keys(tot).map(function (k) { return tot[k]; }).sort(function (a, b) { return b.p - a.p; }).slice(0, 20);
  return { ok: true, fotos: vis, top: rk, topLikes: topLikes, masVotadas: masVotadas, total: F.length, admin: adm };
}
function debug(q) {
  var f = filas().filter(function (x) { return x.id === q.id; })[0];
  if (!f) return { ok: false, err: 'no' };
  return { ok: true, foto: pub(f), det: f.det, pts: f.pts, rep: f.rep };
}
function estado(q) {
  var f = filas().filter(function (x) { return q.token && x.tok === String(q.token); })[0];
  return f ? { ok: true, id: f.id, pts: f.pts, rep: f.rep } : { ok: false, err: 'no' };
}
function esAdmin(c) {
  var a = PropertiesService.getScriptProperties().getProperty('ADMIN');
  return !!(a && c && String(c) === a);
}
// Anular: la foto deja de verse y no suma. Con borrar=1 además va a la papelera del Drive.
function anular(q, si) {
  if (!esAdmin(q.admin)) return { ok: false, err: 'admin' };
  var f = filas().filter(function (x) { return x.id === q.id; })[0];
  if (!f) return { ok: false, err: 'no' };
  var sh = hoja();
  sh.getRange(f.fila, 10, 1, 2).setValues([[si ? 'anulada' : 'ok', si ? String(q.motivo || '').slice(0, 200) : '']]);
  if (si && q.borrar === '1') { try { DriveApp.getFileById(f.file).setTrashed(true); } catch (e) {} }
  return { ok: true };
}

function salida(o, cb) {
  if (cb && /^[A-Za-z_$][A-Za-z0-9_$]{0,40}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + JSON.stringify(o) + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
