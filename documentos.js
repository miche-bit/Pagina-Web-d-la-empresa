// Miche Studios — documentos firmados: solicitud, presupuesto y orden de servicio, liquidación final.
// Cada documento lleva un folio único y una firma Ed25519 hecha con la clave privada del servidor.
// El QR lleva a /verificar.html, que comprueba la firma: cualquier cambio en importes, fechas
// o nombres la invalida. Los precios se calculan aquí, nunca se toman del navegador.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const qrcodeMod = require('qrcode-generator');
const qrcode = qrcodeMod.default || qrcodeMod;
const { zonaCuba } = require('./hora-cuba');

/** Un dato que la persona puede corregir: el mensaje se le enseña tal cual. Cualquier otro error es nuestro y se queda en el registro. */
class DatoNoValido extends Error { constructor(mensaje) { super(mensaje); this.codigo = 400; } }

/** El día y la hora que marca el reloj en Cuba: una solicitud de las nueve de la noche es de hoy, no de mañana. */
function ahoraEnCuba(momento = new Date()) {
  const [fecha, hora] = momento.toLocaleString('sv-SE', { timeZone: zonaCuba(momento) }).split(' ');
  return { fecha, hora: hora.slice(0, 5) };
}

/* ---------- Catálogo: la única fuente de precios válida ---------- */
const CATALOGO = {
  base: {
    landing: { nombre: 'Landing page', precio: 90, dias: [5, 7] },
    web: { nombre: 'Web para negocio', precio: 180, dias: [10, 14] },
    tienda: { nombre: 'Tienda en línea', precio: 350, dias: [21, 28] },
    app: { nombre: 'Aplicación web a medida', precio: 600, dias: [28, 56] },
  },
  extras: {
    'Sección adicional': { precio: 25, dias: 2 },
    'Panel para editar contenido': { precio: 60, dias: 4, incluido: ['tienda', 'app'] },
    'Cuentas de usuario': { precio: 70, dias: 4, incluido: ['app'] },
    'Pagos en línea': { precio: 80, dias: 4 },
    'Reservas y citas': { precio: 90, dias: 5 },
    'Segundo idioma': { precio: 50, dias: 3 },
    'Blog': { precio: 45, dias: 3 },
  },
  mantenimiento: 20,
  recargoVip: 0.3,
  reduccionVip: 0.5,
};

const textoPlazo = (min, max) => {
  if (max <= 14) return `de ${min} a ${max} días`;
  const a = Math.max(1, Math.round(min / 7)), b = Math.max(a + 1, Math.ceil(max / 7));
  return `de ${a} a ${b} semanas`;
};

// Misma lógica que el cotizador de la web, pero aquí es la que vale
function calcular({ base, extras = [], mant = false, vip = false }) {
  const b = Object.hasOwn(CATALOGO.base, base) && CATALOGO.base[base];
  if (!b) throw new DatoNoValido('Tipo de proyecto no válido');
  const lineas = [{ concepto: b.nombre, detalle: 'Servicio principal', importe: b.precio }];
  let [min, max] = b.dias;
  for (const nombre of [...new Set(extras)]) {
    const ex = Object.hasOwn(CATALOGO.extras, nombre) && CATALOGO.extras[nombre];
    if (!ex) throw new DatoNoValido('Función no válida');
    if ((ex.incluido || []).includes(base)) continue;
    lineas.push({ concepto: nombre, detalle: 'Función adicional', importe: ex.precio });
    min += Math.ceil(ex.dias / 2); max += ex.dias;
  }
  const subtotal = lineas.reduce((s, l) => s + l.importe, 0);
  const recargo = vip ? Math.round(subtotal * CATALOGO.recargoVip) : 0;
  if (vip) { min = Math.max(2, Math.ceil(min * CATALOGO.reduccionVip)); max = Math.max(min + 1, Math.ceil(max * CATALOGO.reduccionVip)); }
  const total = subtotal + recargo;
  const cuota = mant ? Math.round(CATALOGO.mantenimiento * (vip ? 1 + CATALOGO.recargoVip : 1)) : 0;
  return { lineas, subtotal, recargo, total, inicial: Math.ceil(total / 2), cuota, vip: !!vip, plazo: textoPlazo(min, max) };
}

