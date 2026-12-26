// Miche Studios — servidor para Railway: la web y los documentos firmados (solicitud, presupuesto, liquidación).
'use strict';
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const estaticos = require('./estaticos');
const documentos = require('./documentos');
const { medir } = require('./tiempos');

const PORT = process.env.PORT || 3000;
const EN_RAILWAY = !!process.env.RAILWAY_ENVIRONMENT;
const SITIO = (process.env.SITIO_URL || '').replace(/\/$/, ''); // p. ej. https://michestudios.up.railway.app
const PUBLICA = path.join(__dirname, 'public');

/** Una línea JSON por suceso: Railway la entiende y deja buscar por campo. Sin datos de clientes. */
const anotar = (level, message, datos = {}) => console.log(JSON.stringify({ level, message, ...datos }));

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

// Cabeceras de seguridad: solo corre código de este mismo dominio
const SEGURIDAD = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
    "connect-src 'self'", "media-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/* ---------- Quién llama y cuántas veces ---------- */
const contador = new Map();
function limitar(clave, max, ventanaMs) {
  const ahora = Date.now(), e = contador.get(clave) || { n: 0, desde: ahora };
  if (ahora - e.desde > ventanaMs) { e.n = 0; e.desde = ahora; }
  e.n += 1; contador.set(clave, e);
  return e.n > max;
}
setInterval(() => { const ahora = Date.now(); for (const [k, e] of contador) if (ahora - e.desde > 3600e3) contador.delete(k); }, 600e3).unref();

/**
 * La IP de la visita. Railway la escribe en X-Real-IP y descarta la que mande el navegador.
 * X-Forwarded-For no sirve para limitar: fuera de Railway cualquiera la inventa y así se saltaba el bloqueo del panel.
 */
const ipDe = (req) => (EN_RAILWAY && String(req.headers['x-real-ip'] || '').trim()) || req.socket.remoteAddress || '';

// Las peticiones POST solo se aceptan desde la propia web
function mismoOrigen(req) {
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
}
const baseDe = (req) => SITIO || `${req.headers['x-forwarded-proto'] === 'https' || EN_RAILWAY ? 'https' : 'http'}://${req.headers.host}`;

/* ---------- API de documentos ---------- */
const json = (res, codigo, datos) => estaticos.responder(res.req, res, codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(codigo === 413 ? { Connection: 'close' } : {}) }, Buffer.from(JSON.stringify(datos)));
const fallo = (codigo, mensaje) => Object.assign(new Error(mensaje), { codigo });

async function leerJSON(req, max = 16384) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw fallo(415, 'Formato no válido.');
  if (Number(req.headers['content-length'] || 0) > max) throw fallo(413, 'La petición es demasiado grande.');
  let tam = 0; const partes = [];
  for await (const c of req) {
    tam += c.length;
    if (tam > max) throw fallo(413, 'La petición es demasiado grande.');
    partes.push(c);
  }
  let datos; try { datos = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { throw fallo(400, 'JSON no válido.'); }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw fallo(400, 'JSON no válido.');
  return datos;
}

// Contraseña del panel: se compara su huella en tiempo constante
const CLAVE_ADMIN = process.env.ADMIN_CLAVE || '';
const huellaClave = (v) => crypto.createHash('sha256').update(String(v)).digest();
const claveCorrecta = (v) => CLAVE_ADMIN.length >= 12 && crypto.timingSafeEqual(huellaClave(v), huellaClave(CLAVE_ADMIN));

const RUTAS = {
  async '/api/verificar'(req, res, ip) {
    if (limitar('v:' + ip, 60, 60e3)) throw fallo(429, 'Demasiadas consultas. Espera un minuto.');
    json(res, 200, documentos.verificarCodigo((await leerJSON(req, 4096)).codigo));
  },
  async '/api/solicitud'(req, res, ip) {
    if (limitar('s:' + ip, 8, 10 * 60e3)) throw fallo(429, 'Has generado varias solicitudes seguidas. Espera unos minutos.');
    enviarPDF(res, await documentos.emitir('S', await leerJSON(req), baseDe(req)));
  },
  async '/api/admin/documento'(req, res, ip) {
    if (!CLAVE_ADMIN) throw fallo(503, 'El panel está desactivado: falta la variable ADMIN_CLAVE.');
    // Tras 5 contraseñas incorrectas, 15 minutos de bloqueo para esa IP
    const fallos = contador.get('af:' + ip);
    if (fallos && fallos.n >= 5 && Date.now() - fallos.desde < 15 * 60e3) throw fallo(429, 'Demasiados intentos fallidos. Espera 15 minutos.');
    const entrada = await leerJSON(req, 65536);
    if (!claveCorrecta(entrada.clave)) {
      limitar('af:' + ip, Infinity, 15 * 60e3);
      anotar('warn', 'Contraseña incorrecta en el panel de documentos', { evento: 'panel_clave_incorrecta' });
      throw fallo(401, 'Contraseña incorrecta.');
    }
    contador.delete('af:' + ip);
    enviarPDF(res, await documentos.emitir(entrada.tipo === 'L' ? 'L' : 'P', entrada, baseDe(req)));
  },
};

