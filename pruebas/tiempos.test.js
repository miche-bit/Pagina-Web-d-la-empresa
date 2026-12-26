'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { medir, limpiarRuta } = require('../tiempos.js');

test('en los registros no queda nada que lleve a una persona', () => {
  assert.equal(limpiarRuta('/api/purchase/3f9c1b2a7d00aa/comprobante?tel=55551234'), '/api/purchase/:id/comprobante');
  assert.equal(limpiarRuta('/verify/ZB-2026-0001'), '/verify/:id');
  assert.equal(limpiarRuta('/api/tracks/12/like'), '/api/tracks/:id/like');
  assert.equal(limpiarRuta('/mi?codigo=ABCD'), '/mi');
  assert.equal(limpiarRuta('/fonts/archivo-latin.woff2'), '(archivos)');
  assert.equal(limpiarRuta(undefined), '/');
});

test('mide cada petición, avisa de la lenta y no confunde una descarga con un servidor lento', async () => {
  const lineas = [];
  const tiempos = medir({ anotar: (d) => lineas.push(d), lentaMs: 60, cadaMs: 1e8 });
  const servidor = http.createServer((req, res) => {
    if (req.url.startsWith('/lenta')) return setTimeout(() => res.end('ok'), 90);
    if (req.url === '/sonido') return setTimeout(() => { res.setHeader('content-type', 'audio/mpeg'); res.end('x'); }, 90);
    if (req.url === '/rota') res.statusCode = 500;
    res.end('ok');
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  for (const ruta of ['/rapida', '/rapida', '/lenta?telefono=55551234', '/sonido', '/rota']) await (await fetch(base + ruta)).text();
  await new Promise((r) => setTimeout(r, 20));
  const datos = tiempos.resumen();
  tiempos.parar();
  await (await fetch(`${base}/rapida`)).text();
  servidor.closeAllConnections(); await new Promise((r) => servidor.close(r));

  assert.deepEqual([datos.peticiones, datos.errores, datos.lentas], [5, 1, 1]);
  assert.equal(datos.rutas.find((r) => r.ruta === 'GET /rapida').veces, 2);
  const lenta = datos.rutas.find((r) => r.ruta === 'GET /lenta');
  assert.ok(lenta.media >= 85 && lenta.max < 1000, JSON.stringify(lenta));
  assert.deepEqual(lineas.map((l) => l.evento), ['peticion_lenta', 'tiempos']);
  assert.ok(lineas.every((l) => l.message && l.level), 'Railway necesita message y level');
  assert.ok(!JSON.stringify(lineas).includes('55551234'), 'lo que va detrás de «?» no se guarda');
  assert.equal(tiempos.resumen().peticiones, 0, 'al parar deja de contar');
});
