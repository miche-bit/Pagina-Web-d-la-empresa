// Los proyectos: pantallas de verdad con datos inventados, que no gasten de más y que se lean aunque no llegue el código.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLICA = path.join(__dirname, '..', 'public');
const portada = fs.readFileSync(path.join(PUBLICA, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(PUBLICA, 'estilos.css'), 'utf8');
const seccion = /<section class="proyectos"[\s\S]*?<\/section>/.exec(portada)[0];
const hojas = [...seccion.matchAll(/<article class="hoja hoja-(\w+)"[\s\S]*?<\/article>/g)].map(([html, nombre]) => ({ nombre, html }));
const fotos = (html) => [...html.matchAll(/<picture[^>]*><source type="image\/avif" srcset="([^"]+)" sizes="[^"]+"><img ([^>]+)><\/picture>/g)].map(([, avif, img]) => ({ avif, img }));
const kb = (f) => fs.statSync(path.join(PUBLICA, f)).size / 1024;

test('la prueba va antes que el precio: compromisos, proyectos y luego cuánto cuesta', () => {
  const lugar = (x) => portada.indexOf(x);
  assert.ok(lugar('id="firma"') < lugar('id="proyectos"') && lugar('id="proyectos"') < lugar('id="precios"'));
  assert.deepEqual(hojas.map((h) => h.nombre), ['zona', 'vitrina', 'isla']);
});

test('cada pantalla existe en sus dos formatos, tiene sus medidas y espera a que la persona llegue', () => {
  for (const { nombre, html } of hojas) {
    const f = fotos(html); assert.equal(f.length, (html.match(/<picture/g) || []).length, nombre); assert.ok(f.length >= 2, nombre);
    for (const { avif, img } of f) {
      for (const [, a] of `${avif}, ${/srcset="([^"]+)"/.exec(img)[1]}`.matchAll(/(capturas\/[\w-]+\.(?:avif|webp)) \d+w/g)) assert.ok(fs.existsSync(path.join(PUBLICA, a)), a);
      assert.match(img, /src="capturas\/[\w-]+\.webp"/, 'quien no entiende AVIF recibe WebP');
      assert.match(img, /width="\d+" height="\d+"/, 'sin medidas, la página salta al cargar'); assert.match(img, /loading="lazy"/);
      assert.match(img, /zona-tel-[23]/.test(img) ? /alt=""/ : /alt="[^"]{40,}"/, `${nombre}: quien no ve la pantalla sabe qué enseña (y no lo oye tres veces)`);
    }
  }
  const usadas = new Set([...seccion.matchAll(/capturas\/[\w-]+\.(?:avif|webp)/g)].map(([a]) => path.basename(a)));
  assert.deepEqual(fs.readdirSync(path.join(PUBLICA, 'capturas')).filter((a) => !usadas.has(a)), [], 'no hay capturas de sobra en el repositorio');
});

test('en un teléfono, las pantallas de los tres proyectos juntas no pasan de 190 KB', () => {
  const tel = [...seccion.matchAll(/capturas\/([\w-]+-tel(?:-\d)?)-560\.avif/g)].map(([a]) => a); assert.equal(tel.length, 5);
  const total = [...tel, 'capturas/ojo-420.avif'].reduce((n, a) => n + kb(a), 0);
  assert.ok(total < 190, `pesan ${total.toFixed(0)} KB`);
});

test('IslaVisual se enseña sin abrir la puerta: ni enlace, ni pacientes que existan', () => {
  const isla = hojas[2].html;
  assert.doesNotMatch(isla, /<a\b|https?:|railway\.app/, 'la dirección de una historia clínica no se publica');
  assert.match(isla, /Los pacientes que ves son personajes de novela\./); assert.match(seccion, /Las pantallas son reales; los datos, de ejemplo\./);
  for (const { nombre, html } of hojas.slice(0, 2)) assert.match(html, /<a class="btn btn-papel" href="https:\/\/[^"]+" target="_blank" rel="noopener/, nombre);
});

test('sin código, o con «reducir movimiento», las láminas se leen una debajo de otra', () => {
  assert.doesNotMatch(portada, /class="[^"]*\bapiladas\b/, 'apilarlas es cosa del código');
  assert.match(css, /\.apiladas \.lamina\{position:sticky/); assert.doesNotMatch(css.split('.apiladas')[0], /\.lamina\{[^}]*sticky/);
  const mio = css.slice(css.indexOf('/* Proyectos:'), css.indexOf('/* Contacto:')); assert.ok(mio.length > 5000);
  for (const [, v, de] of mio.matchAll(/var\(--(p|q|tapa)(?![\w-])(,\d)?/g)) assert.equal(de, v === 'p' ? ',1' : ',0', `--${v}: por defecto, todo en su sitio y sin tapar`);
  assert.match(seccion, /data-sala="1"/, 'se ve la primera sala de Zona Beats');
});
