// La hora de Cuba. El país no atrasó los relojes el 1 de noviembre de 2026: sigue en UTC-4 hasta el 7 de noviembre
// de 2027 (nota del MINEM y el MTSS, 24 oct 2026; base de husos horarios 2026f). Node todavía trae las reglas de
// antes, incluso en sus versiones de diciembre de 2026, y daba una hora menos. En ese tramo se usa UTC-4 fijo y
// fuera de él la zona de siempre, así que cuando Node se ponga al día todo sigue dando lo mismo.
'use strict';

const ZONA = 'America/Havana';
const DESDE = Date.UTC(2026, 10, 1, 5);
const HASTA = Date.UTC(2027, 10, 7, 5);

/** La zona con la que hay que escribir una fecha. «Etc/GMT+4» es UTC-4: en ese nombre el signo va al revés. */
function zonaCuba(fecha = Date.now()) {
  const t = new Date(fecha).getTime();
  return t >= DESDE && t < HASTA ? 'Etc/GMT+4' : ZONA;
}

module.exports = { zonaCuba, ZONA };
