// Los archivos de la web: se comprimen una sola vez y el teléfono no vuelve a bajar lo que no cambió.
//  - Código y estilos llevan su huella en la dirección (?v=…): se guardan un año y, si cambian, cambia la dirección.
//  - Las letras, un año. Las imágenes de la propia web, un día.
//  - Las páginas se preguntan siempre, pero si siguen igual el servidor contesta «304» y no manda nada.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream');

const SE_COMPRIME = /^(text\/|application\/(json|manifest|xml|javascript)|image\/svg)/;
const UN_ANO = 'public, max-age=31536000, immutable';
const UN_DIA = 'public, max-age=86400';
const IMAGENES = new Set(['.png', '.jpg', '.webp', '.avif', '.ico', '.svg']);
const huella = (datos) => crypto.createHash('sha256').update(datos).digest('hex').slice(0, 12);

/** Lo que entiende el navegador, de más pequeño a más grande. «br;q=0» quiere decir que no lo quiere. */
function mejorFormato(req) {
  const acepta = String(req.headers['accept-encoding'] || '').toLowerCase().split(',').map((x) => x.trim())
    .filter((x) => !/;\s*q=0(\.0*)?$/.test(x)).map((x) => x.split(';')[0].trim());
  return acepta.includes('br') ? 'br' : acepta.includes('gzip') ? 'gzip' : '';
}
const comprimir = (datos, formato, calidad) => (formato === 'br'
  ? zlib.brotliCompressSync(datos, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: calidad, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: datos.length } })
  : zlib.gzipSync(datos, { level: Math.min(9, calidad) }));

const yaLoTiene = (req, etag) => String(req.headers['if-none-match'] || '').split(',').some((x) => x.trim().replace(/^W\//, '') === etag);

/**
 * Contesta con un texto (página, datos…), comprimido si compensa.
 * `guardado`: donde recordar la versión comprimida para no repetir el trabajo.
 */
function responder(req, res, estado, cabeceras, datos, { etag = '', guardado = null, calidad = 5 } = {}) {
  const c = { ...cabeceras };
  if (etag) c.ETag = etag;
  if (etag && estado === 200 && yaLoTiene(req, etag)) { delete c['Content-Type']; res.writeHead(304, c); return res.end(); }
  let cuerpo = datos;
  if (datos.length > 1000 && SE_COMPRIME.test(String(cabeceras['Content-Type']))) {
    c.Vary = [res.getHeader('Vary'), 'Accept-Encoding'].filter(Boolean).join(', ');
    const formato = mejorFormato(req);
    if (formato) {
      cuerpo = (guardado && guardado[formato]) || comprimir(datos, formato, calidad);
      if (guardado) guardado[formato] = cuerpo;
      c['Content-Encoding'] = formato;
    }
  }
  c['Content-Length'] = cuerpo.length;
  res.writeHead(estado, c);
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
}

function crear({ carpeta, tipos }) {
  const memoria = new Map();   // archivo → contenido, huella y versiones comprimidas
  const paginas = new Map();   // página ya armada para cada dirección pública

  /** Lee un archivo de la web. Si no cambió desde la última vez, sale de la memoria. */
  function leer(rel) {
    const archivo = path.join(carpeta, rel);
    let st; try { st = fs.statSync(archivo); } catch { return null; }
    if (!st.isFile()) return null;
    const antes = memoria.get(rel);
    if (antes && antes.mtimeMs === st.mtimeMs && antes.size === st.size) return antes;
    const datos = fs.readFileSync(archivo);
    const ahora = { mtimeMs: st.mtimeMs, size: st.size, datos, huella: huella(datos), guardado: {} };
    memoria.set(rel, ahora);
    return ahora;
  }

  /** «inicio.js» → «inicio.js?v=3f9c…», para que el teléfono baje lo nuevo en cuanto se publica. */
  const conVersion = (html) => html.replace(/\b(href|src|data-modulo)="((?:\.?\/)?[^":?]+\.(?:css|js))"/g, (todo, atributo, dir) => {
    const a = leer(dir.replace(/^\.?\/?/, '/')); return a ? `${atributo}="${dir}?v=${a.huella}"` : todo;
  });

  /** Una página. `armar` le pone la cabecera; el resultado se recuerda mientras no cambie nada. */
  function pagina(req, res, { rel, estado = 200, clave = '', armar, cabeceras = {} }) {
    const a = leer(rel);
    if (!a) return false;
    const cuerpo = conVersion(armar(a.datos.toString('utf8')));
    const etag = `"${huella(cuerpo)}"`; const k = `${rel}|${clave}`;
    let p = paginas.get(k);
    if (!p || p.etag !== etag) { p = { etag, datos: Buffer.from(cuerpo), guardado: {} }; if (paginas.size > 40) paginas.clear(); paginas.set(k, p); }
    responder(req, res, estado, { 'Content-Type': tipos['.html'], 'Cache-Control': 'no-cache', ...cabeceras }, p.datos, { etag: p.etag, guardado: p.guardado, calidad: 9 });
    return true;
  }

  /** Estilos, código, letras e iconos. */
  function archivo(req, res, rel, version) {
    const a = leer(rel);
    if (!a) return false;
    const ext = path.extname(rel);
    const cache = ext === '.woff2' || version === a.huella ? UN_ANO : IMAGENES.has(ext) ? UN_DIA : 'no-cache';
    responder(req, res, 200, { 'Content-Type': tipos[ext] || 'application/octet-stream', 'Cache-Control': cache }, a.datos, { etag: `"${a.huella}"`, guardado: a.guardado, calidad: 11 });
    return true;
  }

  /** Deja listo lo que pide la portada, para que la primera visita no espere a la compresión. */
  function preparar(lista) {
    for (const rel of lista) {
      const a = leer(rel); if (!a) continue;
      for (const f of ['br', 'gzip']) a.guardado[f] ||= comprimir(a.datos, f, 11);
    }
  }

  return { pagina, archivo, preparar, leer };
}

/** Un archivo grande, desde el disco. Con `pipeline`, si la persona corta la descarga el archivo se cierra solo. */
function mandarDelDisco(req, res, ruta, cabeceras) {
  res.writeHead(200, cabeceras);
  if (req.method === 'HEAD') return res.end();
  pipeline(fs.createReadStream(ruta), res, () => {});
}

module.exports = { crear, responder, mandarDelDisco, huella, UN_ANO };
