// Los archivos de la web: comprimidos y con huella.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const estaticos = require('../estaticos');

const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };

/** Petición sin que fetch descomprima por su cuenta: hay que ver los bytes que viajan. */
const pedir = (puerto, ruta, headers = {}, method = 'GET') => new Promise((bien, mal) => {
  http.request({ port: puerto, path: ruta, headers, method, agent: false }, (r) => {
    const partes = []; r.on('data', (d) => partes.push(d)); r.on('end', () => bien({ estado: r.statusCode, h: r.headers, cuerpo: Buffer.concat(partes) }));
  }).on('error', mal).end();
});

async function conWeb(fn) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'web-'));
  const css = 'body{color:#123456}\n'.repeat(200);
  fs.writeFileSync(path.join(carpeta, 'a.css'), css);
  fs.writeFileSync(path.join(carpeta, 'l.woff2'), Buffer.alloc(3000, 7));
  fs.writeFileSync(path.join(carpeta, 'p.html'), `<link rel="stylesheet" href="/a.css"><script src="/falta.js"></script>${'<p>hola</p>'.repeat(200)}`);
  const web = estaticos.crear({ carpeta, tipos: TIPOS });
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const bien = url.pathname === '/' ? web.pagina(req, res, { rel: '/p.html', armar: (h) => `<!doctype html>${h}` }) : web.archivo(req, res, url.pathname, url.searchParams.get('v'));
    if (!bien) { res.statusCode = 404; res.end(); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { await fn({ puerto: srv.address().port, carpeta, css }); } finally { srv.close(); fs.rmSync(carpeta, { recursive: true, force: true }); }
}

test('cada navegador recibe el formato que entiende, y al abrirlo está completo', () => conWeb(async ({ puerto, css }) => {
  const abrir = { br: zlib.brotliDecompressSync, gzip: zlib.gunzipSync };
  for (const [acepta, espera] of [['gzip, deflate, br', 'br'], ['gzip', 'gzip'], ['br;q=0, gzip;q=0.5', 'gzip'], ['', undefined], ['br;q=0', undefined]]) {
    const r = await pedir(puerto, '/a.css', { 'accept-encoding': acepta });
    assert.equal(r.h['content-encoding'], espera, `con «${acepta}»`);
    assert.equal((espera ? abrir[espera](r.cuerpo) : r.cuerpo).toString(), css);
    assert.equal(Number(r.h['content-length']), r.cuerpo.length);
    assert.match(r.h.vary, /Accept-Encoding/, 'una caché intermedia no puede darle Brotli a quien no lo entiende');
  }
  const letra = await pedir(puerto, '/l.woff2', { 'accept-encoding': 'br' });
  assert.equal(letra.h['content-encoding'], undefined, 'las letras ya vienen comprimidas');
  assert.match(letra.h['cache-control'], /immutable/);
}));

test('la dirección lleva la huella del archivo: un año guardado y, si cambia, dirección nueva', () => conWeb(async ({ puerto, carpeta }) => {
  const huellaDe = async () => /href="\/a\.css\?v=([0-9a-f]{12})"/.exec((await pedir(puerto, '/')).cuerpo.toString())[1];
  const antes = await huellaDe();
  assert.match((await pedir(puerto, `/a.css?v=${antes}`)).h['cache-control'], /max-age=31536000, immutable/);
  assert.equal((await pedir(puerto, '/a.css?v=000000000000')).h['cache-control'], 'no-cache', 'con una huella vieja no se guarda un año');
  assert.equal((await pedir(puerto, '/a.css')).h['cache-control'], 'no-cache');
  const pagina = await pedir(puerto, '/');
  assert.match(pagina.cuerpo.toString(), /src="\/falta\.js"/, 'lo que no existe se deja como estaba');
  assert.equal((await pedir(puerto, '/', { 'if-none-match': pagina.h.etag })).estado, 304);
  fs.writeFileSync(path.join(carpeta, 'a.css'), 'body{color:red}');
  assert.notEqual(await huellaDe(), antes);
  assert.equal((await pedir(puerto, '/', { 'if-none-match': pagina.h.etag })).estado, 200, 'la página cambia porque cambió su enlace');
  const cabeza = await pedir(puerto, '/', {}, 'HEAD');
  assert.equal(cabeza.cuerpo.length, 0); assert.ok(Number(cabeza.h['content-length']) > 0);
}));
