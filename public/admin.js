// Panel privado: emite presupuestos y liquidaciones firmados por el servidor
'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const form = $('#form-admin'), lineas = $('#lineas'), estado = $('#estado-admin'), totalEl = $('#total-admin');
  const usd = (n) => { const v = Math.round(Number(n) * 100) / 100, d = Number.isInteger(v) ? 0 : 2; return `${v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })} USD`; };

  const nuevaLinea = (c = '', imp = '', det = '') => {
    const fila = document.createElement('div');
    fila.className = 'doc-linea';
    fila.innerHTML = '<label>Concepto<input data-c="concepto" maxlength="140"></label><label>Detalle<input data-c="detalle" maxlength="140"></label><label>Importe (USD)<input data-c="importe" type="number" min="0" step="0.01"></label><button type="button" class="doc-quitar" aria-label="Quitar concepto">×</button>';
    $('[data-c=concepto]', fila).value = c; $('[data-c=detalle]', fila).value = det; $('[data-c=importe]', fila).value = imp;
    $('.doc-quitar', fila).addEventListener('click', () => { fila.remove(); sumar(); });
    lineas.append(fila);
  };
  const leerLineas = () => [...lineas.children].map((f) => ({ concepto: $('[data-c=concepto]', f).value.trim(), detalle: $('[data-c=detalle]', f).value.trim(), importe: Number($('[data-c=importe]', f).value || 0) })).filter((l) => l.concepto);
  const sumar = () => {
    const sub = leerLineas().reduce((s, l) => s + l.importe, 0), vip = form.elements.vip.checked;
    totalEl.textContent = usd(sub + (vip ? Math.round(sub * 30) / 100 : 0)) + (vip ? ' (con VIP)' : '');
  };
  const tipo = () => form.elements.tipo.value;
  const verTipo = () => { $('.doc-solo-P').hidden = tipo() !== 'P'; $('.doc-solo-L').hidden = tipo() !== 'L'; };

  nuevaLinea(); nuevaLinea(); nuevaLinea();
  $('#mas-linea').addEventListener('click', () => { nuevaLinea(); $('.doc-linea:last-child [data-c=concepto]', lineas).focus(); });
  form.addEventListener('input', sumar);
  form.addEventListener('change', () => { verTipo(); sumar(); });
  verTipo();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements, t = tipo();
    const datos = {
      tipo: t, clave: f.clave.value, referencia: f.referencia.value, vip: f.vip.checked, descripcion: f.descripcion.value,
      cliente: { nombre: f.nombre.value, negocio: f.negocio.value, lugar: f.lugar.value, correo: f.correo.value, tel: f.tel.value },
      lineas: leerLineas(),
      ...(t === 'P' ? { entrega: f.entrega.value, inicioLimite: f.inicioLimite.value, validez: f.validez.value, mant: f.mant.checked }
        : { pagado: f.pagado.value, limitePago: f.limitePago.value, entregado: f.entregado.value }),
    };
    const falta = !datos.cliente.nombre.trim() ? 'Falta el nombre del cliente.' : !datos.lineas.length ? 'Añade al menos un concepto con importe.'
      : t === 'P' && !datos.entrega ? 'Indica la fecha de entrega comprometida.' : t === 'L' && !datos.limitePago ? 'Indica la fecha límite de pago.' : !datos.clave ? 'Escribe la contraseña del panel.' : '';
    if (falta) { estado.textContent = falta; return; }
    estado.textContent = 'Firmando el documento…';
    try {
      const r = await fetch('api/admin/documento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); estado.textContent = j.error || 'No se pudo generar el documento.'; return; }
      const folio = r.headers.get('X-Folio') || 'documento', blob = await r.blob(), url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: `${folio}.pdf` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      estado.textContent = `Documento ${folio} generado y descargado. Guárdalo y envíaselo al cliente.`;
      f.clave.value = '';
    } catch (err) { estado.textContent = 'No se pudo conectar con el servidor.'; }
  });
})();
