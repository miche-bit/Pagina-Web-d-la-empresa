/* Proyectos: las láminas se apilan al bajar y cada aplicación hace lo suyo. Llega cuando la sección está cerca (la pide app.js). */

const tramo = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));

/**
 * `movimiento` es el botón «Pausar» de la página, `sonido.golpe` suena al sellar y `alMover` corre una vez por cuadro.
 * Con «reducir movimiento» no se llama: las láminas quedan una debajo de otra, con todo a la vista.
 */
export function montar(sec, { movimiento, sonido, alMover }) {
  const lista = sec.querySelector('.laminas');
  const laminas = [...lista.children].map((li, n) => { li.style.setProperty('--n', n); return { li, hoja: li.firstElementChild, escena: li.querySelector('.hoja-escena'), tope: 0, alto: 0 }; });
  const zona = sec.querySelector('.hoja-zona'), salas = [...zona.querySelectorAll('.sala')];
  const red = navigator.connection || {}, ahorro = Boolean(red.saveData) || /(^|-)2g$/.test(red.effectiveType || '');
  // Las otras dos salas de Zona Beats se piden ya, para que al cambiar de color no falte la foto (en el teléfono, solo las del teléfono).
  // Con ahorro de datos se queda la primera.
  for (const s of salas) {
    if (ahorro && s !== s.parentElement.firstElementChild) s.remove();
    else if (s.getClientRects().length) s.querySelector('img').loading = 'eager';
  }
  let quieta = true, hueco = 0; // quieta: sin apilar, como en un teléfono acostado, donde una lámina no cabe ni a trozos

  const pintar = () => {
    const caja = lista.getBoundingClientRect(), H = innerHeight;
    if (quieta || caja.bottom < -H || caja.top > H * 1.6) return;
    const y = laminas.map((l) => l.li.getBoundingClientRect().top);
    laminas.forEach(({ li, hoja, escena, tope, alto }, i) => {
      const e = escena.getBoundingClientRect();
      const entra = tramo(H - y[i], 0, Math.min(alto, H * 0.8)), p = tramo(H - e.top, 0, Math.min(e.height, H * 0.8));
      const base = tope + alto, sig = y[i + 1];                       // la siguiente viene subiendo: primero deja mirar esta, luego la tapa
      const tapa = sig === undefined ? 0 : tramo(base - sig, 0, alto);
      const q = sig === undefined ? tramo(entra, 0.6, 1) : tramo(base + hueco - sig, 0, hueco * 0.9);
      hoja.style.setProperty('--p', p.toFixed(3));
      hoja.style.setProperty('--q', q.toFixed(3));
      hoja.style.setProperty('--tapa', tapa.toFixed(3));
      const sellada = entra > 0.9;
      if (sellada !== li.classList.contains('sellada')) { li.classList.toggle('sellada', sellada); if (sellada) sonido.golpe(); }
      li.classList.toggle('llega', q > 0.5);
      if (hoja === zona && !ahorro) { const sala = q < 0.3 ? 1 : q < 0.7 ? 2 : 3; if (zona.dataset.sala !== String(sala)) zona.dataset.sala = sala; }
    });
  };

  const medir = () => {
    lista.classList.add('apiladas');
    // Las tres con el alto de la mayor: si la que tapa fuera más baja, la tapada asomaría por debajo (en el teléfono se alinean por abajo)
    lista.style.removeProperty('--igual');
    lista.style.setProperty('--igual', `${Math.max(...laminas.map((l) => l.li.offsetHeight))}px`);
    for (const l of laminas) { l.alto = l.li.offsetHeight; l.li.style.setProperty('--alto', `${l.alto}px`); }
    quieta = innerHeight < 560 || laminas.some((l) => l.alto > innerHeight * 1.7);
    lista.classList.toggle('apiladas', !quieta);
    if (quieta) { lista.style.removeProperty('--igual'); for (const { hoja, li } of laminas) { hoja.removeAttribute('style'); li.classList.add('sellada', 'llega'); } return; }
    hueco = parseFloat(getComputedStyle(laminas[1].li).marginTop);
    let y = 0;
    for (const l of laminas) { l.tope = parseFloat(getComputedStyle(l.li).top); l.inicio = y; y += l.alto + hueco; }
    pedir();
  };
  const pedir = alMover(pintar);
  let ancho = innerWidth, alto = innerHeight; // la barra del navegador que sube y baja no es un cambio de tamaño
  addEventListener('resize', () => { if (innerWidth !== ancho || Math.abs(innerHeight - alto) > 160) { ancho = innerWidth; alto = innerHeight; medir(); } else pedir(); });
  new ResizeObserver(() => { if (!quieta && laminas.some((l) => Math.abs(l.alto - l.li.offsetHeight) > 1)) medir(); }).observe(lista);
  // Con el teclado se puede volver a un enlace que otra lámina tapa: se baja hasta donde se ve
  lista.addEventListener('focusin', (e) => {
    const l = laminas.find((x) => x.li.contains(e.target));
    if (!quieta && l && Number(l.hoja.style.getPropertyValue('--tapa')) > 0) scrollTo({ top: lista.getBoundingClientRect().top + scrollY + l.inicio - l.tope });
  });
  medir();

  // El ojo de IslaVisual, vivo. Si el equipo no puede con él, se queda la foto.
  const casa = sec.querySelector('.ojo');
  if (ahorro) return;
  const io = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    io.disconnect();
    import(casa.dataset.modulo).then((m) => {
      const ojo = m.montar(casa, { oscuro: true, pausado: movimiento.pausado });
      if (ojo) movimiento.alCambiar.add(ojo.pausar);
    }).catch(() => {});
  }, { rootMargin: '300px' });
  io.observe(casa);
}
