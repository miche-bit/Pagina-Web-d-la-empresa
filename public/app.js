/* Miche Studios — interacciones de la web. Sin dependencias. */
{
  const $ = (s, r = document) => r.querySelector(s);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SELLO = $('#cara-sello').content.querySelector('path').getAttribute('d');
  const TINTA = '#1B1A17', ROJO = '#D7392B', PAPEL = '#F2EDE3';
  if (RM) document.documentElement.classList.add('sin-movimiento');

  // El sello en metal (Three.js, ~130 KB comprimido) solo se pide con WebGL y nunca con ahorro de datos ni en 2G
  const red = navigator.connection || {};
  const conWebGL = () => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
  };
  const modulo3d = !red.saveData && !/(^|-)2g$/.test(red.effectiveType || '') && conWebGL()
    ? import(document.currentScript.dataset.modulo).catch(() => null)
    : Promise.resolve(null);

  // Corre fn mientras el elemento esté en pantalla
  const alVerse = (el, fn, margen = '80px') => {
    const io = new IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), { rootMargin: margen });
    io.observe(el);
    return io;
  };

  // Todo lo que se mueve solo (franjas, malla, dibujos de los servicios, sello en metal) se detiene con un botón
  const movimiento = {
    pausado: false, alCambiar: new Set(),
    poner(v) {
      this.pausado = v;
      document.documentElement.classList.toggle('en-pausa', v);
      const boton = $('#pausar');
      boton.textContent = v ? 'Reanudar el movimiento' : 'Pausar el movimiento';
      boton.setAttribute('aria-pressed', String(v));
      this.alCambiar.forEach((fn) => fn(v));
    },
  };
  if (RM) $('.pausa').hidden = true;
  else $('#pausar').addEventListener('click', () => movimiento.poner(!movimiento.pausado));

  // Qué parte del camino entre a y b lleva recorrida p, de 0 a 1
  const tramo = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
  // Corre fn como mucho una vez por cuadro mientras se mueve la página
  const alMover = (fn) => {
    let pendiente = false;
    const pedir = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(() => { pendiente = false; fn(); }); } };
    addEventListener('scroll', pedir, { passive: true });
    return pedir;
  };

  /* ---------- Sonido: generado con Web Audio, sin archivos ---------- */
  const sonido = (() => {
    let ac = null, activo = false, ambiente = null;
    const contexto = () => {
      if (!ac) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ac = new C();
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    };
    const golpe = () => { // el sello contra el papel
      if (!activo || !contexto()) return;
      const t = ac.currentTime;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.45, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.4);
      const largo = Math.floor(ac.sampleRate * 0.12), b = ac.createBuffer(1, largo, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < largo; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / largo) ** 3;
      const n = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
      f.type = 'lowpass'; f.frequency.value = 1500; gn.gain.value = 0.22;
      n.buffer = b; n.connect(f).connect(gn).connect(ac.destination); n.start(t);
    };
    const tic = () => {
      if (!activo || !contexto()) return;
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(900, t);
      o.frequency.exponentialRampToValueAtTime(450, t + 0.05);
      g.gain.setValueAtTime(0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.1);
    };
    const iniciarAmbiente = () => { // acorde grave y lento, casi un murmullo
      if (ambiente || !contexto()) return;
      const t = ac.currentTime, salida = ac.createGain(), filtro = ac.createBiquadFilter();
      salida.gain.setValueAtTime(0, t);
      salida.gain.linearRampToValueAtTime(0.045, t + 3);
      filtro.type = 'lowpass'; filtro.frequency.value = 650;
      const lfo = ac.createOscillator(), lfoG = ac.createGain();
      lfo.frequency.value = 0.07; lfoG.gain.value = 260;
      lfo.connect(lfoG).connect(filtro.frequency); lfo.start();
      const oscs = [110, 164.8, 220, 329.6].map((fq, i) => {
        const o = ac.createOscillator();
        o.type = i % 2 ? 'sine' : 'triangle';
        o.frequency.value = fq; o.detune.value = (i - 1.5) * 4;
        o.connect(filtro); o.start();
        return o;
      });
      filtro.connect(salida).connect(ac.destination);
      ambiente = { salida, oscs, lfo };
    };
    const pararAmbiente = () => {
      if (!ambiente) return;
      const { salida, oscs, lfo } = ambiente, t = ac.currentTime;
      salida.gain.cancelScheduledValues(t);
      salida.gain.setValueAtTime(salida.gain.value, t);
      salida.gain.linearRampToValueAtTime(0, t + 0.6);
      setTimeout(() => { oscs.forEach((o) => o.stop()); lfo.stop(); }, 700);
      ambiente = null;
    };
    const boton = $('#nav-sonido');
    const poner = (v) => {
      activo = v;
      boton.setAttribute('aria-pressed', String(v));
      boton.setAttribute('aria-label', v ? 'Apagar el sonido' : 'Encender el sonido');
      v ? iniciarAmbiente() : pararAmbiente();
    };
    boton.addEventListener('click', () => { poner(!activo); tic(); });
    document.addEventListener('visibilitychange', () => {
      if (!ac) return;
      if (document.hidden) ac.suspend().catch(() => {});
      else if (activo) ac.resume().catch(() => {});
    });
    document.addEventListener('click', (e) => {
      if (e.target.closest('a, summary, .btn') && !e.target.closest('#nav-sonido')) tic();
    });
    poner(false);
    return { golpe, tic, poner };
  })();

  /* ---------- Portada: el sello hecho de puntos de tinta ---------- */
  const crearTinta = (cv) => {
    const cx = cv.getContext('2d'), ruta = new Path2D(SELLO);
    let W = 0, H = 0, dpr = 1, pts = [], raf = 0, visible = true, reunido = false, apagado = false;
    const raton = { x: -1e4, y: -1e4, dentro: false };

    const construir = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = cv.getBoundingClientRect();
      W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
      if (!W || !H) return;
      cv.width = W; cv.height = H;
      const lado = W / 1.24, ox = (W - lado) / 2, oy = (H - lado) / 2;
      const off = document.createElement('canvas');
      off.width = W; off.height = H;
      const o = off.getContext('2d');
      o.setTransform(lado / 100, 0, 0, lado / 100, ox, oy);
      o.fill(ruta, 'evenodd');
      const datos = o.getImageData(0, 0, W, H).data, paso = lado / 92;
      pts = [];
      for (let y = oy + paso / 2; y < oy + lado; y += paso) {
        for (let x = ox + paso / 2; x < ox + lado; x += paso) {
          const jx = x + (Math.random() - 0.5) * paso * 0.45, jy = y + (Math.random() - 0.5) * paso * 0.45;
          if (datos[((jy | 0) * W + (jx | 0)) * 4 + 3] < 128) continue;
          const p = { hx: jx, hy: jy, x: jx, y: jy, vx: 0, vy: 0, r: paso * (0.3 + Math.random() * 0.16), g: (Math.random() * 3) | 0 };
          if (!reunido) {
            const ang = Math.random() * Math.PI * 2, rad = (0.35 + Math.random() * 0.75) * Math.max(W, H) * 0.7;
            p.x = W / 2 + Math.cos(ang) * rad; p.y = H / 2 + Math.sin(ang) * rad;
          }
          pts.push(p);
        }
      }
      dibujar();
      mover();
    };

    const fisica = () => {
      const k = reunido ? 0.05 : 0, am = 0.86, R = 74 * dpr, R2 = R * R;
      let energia = 0;
      for (const p of pts) {
        let ax = (p.hx - p.x) * k, ay = (p.hy - p.y) * k;
        if (raton.dentro) {
          const dx = p.x - raton.x, dy = p.y - raton.y, d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const d = Math.sqrt(d2) || 1, f = (1 - d / R) * 5.5 * dpr;
            ax += (dx / d) * f; ay += (dy / d) * f;
          }
        }
        p.vx = (p.vx + ax) * am; p.vy = (p.vy + ay) * am;
        p.x += p.vx; p.y += p.vy;
        energia += Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.hx - p.x) * 0.1;
      }
      return energia / (pts.length || 1);
    };

    const ALFAS = [0.68, 0.84, 1];
    const dibujar = () => {
      cx.clearRect(0, 0, W, H);
      cx.fillStyle = ROJO;
      for (let g = 0; g < 3; g++) {
        cx.globalAlpha = ALFAS[g];
        cx.beginPath();
        for (const p of pts) {
          if (p.g !== g) continue;
          cx.moveTo(p.x + p.r, p.y);
          cx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        }
        cx.fill();
      }
      cx.globalAlpha = 1;
    };

    const cuadro = () => {
      raf = 0;
      if (!visible || apagado) return;
      const e = fisica();
      dibujar();
      if (!raton.dentro && (!reunido || e < 0.02)) return; // quieto: no gastes batería
      raf = requestAnimationFrame(cuadro);
    };
    const mover = () => { if (!raf && !RM) raf = requestAnimationFrame(cuadro); };

    const posicion = (e) => {
      const r = cv.getBoundingClientRect();
      raton.x = (e.clientX - r.left) * dpr; raton.y = (e.clientY - r.top) * dpr;
    };
    if (!RM) {
      cv.addEventListener('pointermove', (e) => { posicion(e); raton.dentro = true; mover(); });
      cv.addEventListener('pointerleave', () => { raton.dentro = false; mover(); });
      cv.addEventListener('pointercancel', () => { raton.dentro = false; mover(); });
      cv.addEventListener('pointerdown', (e) => { // un toque salpica la tinta
        posicion(e);
        for (const p of pts) {
          const dx = p.x - raton.x, dy = p.y - raton.y, d = Math.hypot(dx, dy) || 1;
          if (d < 160 * dpr) { const f = (1 - d / (160 * dpr)) * 22 * dpr; p.vx += (dx / d) * f; p.vy += (dy / d) * f; }
        }
        sonido.tic();
        mover();
      });
    }
    const ro = new ResizeObserver(() => { if (!apagado) construir(); });
    ro.observe(cv);
    const io = alVerse(cv, (v) => { visible = v; if (v) mover(); });

    return {
      reunir() {
        if (reunido) return;
        reunido = true;
        if (RM) { for (const p of pts) { p.x = p.hx; p.y = p.hy; } dibujar(); }
        mover();
      },
      apagar() { apagado = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); },
    };
  };
  const tinta = crearTinta($('#tinta'));

  /* ---------- Pantalla de entrada ---------- */
  {
    const entrada = $('#entrada'), resto = [$('#nav'), $('main'), $('.pie')];
    let vista = false;
    try { vista = sessionStorage.getItem('miche-entrada') === '1'; } catch (e) { /* sin almacenamiento */ }
    const abrirPagina = () => {
      resto.forEach((el) => el.removeAttribute('inert'));
      document.body.classList.remove('bloqueado');
    };
    if (vista) {
      entrada.remove();
      tinta.reunir();
    } else {
      resto.forEach((el) => el.setAttribute('inert', ''));
      document.body.classList.add('bloqueado');
      const num = $('#carga-num'), carga = $('.entrada-carga');
      const tareas = [
        document.fonts ? document.fonts.load('900 1em "Noto Serif JP"') : null,
        document.fonts ? document.fonts.load('1em "Lora"') : null,
        document.fonts ? document.fonts.load('italic 1em "Lora"') : null,
        new Promise((ok) => (document.readyState === 'complete' ? ok() : addEventListener('load', ok, { once: true }))),
        modulo3d,
      ].filter(Boolean);
      let hechas = 0, mostrado = 0;
      tareas.forEach((t) => Promise.resolve(t).catch(() => {}).then(() => { hechas++; }));
      setTimeout(() => { hechas = tareas.length; }, 5000); // nunca te dejamos esperando
      // El porcentaje dibuja el sello; al llegar a 100 se entinta y pasa el brillo
      const listo = () => {
        entrada.classList.add('lista');
        carga.textContent = 'Todo listo.';
      };
      const contar = () => {
        const meta = (hechas / tareas.length) * 100;
        mostrado += Math.max(0.6, (meta - mostrado) * 0.12);
        mostrado = Math.min(mostrado, meta);
        num.textContent = Math.round(mostrado);
        entrada.style.setProperty('--p', (mostrado / 100).toFixed(3));
        if (mostrado >= 100) return listo();
        if (entrada.isConnected) requestAnimationFrame(contar);
      };
      if (RM) { entrada.style.setProperty('--p', 1); listo(); }
      else requestAnimationFrame(contar);
      const salir = (conSonido) => {
        try { sessionStorage.setItem('miche-entrada', '1'); } catch (e) { /* sin almacenamiento */ }
        if (conSonido) { sonido.poner(true); sonido.golpe(); }
        entrada.classList.add('sellando');
        setTimeout(() => {
          entrada.classList.add('fuera');
          abrirPagina();
          tinta.reunir();
          $('#hero-titulo').setAttribute('tabindex', '-1');
          $('#hero-titulo').focus({ preventScroll: true });
          setTimeout(() => entrada.remove(), 900);
        }, RM ? 0 : 320);
      };
      $('#entrar-sonido').addEventListener('click', () => salir(true));
      $('#entrar-silencio').addEventListener('click', () => salir(false));
      if (window.top === window) $('#entrar-sonido').focus(); // dentro de un marco el navegador no deja mover el foco sin un toque
    }
  }

  /* ---------- Servicios: una animación para cada uno ---------- */
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
  const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
  // Cada tarjeta del bento tiene su fondo: las animaciones toman la tinta y el acento de su paleta
  const PALETAS = { claro: { t: TINTA, r: ROJO }, oscuro: { t: PAPEL, r: '#F7857B' }, rojo: { t: PAPEL, r: TINTA } };
  let K = PALETAS.claro;
  const ANIMS = {
    // Una página que se arma bloque a bloque
    web(c, t, W, H, u) {
      const T = t % 7, fx = 10 * u, fy = 8 * u, fw = 80 * u, fh = H - 16 * u;
      c.globalAlpha = T > 6.4 ? 1 - (T - 6.4) / 0.6 : 1;
      c.strokeStyle = K.t; c.lineWidth = 0.5 * u;
      rr(c, fx, fy, fw, fh, 1.6 * u); c.stroke();
      c.beginPath(); c.moveTo(fx, fy + 5 * u); c.lineTo(fx + fw, fy + 5 * u); c.stroke();
      for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(fx + (3 + i * 2.6) * u, fy + 2.5 * u, 0.8 * u, 0, 7); c.fillStyle = K.t; c.fill(); }
      const B = [[5, 8, 14, 3, 0], [52, 8.6, 7, 1.8, 0], [62, 8.6, 7, 1.8, 0], [72, 8, 8, 3, 1], [5, 16, 38, 4.2, 0], [5, 22, 28, 4.2, 0], [5, 29, 34, 1.5, 2], [5, 32.4, 30, 1.5, 2], [5, 37, 13, 4.6, 1], [50, 15, 25, 27, 3]];
      B.forEach(([x, y, w, h, tipo], i) => {
        const k = ease((T - 0.3 - i * 0.38) / 0.35);
        if (k <= 0 || y + h > fh / u - 1) return;
        c.fillStyle = tipo === 1 ? K.r : K.t;
        c.globalAlpha *= tipo === 2 ? 0.45 : tipo === 3 ? 0.14 : 1;
        rr(c, fx + x * u, fy + y * u, w * u * k, h * u, 0.6 * u); c.fill();
        if (tipo === 3 && k > 0.9) { c.globalAlpha = 0.9; c.beginPath(); c.arc(fx + (x + w / 2) * u, fy + (y + h / 2) * u, 6 * u, 0, 7); c.fillStyle = K.r; c.fill(); }
        c.globalAlpha = T > 6.4 ? 1 - (T - 6.4) / 0.6 : 1;
      });
      c.globalAlpha = 1;
    },
    // Un ticket que se imprime y se sella
    tienda(c, t, W, H, u) {
      const T = t % 6.5, tw = 34 * u, tx = W / 2 - tw / 2, ty = 6 * u, alto = H - 12 * u;
      const k = ease(T / 2.4), vis = alto * k, fade = T > 5.8 ? 1 - (T - 5.8) / 0.7 : 1;
      c.globalAlpha = fade;
      c.save(); c.beginPath(); c.rect(tx - u, ty, tw + 2 * u, vis); c.clip();
      c.fillStyle = '#FBF8F2'; c.shadowColor = 'rgba(27,26,23,.18)'; c.shadowBlur = 3 * u; c.shadowOffsetY = u;
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx + tw, ty); c.lineTo(tx + tw, ty + alto);
      for (let i = 8; i >= 0; i--) c.lineTo(tx + (tw / 8) * i, ty + alto - (i % 2 ? 1.6 * u : 0));
      c.closePath(); c.fill(); c.shadowColor = 'transparent';
      c.fillStyle = K.t;
      const filas = 6, paso = (alto - 22 * u) / filas;
      for (let i = 0; i < filas; i++) {
        const y = ty + 9 * u + i * paso;
        c.globalAlpha = fade * 0.5; c.fillRect(tx + 3 * u, y, (10 + ((i * 7) % 9)) * u, 1.2 * u);
        c.globalAlpha = fade * 0.8; c.fillRect(tx + tw - 9 * u, y, 6 * u, 1.2 * u);
      }
      c.globalAlpha = fade; c.fillRect(tx + 3 * u, ty + alto - 10 * u, tw - 6 * u, 0.4 * u);
      c.fillRect(tx + tw - 13 * u, ty + alto - 7.5 * u, 10 * u, 2 * u);
      c.restore();
      const s = T - 2.8;
      if (s > 0) {
        const esc = 1 + Math.max(0, 0.18 - s) * 4;
        c.save(); c.globalAlpha = fade * 0.92;
        c.translate(tx + tw * 0.62, ty + alto * 0.5); c.rotate(-0.21); c.scale(esc, esc);
        c.strokeStyle = K.r; c.fillStyle = K.r; c.lineWidth = 0.7 * u;
        rr(c, -13 * u, -5 * u, 26 * u, 10 * u, 1.4 * u); c.stroke();
        c.font = `900 ${5.2 * u}px "Noto Serif JP", Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('PAGADO', 0, 0.4 * u);
        c.restore();
      }
      c.globalAlpha = 1;
    },
    // Campo de caracteres que responde al cursor
    ascii(c, t, W, H, u, m) {
      const cw = 2.6 * u, ch = 4 * u, RAMPA = ' .·:-=+*#', GLIFOS = '爪丨匚卄乇';
      const px = m.dentro ? m.x : W * (0.5 + 0.32 * Math.sin(t * 0.7)), py = m.dentro ? m.y : H * (0.5 + 0.3 * Math.sin(t * 1.1));
      c.font = `600 ${3.2 * u}px ui-monospace, Menlo, Consolas, monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
      const R2 = (22 * u) ** 2;
      for (let y = ch / 2; y < H; y += ch) {
        for (let x = cw / 2; x < W; x += cw) {
          let v = 0.32 + 0.22 * Math.sin(x / u * 0.16 + t * 1.2) * Math.cos(y / u * 0.21 - t * 0.8);
          const d2 = (x - px) ** 2 + (y - py) ** 2;
          v += 0.75 * Math.exp(-d2 / R2);
          if (v > 0.93) { c.fillStyle = K.r; c.fillText(GLIFOS[((x * 7 + y * 3) / u | 0) % 5], x, y); continue; }
          const ch2 = RAMPA[Math.max(0, Math.min(RAMPA.length - 1, (v * RAMPA.length) | 0))];
          if (ch2 === ' ') continue;
          c.fillStyle = K.t; c.fillText(ch2, x, y);
        }
      }
    },
    // Revisión: encuentra fallos y los corrige
    seguridad(c, t, W, H, u) {
      const T = t % 8.5, cols = 16, filas = 8, mx = 10 * u, my = 8 * u, sx = (W - 2 * mx) / (cols - 1), sy = (H - 2 * my) / (filas - 1);
      const ciclo = Math.floor(t / 8.5), malos = new Set();
      for (let i = 0; i < 7; i++) malos.add((ciclo * 37 + i * 53 + i * i * 11) % (cols * filas));
      const b1 = ease(T / 3) * (W + 6 * u), b2 = T > 3.6 ? ease((T - 3.6) / 3) * (W + 6 * u) : -1;
      for (let j = 0; j < filas; j++) {
        for (let i = 0; i < cols; i++) {
          const x = mx + i * sx, y = my + j * sy, id = j * cols + i, visto = x < b1, arreglado = x < b2;
          if (malos.has(id) && visto) {
            c.lineWidth = 0.6 * u; c.lineCap = 'round';
            if (arreglado) { c.strokeStyle = K.t; c.beginPath(); c.moveTo(x - 1.4 * u, y); c.lineTo(x - 0.3 * u, y + 1.2 * u); c.lineTo(x + 1.6 * u, y - 1.4 * u); c.stroke(); }
            else { c.strokeStyle = K.r; c.beginPath(); c.moveTo(x - 1.3 * u, y - 1.3 * u); c.lineTo(x + 1.3 * u, y + 1.3 * u); c.moveTo(x + 1.3 * u, y - 1.3 * u); c.lineTo(x - 1.3 * u, y + 1.3 * u); c.stroke(); }
            continue;
          }
          c.fillStyle = K.t; c.globalAlpha = visto ? 0.85 : 0.22;
          c.beginPath(); c.arc(x, y, 0.55 * u, 0, 7); c.fill(); c.globalAlpha = 1;
        }
      }
      const linea = T < 3.3 ? b1 : b2 > 0 && T < 6.9 ? b2 : -99;
      if (linea > 0) { c.fillStyle = T < 3.3 ? K.r : K.t; c.globalAlpha = 0.85; c.fillRect(linea - 3 * u, 3 * u, 0.5 * u, H - 6 * u); c.globalAlpha = 1; }
    },
    // Aguja que corre hacia "rápido"
    velocidad(c, t, W, H, u) {
      const T = t % 5, cx0 = W / 2, cy0 = H * 0.78, r = Math.min(W * 0.34, H * 0.62);
      c.globalAlpha = 0.18; c.fillStyle = K.t;
      for (let i = 0; i < 9; i++) {
        const y = H * (0.1 + ((i * 0.137) % 0.8)), x = W - (((t * (60 + i * 17) * u / 10) + i * 23 * u) % (W + 40 * u));
        c.fillRect(x, y, (14 + (i % 4) * 6) * u, 0.5 * u);
      }
      c.globalAlpha = 1; c.lineCap = 'round'; c.lineWidth = 2.2 * u;
      c.strokeStyle = K.t; c.beginPath(); c.arc(cx0, cy0, r, Math.PI, Math.PI * 1.72); c.stroke();
      c.strokeStyle = K.r; c.beginPath(); c.arc(cx0, cy0, r, Math.PI * 1.75, Math.PI * 2); c.stroke();
      const k = T < 4.4 ? ease(T / 1.1) : 1 - ease((T - 4.4) / 0.6), temblor = T > 1.1 && T < 4.4 ? Math.sin(t * 40) * 0.012 : 0;
      const a = Math.PI + (0.06 + k * 0.86) * Math.PI + temblor;
      c.strokeStyle = K.t; c.lineWidth = 1.1 * u; c.beginPath(); c.moveTo(cx0, cy0); c.lineTo(cx0 + Math.cos(a) * r * 0.86, cy0 + Math.sin(a) * r * 0.86); c.stroke();
      c.fillStyle = K.t; c.beginPath(); c.arc(cx0, cy0, 2 * u, 0, 7); c.fill();
      c.font = `italic ${3.6 * u}px Lora, Georgia, serif`; c.textAlign = 'center';
      c.fillText('lenta', cx0 - r, cy0 + 6 * u); c.fillStyle = K.r; c.fillText('rápida', cx0 + r, cy0 + 6 * u);
    },
    // Pulso de una web en línea
    pulso(c, t, W, H, u) {
      const base = H * 0.55, vel = 22 * u, desplaz = t * vel;
      c.strokeStyle = K.t; c.lineWidth = 0.7 * u; c.lineJoin = 'round'; c.beginPath();
      for (let x = 0; x <= W; x += u * 0.6) {
        const s = (x + desplaz) / u, fase = s % 46;
        let y = 0;
        if (fase > 20 && fase < 22) y = -(fase - 20) * 4;
        else if (fase >= 22 && fase < 24) y = -8 + (fase - 22) * 9;
        else if (fase >= 24 && fase < 26) y = 10 - (fase - 24) * 5;
        else if (fase > 30 && fase < 36) y = -Math.sin(((fase - 30) / 6) * Math.PI) * 2.2;
        if (x === 0) c.moveTo(x, base + y * u); else c.lineTo(x, base + y * u);
      }
      c.stroke();
      const latido = 0.5 + 0.5 * Math.sin(t * 4);
      c.fillStyle = K.r; c.globalAlpha = 0.35 + 0.65 * latido;
      c.beginPath(); c.arc(8 * u, 10 * u, 1.4 * u, 0, 7); c.fill(); c.globalAlpha = 1;
      c.fillStyle = K.t; c.font = `italic ${3.8 * u}px Lora, Georgia, serif`; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('En línea', 11.5 * u, 10.3 * u);
      for (let i = 0; i < 30; i++) {
        const w = (W - 16 * u) / 30;
        c.fillStyle = K.t; c.globalAlpha = 0.75;
        c.fillRect(8 * u + i * w, H - 14 * u, w - 0.8 * u, 5 * u);
      }
      c.globalAlpha = 1;
    },
  };

  document.querySelectorAll('.serv-anim').forEach((cv) => {
    const dibujo = ANIMS[cv.dataset.anim], c = cv.getContext('2d'), m = { x: 0, y: 0, dentro: false }, pal = PALETAS[cv.dataset.tono] || PALETAS.claro;
    let W = 0, H = 0, u = 1, raf = 0, ultimo = 0, t0 = performance.now();
    const pintar = (ahora) => {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H);
      K = pal;
      dibujo(c, (ahora - t0) / 1000, W, H, u, m);
    };
    const cuadro = (ahora) => {
      raf = requestAnimationFrame(cuadro);
      if (ahora - ultimo < 32) return; // ~30 cuadros por segundo bastan
      ultimo = ahora; pintar(ahora);
    };
    new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), r = cv.getBoundingClientRect();
      W = cv.width = Math.round(r.width * dpr); H = cv.height = Math.round(r.height * dpr); u = W / 100;
      pintar(RM ? t0 + 5200 : performance.now());
    }).observe(cv);
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect(), k = W / r.width;
      m.x = (e.clientX - r.left) * k; m.y = (e.clientY - r.top) * k; m.dentro = true;
    });
    cv.addEventListener('pointerleave', () => { m.dentro = false; });
    let visible = false;
    const seguir = () => {
      const anda = visible && !movimiento.pausado;
      if (anda && !raf) raf = requestAnimationFrame(cuadro);
      if (!anda && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    if (!RM) { alVerse(cv, (v) => { visible = v; seguir(); }); movimiento.alCambiar.add(seguir); }
  });

  /* ---------- Precios: cotizador por funciones, servicio VIP y ficha del cliente ---------- */
  {
    const TEL = '5355633280';
    const form = $('#cotizador'), total = $('#cot-total'), plazo = $('#cot-plazo'), mensual = $('#cot-mensual');
    const vipLinea = $('#cot-vip-linea'), insignia = $('#cot-insignia'), estado = $('#cot-estado'), resumen = $('#cot-resumen');
    const envio = $('#cot-envio'), folioEl = $('#cot-folio'), btnCompartir = $('#cot-compartir');
    let solicitud = null; // { folio, archivo } del último PDF firmado
    const extras = [...form.querySelectorAll('input[name=extra]')], mant = form.querySelector('input[name=mant]'), vip = form.querySelector('input[name=vip]');
    const RECARGO = Number(vip.dataset.recargo) / 100; // 0,30
    const rango = (txt) => txt.split('-').map(Number);
    const textoPlazo = (min, max) => {
      if (max <= 14) return `de ${min} a ${max} días`;
      const a = Math.max(1, Math.round(min / 7)), b = Math.max(a + 1, Math.ceil(max / 7));
      return `de ${a} a ${b} semanas`;
    };
    let mostrado = 90, cuenta = {};
    const contar = (meta) => { // el número corre hasta el nuevo total
      if (RM) { total.textContent = meta; mostrado = meta; return; }
      const inicio = mostrado, t0 = performance.now();
      const paso = (t) => {
        const k = Math.min(1, (t - t0) / 350), v = Math.round(inicio + (meta - inicio) * (1 - (1 - k) ** 3));
        total.textContent = v; mostrado = v;
        if (k < 1) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    };

    const calcular = () => {
      const base = form.querySelector('input[name=base]:checked');
      let proyecto = Number(base.dataset.precio), [min, max] = rango(base.dataset.dias);
      const elegidas = [];
      for (const ex of extras) {
        const incluido = (ex.dataset.incluido || '').split(' ').includes(base.value), label = ex.closest('label'), mas = label.querySelector('.cot-mas');
        ex.disabled = incluido;
        label.classList.toggle('incluido', incluido);
        mas.textContent = incluido ? 'incluido' : `+${ex.dataset.precio} USD`;
        if (incluido || !ex.checked) continue;
        proyecto += Number(ex.dataset.precio);
        const d = Number(ex.dataset.dias);
        min += Math.ceil(d / 2); max += d;
        elegidas.push(`${ex.dataset.nombre} (+${ex.dataset.precio} USD)`);
      }
      const esVip = vip.checked;
      // VIP: +30 % sobre todo lo contratado y la mitad de espera
      const recargo = esVip ? Math.round(proyecto * RECARGO) : 0;
      if (esVip) { min = Math.max(2, Math.ceil(min * 0.5)); max = Math.max(min + 1, Math.ceil(max * 0.5)); }
      const cuota = mant.checked ? Math.round(Number(mant.dataset.precio) * (esVip ? 1 + RECARGO : 1)) : 0;
      const totalProyecto = proyecto + recargo;

      contar(totalProyecto);
      plazo.textContent = `Entrega estimada: ${textoPlazo(min, max)}${esVip ? ', con prioridad VIP' : ''}.`;
      vipLinea.hidden = !esVip;
      vipLinea.textContent = esVip ? `Incluye el servicio VIP: ${proyecto} USD + ${recargo} USD (30 %).` : '';
      mensual.hidden = !mant.checked;
      mensual.textContent = mant.checked ? `Más ${cuota} USD al mes de mantenimiento y alojamiento${esVip ? ' con atención prioritaria' : ''}.` : '';
      insignia.hidden = !esVip;
      resumen.classList.toggle('es-vip', esVip);
      cuenta = { base, elegidas, proyecto, recargo, totalProyecto, esVip, cuota, plazo: textoPlazo(min, max) };
    };

    /* Validación: mensajes concretos junto a cada campo, sin depender de los globos del navegador */
    const campos = {
      nombre: { el: $('#d-nombre'), msg: (v) => (v.length < 2 ? 'Escribe tu nombre y apellidos.' : '') },
      lugar: { el: $('#d-lugar'), msg: (v) => (v.length < 2 ? 'Indica tu país y tu ciudad.' : '') },
      idea: { el: $('#d-idea'), msg: (v) => (v.length < 20 ? `Cuéntanos un poco más sobre el proyecto: faltan ${20 - v.length} caracteres.` : '') },
      correo: { el: $('#d-correo'), msg: (v) => (v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'Revisa el correo: debe tener la forma nombre@dominio.com.' : '') },
      acepta: { el: $('#d-acepta'), msg: () => ($('#d-acepta').checked ? '' : 'Marca la casilla para que podamos usar tus datos en el presupuesto.') },
    };
    // Texto limpio: sin caracteres de control y con los espacios normalizados
    const limpio = (v) => String(v || '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/[ \t]+/g, ' ').trim();
    const marcar = (c, error) => {
      c.el.setAttribute('aria-invalid', error ? 'true' : 'false');
      $('#e-' + c.el.name).textContent = error;
    };
    const validar = () => {
      let primero = null;
      for (const c of Object.values(campos)) {
        const error = c.msg(limpio(c.el.value));
        marcar(c, error);
        if (error && !primero) primero = c.el;
      }
      if (primero) {
        const plegable = primero.closest('details');
        if (plegable) plegable.open = true;
        primero.focus({ preventScroll: true });
        primero.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' });
      }
      return !primero;
    };
    for (const c of Object.values(campos)) c.el.addEventListener('input', () => { if (c.el.getAttribute('aria-invalid') === 'true') marcar(c, c.msg(limpio(c.el.value))); });
    const idea = $('#d-idea'), cuentaIdea = $('#d-idea-cuenta');
    idea.addEventListener('input', () => { cuentaIdea.textContent = idea.value.length; });

    // Referencia corta para identificar la solicitud en la conversación: MS-AAMMDD-XXXX
    const referencia = () => {
      const f = new Date(), n = new Uint32Array(1);
      crypto.getRandomValues(n);
      const fecha = [f.getFullYear() % 100, f.getMonth() + 1, f.getDate()].map((x) => String(x).padStart(2, '0')).join('');
      return `MS-${fecha}-${n[0].toString(36).toUpperCase().padStart(4, '0').slice(-4)}`;
    };

    const redactar = () => {
      const v = (n) => limpio(form.elements[n].value);
      const tengo = [...form.querySelectorAll('input[name=tengo]:checked')].map((x) => x.value);
      const c = cuenta, lineas = [];
      const dato = (etq, val) => { if (val) lineas.push(`${etq}: ${val}`); };
      lineas.push('Hola, Miche Studios. Quiero solicitar un presupuesto.', '', '*Datos del cliente*');
      dato('Nombre', v('nombre')); dato('Negocio o marca', v('negocio')); dato('País y ciudad', v('lugar'));
      dato('Correo', v('correo')); dato('Otro teléfono', v('tel'));
      lineas.push('', '*Proyecto*');
      dato('Tipo', `${c.base.dataset.nombre} (${c.base.dataset.precio} USD)`);
      dato('Funciones adicionales', c.elegidas.join(', ') || 'ninguna');
      dato('Servicio VIP', c.esVip ? `sí (+30 %, ${c.recargo} USD)` : 'no');
      dato('Mantenimiento y alojamiento', c.cuota ? `sí (${c.cuota} USD al mes)` : 'no');
      lineas.push('', '*Estimación de la web*');
      dato('Precio de partida', `${c.totalProyecto} USD`);
      dato('Entrega estimada', c.plazo);
      dato('Fecha deseada', v('cuando') || 'sin fecha concreta');
      dato('Forma de pago preferida', v('pago') || 'por decidir');
      lineas.push('', '*Lo que necesito*', v('idea'));
      if (tengo.length || v('ref')) {
        lineas.push('', '*Material disponible*');
        dato('Ya tengo', tengo.join(', '));
        dato('Webs de referencia', v('ref'));
      }
      if (solicitud && solicitud.folio) lineas.push('', `Folio de la solicitud: ${solicitud.folio}`, 'Te adjunto el PDF firmado de la solicitud.');
      else lineas.push('', `Referencia: ${referencia()}`, 'Acepté el aviso de privacidad de la web.');
      return lineas.join('\n');
    };

    const avisar = (txt) => { estado.textContent = txt; };
    // Cualquier cambio después de generar el PDF obliga a generarlo de nuevo
    const invalidar = () => {
      if (!solicitud) return;
      solicitud = null; envio.hidden = true;
      avisar('Cambiaste la solicitud: genera el PDF de nuevo para enviarla.');
    };
    form.addEventListener('change', (e) => {
      invalidar();
      if (e.target.closest('.cot-datos')) return;
      calcular(); sonido.tic();
    });
    form.addEventListener('input', (e) => { if (e.target.closest('.cot-datos')) invalidar(); });

    const datosSolicitud = () => {
      const v = (n) => limpio(form.elements[n].value);
      return {
        base: form.querySelector('input[name=base]:checked').value,
        extras: extras.filter((x) => x.checked && !x.disabled).map((x) => x.dataset.nombre),
        mant: mant.checked, vip: vip.checked,
        cliente: { nombre: v('nombre'), negocio: v('negocio'), lugar: v('lugar'), correo: v('correo'), tel: v('tel') },
        acepta: form.elements.acepta.checked,
        idea: v('idea'), cuando: v('cuando'), pago: v('pago'), ref: v('ref'),
        tengo: [...form.querySelectorAll('input[name=tengo]:checked')].map((x) => x.value),
      };
    };
    const descargar = (archivo) => {
      const url = URL.createObjectURL(archivo), a = Object.assign(document.createElement('a'), { href: url, download: archivo.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    };
    // El servidor calcula el precio, asigna el folio y firma el PDF
    const generarPDF = async () => {
      avisar('Generando tu solicitud firmada…');
      try {
        const r = await fetch('api/solicitud', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datosSolicitud()) });
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'sin respuesta del servidor'); }
        const folio = r.headers.get('X-Folio'), archivo = new File([await r.blob()], `Solicitud-${folio}.pdf`, { type: 'application/pdf' });
        solicitud = { folio, archivo };
        descargar(archivo);
        folioEl.textContent = folio;
        btnCompartir.hidden = !(navigator.canShare && navigator.canShare({ files: [archivo] }));
        avisar('Listo: se descargó tu solicitud en PDF.');
      } catch (err) {
        solicitud = { folio: null };
        folioEl.textContent = 'sin PDF';
        btnCompartir.hidden = true;
        avisar('No se pudo generar el PDF ahora mismo. Puedes enviar la solicitud igualmente.');
      }
      envio.hidden = false;
      envio.querySelector('button:not([hidden])').focus({ preventScroll: true });
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      avisar('');
      if (!validar()) { avisar('Revisa los campos marcados para completar la solicitud.'); return; }
      const via = e.submitter ? e.submitter.value : 'pdf';
      if (via === 'pdf' || !solicitud) { sonido.golpe(); await generarPDF(); return; }
      const texto = redactar();
      if (via === 'compartir') {
        try { await navigator.share({ files: [solicitud.archivo], title: `Solicitud ${solicitud.folio}`, text: texto }); avisar('Solicitud compartida. Gracias, te responderemos pronto.'); }
        catch (err) { if (err.name !== 'AbortError') avisar('No se pudo compartir. Envíala por WhatsApp y adjunta el PDF descargado.'); }
        return;
      }
      if (via === 'copiar') {
        try { await navigator.clipboard.writeText(texto); avisar('Resumen copiado. Puedes pegarlo en Instagram o en un correo.'); }
        catch (err) { avisar('No se pudo copiar automáticamente. Envíalo por WhatsApp o por SMS.'); }
        return;
      }
      if (via === 'sms') { location.href = `sms:+${TEL}?&body=${encodeURIComponent(texto)}`; avisar('Abriendo tu aplicación de mensajes…'); return; }
      window.open(`https://wa.me/${TEL}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
      avisar('Abriendo WhatsApp…');
    });
    // Intro en un campo de texto no envía la solicitud a medias
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('.cot-datos input:not([type=checkbox])')) e.preventDefault();
    });
    calcular();
  }

  /* ---------- El problema: las preguntas de siempre se convierten en una web que las contesta ---------- */
  {
    const sec = $('#problema'), escena = $('.prob-escena', sec), web = $('.prob-web', sec), antes = $('.prob-antes', sec), despues = $('.prob-despues', sec), nota = $('.prob-nota', sec);
    const burbujas = [...sec.querySelectorAll('.burbuja')].map((el, i) => ({ el, giro: [-3, 2.5, 1.5, -2, 3, -4][i], hueco: el.dataset.a ? $(`[data-hueco="${el.dataset.a}"]`, sec) : null, x: 0, y: 0 }));
    const suave = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
    const mover = (el, opacidad, transform) => { el.style.opacity = opacidad; el.style.transform = transform; };

    // Cuánto tiene que viajar cada mensaje para caer en su hueco. Las posiciones no cuentan las transformaciones en marcha.
    const medir = () => {
      const lugar = (el) => { let x = 0, y = 0, e = el; while (e && e !== escena) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y }; };
      for (const b of burbujas) {
        if (!b.hueco) continue;
        const d = lugar(b.el), h = lugar(b.hueco);
        b.x = h.x + Math.min(b.hueco.offsetWidth, 150) / 2 - (d.x + b.el.offsetWidth / 2);
        b.y = h.y + b.hueco.offsetHeight / 2 - (d.y + b.el.offsetHeight / 2);
      }
    };
    const pintar = () => {
      const r = sec.getBoundingClientRect(), H = innerHeight, p = tramo(-r.top, 0, r.height - H), llegada = tramo(-r.top, -H * 0.75, 0);
      if (r.bottom < 0 || r.top > H) return;
      burbujas.forEach((b, i) => {
        const a = suave(tramo(llegada, 0.18 + i * 0.13, 0.36 + i * 0.13)); // van llegando, una detrás de otra
        const k = b.hueco ? suave(tramo(p, 0.16 + i * 0.09, 0.36 + i * 0.09)) : 0;
        const fuera = b.hueco ? tramo(k, 0.72, 0.94) : tramo(p, 0.68, 0.74); // el «¿Hola?» de las 11:47 ya no hace falta
        mover(b.el, a * (1 - fuera), `translate(${b.x * k}px, ${b.y * k + (1 - a) * 26 - Math.sin(k * Math.PI) * 34}px) rotate(${b.giro * (1 - k)}deg) scale(${0.94 + 0.06 * a - 0.26 * k})`);
        if (b.hueco) b.hueco.classList.toggle('dicho', k > 0.9);
      });
      const w = suave(tramo(p, 0.02, 0.2));
      mover(web, w, `translateY(${(1 - w) * 70}px) scale(${0.96 + 0.04 * w})`);
      nota.style.opacity = w;
      const cambio = tramo(p, 0.42, 0.56);
      mover(antes, 1 - tramo(cambio, 0, 0.5), `translateY(${-14 * cambio}px)`);
      mover(despues, tramo(cambio, 0.5, 1), `translateY(${14 * (1 - cambio)}px)`);
      const llega = p > 0.8;
      if (llega !== escena.classList.contains('llega')) { escena.classList.toggle('llega', llega); if (llega) sonido.golpe(); }
    };
    const pedir = alMover(() => { if (sec.classList.contains('en-escena')) pintar(); });
    // En un teléfono muy bajo, o acostado, la tarjeta no cabe entera: ahí la sección se queda quieta, con todo a la vista
    const preparar = () => {
      sec.classList.add('en-escena');
      const activa = !RM && web.offsetHeight <= escena.clientHeight + 12 && innerHeight > 560;
      sec.classList.toggle('en-escena', activa);
      if (!activa) { for (const el of [web, nota, antes, despues, ...burbujas.map((b) => b.el)]) el.removeAttribute('style'); return; }
      medir(); pedir();
    };
    preparar();
    let ancho = innerWidth, alto = innerHeight; // la barra del navegador sube y baja al deslizar: eso no es un cambio de tamaño
    addEventListener('resize', () => { if (innerWidth !== ancho || Math.abs(innerHeight - alto) > 160) { ancho = innerWidth; alto = innerHeight; preparar(); } else pedir(); });
    if (document.fonts) document.fonts.ready.then(preparar);
  }

  /* ---------- La firma: cada compromiso dibuja una pieza del sello y el quinto lo entinta ---------- */
  {
    const firma = $('#firma'), promesas = [...firma.querySelectorAll('.promesa')];
    if (!RM) {
      let sellado = false;
      const actualizar = () => {
        const H = innerHeight, caja = firma.getBoundingClientRect();
        if (caja.bottom < -H || caja.top > 2 * H) return;
        const k = promesas.map((li) => tramo(-li.getBoundingClientRect().top, -H * 0.86, -H * 0.5)), tinta = k[4], s = firma.style;
        for (let i = 0; i < 4; i++) s.setProperty(`--k${i + 1}`, ((1 - k[i]) * 1.01).toFixed(3));
        s.setProperty('--to', (1 - tinta).toFixed(3));
        s.setProperty('--relleno', tinta.toFixed(3));
        s.setProperty('--escala', (1.05 - 0.05 * tinta).toFixed(3));
        s.setProperty('--giro', `${(-4 * (1 - tinta)).toFixed(2)}deg`);
        if (tinta >= 1 && !sellado) { sellado = true; sonido.golpe(); }
        if (tinta < 0.4) sellado = false;
      };
      addEventListener('resize', alMover(actualizar));
      actualizar();
    }
    // Lo que ha bajado de verdad esta página, medido en el navegador de quien la visita
    const peso = $('#peso'), kb = $('#peso-kb'), TIPICA = 2559;
    const pesar = () => {
      const bytes = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')].reduce((n, r) => n + (r.transferSize || 0), 0);
      if (!bytes) return; // navegadores que no lo cuentan: se queda la cifra medida al publicar
      const n = Math.max(1, Math.round(bytes / 1024));
      kb.textContent = n.toLocaleString('es');
      $('#peso-guardada').hidden = n > 60;
      peso.style.setProperty('--peso', Math.min(1, n / TIPICA).toFixed(4));
    };
    peso.style.setProperty('--peso', 0);
    const io = alVerse(peso, (v) => { if (v) { pesar(); io.disconnect(); } }, '-12% 0px');
  }

  /* ---------- Zona Beats: la onda del reproductor ---------- */
  {
    const onda = $('#zb-onda');
    let html = '';
    for (let i = 0; i < 48; i++) {
      const h = 18 + Math.abs(Math.sin(i * 0.55) * 60 + Math.sin(i * 1.7) * 22);
      html += `<span data-h="${Math.min(100, h).toFixed(0)}" data-d="${(-(i % 7) * 0.2).toFixed(1)}"></span>`;
    }
    onda.innerHTML = html;
    onda.querySelectorAll('span').forEach((s) => {
      s.style.setProperty('--h', s.dataset.h + '%');
      s.style.setProperty('--d', s.dataset.d + 's');
    });
    const vista = $('.caso-vista');
    alVerse(vista, (v) => vista.classList.toggle('vivo', v && !RM));
  }

  /* ---------- Portada: el sello en metal reemplaza a la tinta con un fundido ---------- */
  modulo3d.then((m) => {
    if (!m) return; // sin WebGL o sin datos: la portada se queda con la tinta de puntos
    const zona = $('#hero-sello');
    const metal = m.montar(zona, zona, SELLO, {
      reducido: RM, alTocar: sonido.tic, alSellar: sonido.golpe, puntero: $('#inicio'), distancia: 300,
    });
    if (!metal) return;
    movimiento.alCambiar.add(metal.pausar);
    if (movimiento.pausado) metal.pausar(true);
    zona.setAttribute('tabindex', '0');
    zona.setAttribute('role', 'img');
    zona.setAttribute('aria-label', 'Sello de Miche Studios en metal. Arrástralo o usa las flechas del teclado para girarlo; pulsa Intro para sellar.');
    zona.classList.add('en-metal');
    $('#hero-pista').textContent = 'Arrastra el sello para girarlo. Tócalo para sellar.';
    setTimeout(() => tinta.apagar(), 1200);
  });

  /* ---------- Contacto: la tinta de puntos se reúne al llegar ---------- */
  {
    const cv = $('#tinta-contacto'), t = crearTinta(cv);
    const io = alVerse(cv, (v) => { if (v) { t.reunir(); io.disconnect(); } }, '-15% 0px');
  }
}