/* ---------- Claves y firma ---------- */
let privada, publica, claveTemporal = false;
(function cargarClave() {
  const v = (process.env.FIRMA_CLAVE_PRIVADA || '').trim();
  if (v) {
    try {
      privada = v.includes('BEGIN')
        ? crypto.createPrivateKey(v.replace(/\\n/g, '\n'))
        : crypto.createPrivateKey({ key: Buffer.from(v, 'base64'), format: 'der', type: 'pkcs8' });
    } catch {
      // Mejor no arrancar que firmar documentos que después no se puedan comprobar
      console.error('ERROR: FIRMA_CLAVE_PRIVADA no es una clave válida. Cópiala entera, o genera otra con «npm run claves».');
      process.exit(1);
    }
  } else {
    // Sin clave configurada: una temporal. Los documentos dejan de verificarse al reiniciar.
    privada = crypto.generateKeyPairSync('ed25519').privateKey;
    claveTemporal = true;
    console.warn('AVISO: falta FIRMA_CLAVE_PRIVADA. Se usa una clave temporal; configúrala en Railway antes de emitir documentos reales.');
  }
  publica = crypto.createPublicKey(privada);
})();

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const desdeB64u = (s) => Buffer.from(String(s), 'base64url');

// Folio: prefijo, fecha y cinco caracteres sin letras confusas (sin I, L, O, U)
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function nuevoFolio(tipo) {
  const bytes = crypto.randomBytes(5), fecha = hoy().slice(2).replaceAll('-', '');
  return `MS-${tipo}-${fecha}-${[...bytes].map((x) => ALFABETO[x & 31]).join('')}`;
}

// Lo que se firma: los datos que un cliente necesita comprobar, más la huella de todo el documento
function codigoVerificacion(doc) {
  const huella = crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex').slice(0, 16);
  const datos = [1, doc.tipo, doc.folio, doc.fecha, doc.cliente.nombre, doc.total, doc.importe2, doc.fecha2 || '', huella];
  const bytes = Buffer.from(JSON.stringify(datos), 'utf8');
  return { codigo: `${b64u(bytes)}.${b64u(crypto.sign(null, bytes, privada))}`, huella };
}

