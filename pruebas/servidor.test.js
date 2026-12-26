// El servidor de verdad: cabeceras, páginas, panel y quién puede llamar a cada cosa.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const CLAVE = 'clave-de-prueba-larga-1';
const SITIO = 'https://estudio.test';
let srv, puerto;

const arrancar = (env = {}, ...antes) => new Promise((bien, mal) => {
  const p = spawn(process.execPath, [...antes, path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: '0', SITIO_URL: SITIO, ADMIN_CLAVE: CLAVE, FIRMA_CLAVE_PRIVADA: '', RAILWAY_ENVIRONMENT: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const r = { p, registro: '', parar: () => p.kill() };
  p.stdout.on('data', (d) => { r.registro += d; const m = /"puerto":(\d+)/.exec(r.registro); if (m) bien(Object.assign(r, { puerto: Number(m[1]) })); });
  p.stderr.on('data', (d) => { r.registro += d; });
  p.on('exit', (c) => mal(new Error(`se cerró (${c}): ${r.registro}`)));
});
const pedir = (metodo, ruta, { cuerpo, crudo, h = {}, en = puerto } = {}) => new Promise((bien, mal) => {
  const datos = crudo ?? (cuerpo === undefined ? undefined : JSON.stringify(cuerpo));
  const r = http.request({ port: en, path: ruta, method: metodo, agent: false, headers: { ...(datos === undefined ? {} : { 'content-type': 'application/json', origin: `http://127.0.0.1:${en}`, 'content-length': Buffer.byteLength(datos) }), host: `127.0.0.1:${en}`, ...h } }, (res) => {
    const partes = []; res.on('data', (d) => partes.push(d)); res.on('end', () => { const b = Buffer.concat(partes); bien({ estado: res.statusCode, h: res.headers, texto: b.toString('utf8'), datos: /json/.test(res.headers['content-type'] || '') && b.length ? JSON.parse(b) : null }); });
  });
  r.on('error', mal); r.end(datos);
});
const solicitud = { base: 'landing', acepta: true, idea: 'Quiero una página para mi cafetería.', cliente: { nombre: 'Ana', lugar: 'Cuba' } };

before(async () => { srv = await arrancar(); puerto = srv.puerto; });
after(() => srv?.parar());

test('todas las páginas llevan las cabeceras de seguridad y ningún código suelto', async () => {
  for (const ruta of ['/', '/aviso-legal.html', '/verificar.html', '/admin.html', '/no-existe']) {
    const r = await pedir('GET', ruta);
    assert.equal(r.estado, ruta === '/no-existe' ? 404 : 200, ruta);
    assert.match(r.h['content-security-policy'], /script-src 'self'; style-src 'self';/);
    for (const c of ['x-content-type-options', 'x-frame-options', 'strict-transport-security', 'referrer-policy', 'permissions-policy']) assert.ok(r.h[c], `falta ${c} en ${ruta}`);
    assert.doesNotMatch(r.texto.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, ''), /<script(?![^>]*\bsrc=)|<style|\sstyle="|\son\w+="/, `algo suelto en ${ruta}`);
    assert.doesNotMatch(r.texto, /%SITIO%/, ruta);
    assert.equal(/noindex/.test(r.h['x-robots-tag'] || ''), /admin|verificar/.test(ruta), `buscadores en ${ruta}`);
  }
});

test('la dirección pública llega a la vista previa, al mapa del sitio y a robots', async () => {
  const portada = (await pedir('GET', '/')).texto;
  assert.ok(portada.includes(`<link rel="canonical" href="${SITIO}/">`)); assert.ok(portada.includes(`content="${SITIO}/og.png"`));
  assert.ok((await pedir('GET', '/robots.txt')).texto.includes(`Sitemap: ${SITIO}/sitemap.xml`));
  assert.ok((await pedir('GET', '/sitemap.xml')).texto.includes(`<loc>${SITIO}/aviso-legal.html</loc>`));
});

test('estilos, código y sello en metal se guardan un año con su huella', async () => {
  const portada = (await pedir('GET', '/')).texto;
  const con = [...portada.matchAll(/(?:href|src|data-modulo)="((?:\.\/)?[^":?]+\.(?:css|js))\?v=([0-9a-f]{12})"/g)];
  assert.deepEqual(con.map((x) => x[1]).sort(), ['./ojo3d.js', './proyectos.js', './sello3d.js', 'app.js', 'estilos.css', 'sin-js.css']);
  for (const [, ruta, v] of con) assert.match((await pedir('GET', `/${ruta.replace('./', '')}?v=${v}`, { h: { 'accept-encoding': 'br' } })).h['cache-control'], /immutable/, ruta);
});

test('las pantallas de los proyectos salen con su tipo y el teléfono las guarda un día', async () => {
  for (const [f, tipo] of [['zona-tel-1-560.avif', 'image/avif'], ['zona-tel-1-280.webp', 'image/webp']]) {
    const r = await pedir('GET', `/capturas/${f}`);
    assert.equal(r.estado, 200, f); assert.equal(r.h['content-type'], tipo, 'con «nosniff» y el tipo equivocado, el navegador no la enseña'); assert.match(r.h['cache-control'], /max-age=86400/, f);
  }
});

test('no se sale de la carpeta pública ni se cae con direcciones raras', async () => {
  for (const ruta of ['/../server.js', '/%2e%2e/server.js', '/%252e%252e/server.js', '/..%2fserver.js', '/.env', '/fonts/../../documentos.js', '/%00']) {
    const r = await pedir('GET', ruta); assert.ok([400, 404].includes(r.estado), `${ruta} → ${r.estado}`); assert.ok(!r.texto.includes('require('), ruta);
  }
  assert.equal((await pedir('GET', '/%E0%A4%A')).estado, 400);
  assert.equal((await pedir('PUT', '/')).estado, 405);
  assert.deepEqual((await pedir('GET', '/salud')).datos, { ok: true });
});

test('la solicitud: solo desde la propia web, en JSON, con la casilla y sin pasarse de tamaño', async () => {
  const ok = await pedir('POST', '/api/solicitud', { cuerpo: solicitud });
  assert.equal(ok.estado, 200, ok.texto.slice(0, 200)); assert.equal(ok.h['content-type'], 'application/pdf'); assert.match(ok.h['x-folio'], /^MS-S-/); assert.equal(ok.h['cache-control'], 'no-store');
  assert.equal((await pedir('POST', '/api/solicitud', { cuerpo: solicitud, h: { origin: 'https://otra.test' } })).estado, 403);
  assert.equal((await pedir('POST', '/api/solicitud', { cuerpo: solicitud, h: { origin: '' } })).estado, 403);
  assert.equal((await pedir('POST', '/api/solicitud', { cuerpo: solicitud, h: { 'content-type': 'text/plain' } })).estado, 415);
  assert.equal((await pedir('POST', '/api/solicitud', { crudo: '[1]' })).estado, 400);
  assert.equal((await pedir('POST', '/api/solicitud', { crudo: '{' })).estado, 400);
  const sin = await pedir('POST', '/api/solicitud', { cuerpo: { ...solicitud, acepta: false } });
  assert.equal(sin.estado, 400); assert.match(sin.datos.error, /casilla/);
  const grande = await pedir('POST', '/api/solicitud', { cuerpo: { ...solicitud, idea: 'x'.repeat(20000) } });
  assert.equal(grande.estado, 413); assert.match(grande.datos.error, /demasiado grande/);
  assert.equal((await pedir('POST', '/api/constructor', { cuerpo: {} })).estado, 404);
  const linea = srv.registro.split('\n').find((l) => l.includes('"documento"'));
  assert.equal(JSON.parse(linea).folio, ok.h['x-folio']); assert.ok(!srv.registro.includes('cafetería') && !srv.registro.includes('"Ana"'), 'los datos del cliente no van al registro');
});

test('un fallo nuestro no enseña sus tripas: va al registro y la persona lee algo útil', async () => {
  // Se carga antes un doble de documentos.js que falla como fallaría un error de programación
  const doble = `data:text/javascript,import m from 'node:module'; const r = m.createRequire(${JSON.stringify(`file://${__filename}`)}); const id = r.resolve('../documentos'); r.cache[id] = { id, filename: id, loaded: true, exports: { emitir() { throw new TypeError('clave secreta en la línea 42') }, verificarCodigo() { return {} } } };`;
  const roto = await arrancar({}, '--import', doble);
  try {
    const r = await pedir('POST', '/api/solicitud', { cuerpo: solicitud, en: roto.puerto });
    assert.equal(r.estado, 500); assert.doesNotMatch(r.texto, /secreta|TypeError|42/); assert.match(r.datos.error, /Inténtalo de nuevo/);
    assert.match(roto.registro, /"evento":"error_api"/);
  } finally { roto.parar(); }
});

const clave = (malaOBuena, h, en) => pedir('POST', '/api/admin/documento', { cuerpo: { clave: malaOBuena, tipo: 'P', cliente: { nombre: 'Ana' }, lineas: [{ concepto: 'Web', importe: 90 }], entrega: '2027-01-20' }, h, en });
test('panel: a la quinta contraseña mala se bloquea, aunque cada vez diga venir de otro sitio', async () => {
  const s = await arrancar();
  try {
    assert.equal((await clave(CLAVE, {}, s.puerto)).estado, 200);
    for (let i = 0; i < 5; i++) assert.equal((await clave('mala', { 'x-forwarded-for': `9.9.9.${i}`, 'x-real-ip': `8.8.8.${i}` }, s.puerto)).estado, 401);
    assert.equal((await clave(CLAVE, { 'x-forwarded-for': '7.7.7.7', 'x-real-ip': '6.6.6.6' }, s.puerto)).estado, 429, 'fuera de Railway esas cabeceras las escribe cualquiera');
  } finally { s.parar(); }
});
test('en Railway cada visita se cuenta por su IP: el bloqueo de una no echa a las demás', async () => {
  const s = await arrancar({ RAILWAY_ENVIRONMENT: 'production' });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await clave('mala', { 'x-real-ip': '8.8.8.8', 'x-forwarded-for': `8.8.8.${i}, 100.64.0.2` }, s.puerto)).estado, 401);
    assert.equal((await clave(CLAVE, { 'x-real-ip': '8.8.8.8' }, s.puerto)).estado, 429);
    assert.equal((await clave(CLAVE, { 'x-real-ip': '8.8.4.4', 'x-forwarded-for': '8.8.4.4, 100.64.0.2' }, s.puerto)).estado, 200);
  } finally { s.parar(); }
});
test('sin ADMIN_CLAVE el panel está cerrado', async () => {
  const s = await arrancar({ ADMIN_CLAVE: '' });
  try { assert.equal((await clave('', {}, s.puerto)).estado, 503); } finally { s.parar(); }
});
