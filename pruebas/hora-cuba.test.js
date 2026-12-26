'use strict';
process.env.TZ = 'UTC'; // como en Railway: si no, en una PC de Cuba una fecha mal puesta sale bien por casualidad
const test = require('node:test');
const assert = require('node:assert/strict');
const { zonaCuba } = require('../hora-cuba.js');

const enCuba = (iso) => new Date(iso).toLocaleString('sv-SE', { timeZone: zonaCuba(iso) }).slice(0, 16);

test('Cuba no atrasó la hora en noviembre de 2026: UTC-4 hasta el 7 de noviembre de 2027', () => {
  assert.equal(enCuba('2026-10-31T16:00:00Z'), '2026-10-31 12:00', 'horario de verano, como siempre');
  assert.equal(enCuba('2026-11-01T04:59:00Z'), '2026-11-01 00:59');
  assert.equal(enCuba('2026-11-01T05:00:00Z'), '2026-11-01 01:00', 'aquí antes se repetía la medianoche');
  assert.equal(enCuba('2026-12-25T22:52:00Z'), '2026-12-25 18:52');
  assert.equal(enCuba('2026-12-26T03:30:00Z'), '2026-12-25 23:30');
  assert.equal(enCuba('2026-12-26T04:30:00Z'), '2026-12-26 00:30', 'a medianoche ya es otro día');
  assert.equal(enCuba('2027-03-14T05:30:00Z'), '2027-03-14 01:30', 'en marzo no hay nada que adelantar');
  assert.equal(enCuba('2027-11-07T04:59:00Z'), '2027-11-07 00:59');
  assert.equal(enCuba('2027-12-25T17:00:00Z'), '2027-12-25 12:00', 'después vuelve el horario normal, UTC-5');
});
