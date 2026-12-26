/* Miche Studios — el sello en metal (Three.js).
   Placa de acero oscuro con el sello en relieve de metal rojo lacado.
   Se carga solo cuando el contacto está cerca; si no hay WebGL, la página
   conserva el sello CSS. Todo el código se sirve desde el propio dominio (CSP 'self'). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, ExtrudeGeometry,
  MeshPhysicalMaterial, DirectionalLight, PMREMGenerator, ACESFilmicToneMapping,
  SRGBColorSpace, MathUtils,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

const LADO = 108, GROSOR = 12, RELIEVE = 2.6;

// Formas del sello a partir del trazado SVG (regla evenodd: los huecos quedan como agujeros)
const formasDelSello = (d) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}" fill="#000" fill-rule="evenodd"/></svg>`;
  const { paths } = new SVGLoader().parse(svg);
  return paths.flatMap((p) => p.toShapes());
};

const caraEnRelieve = (formas, material) => {
  const geo = new ExtrudeGeometry(formas, {
    depth: RELIEVE, curveSegments: 10,
    bevelEnabled: true, bevelThickness: 0.45, bevelSize: 0.35, bevelOffset: -0.35, bevelSegments: 2,
  });
  // SVG tiene la Y hacia abajo: girar 180° en X la endereza sin invertir las caras
  geo.rotateX(Math.PI);
  geo.translate(-50, 50, RELIEVE);
  const malla = new Mesh(geo, material);
  malla.position.z = GROSOR / 2 - 0.4;
  return malla;
};

export function montar(zona, escenario, d, { reducido = false, alTocar = () => {}, alSellar = () => {}, puntero = zona, distancia = 292 } = {}) {
  const lienzo = document.createElement('canvas');
  lienzo.className = 'sello3d';
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas: lienzo, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (e) {
    return null; // sin WebGL: se queda el sello CSS
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const escena = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  pmrem.dispose();

  const camara = new PerspectiveCamera(30, 1, 10, 2000);
  camara.position.set(0, 0, distancia);

  // Luz principal cálida arriba a la izquierda y un contraluz rojizo que dibuja el canto
  const clave = new DirectionalLight(0xfff1df, 3.2); clave.position.set(-160, 200, 180);
  const contra = new DirectionalLight(0xff9a80, 1.6); contra.position.set(200, -60, -160);
  escena.add(clave, contra);

  const acero = new MeshPhysicalMaterial({ color: 0x2f2b27, metalness: 1, roughness: 0.34, clearcoat: 0.4, clearcoatRoughness: 0.35 });
  // Rojo anodizado: base más honda que el rojo de marca, porque el metal suma brillo al reflejar
  const rojo = new MeshPhysicalMaterial({ color: 0xb3261a, metalness: 0.92, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.25 });

  const sello = new Group();
  sello.add(new Mesh(new RoundedBoxGeometry(LADO, LADO, GROSOR, 4, 5), acero));
  const formas = formasDelSello(d);
  const frente = caraEnRelieve(formas, rojo);
  const dorso = frente.clone(); // el dorso lleva el sello en espejo, legible por detrás
  dorso.rotation.y = Math.PI;
  dorso.position.z = -frente.position.z;
  sello.add(frente, dorso);
  escena.add(sello);

  escenario.append(lienzo);

  // Estado: giro con inercia, inclinación hacia el puntero y un "golpe" al tocar
  let rx = -0.24, ry = 0.5, vx = 0, vy = 0, incX = 0, incY = 0, objX = 0, objY = 0;
  let arrastre = null, movido = 0, golpe = 0, raf = 0, visible = false, ancho = 0, alto = 0;

  const medir = () => {
    const r = lienzo.getBoundingClientRect();
    if (!r.width || (r.width === ancho && r.height === alto)) return;
    ancho = r.width; alto = r.height;
    renderer.setSize(ancho, alto, false);
    camara.aspect = ancho / alto;
    camara.updateProjectionMatrix();
  };
  const pintar = () => {
    sello.rotation.set(rx + incX, ry + incY, 0);
    const k = Math.sin(Math.min(1, golpe) * Math.PI); // 0 → 1 → 0
    sello.position.z = -k * 26;
    sello.scale.setScalar(1 - k * 0.04);
    renderer.render(escena, camara);
  };
  const cuadro = () => {
    raf = 0;
    if (!visible) return;
    medir();
    if (!arrastre) {
      ry += vy; rx += vx; vy *= 0.94; vx *= 0.94;
      if (!reducido && Math.abs(vy) < 0.003) ry += 0.0032; // giro lento cuando nadie lo toca
      rx += (-0.24 - rx) * 0.02;
    }
    rx = MathUtils.clamp(rx, -1.2, 1.2);
    incX += (objX - incX) * 0.08; incY += (objY - incY) * 0.08;
    if (golpe > 0) golpe = golpe >= 1 ? 0 : golpe + 0.055;
    pintar();
    if (!reducido || arrastre || golpe > 0 || Math.abs(vx) + Math.abs(vy) > 0.001 || Math.abs(objX - incX) + Math.abs(objY - incY) > 0.001) {
      raf = requestAnimationFrame(cuadro);
    }
  };
  const mover = () => { if (!raf) raf = requestAnimationFrame(cuadro); };

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) mover(); }, { rootMargin: '60px' });
  io.observe(zona);
  new ResizeObserver(() => { medir(); if (!raf) pintar(); }).observe(lienzo);

  const ctl = new AbortController(), op = { signal: ctl.signal };
  zona.addEventListener('pointerdown', (e) => {
    arrastre = { x: e.clientX, y: e.clientY }; movido = 0;
    zona.setPointerCapture(e.pointerId);
    mover();
  }, op);
  // Se inclina hacia el cursor en toda el área indicada (la portada entera, o la propia zona)
  puntero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || arrastre) return;
    const r = puntero.getBoundingClientRect();
    objY = ((e.clientX - r.left) / r.width - 0.5) * 0.42;
    objX = ((e.clientY - r.top) / r.height - 0.5) * 0.3;
    mover();
  }, op);
  puntero.addEventListener('pointerleave', () => { objX = objY = 0; mover(); }, op);
  zona.addEventListener('pointermove', (e) => {
    if (!arrastre) return;
    const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
    movido += Math.abs(dx) + Math.abs(dy);
    ry += dx * 0.009; rx += dy * 0.009; vy = dx * 0.009; vx = dy * 0.009;
    arrastre = { x: e.clientX, y: e.clientY };
    mover();
  }, op);
  const soltar = () => {
    if (arrastre && movido < 6) { golpe = 0.001; alSellar(); } // un toque sin arrastrar: sella
    arrastre = null; mover();
  };
  zona.addEventListener('pointerup', soltar, op);
  zona.addEventListener('pointercancel', () => { arrastre = null; }, op);
  zona.addEventListener('keydown', (e) => {
    const paso = { ArrowLeft: [0, -0.26], ArrowRight: [0, 0.26], ArrowUp: [-0.26, 0], ArrowDown: [0.26, 0] }[e.key];
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); golpe = 0.001; alSellar(); mover(); return; }
    if (!paso) return;
    e.preventDefault();
    rx += paso[0]; ry += paso[1]; vx = vy = 0;
    alTocar(); mover();
  }, op);

  medir();
  pintar();
  const siempreQuieto = reducido;
  return { lienzo, pausar(v) { reducido = siempreQuieto || v; mover(); }, detener() { ctl.abort(); io.disconnect(); cancelAnimationFrame(raf); renderer.dispose(); } };
}
