# Miche Studios — sitio web

Web de 爪丨匚卄乇.studios: HTML, CSS y JavaScript servidos por un `server.js` de Node. El servidor también genera y firma los documentos en PDF (solicitud, presupuesto y liquidación), para lo que usa dos dependencias: `pdf-lib` y `qrcode-generator`.

## Probar en tu PC

```bash
npm install
npm start
npm test      # 36 pruebas: precios, documentos, panel, proyectos, cabeceras y accesos
```

Abre http://localhost:3000. Sin variables, la web funciona, el servidor firma con una clave temporal y el panel de documentos queda desactivado. Para probarlo todo, copia `.env.example` a `.env`, rellénalo y arranca con `node --env-file=.env server.js`.

## Publicar en Railway

1. Sube esta carpeta a un repositorio de GitHub.
2. En Railway: New Project → Deploy from GitHub repo → elige el repositorio.
3. Railway detecta `package.json`, instala las dependencias y ejecuta `npm start`.
4. En Variables, añade las de `.env.example`: al menos `FIRMA_CLAVE_PRIVADA`, `ADMIN_CLAVE` y `SITIO_URL` (ver "Documentos firmados" más abajo).
5. En Settings → Networking → Generate Domain (o conecta tu dominio propio).

## Dónde cambiar cada cosa

| Qué | Archivo |
| --- | --- |
| Textos, servicios, proyectos, WhatsApp e Instagram | `public/index.html` |
| Colores, tipografía y diseño | `public/estilos.css` (los colores están al principio, en `:root`) |
| Animaciones, sonido, pantalla de entrada | `public/app.js` |
| Los proyectos que se apilan, y el ojo de IslaVisual | `public/proyectos.js`, `public/ojo3d.js` |
| Pantallas de los proyectos, en AVIF y WebP | `public/capturas/` |
| Estilos del panel, la verificación y el aviso legal | `public/documentos.css` |
| Sello en metal de la portada (Three.js) | `fuente-3d/sello3d.js` → genera `public/sello3d.js` |
| Cabeceras de seguridad, rutas de documentos y panel | `server.js` |
| Compresión y caché de los archivos | `estaticos.js` |
| La hora de Cuba | `hora-cuba.js` |
| Cuánto tarda cada página | `tiempos.js` |
| Precios, cláusulas y diseño de los PDF | `documentos.js` |
| Panel privado y página de verificación | `public/admin.html`, `public/verificar.html` |

## Qué trae

- Pantalla de entrada con o sin sonido (el sonido se genera en el navegador, no hay archivos de audio). El porcentaje de carga dibuja el sello trazo a trazo; al terminar se entinta y lo cruza un brillo. Solo se muestra una vez por visita.
- Portada con el sello en metal delante del logotipo gigante, sobre una malla de color que se mueve despacio. El sello sigue al cursor, se gira arrastrándolo y "sella" al tocarlo.
- Menú flotante de vidrio, franjas cruzadas con los servicios y un pie con el logotipo a todo lo ancho.
- Servicios en bento: seis piezas de distintos tamaños y colores, cada una con su animación (solo corren cuando están a la vista). Al pasar el cursor por una, las demás se desenfocan.
- **El problema, contado con el scroll:** seis mensajes sin contestar («¿precio?», «¿todavía lo tienes?») vuelan a su hueco en una página de producto que los responde, y a las 11:52 de la noche llega un pedido. En un teléfono muy bajo, acostado o con «reducir movimiento», se ve todo quieto.
- **Cinco compromisos:** cada uno dibuja una pieza del sello y el quinto lo entinta con un golpe. El primero enseña cuántos datos ha gastado la página de verdad, medidos en el navegador de quien la visita (unos 260 KB la primera vez), frente a los 2.559 KB de una portada típica en el teléfono (HTTP Archive, julio de 2025).
- Lo que se mueve sin parar se detiene con «Pausar el movimiento», debajo de las franjas.
- Cotizador por funciones con servicio VIP: suma un 30 % a todo lo contratado (también al mantenimiento) y reduce la espera a la mitad (50 % menos de tiempo). Lo que incluye se explica en la tarjeta y en las preguntas frecuentes.
- Ficha del cliente en el cotizador. Nombre, país y ciudad y la descripción del proyecto son obligatorios; el resto es opcional. Hay que marcar la casilla del aviso de privacidad: el servidor la exige y escribe en el PDF el día y la hora. Después, la web redacta un mensaje ordenado (datos, proyecto, estimación, necesidades, material y folio) que se abre en WhatsApp o en la aplicación de SMS, o se copia. El servidor usa los datos en el momento para firmar el PDF y no guarda nada.
- Contacto con el sello de puntos de tinta: se reúne al llegar y se dispersa con el cursor o el dedo.
- El sello en metal solo se descarga si el navegador tiene WebGL, nunca con el ahorro de datos activado ni en redes 2G (unos 130 KB comprimidos). Sin él, la portada muestra el sello de tinta.
- **Proyectos recientes:** Zona Beats, Vitrina e IslaVisual, cada uno en una lámina con su propio color que tapa a la anterior al bajar. Las pantallas son capturas de las aplicaciones de verdad con datos inventados. En la primera, la tienda cambia de color con el beat; en la segunda se recorre la tienda y llega un pedido; en la tercera vive el ojo de IslaVisual, que mira al cursor. IslaVisual va sin enlace porque es privada, y sus pacientes son personajes de novela.
- Las pantallas de los proyectos bajan cuando la persona llega a ellas: unos 180 KB en un teléfono. Con ahorro de datos baja solo la primera de Zona Beats y el ojo se queda en foto. Acostado, con «reducir movimiento» o sin JavaScript, las láminas se leen una debajo de otra.
- La foto de "Nosotros" flota con el scroll.
- Escala de rojos en OKLCH (950 a 50) con contrastes comprobados: 700 para botones y texto rojo sobre papel, 300 para acentos sobre fondo oscuro.
- Línea roja bajo el menú que avanza con la lectura, y preguntas frecuentes que se abren con la altura animada (en navegadores que lo permiten).
- Respeta "reducir movimiento" del sistema: sin animaciones, todo visible.
- Funciona sin JavaScript: se ve todo el contenido.

