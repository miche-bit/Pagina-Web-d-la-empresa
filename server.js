// Miche Studios — servidor para Railway: archivos estáticos y documentos firmados (solicitud, presupuesto, liquidación).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const SITIO = (process.env.SITIO_URL || '').replace(/\/$/, ''); // p. ej. https://michestudios.up.railway.app
let documentos = null;
try { documentos = require('./documentos.js'); } catch (e) { console.warn('Documentos desactivados:', e.message); }
const RAIZ = path.join(__dirname, 'public');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRIMIBLE = new Set(['.html', '.css', '.js', '.svg', '.webmanifest', '.txt']);

// Cabeceras de seguridad: solo corre código de este mismo dominio
const SEGURIDAD = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/* ---------- API de documentos ---------- */
// Límite de peticiones por IP y ruta, en memoria
const contador = new Map();
function limitar(clave, max, ventanaMs) {
  const ahora = Date.now(), e = contador.get(clave) || { n: 0, desde: ahora };
  if (ahora - e.desde > ventanaMs) { e.n = 0; e.desde = ahora; }
  e.n += 1; contador.set(clave, e);
  return e.n > max;
}
setInterval(() => { const ahora = Date.now(); for (const [k, e] of contador) if (ahora - e.desde > 3600e3) contador.delete(k); }, 600e3).unref();

const ipDe = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const json = (res, codigo, datos) => { res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(datos)); };
function leerJSON(req, max = 16384) {
  return new Promise((ok, mal) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return mal(Object.assign(new Error('Formato no válido'), { codigo: 415 }));
    let tam = 0; const partes = [];
    req.on('data', (c) => { tam += c.length; if (tam > max) { mal(Object.assign(new Error('Petición demasiado grande'), { codigo: 413 })); req.destroy(); } else partes.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(partes).toString('utf8'))); } catch { mal(Object.assign(new Error('JSON no válido'), { codigo: 400 })); } });
    req.on('error', mal);
  });
}
// Las peticiones POST solo se aceptan desde la propia web
function mismoOrigen(req) {
  const origen = req.headers.origin;
  if (!origen) return false;
  try { return new URL(origen).host === req.headers.host; } catch { return false; }
}
const baseDe = (req) => SITIO || `${req.headers['x-forwarded-proto'] === 'https' || process.env.RAILWAY_ENVIRONMENT ? 'https' : 'http'}://${req.headers.host}`;

// Contraseña del panel: se compara su huella en tiempo constante
const CLAVE_ADMIN = process.env.ADMIN_CLAVE || '';
const huellaClave = (v) => crypto.createHash('sha256').update(String(v)).digest();
function claveCorrecta(v) { return CLAVE_ADMIN.length >= 12 && crypto.timingSafeEqual(huellaClave(v), huellaClave(CLAVE_ADMIN)); }

async function api(req, res, pathname) {
  const ip = ipDe(req);
  if (!documentos) return json(res, 503, { error: 'Los documentos no están disponibles en este momento.' });
  if (!mismoOrigen(req)) return json(res, 403, { error: 'Origen no permitido.' });
  try {
    if (pathname === '/api/verificar') {
      if (limitar('v:' + ip, 60, 60e3)) return json(res, 429, { error: 'Demasiadas consultas. Espera un minuto.' });
      const { codigo } = await leerJSON(req, 4096);
      return json(res, 200, documentos.verificarCodigo(codigo));
    }
    if (pathname === '/api/solicitud') {
      if (limitar('s:' + ip, 8, 10 * 60e3)) return json(res, 429, { error: 'Has generado varias solicitudes seguidas. Espera unos minutos.' });
      const entrada = await leerJSON(req);
      const { folio, pdf } = await documentos.emitir('S', entrada, baseDe(req));
      return enviarPDF(res, folio, pdf);
    }
    if (pathname === '/api/admin/documento') {
      if (!CLAVE_ADMIN) return json(res, 503, { error: 'El panel está desactivado: falta la variable ADMIN_CLAVE.' });
      // Tras 5 contraseñas incorrectas, 15 minutos de bloqueo para esa IP
      const fallos = contador.get('af:' + ip);
      if (fallos && fallos.n >= 5 && Date.now() - fallos.desde < 15 * 60e3) return json(res, 429, { error: 'Demasiados intentos fallidos. Espera 15 minutos.' });
      const entrada = await leerJSON(req, 65536);
      if (!claveCorrecta(entrada.clave)) { limitar('af:' + ip, 1e9, 15 * 60e3); return json(res, 401, { error: 'Contraseña incorrecta.' }); }
      contador.delete('af:' + ip);
      const tipo = entrada.tipo === 'L' ? 'L' : 'P';
      const { folio, pdf } = await documentos.emitir(tipo, entrada, baseDe(req));
      console.log(`Documento emitido ${folio}`);
      return enviarPDF(res, folio, pdf);
    }
    return json(res, 404, { error: 'No encontrado.' });
  } catch (e) {
    return json(res, e.codigo || 400, { error: e.codigo ? e.message : (e.message || 'Datos no válidos.') });
  }
}
function enviarPDF(res, folio, pdf) {
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${folio}.pdf"`,
    'Content-Length': pdf.length,
    'Cache-Control': 'no-store',
    'X-Folio': folio,
  });
  res.end(pdf);
}

