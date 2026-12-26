// Cuánto tarda cada página. Es lo primero que hay que saber antes de pagar un servidor más grande:
// sin este dato no se distingue una consulta lenta de un servidor pequeño.
//
// Node avisa cuando empieza cada petición (diagnostics_channel), así que no hay que tocar ninguna ruta
// ni instalar nada. Cada hora sale un resumen («tiempos») y, al momento, cada petición que pasa de un
// segundo («peticion_lenta»). No se guarda quién entró: ni la IP, ni lo que va detrás de «?», ni los
// códigos de las compras. En Railway se buscan con @evento:tiempos y @evento:peticion_lenta.
'use strict';
const canales = require('node:diagnostics_channel');
const { createHistogram, performance } = require('node:perf_hooks');

const HORA = 60 * 60 * 1000;
const MAX_RUTAS = 150;
const MAX_AVISOS = 20;
const ARCHIVO_GRANDE = 200000;

/** Solo se dejan las palabras en minúscula, que son nombres de páginas. Un número o un código puede llevar a una compra. */
function limpiarRuta(url) {
  const ruta = String(url || '/').split(/[?#]/)[0] || '/';
  if (/\.[a-z0-9]{2,5}$/i.test(ruta)) return '(archivos)';
  return ruta.split('/').map((parte) => (parte === '' || (/^[a-z_-]+$/.test(parte) && parte.length < 24) ? parte : ':id')).join('/');
}

/** Lo que tarda por la conexión de quien sube o baja un archivo grande no es culpa del servidor. */
function esArchivo(req, res) {
  if (Number(req.headers['content-length'] || 0) > ARCHIVO_GRANDE) return true;
  if (Number(res.getHeader('content-length') || 0) > ARCHIVO_GRANDE) return true;
  return /^(audio|video|image)\/|event-stream|octet-stream|zip|pdf/.test(String(res.getHeader('content-type') || ''));
}

const escribir = (datos) => console.log(JSON.stringify(datos));

function medir({ anotar = escribir, nombrar = (req) => limpiarRuta(req.url), cadaMs = HORA, lentaMs = 1000 } = {}) {
  let rutas, cuenta, desde, uso;
  const empezar = () => {
    rutas = new Map(); cuenta = { peticiones: 0, errores: 0, lentas: 0, cortadas: 0 };
    desde = Date.now(); uso = performance.eventLoopUtilization();
  };
  empezar();

  function apuntar(req, res, ms) {
    cuenta.peticiones += 1;
    if (res.statusCode >= 500) cuenta.errores += 1;
    if (!res.writableFinished) cuenta.cortadas += 1;
    const archivo = esArchivo(req, res);
    let ruta = archivo ? '(archivos)' : `${req.method} ${nombrar(req)}`;
    if (!rutas.has(ruta) && rutas.size >= MAX_RUTAS) ruta = '(otras)';
    if (!rutas.has(ruta)) rutas.set(ruta, createHistogram({ lowest: 1, highest: HORA, figures: 2 }));
    rutas.get(ruta).record(Math.min(HORA, Math.max(1, Math.round(ms))));
    if (archivo || ms < lentaMs) return;
    cuenta.lentas += 1;
    if (cuenta.lentas > MAX_AVISOS) return;
    anotar({ level: 'warn', message: `${ruta} tardó ${Math.round(ms)} ms`, evento: 'peticion_lenta', ruta, estado: res.statusCode, ms: Math.round(ms) });
  }

  /** Resumen de la hora: las rutas en las que más tiempo se fue, de mayor a menor. */
  function resumen() {
    const lista = [...rutas]
      .map(([ruta, h]) => ({ ruta, veces: h.count, media: Math.round(h.mean), p95: h.percentile(95), max: h.max }))
      .sort((a, b) => b.veces * b.media - a.veces * a.media).slice(0, 8);
    const minutos = Math.max(1, Math.round((Date.now() - desde) / 60000));
    // Parte del tiempo que Node estuvo ocupado. Mientras no pase del 60 o 70 %, el servidor no es el problema.
    const ocupado = Math.round(performance.eventLoopUtilization(uso).utilization * 100);
    const memoria = Math.round(process.memoryUsage.rss() / 1048576);
    const datos = {
      level: 'info',
      message: `${cuenta.peticiones} peticiones en ${minutos} min · servidor ocupado ${ocupado} % · ${memoria} MB${lista[0] ? ` · lo que más pesa: ${lista[0].ruta}` : ''}`,
      evento: 'tiempos', minutos, ...cuenta, ocupado, memoria, rutas: lista,
    };
    empezar();
    if (datos.peticiones) anotar(datos);
    return datos;
  }

  const alEmpezar = ({ request, response }) => {
    const inicio = performance.now();
    // «close» llega tanto si la respuesta terminó como si la persona se fue antes.
    response.once('close', () => apuntar(request, response, performance.now() - inicio));
  };
  canales.subscribe('http.server.request.start', alEmpezar);
  const reloj = setInterval(resumen, cadaMs);
  reloj.unref();

  return { resumen, parar() { clearInterval(reloj); canales.unsubscribe('http.server.request.start', alEmpezar); } };
}

module.exports = { medir, limpiarRuta };
