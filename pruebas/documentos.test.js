// Los documentos: qué piden, cuánto cobran, qué fecha llevan y si se pueden falsificar.
'use strict';
process.env.TZ = 'UTC'; // como en Railway: en una PC de Cuba una fecha mal puesta saldría bien por casualidad
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const documentos = require('../documentos');
const { zonaCuba } = require('../hora-cuba');

const pedido = (cambios = {}) => ({
  base: 'web', extras: [], mant: false, vip: false, acepta: true, idea: 'Vendo dulces por encargo y quiero una web.',
  cliente: { nombre: 'Yamila Prueba', lugar: 'Cuba, Guantánamo' }, ...cambios,
});
const emitir = (cambios) => documentos.emitir('S', pedido(cambios), 'https://ejemplo.test');
const rechaza = (cambios, mensaje) => assert.rejects(emitir(cambios), (e) => { assert.match(e.message, mensaje); assert.equal(e.codigo, 400, `${e.name}: ${e.message}`); return true; });

test('sin marcar la casilla no hay solicitud, y al marcarla queda escrito cuándo', async () => {
  for (const acepta of [undefined, false, 'on', 1, 'true']) await rechaza({ acepta }, /casilla del aviso de privacidad/);
  const { doc } = await emitir();
  const clausula = doc.condiciones.find((c) => c.startsWith('Aceptación:'));
  const hoy = new Date().toLocaleDateString('es-ES', { timeZone: zonaCuba(), day: 'numeric', month: 'long', year: 'numeric' });
  assert.ok(clausula.includes(`el ${hoy} a las `), clausula);
  assert.match(clausula, /\d{1,2}:\d{2} [ap]\. m\. \(hora de Cuba\)\.$/);
});

test('el precio lo pone el servidor, mande lo que mande el navegador', async () => {
  const { doc } = await emitir({ total: 1, precio: 1, lineas: [{ concepto: 'Web', importe: 1 }], extras: ['Pagos en línea', 'Blog', 'Blog'], vip: true });
  assert.equal(doc.subtotal, 180 + 80 + 45, 'una función repetida no se cobra dos veces');
  assert.equal(doc.recargo, 92, '30 % del servicio VIP, redondeado');
  assert.equal(doc.total, 397);
  assert.equal(doc.importe2, 199, 'la mitad, hacia arriba');
  const tienda = documentos.calcular({ base: 'tienda', extras: ['Panel para editar contenido'] });
  assert.equal(tienda.total, 350, 'el panel ya va incluido en la tienda');
  const normal = documentos.calcular({ base: 'landing' }), vip = documentos.calcular({ base: 'landing', vip: true });
  assert.equal(normal.plazo, 'de 5 a 7 días'); assert.equal(vip.plazo, 'de 3 a 4 días', 'la mitad de espera');
});

test('los datos raros se rechazan con un aviso y no tumban nada', async () => {
  await rechaza({ base: 'constructor' }, /Tipo de proyecto/);
  await rechaza({ base: '__proto__' }, /Tipo de proyecto/);
  await rechaza({ extras: ['toString'] }, /Función no válida/);
  await rechaza({ cliente: null }, /nombre/);
  await rechaza({ cliente: 'Ana' }, /nombre/);
  await rechaza({ cliente: { nombre: 'Ana' } }, /país/);
  await rechaza({ cliente: { nombre: 'Ana', lugar: 'Cuba', correo: 'no-es-correo' } }, /Correo/);
  await rechaza({ idea: 'corta' }, /descripción/);
  await rechaza({ idea: ['x'], cliente: { nombre: 'Ana', lugar: 'Cuba' } }, /descripción/);
});

test('la fecha y el folio son los de Cuba: a las nueve de la noche todavía es hoy', () => {
  assert.deepEqual(documentos.ahoraEnCuba(new Date('2026-12-26T01:30:00Z')), { fecha: '2026-12-25', hora: '21:30' });
  assert.deepEqual(documentos.ahoraEnCuba(new Date('2026-12-26T04:30:00Z')), { fecha: '2026-12-26', hora: '00:30' });
});
test('cada documento sale con el día de Cuba y un folio distinto', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T01:30:00Z') }); // las 9:30 de la noche del 25 en Cuba
  const [a, b] = await Promise.all([emitir(), emitir()]);
  assert.equal(a.doc.fecha, '2026-12-25');
  assert.match(a.folio, /^MS-S-261225-[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.ok(a.doc.condiciones.some((c) => c.includes('el 25 de diciembre de 2026 a las 9:30 p. m. (hora de Cuba)')));
  assert.notEqual(a.folio, b.folio);
  assert.equal(a.pdf.subarray(0, 5).toString(), '%PDF-');
});

test('un documento auténtico se comprueba y uno tocado no', async () => {
  const { codigo, folio, doc } = await emitir();
  const bueno = documentos.verificarCodigo(codigo);
  assert.deepEqual([bueno.valido, bueno.folio, bueno.total, bueno.cliente], [true, folio, doc.total, 'Yamila Prueba']);
  const [datos, firma] = codigo.split('.');
  const cambiado = JSON.parse(Buffer.from(datos, 'base64url')); cambiado[5] = 1; // el total
  assert.equal(documentos.verificarCodigo(`${Buffer.from(JSON.stringify(cambiado)).toString('base64url')}.${firma}`).valido, false);
  for (const malo of ['', 'x', 'a.b', `${datos}.`, `.${firma}`, null, {}, 'a'.repeat(5000)]) assert.equal(documentos.verificarCodigo(malo).valido, false);
});

test('presupuesto y liquidación: la mitad antes, la mitad después, y nunca pagado de más', async () => {
  const cliente = { nombre: 'Yamila Prueba' }, lineas = [{ concepto: 'Web para negocio', importe: 180.5 }];
  const p = (await documentos.emitir('P', { cliente, lineas, entrega: '2027-01-20' }, 'https://ejemplo.test')).doc;
  assert.deepEqual([p.total, p.importe2, p.fecha2], [180.5, 90.25, '2027-01-20']);
  const l = (await documentos.emitir('L', { cliente, lineas, pagado: 90.25, limitePago: '2027-01-25' }, 'https://ejemplo.test')).doc;
  assert.equal(l.importe2, 90.25);
  await assert.rejects(documentos.emitir('L', { cliente, lineas, pagado: 500, limitePago: '2027-01-25' }, ''), /supera el total/);
  await assert.rejects(documentos.emitir('P', { cliente, lineas: 'nada', entrega: '2027-01-20' }, ''), /concepto/);
  await assert.rejects(documentos.emitir('P', { cliente, lineas: [{ concepto: 'X', importe: -5 }], entrega: '2027-01-20' }, ''), /Importe/);
});

test('con una clave de firma estropeada no arranca, y dice cuál es', () => {
  assert.throws(() => execFileSync(process.execPath, ['-e', "require('./documentos')"], { cwd: path.join(__dirname, '..'), env: { ...process.env, FIRMA_CLAVE_PRIVADA: 'esto-no-es-una-clave' }, stdio: 'pipe' }), (e) => /FIRMA_CLAVE_PRIVADA no es una clave válida/.test(String(e.stderr)));
});