// Lee los archivos una vez y los guarda en memoria (comprimidos) — el sitio es pequeño
const cache = new Map();
function cargar(ruta) {
  if (cache.has(ruta)) return cache.get(ruta);
  let datos;
  try {
    if (!fs.statSync(ruta).isFile()) return null;
    datos = fs.readFileSync(ruta);
  } catch {
    return null;
  }
  const ext = path.extname(ruta).toLowerCase();
  // Las páginas llevan %SITIO% donde va la dirección pública (vista previa al compartir, canonical)
  if (ext === '.html') datos = Buffer.from(datos.toString('utf8').replaceAll('%SITIO%', SITIO));
  const entrada = {
    datos,
    tipo: TIPOS[ext] || 'application/octet-stream',
    br: COMPRIMIBLE.has(ext) ? zlib.brotliCompressSync(datos) : null,
    gz: COMPRIMIBLE.has(ext) ? zlib.gzipSync(datos, { level: 9 }) : null,
    etag: '"' + require('crypto').createHash('sha1').update(datos).digest('base64').slice(0, 16) + '"',
    ext,
  };
  cache.set(ruta, entrada);
  return entrada;
}

// robots.txt y sitemap.xml se generan con la dirección pública de SITIO_URL
function archivoVirtual(texto, tipo) {
  const datos = Buffer.from(texto);
  return { datos, tipo, br: zlib.brotliCompressSync(datos), gz: zlib.gzipSync(datos, { level: 9 }),
    etag: '"' + crypto.createHash('sha1').update(datos).digest('base64').slice(0, 16) + '"', ext: '.txt' };
}
const VIRTUALES = {
  '/robots.txt': archivoVirtual(
    'User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /verificar.html\nDisallow: /api/\n' +
    (SITIO ? `\nSitemap: ${SITIO}/sitemap.xml\n` : ''), 'text/plain; charset=utf-8'),
  '/sitemap.xml': archivoVirtual(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    ['/', '/aviso-legal.html'].map(u => `  <url><loc>${SITIO}${u}</loc></url>`).join('\n') + '\n</urlset>\n',
    'application/xml; charset=utf-8'),
};

const servidor = http.createServer((req, res) => {
  for (const [k, v] of Object.entries(SEGURIDAD)) res.setHeader(k, v);

  if (req.method === 'POST' && req.url.startsWith('/api/')) {
    let p; try { p = new URL(req.url, 'http://x').pathname; } catch { p = ''; }
    return api(req, res, p);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Método no permitido');
  }

  // Ruta segura: nada de salir de /public con "../"
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Petición inválida');
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const ruta = path.normalize(path.join(RAIZ, pathname));
  if (!ruta.startsWith(RAIZ + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Prohibido');
  }

  const archivo = VIRTUALES[pathname] || cargar(ruta);
  if (!archivo) {
    const pagina404 = cargar(path.join(RAIZ, '404.html'));
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(req.method === 'HEAD' || !pagina404 ? undefined : pagina404.datos);
  }

  if (/\/(admin|verificar)\.html$/.test(pathname)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const cabeceras = {
    'Content-Type': archivo.tipo,
    ETag: archivo.etag,
    Vary: 'Accept-Encoding',
    // HTML siempre fresco; fuentes e íconos se guardan un año en el navegador
    'Cache-Control': archivo.ext === '.html' ? 'no-cache' : archivo.ext === '.woff2' || archivo.ext === '.png' || archivo.ext === '.ico' ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
  };
  if (req.headers['if-none-match'] === archivo.etag) {
    res.writeHead(304, cabeceras);
    return res.end();
  }
  const acepta = req.headers['accept-encoding'] || '';
  let cuerpo = archivo.datos;
  if (archivo.br && /\bbr\b/.test(acepta)) { cuerpo = archivo.br; cabeceras['Content-Encoding'] = 'br'; }
  else if (archivo.gz && /\bgzip\b/.test(acepta)) { cuerpo = archivo.gz; cabeceras['Content-Encoding'] = 'gzip'; }
  cabeceras['Content-Length'] = cuerpo.length;
  res.writeHead(200, cabeceras);
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
});

servidor.listen(PORT, () => console.log(`Miche Studios en http://localhost:${PORT}`));
