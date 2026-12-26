// Lo que promete la portada tiene que ser lo que hace el servidor, y lo que se mueve no puede estorbar.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { CATALOGO, AVISO_DEL } = require('../documentos');

const leer = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const portada = leer('index.html'), aviso = leer('aviso-legal.html');
const css = (leer('estilos.css') + leer('documentos.css')).replace(/\/\*[\s\S]*?\*\//g, '');
const atributo = (etiqueta, n) => new RegExp(`\\b${n}="([^"]*)"`).exec(etiqueta)?.[1];

test('las nueve partes de una landing, en su orden', () => {
  const partes = ['id="inicio"', 'id="problema"', 'id="servicios"', 'id="firma"', 'id="precios"', 'class="faq"', 'id="contacto"', 'class="pie"'];
  const lugares = partes.map((p) => portada.indexOf(p));
  assert.ok(lugares.every((x) => x > 0), JSON.stringify(partes.filter((_, i) => lugares[i] < 0)));
  assert.deepEqual([...lugares].sort((a, b) => a - b), lugares, 'problema, solución, beneficios, precios, preguntas y contacto');
  // La novena son los testimonios, y solo pueden ser de clientes de verdad. Mientras no los haya, no se inventan.
  assert.doesNotMatch(portada, /testimonio|clientes felices|★/i);
});

test('los precios y plazos de la web son los del servidor', () => {
  for (const [id, b] of Object.entries(CATALOGO.base)) {
    const e = new RegExp(`<input type="radio" name="base" value="${id}"[^>]*>`).exec(portada)?.[0]; assert.ok(e, id);
    assert.deepEqual([atributo(e, 'data-nombre'), Number(atributo(e, 'data-precio')), atributo(e, 'data-dias')], [b.nombre, b.precio, b.dias.join('-')]);
    assert.ok(portada.includes(`desde ${b.precio} USD`));
  }
  const extras = [...portada.matchAll(/<input type="checkbox" name="extra"[^>]*>/g)].map(([e]) => [atributo(e, 'data-nombre'), Number(atributo(e, 'data-precio')), Number(atributo(e, 'data-dias')), (atributo(e, 'data-incluido') || '').split(' ').filter(Boolean)]);
  assert.deepEqual(extras, Object.entries(CATALOGO.extras).map(([n, x]) => [n, x.precio, x.dias, x.incluido || []]));
  assert.equal(Number(atributo(/<input[^>]*name="mant"[^>]*>/.exec(portada)[0], 'data-precio')), CATALOGO.mantenimiento);
  assert.equal(Number(atributo(/<input[^>]*name="vip"[^>]*>/.exec(portada)[0], 'data-recargo')) / 100, CATALOGO.recargoVip);
  assert.match(portada, /Seis páginas: inicio, nosotros, servicios, portafolio, contacto y aviso de privacidad\./);
});

test('la casilla llega sin marcar, enlaza el aviso y lleva la fecha del aviso publicado', () => {
  const casilla = /<input id="d-acepta"[^>]*>/.exec(portada)[0];
  assert.match(casilla, /type="checkbox"/); assert.match(casilla, /\brequired\b/); assert.doesNotMatch(casilla, /\bchecked\b/);
  assert.match(portada, /href="aviso-legal\.html#datos" target="_blank" rel="noopener">aviso de privacidad/); assert.match(aviso, /id="datos"/);
  const fecha = new Date(`${AVISO_DEL}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  assert.ok(aviso.includes(`Última actualización: ${fecha}.`), `si cambia el aviso legal, cambia también AVISO_DEL en documentos.js (${fecha})`);
});

test('la cifra de datos que se enseña si el navegador no sabe medir es la de verdad', () => {
  const br = (f) => zlib.brotliCompressSync(fs.readFileSync(path.join(__dirname, '..', 'public', f))).length, tal = (f) => fs.statSync(path.join(__dirname, '..', 'public', f)).size;
  const kb = Math.round((['index.html', 'estilos.css', 'app.js', 'sello3d.js', 'favicon.svg'].reduce((n, f) => n + br(f), 0) + ['noto-serif-jp-900', 'lora-400', 'lora-400-italic', 'lora-600'].reduce((n, f) => n + tal(`fonts/${f}.woff2`), 0)) / 1024);
  const dice = Number(/id="peso-kb">unos (\d+)</.exec(portada)[1]);
  assert.ok(Math.abs(dice - kb) <= 25, `la página dice unos ${dice} KB y pesa ${kb}`);
});

test('los datos para buscadores son válidos y no inventan nada', () => {
  const d = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(portada)[1]);
  assert.equal(d['@type'], 'ProfessionalService'); assert.equal(d.telephone, '+5355633280');
  assert.equal(d.priceRange, `desde ${CATALOGO.base.landing.precio} USD`);
  assert.ok(!('aggregateRating' in d) && !('review' in d), 'sin valoraciones que nadie ha hecho');
  assert.doesNotMatch(portada, /claude:/);
});

test('lo oculto se queda oculto y nada se marca solo en el teléfono', () => {
  assert.match(css, /\[hidden\]\{display:none!important\}/);
  const sinCursor = css.replace(/@media \(hover:hover\)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  assert.doesNotMatch(sinCursor, /:hover/, 'todo :hover va dentro de @media (hover:hover)');
});

test('las animaciones mueven solo posición, giro, recorte y opacidad', () => {
  for (const [t] of css.matchAll(/transition:[^;}]+/g)) assert.doesNotMatch(t, /\b(all|width|height|top|left|right|bottom|margin|padding)\b|\bease-in\b(?!-)/, t);
  for (const [k] of css.matchAll(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g)) assert.doesNotMatch(k, /[{;]\s*(width|height|top|left|right|bottom|margin|padding)\s*:|scale\(0\)/, k);
  assert.match(portada, /<button type="button" id="pausar"/, 'lo que se mueve sin parar se puede detener');
});

test('sin JavaScript la historia se lee entera', () => {
  assert.doesNotMatch(portada, /class="problema[^"]*en-escena/, 'la sección fija la pone el código, no la página');
  assert.match(portada, /class="prob-escena" role="img" aria-label="[^"]{80,}"/, 'quien no ve el dibujo sabe qué cuenta');
  assert.equal((portada.match(/<h1\b/g) || []).length, 1);
});
