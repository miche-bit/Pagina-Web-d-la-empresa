// Verificación de documentos: la firma se comprueba en el servidor y aquí se muestran los datos firmados
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const caja = $('#resultado'), form = $('#form-verificar'), campo = $('#codigo');
  const NOMBRES = { S: 'Solicitud de presupuesto', P: 'Presupuesto y orden de servicio', L: 'Liquidación final' };
  const SEGUNDO = { S: ['Pago inicial previsto (50 %)', ''], P: ['Pago inicial (50 %)', 'Fecha de entrega comprometida'], L: ['Importe pendiente', 'Fecha límite de pago'] };
  const usd = (n) => { const v = Number(n), d = Number.isInteger(v) ? 0 : 2; return `${v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })} USD`; };
  const fecha = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
  const el = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };

  const mostrar = (r) => {
    caja.replaceChildren();
    if (!r || !r.valido) {
      caja.className = 'doc-resultado no-valido';
      caja.append(el('p', 'doc-veredicto', 'Documento no válido'),
        el('p', null, 'Este código no corresponde a ningún documento firmado por Miche Studios, o el documento fue modificado. No lo aceptes como auténtico y escríbenos por WhatsApp al +53 5563 3280.'));
      return;
    }
    caja.className = 'doc-resultado valido';
    const lista = el('dl', 'doc-datos');
    const fila = (k, v) => { if (v === '' || v == null) return; lista.append(el('dt', null, k), el('dd', null, v)); };
    fila('Tipo', NOMBRES[r.tipo] || r.tipo);
    fila('Folio', r.folio);
    fila('Fecha de emisión', fecha(r.fecha));
    fila('Cliente', r.cliente);
    fila(r.tipo === 'S' ? 'Precio de partida' : 'Total del proyecto', usd(r.total));
    const [e2, f2] = SEGUNDO[r.tipo] || [];
    if (e2) fila(e2, usd(r.importe2));
    if (f2) fila(f2, fecha(r.fecha2));
    fila('Huella del documento', r.huella);
    caja.append(el('p', 'doc-veredicto', 'Documento auténtico'),
      el('p', null, 'La firma es válida. Comprueba que estos datos coinciden con los del documento: si alguno es distinto, el documento fue alterado.'), lista);
    if (r.temporal) caja.append(el('p', 'doc-aviso', 'Aviso: el servidor está usando una clave de prueba. Este documento no tiene validez real.'));
  };

  const comprobar = async (texto) => {
    const codigo = String(texto || '').trim().split('#').pop();
    if (!codigo) { caja.className = 'doc-resultado'; caja.textContent = 'Pega el enlace o el código que aparece en el documento.'; return; }
    caja.className = 'doc-resultado'; caja.textContent = 'Comprobando la firma…';
    try {
      const r = await fetch('api/verificar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) });
      if (r.status === 429) { caja.textContent = 'Demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.'; return; }
      mostrar(await r.json());
    } catch (e) {
      caja.className = 'doc-resultado'; caja.textContent = 'No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.';
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); comprobar(campo.value); });
  if (location.hash.length > 1) comprobar(location.hash);
  addEventListener('hashchange', () => { if (location.hash.length > 1) comprobar(location.hash); });
})();