function verificarCodigo(codigo) {
  const [d, s] = String(codigo || '').trim().replace(/^#/, '').split('.');
  if (!d || !s || d.length > 1200 || s.length > 200) return { valido: false };
  let ok = false;
  try { ok = crypto.verify(null, desdeB64u(d), publica, desdeB64u(s)); } catch { ok = false; }
  if (!ok) return { valido: false };
  const [, tipo, folio, fecha, cliente, total, importe2, fecha2, huella] = JSON.parse(desdeB64u(d).toString('utf8'));
  return { valido: true, tipo, folio, fecha, cliente, total, importe2, fecha2, huella, temporal: claveTemporal };
}

/* ---------- Composición del PDF ---------- */
const MARCA = JSON.parse(fs.readFileSync(path.join(__dirname, 'documentos-marca.json'), 'utf8'));
const C = {
  tinta: rgb(27 / 255, 26 / 255, 23 / 255), rojo: rgb(215 / 255, 57 / 255, 43 / 255), rojoHondo: rgb(163 / 255, 36 / 255, 24 / 255),
  gris: rgb(0.36, 0.34, 0.3), linea: rgb(0.82, 0.78, 0.71), suave: rgb(0.97, 0.95, 0.92), blanco: rgb(1, 1, 1),
};
const EMISOR = {
  marca: 'Miche Studios',
  titular: process.env.EMISOR_TITULAR || 'Julio César',
  registro: process.env.EMISOR_REGISTRO || '',
  lugar: process.env.EMISOR_LUGAR || 'Guantánamo, Cuba',
  whatsapp: '+53 5563 3280',
  instagram: '@jc___michel',
};
const usd = (n) => { const v = Number(n), d = Number.isInteger(v) ? 0 : 2; return `${v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true })} USD`; };
const fechaLarga = (iso) => {
  if (!iso) return '';
  const [a, m, d] = iso.split('-').map(Number);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${d} de ${meses[m - 1]} de ${a}`;
};

// Las fuentes estándar del PDF usan WinAnsi: se sustituye lo que no se puede escribir
const WIN = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const ansi = (s) => String(s ?? '').replace(/\s+/g, ' ').split('').map((c) => {
  const n = c.codePointAt(0);
  return (n >= 32 && n <= 126) || (n >= 160 && n <= 255) || WIN.has(c) ? c : '?';
}).join('');

function partirLineas(texto, fuente, tam, ancho) {
  const salida = [];
  for (const parrafo of String(texto).split('\n')) {
    let linea = '';
    for (const palabra of ansi(parrafo).split(' ')) {
      const prueba = linea ? linea + ' ' + palabra : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) linea = prueba;
      else { if (linea) salida.push(linea); linea = palabra; }
    }
    salida.push(linea);
  }
  return salida;
}

async function crearPDF(doc, urlVerificacion) {
  const pdf = await PDFDocument.create();
  const titulo = { S: 'Solicitud de presupuesto', P: 'Presupuesto y orden de servicio', L: 'Liquidación final' }[doc.tipo];
  pdf.setTitle(`${titulo} ${doc.folio}`);
  pdf.setAuthor(`${EMISOR.marca} (${EMISOR.titular})`);
  pdf.setSubject(`${titulo} para ${ansi(doc.cliente.nombre)}`);
  pdf.setCreator('Miche Studios');
  pdf.setProducer('Miche Studios — documento firmado');
  pdf.setCreationDate(new Date());

  const F = {
    serif: await pdf.embedFont(StandardFonts.TimesRoman),
    serifB: await pdf.embedFont(StandardFonts.TimesRomanBold),
    serifI: await pdf.embedFont(StandardFonts.TimesRomanItalic),
    sans: await pdf.embedFont(StandardFonts.Helvetica),
    sansB: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const W = 595.28, H = 841.89, M = 50, ANCHO = W - 2 * M;
  const paginas = [];
  let pg, y;

  const sello = (p, x, yTop, tam, colorSello = C.rojo, fondo = C.blanco, opacidad = 1) => {
    const s = tam / 100, colores = [colorSello, fondo, colorSello, fondo];
    MARCA.sello.forEach((d, i) => p.drawSvgPath(d, { x, y: yTop, scale: s, color: colores[i], opacity: opacidad, borderWidth: 0 }));
  };
  const fondoSeguridad = (p) => {
    // Marca de agua: el sello grande y girado
    const s = 3.4;
    MARCA.sello.forEach((d, i) => { if (i % 2 === 0) p.drawSvgPath(d, { x: W / 2 - 50 * s + 40, y: H / 2 + 50 * s - 10, scale: s, color: C.rojo, opacity: 0.035, rotate: degrees(-12) }); });
    // Microtexto en diagonal con el folio: al fotocopiar o editar se emborrona
    const micro = ansi(`MICHE STUDIOS DOCUMENTO ORIGINAL ${doc.folio} `).repeat(14);
    for (let i = -14; i < 22; i++) p.drawText(micro, { x: -120, y: i * 46, size: 4.2, font: F.sans, color: C.rojo, opacity: 0.075, rotate: degrees(32) });
    // Banda de guilloche arriba: varias ondas desfasadas
    for (let k = 0; k < 6; k++) {
      let d = '';
      for (let x = 0; x <= W; x += 4) {
        const yy = 6 + 4 * Math.sin(x / 18 + k * 1.05) + 2 * Math.sin(x / 7 + k * 0.6);
        d += (x === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + yy.toFixed(2) + ' ';
      }
      p.drawSvgPath(d, { x: 0, y: H - 4, borderColor: k % 2 ? C.rojo : C.rojoHondo, borderWidth: 0.35, borderOpacity: 0.55 });
    }
  };
  const nuevaPagina = () => {
    pg = pdf.addPage([W, H]);
    paginas.push(pg);
    fondoSeguridad(pg);
    if (paginas.length > 1) {
      pg.drawText(ansi(`${titulo} ${doc.folio}`), { x: M, y: H - 40, size: 8.5, font: F.sans, color: C.gris });
      y = H - 64;
    }
  };
  const asegurar = (alto) => { if (y - alto < 92) nuevaPagina(); };
  const texto = (t, { x = M, tam = 10, fuente = F.serif, color = C.tinta, ancho = ANCHO, interlinea = 1.38 } = {}) => {
    for (const l of partirLineas(t, fuente, tam, ancho)) {
      asegurar(tam * interlinea);
      pg.drawText(l, { x, y: y - tam, size: tam, font: fuente, color });
      y -= tam * interlinea;
    }
  };
  const derecha = (t, xDer, yy, tam, fuente, color = C.tinta) => pg.drawText(ansi(t), { x: xDer - fuente.widthOfTextAtSize(ansi(t), tam), y: yy, size: tam, font: fuente, color });
  const tituloSeccion = (t) => {
    asegurar(80); // el título nunca queda solo al pie de la página
    y -= 14;
    pg.drawText(ansi(t), { x: M, y: y - 11, size: 11.5, font: F.serifB, color: C.tinta });
    y -= 18;
    pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: C.rojo });
    y -= 8;
  };

  /* Cabecera */
  nuevaPagina();
  // El logotipo completo con sus proporciones: sello, letras y ".studios" comparten el mismo origen
  const ESC = 0.34;
  sello(pg, M, H - 36, 100 * ESC);
  pg.drawSvgPath(MARCA.letras, { x: M, y: H - 36, scale: ESC, color: C.tinta });
  pg.drawSvgPath(MARCA.studios, { x: M, y: H - 36, scale: ESC, color: C.tinta });
  pg.drawText(ansi(`${EMISOR.titular}${EMISOR.registro ? ', ' + EMISOR.registro : ''}`), { x: M, y: H - 88, size: 8.5, font: F.sans, color: C.gris });
  pg.drawText(ansi(`${EMISOR.lugar}  |  WhatsApp ${EMISOR.whatsapp}  |  Instagram ${EMISOR.instagram}`), { x: M, y: H - 99, size: 8.5, font: F.sans, color: C.gris });

  // QR de verificación arriba a la derecha
  const qr = qrcode(0, 'M');
  qr.addData(urlVerificacion);
  qr.make();
  const n = qr.getModuleCount(), lado = 92, mod = lado / n, qx = W - M - lado, qyTop = H - 34;
  const margen = 4 * mod; // zona de silencio de 4 módulos, como pide el estándar QR
  pg.drawRectangle({ x: qx - margen, y: qyTop - lado - margen, width: lado + 2 * margen, height: lado + 2 * margen, color: C.blanco });
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) pg.drawRectangle({ x: qx + c * mod, y: qyTop - (r + 1) * mod, width: mod + 0.05, height: mod + 0.05, color: C.tinta });
  derecha('Escanea para verificar', W - M, qyTop - lado - margen - 9, 7.5, F.sans, C.gris);

  y = H - 128;
  pg.drawText(ansi(titulo), { x: M, y: y - 24, size: 24, font: F.serifB, color: C.tinta });
  y -= 40;
  const meta = [`Folio ${doc.folio}`, `Fecha de emisión: ${fechaLarga(doc.fecha)}`];
  if (doc.referencia) meta.push(`Referencia: ${doc.referencia}`);
  pg.drawText(ansi(meta.join('   |   ')), { x: M, y: y - 9, size: 9, font: F.sans, color: C.rojoHondo });
  y -= 24;

  /* Partes */
  const col = (ANCHO - 20) / 2, yPartes = y;
  const bloque = (x, etiqueta, filas) => {
    let yy = yPartes;
    pg.drawText(ansi(etiqueta), { x, y: yy - 8, size: 7.5, font: F.sansB, color: C.rojoHondo });
    yy -= 20;
    for (const [i, f] of filas.filter(Boolean).entries()) {
      for (const l of partirLineas(f, i === 0 ? F.serifB : F.serif, i === 0 ? 11 : 9.5, col)) {
        pg.drawText(l, { x, y: yy - 10, size: i === 0 ? 11 : 9.5, font: i === 0 ? F.serifB : F.serif, color: C.tinta });
        yy -= i === 0 ? 15 : 13;
      }
    }
    return yy;
  };
  const cli = doc.cliente;
  const y1 = bloque(M, 'EMITIDO POR', [EMISOR.marca, `Titular: ${EMISOR.titular}`, EMISOR.registro, EMISOR.lugar, `WhatsApp ${EMISOR.whatsapp}`]);
  const y2 = bloque(M + col + 20, 'CLIENTE', [cli.nombre, cli.negocio, cli.lugar, cli.correo, cli.tel && `Tel. ${cli.tel}`]);
  y = Math.min(y1, y2) - 6;

  /* Conceptos */
  tituloSeccion({ S: 'Servicios solicitados', P: 'Servicios contratados', L: 'Resumen del proyecto' }[doc.tipo]);
  const xImp = W - M;
  pg.drawText('CONCEPTO', { x: M, y: y - 8, size: 7.5, font: F.sansB, color: C.gris });
  derecha('IMPORTE', xImp, y - 8, 7.5, F.sansB, C.gris);
  y -= 16;
  for (const l of doc.lineas) {
    const filas = partirLineas(l.concepto, F.serif, 10.5, ANCHO - 120);
    asegurar(filas.length * 14 + (l.detalle ? 12 : 0) + 8);
    filas.forEach((f, i) => { pg.drawText(f, { x: M, y: y - 11 - i * 14, size: 10.5, font: F.serif, color: C.tinta }); });
    derecha(usd(l.importe), xImp, y - 11, 10.5, F.serif);
    y -= filas.length * 14;
    if (l.detalle) { pg.drawText(ansi(l.detalle), { x: M, y: y - 8, size: 8.5, font: F.serifI, color: C.gris }); y -= 12; }
    y -= 5;
    pg.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: C.linea });
    y -= 4;
  }
  const filaTotal = (etq, valor, fuerte = false) => {
    asegurar(20);
    y -= fuerte ? 20 : 15;
    derecha(etq, xImp - 110, y, fuerte ? 11.5 : 10, fuerte ? F.serifB : F.serif, fuerte ? C.tinta : C.gris);
    derecha(valor, xImp, y, fuerte ? 13 : 10, fuerte ? F.serifB : F.serif);
  };
  filaTotal('Subtotal', usd(doc.subtotal));
  if (doc.recargo) filaTotal('Servicio VIP (+30 %)', usd(doc.recargo));
  if (doc.ajustes) for (const a of doc.ajustes) filaTotal(a.concepto, usd(a.importe));
  filaTotal(doc.tipo === 'S' ? 'Precio de partida' : 'Total del proyecto', usd(doc.total), true);
  y -= 10;

  /* Recuadro de pagos */
  const recuadro = (filas, nota) => {
    const alto = 24 + filas.length * 18 + (nota ? 16 : 0);
    asegurar(alto + 10);
    pg.drawRectangle({ x: M, y: y - alto, width: ANCHO, height: alto, color: C.suave, borderColor: C.rojo, borderWidth: 0.8 });
    pg.drawRectangle({ x: M, y: y - alto, width: 4, height: alto, color: C.rojo });
    let yy = y - 22;
    for (const [etq, valor, fuerte] of filas) {
      pg.drawText(ansi(etq), { x: M + 18, y: yy, size: fuerte ? 11 : 10, font: fuerte ? F.serifB : F.serif, color: C.tinta });
      derecha(valor, W - M - 14, yy, fuerte ? 12 : 10, fuerte ? F.serifB : F.serif);
      yy -= 18;
    }
    if (nota) pg.drawText(ansi(nota), { x: M + 18, y: yy + 2, size: 8.5, font: F.serifI, color: C.gris });
    y -= alto + 8;
  };
  tituloSeccion('Pagos y plazos');
  recuadro(doc.pagos, doc.notaPagos);
  for (const l of doc.datosPlazo || []) texto(l, { tam: 10 });

  if (doc.descripcion) { tituloSeccion('Descripción del proyecto'); texto(doc.descripcion, { tam: 10 }); }
  if (doc.extrasTexto) for (const l of doc.extrasTexto) texto(l, { tam: 9.5, color: C.gris });

  /* Condiciones */
  tituloSeccion(doc.tipo === 'S' ? 'Condiciones de esta estimación' : 'Condiciones');
  doc.condiciones.forEach((c, i) => {
    asegurar(26);
    const [cab, ...resto] = c.split(':');
    const lineas = partirLineas(`${i + 1}. ${cab}:${resto.join(':')}`, F.serif, 9, ANCHO);
    lineas.forEach((l, k) => {
      asegurar(12.5);
      if (k === 0) {
        const pre = ansi(`${i + 1}. ${cab}:`), wPre = F.serifB.widthOfTextAtSize(pre, 9);
        pg.drawText(pre, { x: M, y: y - 9, size: 9, font: F.serifB, color: C.tinta });
        pg.drawText(l.slice(pre.length), { x: M + wPre, y: y - 9, size: 9, font: F.serif, color: C.tinta });
      } else pg.drawText(l, { x: M, y: y - 9, size: 9, font: F.serif, color: C.tinta });
      y -= 12.5;
    });
    y -= 4;
  });

  /* Firmas */
  if (doc.firmas) {
    asegurar(110);
    y -= 46;
    const ancho = (ANCHO - 40) / 2;
    [['Por Miche Studios', EMISOR.titular], ['Conforme, el cliente', doc.cliente.nombre]].forEach(([etq, nombre], i) => {
      const x = M + i * (ancho + 40);
      if (i === 0) sello(pg, x + ancho - 52, y + 52, 44, C.rojo, C.blanco, 0.9);
      pg.drawLine({ start: { x, y }, end: { x: x + ancho, y }, thickness: 0.7, color: C.tinta });
      pg.drawText(ansi(etq), { x, y: y - 13, size: 9, font: F.serifB, color: C.tinta });
      pg.drawText(ansi(nombre), { x, y: y - 25, size: 9, font: F.serif, color: C.gris });
      pg.drawText('Fecha: ____ / ____ / ________', { x, y: y - 38, size: 8.5, font: F.serif, color: C.gris });
    });
    y -= 50;
  }

  /* Pie con verificación en todas las páginas */
  paginas.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 70 }, end: { x: W - M, y: 70 }, thickness: 0.5, color: C.linea });
    p.drawText(ansi(`Documento firmado digitalmente. Huella ${doc.huella}. Compruébalo con el QR o en ${urlVerificacion.split('#')[0]}`), { x: M, y: 56, size: 7.2, font: F.sans, color: C.gris });
    p.drawText(ansi('Cualquier modificación de importes, fechas o nombres invalida la firma. Una copia sin cambios conserva la validez del original.'), { x: M, y: 46, size: 7.2, font: F.sans, color: C.gris });
    p.drawText(ansi(`${doc.folio}`), { x: M, y: 30, size: 8, font: F.sansB, color: C.rojoHondo });
    const pie = ansi(`Página ${i + 1} de ${paginas.length}`);
    p.drawText(pie, { x: W - M - F.sans.widthOfTextAtSize(pie, 8), y: 30, size: 8, font: F.sans, color: C.gris });
  });
  return Buffer.from(await pdf.save({ useObjectStreams: true }));
}

/* ---------- Los tres documentos ---------- */
const hoy = () => ahoraEnCuba().fecha;
const sumaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const hora12 = (h) => { const [H, M] = h.split(':').map(Number); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'a. m.' : 'p. m.'}`; };

// La fecha del aviso de privacidad que se acepta. Al cambiar el texto de public/aviso-legal.html se cambia también aquí (lo vigila una prueba).
const AVISO_DEL = '2026-12-25';

const CLAUSULAS_DATOS = 'Datos personales: los datos del cliente se usan solo para preparar y ejecutar este proyecto y comunicarse con él. No se venden ni se ceden a terceros, y el cliente puede pedir su eliminación en cualquier momento.';

function solicitud(entrada) {
  const c = calcular(entrada), aceptado = ahoraEnCuba();
  const doc = {
    tipo: 'S', folio: nuevoFolio('S'), fecha: hoy(), cliente: entrada.cliente,
    lineas: c.lineas, subtotal: c.subtotal, recargo: c.recargo, total: c.total,
    importe2: c.inicial, fecha2: '',
    pagos: [
      ['Pago inicial previsto (50 %)', usd(c.inicial), true],
      ['Pago a la entrega (50 %)', usd(c.total - c.inicial)],
      ...(c.cuota ? [['Mantenimiento y alojamiento (opcional)', `${usd(c.cuota)} al mes`]] : []),
    ],
    notaPagos: 'Importes orientativos. Los definitivos constan en el Presupuesto y orden de servicio.',
    datosPlazo: [`Entrega estimada: ${c.plazo}${c.vip ? ', con prioridad VIP (50 % menos de espera)' : ''}, contada desde el pago inicial y la recepción del material.`],
    descripcion: entrada.idea,
    extrasTexto: [
      entrada.cuando && `Fecha deseada por el cliente: ${entrada.cuando}.`,
      entrada.pago && `Forma de pago preferida: ${entrada.pago}.`,
      entrada.tengo && entrada.tengo.length && `Material disponible: ${entrada.tengo.join(', ')}.`,
      entrada.ref && `Webs de referencia: ${entrada.ref}.`,
    ].filter(Boolean),
    condiciones: [
      'Naturaleza del documento: es una estimación orientativa calculada con los precios publicados en la web de Miche Studios en la fecha de emisión. No es un contrato ni obliga a ninguna de las partes.',
      'Precio y plazo definitivos: se fijan en el Presupuesto y orden de servicio que Miche Studios emite después de revisar el proyecto con el cliente.',
      'Forma de pago prevista: 50 % antes de comenzar y 50 % a la entrega, en dólares estadounidenses (USD) o por PayPal. No se aceptan pagos en CUP.',
      ...(c.vip ? ['Servicio VIP: recargo del 30 % sobre lo contratado, espera reducida a la mitad, respuesta el mismo día y tres rondas de ajustes. Miche Studios atiende un solo proyecto VIP a la vez.'] : []),
      'Validez: los precios de esta estimación se mantienen durante 15 días naturales desde su emisión.',
      CLAUSULAS_DATOS,
      `Aceptación: el cliente marcó la casilla del aviso de privacidad, en su versión del ${fechaLarga(AVISO_DEL)}, el ${fechaLarga(aceptado.fecha)} a las ${hora12(aceptado.hora)} (hora de Cuba).`,
    ],
    firmas: false,
  };
  return doc;
}

const numero = (v) => { const n = Math.round(Number(v) * 100) / 100; if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new DatoNoValido('Importe no válido'); return n; };

function presupuesto(e) {
  const lineas = (Array.isArray(e.lineas) ? e.lineas : []).filter((l) => l && l.concepto).slice(0, 25).map((l) => ({ concepto: limpiar(l.concepto, 140), detalle: limpiar(l.detalle, 140), importe: numero(l.importe) }));
  if (!lineas.length) throw new DatoNoValido('Añade al menos un concepto');
  const subtotal = lineas.reduce((s, l) => s + l.importe, 0);
  const vip = !!e.vip, recargo = vip ? Math.round(subtotal * CATALOGO.recargoVip * 100) / 100 : 0, total = Math.round((subtotal + recargo) * 100) / 100;
  const inicial = Math.ceil(total / 2 * 100) / 100, cuota = e.mant ? Math.round(CATALOGO.mantenimiento * (vip ? 1 + CATALOGO.recargoVip : 1)) : 0;
  const validez = Math.min(60, Math.max(5, parseInt(e.validez, 10) || 15));
  const fecha = hoy(), entrega = fechaISO(e.entrega);
  if (!entrega) throw new DatoNoValido('Indica la fecha de entrega');
  return {
    tipo: 'P', folio: nuevoFolio('P'), fecha, referencia: limpiar(e.referencia, 40), cliente: e.cliente,
    lineas, subtotal, recargo, total, importe2: inicial, fecha2: entrega,
    pagos: [
      ['Pago inicial (50 %), antes de comenzar', usd(inicial), true],
      ['Pago final (50 %), a la entrega y antes de publicar', usd(Math.round((total - inicial) * 100) / 100)],
      ...(cuota ? [['Mantenimiento y alojamiento', `${usd(cuota)} al mes`]] : []),
    ],
    notaPagos: `Pagos en USD o PayPal. Presupuesto válido hasta el ${fechaLarga(sumaDias(fecha, validez))}.`,
    datosPlazo: [`Fecha de entrega comprometida: ${fechaLarga(entrega)}${vip ? ' (servicio VIP)' : ''}, siempre que el pago inicial y el material lleguen antes del ${fechaLarga(fechaISO(e.inicioLimite) || fecha)}.`],
    descripcion: limpiar(e.descripcion, 1500),
    condiciones: [
      'Objeto: Miche Studios diseñará y desarrollará para el cliente los servicios detallados en este documento, con el alcance descrito.',
      'Precio: el total indicado no variará mientras no cambie el alcance. Cualquier función o cambio no incluido se presupuestará por escrito antes de realizarse.',
      'Forma de pago: 50 % antes de comenzar y 50 % a la entrega, antes de publicar, en dólares estadounidenses (USD) o por PayPal. No se aceptan pagos en CUP. El sitio no se publica ni se entregan los accesos hasta completar el pago.',
      'Plazo de entrega: la fecha comprometida depende de recibir el pago inicial y el material necesario (textos, imágenes, logotipo y accesos). Los retrasos en el material o en las respuestas del cliente, y las causas de fuerza mayor, incluidos cortes eléctricos o de conexión prolongados, amplían el plazo en el mismo tiempo.',
      ...(vip ? ['Servicio VIP: incluye un recargo del 30 %, la mitad de espera, respuesta el mismo día, tres rondas de ajustes y una auditoría ampliada antes de publicar. Miche Studios atiende un solo proyecto VIP a la vez.'] : []),
      `Revisiones: el precio incluye ${vip ? 'tres' : 'dos'} rondas de ajustes sobre el diseño. Los cambios posteriores o fuera del alcance se presupuestan aparte.`,
      'Propiedad intelectual: con el pago total, el cliente recibe el código fuente, los accesos y los derechos de uso del trabajo entregado. Los componentes de terceros se rigen por sus propias licencias. Miche Studios puede mostrar el proyecto en su portafolio y mantener un crédito discreto en el pie de página, salvo que el cliente lo rechace por escrito.',
      'Cancelación: si el cliente cancela una vez iniciado el trabajo, el pago inicial compensa el trabajo realizado y no se reembolsa. Si Miche Studios no pudiera completar el proyecto por causas propias, devolverá la parte del pago que corresponda al trabajo no realizado.',
      'Garantía: durante 30 días desde la entrega, Miche Studios corrige sin coste los errores de funcionamiento atribuibles a su trabajo.',
      CLAUSULAS_DATOS,
      `Aceptación: este presupuesto se considera aceptado con la firma de ambas partes o con el pago inicial dentro de su plazo de validez (${validez} días).`,
    ],
    firmas: true,
  };
}

function liquidacion(e) {
  const lineas = (Array.isArray(e.lineas) ? e.lineas : []).filter((l) => l && l.concepto).slice(0, 25).map((l) => ({ concepto: limpiar(l.concepto, 140), detalle: limpiar(l.detalle, 140), importe: numero(l.importe) }));
  if (!lineas.length) throw new DatoNoValido('Añade al menos un concepto');
  const subtotal = lineas.reduce((s, l) => s + l.importe, 0);
  const vip = !!e.vip, recargo = vip ? Math.round(subtotal * CATALOGO.recargoVip * 100) / 100 : 0;
  const total = Math.round((subtotal + recargo) * 100) / 100, pagado = numero(e.pagado || 0);
  if (pagado > total) throw new DatoNoValido('Lo pagado supera el total');
  const pendiente = Math.round((total - pagado) * 100) / 100, limite = fechaISO(e.limitePago);
  if (!limite) throw new DatoNoValido('Indica la fecha límite de pago');
  return {
    tipo: 'L', folio: nuevoFolio('L'), fecha: hoy(), referencia: limpiar(e.referencia, 40), cliente: e.cliente,
    lineas, subtotal, recargo, total, importe2: pendiente, fecha2: limite,
    pagos: [
      ['Total final del proyecto', usd(total)],
      ['Pagos recibidos', usd(pagado)],
      ['Importe pendiente', usd(pendiente), true],
      ['Fecha límite de pago', fechaLarga(limite), true],
    ],
    notaPagos: 'Pago en USD o PayPal. Este documento sustituye a cualquier estado de cuenta anterior del mismo proyecto.',
    datosPlazo: [e.entregado ? `Proyecto entregado el ${fechaLarga(fechaISO(e.entregado))}.` : ''].filter(Boolean),
    descripcion: limpiar(e.descripcion, 1500),
    condiciones: [
      `Pago pendiente: el cliente abonará ${usd(pendiente)} como máximo el ${fechaLarga(limite)}, en dólares estadounidenses (USD) o por PayPal.`,
      'Publicación y entrega: con el pago total se publica el sitio y se entregan el código fuente y todos los accesos. Hasta entonces, Miche Studios puede mantener el proyecto sin publicar y retener los accesos.',
      'Propiedad intelectual: los derechos de uso del trabajo pasan al cliente cuando se completa el pago, en los términos del Presupuesto y orden de servicio de referencia.',
      'Garantía: durante 30 días desde la entrega, Miche Studios corrige sin coste los errores de funcionamiento atribuibles a su trabajo.',
      CLAUSULAS_DATOS,
    ],
    firmas: true,
  };
}

/* ---------- Validación de entradas ---------- */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
function limpiar(v, max) { return String(v ?? '').replace(CONTROL, '').replace(/[ \t]+/g, ' ').trim().slice(0, max); }
function fechaISO(v) { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : ''; }
function cliente(datos) {
  const c = datos && typeof datos === 'object' ? datos : {};
  const r = { nombre: limpiar(c.nombre, 80), negocio: limpiar(c.negocio, 80), lugar: limpiar(c.lugar, 80), correo: limpiar(c.correo, 100), tel: limpiar(c.tel, 30) };
  if (r.nombre.length < 2) throw new DatoNoValido('Falta el nombre del cliente');
  if (r.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.correo)) throw new DatoNoValido('Correo no válido');
  return r;
}