function enviarPDF(res, { folio, pdf }) {
  anotar('info', `Documento emitido ${folio}`, { evento: 'documento', folio });
  res.writeHead(200, {
    'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${folio}.pdf"`,
    'Content-Length': pdf.length, 'Cache-Control': 'no-store', 'X-Folio': folio,
  });
  res.end(pdf);
}

async function api(req, res, ruta) {
  try {
    if (!mismoOrigen(req)) throw fallo(403, 'Origen no permitido.');
    if (!Object.hasOwn(RUTAS, ruta)) throw fallo(404, 'No encontrado.');
    await RUTAS[ruta](req, res, ipDe(req));
  } catch (e) {
    // Los avisos que son para la persona llevan código. Lo demás es un fallo nuestro: va al registro, no a la pantalla.
    if (!e.codigo) anotar('error', `${ruta}: ${e.message}`, { evento: 'error_api', ruta, detalle: e.stack });
    if (!res.headersSent) json(res, e.codigo || 500, { error: e.codigo ? e.message : 'No se pudo generar el documento. Inténtalo de nuevo en un momento.' });
  }
}

/* ---------- Páginas y archivos ---------- */
const web = estaticos.crear({ carpeta: PUBLICA, tipos: TIPOS });
web.preparar(['/estilos.css', '/app.js', '/sello3d.js', '/proyectos.js', '/ojo3d.js']);
// Las páginas llevan %SITIO% donde va la dirección pública (vista previa al compartir, canonical)
const pagina = (req, res, rel, estado = 200) => web.pagina(req, res, { rel, estado, armar: (html) => html.replaceAll('%SITIO%', SITIO) });

const VIRTUALES = {
  '/robots.txt': ['text/plain; charset=utf-8', `User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /verificar.html\nDisallow: /api/\n${SITIO ? `\nSitemap: ${SITIO}/sitemap.xml\n` : ''}`],
  '/sitemap.xml': ['application/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/aviso-legal.html'].map((u) => `  <url><loc>${SITIO}${u}</loc></url>`).join('\n')}\n</urlset>\n`],
};

function servir(req, res) {
  for (const [k, v] of Object.entries(SEGURIDAD)) res.setHeader(k, v);
  let url, ruta;
  try { url = new URL(req.url, 'http://x'); ruta = decodeURIComponent(url.pathname); } catch { return texto(res, 400, 'Petición inválida'); }
  if (req.method === 'POST' && ruta.startsWith('/api/')) return api(req, res, ruta);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return texto(res, 405, 'Método no permitido'); }
  if (ruta === '/salud') return json(res, 200, { ok: true });
  if (Object.hasOwn(VIRTUALES, ruta)) {
    const [tipo, cuerpo] = VIRTUALES[ruta];
    return estaticos.responder(req, res, 200, { 'Content-Type': tipo, 'Cache-Control': 'public, max-age=3600' }, Buffer.from(cuerpo));
  }
  // Nada de salir de public/ con «../», ni de leer archivos ocultos
  const rel = path.posix.normalize(ruta.endsWith('/') ? `${ruta}index.html` : ruta);
  const archivo = path.resolve(PUBLICA, `.${rel}`);
  if (ruta.includes('\0') || !archivo.startsWith(PUBLICA + path.sep) || path.basename(rel).startsWith('.')) return pagina(req, res, '/404.html', 404);
  if (/^\/(admin|verificar)\.html$/.test(rel)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (rel.endsWith('.html') ? pagina(req, res, rel) : web.archivo(req, res, rel, url.searchParams.get('v'))) return undefined;
  return pagina(req, res, '/404.html', 404);
}
function texto(res, estado, cuerpo) { res.writeHead(estado, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(cuerpo); }

const servidor = http.createServer((req, res) => {
  try { servir(req, res); } catch (e) {
    anotar('error', `${req.method}: ${e.message}`, { evento: 'error', detalle: e.stack });
    if (!res.headersSent) texto(res, 500, 'Error del servidor. Inténtalo de nuevo.');
  }
});
servidor.requestTimeout = 30_000;
servidor.headersTimeout = 15_000;
servidor.keepAliveTimeout = 65_000;
medir();
servidor.listen(PORT, () => { const { port } = servidor.address(); anotar('info', `Miche Studios en http://localhost:${port}`, { evento: 'arranque', puerto: port }); });

// Railway avisa antes de cambiar de versión: se termina lo que está en marcha y se cierra
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { servidor.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });

module.exports = { servidor };