## Documentos firmados (solicitud, presupuesto y liquidación)

La web genera tres documentos PDF, cada uno con folio único, firma digital Ed25519 y un código QR que lleva a `/verificar.html`:

| Documento | Quién lo genera | Para qué |
|---|---|---|
| Solicitud de presupuesto (`MS-S-…`) | El cliente, desde el cotizador | Estimación con los servicios elegidos y el pago inicial previsto. No es un contrato. |
| Presupuesto y orden de servicio (`MS-P-…`) | Tú, desde `/admin.html` | Precio final, pago inicial del 50 %, fecha de entrega, cláusulas y firmas. |
| Liquidación final (`MS-L-…`) | Tú, desde `/admin.html` | Total final, pagos recibidos, importe pendiente y fecha límite de pago. |

Si alguien cambia un importe, una fecha o un nombre, o inventa un documento, la verificación dice "Documento no válido". Un PDF se puede copiar (como cualquier archivo), pero una copia sin cambios es idéntica al original y no permite cobrar nada distinto.

### Configurar en Railway (Variables)

1. `FIRMA_CLAVE_PRIVADA`: ejecuta `npm install` y después `npm run claves` en tu PC, y copia el valor. **Guárdalo en un lugar seguro.** Si se pierde, los documentos ya emitidos dejan de verificarse; si se filtra, otra persona podría firmar en tu nombre.
2. `ADMIN_CLAVE`: la contraseña del panel, de al menos 12 caracteres. Tras 5 intentos fallidos, el panel se bloquea 15 minutos para esa conexión.
3. `SITIO_URL`: la dirección pública de la web, por ejemplo `https://michestudios.up.railway.app`. Es la que va dentro del QR.
4. Opcionales: `EMISOR_TITULAR` (tu nombre completo), `EMISOR_REGISTRO` (por ejemplo, tu NIT o licencia si estás inscrito) y `EMISOR_LUGAR`.

Sin `FIRMA_CLAVE_PRIVADA`, el servidor usa una clave temporal y la verificación avisa de que el documento no tiene validez real.

El servidor no guarda los documentos: **guarda tú una copia de cada PDF que emitas.**

Las fechas y los folios llevan el día de Cuba. Si cambias el texto de `public/aviso-legal.html`, cambia también su fecha y `AVISO_DEL` en `documentos.js`: es la versión que el cliente acepta, y una prueba avisa si no coinciden.

## Seguridad y rendimiento

- Política de contenido estricta (CSP): solo se ejecuta código de este dominio, sin scripts ni estilos en línea.
- HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` y `Permissions-Policy`.
- Solo acepta GET y HEAD, salvo las tres rutas de documentos (`/api/solicitud`, `/api/verificar`, `/api/admin/documento`), que exigen JSON, venir de la propia web y tienen límite de peticiones. Los precios se calculan en el servidor: no se pueden alterar desde el navegador.
- Bloquea rutas que intentan salir de `public/`.
- Tras cinco contraseñas malas, el panel se bloquea 15 minutos para esa IP. En Railway la IP sale de `X-Real-IP`, que escribe Railway; `X-Forwarded-For` la puede inventar cualquiera y antes servía para saltarse el bloqueo.
- Un error nuestro va al registro en JSON (`@evento:error_api` en Railway). La persona lee un aviso útil, nunca el detalle.
- Archivos comprimidos con Brotli o gzip y en memoria. Estilos y código llevan su huella en la dirección (`app.js?v=…`) y se guardan un año: al publicar un cambio, cada teléfono baja lo nuevo solo.
- `/salud` responde `{"ok":true}`: ponla en Railway como «Healthcheck Path».
- No usa cookies ni rastreadores: no hace falta aviso de cookies.
- La ficha del cliente se limpia y se limita en el navegador y otra vez en el servidor.

## Fuentes

Noto Serif JP y Lora, las dos con licencia SIL OFL (libres para uso comercial). Las licencias están en `public/fonts/LICENCIAS.txt`.

## Volver a generar el sello en metal

Solo hace falta si cambias `fuente-3d/sello3d.js`:

```bash
cd fuente-3d
npm install
npm run build
```

Three.js tiene licencia MIT; su aviso va al final de `public/sello3d.js`.