async function emitir(tipo, entrada, base) {
  let doc;
  if (tipo === 'S') {
    const e = {
      base: String(entrada.base || ''), extras: Array.isArray(entrada.extras) ? entrada.extras.slice(0, 10).map(String) : [],
      mant: !!entrada.mant, vip: !!entrada.vip, cliente: cliente(entrada.cliente),
      idea: limpiar(entrada.idea, 600), cuando: limpiar(entrada.cuando, 40), pago: limpiar(entrada.pago, 40),
      tengo: Array.isArray(entrada.tengo) ? entrada.tengo.slice(0, 4).map((t) => limpiar(t, 20)) : [], ref: limpiar(entrada.ref, 200),
    };
    if (!e.cliente.lugar) throw new DatoNoValido('Falta el país y la ciudad');
    if (e.idea.length < 20) throw new DatoNoValido('Falta la descripción del proyecto');
    if (entrada.acepta !== true) throw new DatoNoValido('Marca la casilla del aviso de privacidad para que podamos usar tus datos en el presupuesto.');
    doc = solicitud(e);
  } else if (tipo === 'P') doc = presupuesto({ ...entrada, cliente: cliente(entrada.cliente) });
  else if (tipo === 'L') doc = liquidacion({ ...entrada, cliente: cliente(entrada.cliente) });
  else throw new DatoNoValido('Tipo de documento no válido');
  const { codigo, huella } = codigoVerificacion(doc);
  doc.huella = huella;
  const url = `${base}/verificar.html#${codigo}`;
  return { folio: doc.folio, codigo, doc, pdf: await crearPDF(doc, url) };
}

module.exports = { emitir, verificarCodigo, calcular, ahoraEnCuba, CATALOGO, AVISO_DEL, claveTemporal: () => claveTemporal };
