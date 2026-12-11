# L'Amore — sitio de bodas

Sitio estático (HTML + CSS + JS, sin build). Usuarios y datos en Supabase (supabase-js por CDN).

## Páginas
- `index.html` — landing (hero, servicios, cómo funciona, galería, testimonios, CTA)
- `login.html` — inicio de sesión
- `registro.html` — registro (crea siempre una cuenta de **pareja**)
- `panel.html` — panel de la pareja (rol `pareja`)
- `admin/index.html` — panel de administración (rol `superadmin`), con menú lateral: Resumen, Bodas en curso, Nueva boda, Historial, Catálogo y Usuarios
- `compartir.html` — página pública del **enlace mágico** (`compartir.html#<token>`): la pareja ve el progreso de su boda sin iniciar sesión, en solo lectura, con un menú *Resumen · Presupuesto · Mesas* (`#<token>/presupuesto`, `#<token>/mesas` abren directamente esa sección)
- `confirmar.html` — página pública del **formulario de confirmación** de cada boda (`confirmar.html#<token>`): el invitado dice si viene y responde las preguntas, sin iniciar sesión. Sin cabecera del sitio: el diseño lo elige el superadmin
- `legal/` — aviso legal, privacidad, cookies, términos

## Estructura
- `assets/css/styles.css` — estilos globales
- `assets/js/layout.js` — cabecera, menú (responsive) y footer compartidos; se editan en un solo sitio
- `assets/js/session.js` — cliente Supabase, sesión y roles (`window.LAmore.auth`); se carga antes que `layout.js`
- `assets/js/wedding-ui.js` — formulario de boda, presupuesto por partidas y checklist de tareas, compartidos por los dos paneles
- `assets/js/seating-plan.js` — plan de mesas interactivo de cada boda, con el salón visto desde arriba y una bandeja de invitados agrupados por familia (pestaña «Mesas» del admin y sección del panel de pareja). Solo salen los invitados confirmados de la lista; los que se añaden desde la bandeja entran confirmados y, si se les quita «Confirmado», salen del plan. Al mover un elemento salen guías de alineación tipo Photoshop (bordes, centros, centro del salón y separaciones iguales; Alt para moverlo libre), hay una retícula opcional y las flechas lo mueven de 1 en 1. Al mover o seleccionar una mesa se ve la distancia en metros a sus vecinas, contando las sillas (escala 1 unidad = 2 cm, salón de 20 x 12,5 m). Las mesas rectangulares pueden llevar silla en la cabecera izquierda, en la derecha o en ambas (con plazas impares, solo una). El superadmin puede además cambiar el tamaño de mesas, pista, barra… con tiradores o desde la ficha. El plano es ilustrado: manteles con caída, cubiertos y copa en cada plaza, y elementos de decoración para vestir el salón (plantas, zona lounge, buffet, mesas de cóctel, photocall, además de pista, barra, música y entrada), dibujados en el CSS como SVG
- `assets/js/seating-3d.js` — el salón en 3D: el botón *Ver en 3D* del plan de mesas abre el mismo plano levantado en volumen (mesas con mantel, sillas, cubiertos, flores, barra, pista, lounge, buffet, photocall…), en un salón de ventanales con cortinas, apliques, lámparas de araña, guirnaldas de luz y velas, con vistas general, desde arriba y a pie, y luz de noche o de día. Con *Mover mesas* (donde el plano se puede editar) se arrastran y giran las mesas y los elementos ahí mismo, con los mismos límites y guardado que en el plano. Se descarga al pulsar el botón, junto con three.js (de jsDelivr)
- `assets/js/catalog.js` — vista *Catálogo* del admin (`#catalogo`, `#catalogo/sillas`; la antigua `#flores` lleva aquí): lo que ofrece el equipo para vestir las bodas, común a todas, en la tabla `catalog_items` con una categoría por pestaña (*Flores* y *Sillas*; para añadir otra basta con sumarla a `CATS` y al check de la columna `category`). **Sillas** (*próximamente*: se encienden con `CHAIRS_READY = true` en `seating-plan.js`; mientras tanto la pestaña dice «Próximamente», el plano no las carga y todas las mesas llevan la silla de siempre; la base de datos ya está lista): cada una tiene foto, nombre, nota y, en `props`, un **modelo** (Chiavari / Tiffany, Crossback, Bistró / Thonet, Medallón / Luis XV, acrílica Ghost o plegable: `CHAIR_MODELS` de `seating-plan.js`) y un **color**, con los que se dibuja en el plano y en 3D. En *Mesas*, el superadmin elige la **silla de la boda** con el botón de la barra (`weddings.chair_id`) y, si una mesa lleva otra, la de esa mesa en «Editar mesa y sillas» (`wedding_tables.chair_id`; vacío = la de la boda). La pareja las ve pero no las cambia. La ficha de la mesa muestra su silla y la lista impresa suma cuántas hacen falta de cada una (para el pedido al proveedor). **Flores**: la galería de arreglos florales del equipo, común a todas las bodas. *Añadir flores* (o arrastrar las fotos) crea una flor por foto con el nombre del archivo; nombre y nota se corrigen en la tarjeta (se guardan al salir del campo), y cada tarjeta dice en cuántas mesas se usa. A cada foto se le **quita el fondo en el navegador** (con `@imgly/background-removal`, que se descarga de jsDelivr con su modelo, unos 40 MB, solo al subir la primera foto), se recorta al borde del arreglo y se reduce (800 px, WebP con transparencia) antes de subirla al bucket `wedding-assets`, carpeta `flores/`. Si el recorte falla, la foto se sube con su fondo y la tarjeta ofrece *Quitar fondo*; las que ya vienen transparentes se dejan como están. En *Mesas*, la ventana «Editar mesa y sillas» deja poner hasta 12 arreglos sobre cada mesa (tocando los de la galería; el mismo puede repetirse), arrastrarlos hasta su sitio, cambiar su tamaño (*Pequeño*, *Centro*, *Camino* o la barra) y girarlos; el superadmin puede subir ahí mismo fotos nuevas, que entran en la galería. La pareja también los coloca, pero no sube fotos. Se ven recortados sobre la mesa en el plano, en su ficha, en la lista impresa y en el enlace mágico
- `assets/js/guests.js` — lista de invitados de cada boda (admin): botón *Subir invitados* que lee un Excel (.xlsx, .xls), .ods o .csv, reconoce las columnas por su encabezado (las de la plantilla de la pareja: Nombre y Apellido, Lado / Vínculo, Teléfono / WhatsApp, Tipo Invitado, Mesa / Zona; y también Edad, Correo, Grupo/Familia, Asistencia, Menú, Alergias, Notas). «Novia» / «Novio» en el lado = pareja (1) / (2); si la mesa coincide con una del plan, el invitado queda sentado en ella, no repite nombres que ya estén y, al terminar, abre la pestaña *Invitados* con la tabla, búsqueda, totales por asistencia y plantilla CSV descargable. Cada fila tiene un toggle *Confirmado*: encendido, el invitado pasa a «Mesas» (y, si al subirlo pidió una mesa, se le sienta en ella); apagado, queda pendiente y se le quita de su silla. Solo los confirmados se sientan al importar. Los Excel se leen con SheetJS, que solo se descarga al subir uno
- `assets/js/timing.js` — pestaña *Timing* del detalle de cada boda (admin): el minuto a minuto del día con hora, hasta cuándo, momento, lugar, responsable y notas. Se edita directamente en la tabla (se guarda al salir de la celda; Enter guarda, Esc deshace) y se ordena por hora; lo que cae entre las 00:00 y las 04:59 cuenta como madrugada y va al final. *Generar timing base* crea 17 momentos típicos a partir de la hora de la ceremonia (16:00 si no hay), *Mover horas…* retrasa o adelanta todo N minutos y *Copiar timing* lo deja como texto para WhatsApp o correo. Se adapta al ancho del panel: una línea por momento en pantallas grandes, dos líneas en portátiles y una tarjeta por momento en tablet y móvil
- `assets/js/share.js` — lógica de `compartir.html`
- `assets/js/rsvp-form.js` — el formulario de confirmación tal como lo ve el invitado (temas, tipografías, adornos y preguntas); lo usan `confirmar.html` y la vista previa del admin, así que se ven igual
- `assets/js/rsvp.js` — lógica de `confirmar.html`
- `assets/js/rsvp-admin.js` — pestaña *Formulario* del detalle de cada boda (admin): editor de textos, diseño y preguntas con vista previa en vivo, enlaces y respuestas; también la columna *Formulario* de la tabla de invitados
- `assets/css/rsvp.css` — estilos del formulario, de `confirmar.html` y del editor
- `assets/js/auth.js` — formularios de login y registro
- `assets/js/panel.js` / `assets/js/admin.js` — lógica de cada panel
- `assets/img/favicon.svg` — favicon
- `_headers` — cabeceras de seguridad que Cloudflare añade a cada página (no se puede meter la web en un iframe ajeno, `nosniff`, HSTS…) y `noindex` para las zonas privadas. Los scripts de CDN que se cargan siempre (supabase-js, SheetJS) llevan su huella `integrity`: si se cambia la versión, hay que poner la nueva huella (`curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A`)

## Usuarios, roles y datos (Supabase)
Auth y datos en Supabase (proyecto del cliente). El esquema está en `supabase/migrations/` y se aplica con `npm run db:migrate` (o al desplegar).

| Tabla | Qué guarda |
|---|---|
| `profiles` | un perfil por usuario de Auth: nombre, teléfono y **rol** (`superadmin` / `pareja`) |
| `weddings` | la boda: nombres, contacto, fecha y hora, tipo de ceremonia, lugar de ceremonia y banquete, ciudad, invitados, presupuesto total, planner y **estado** (consulta → presupuestada → confirmada → celebrada / cancelada). `owner_id` vacío = creada por el equipo, pendiente de que la pareja se registre |
| `wedding_tasks` | checklist de tareas de cada boda, con fecha límite |
| `wedding_tables` | plan de mesas: mesas (redonda / rectangular, con plazas) y elementos del salón (pista, barra, música, entrada, plantas, lounge, buffet, mesas de cóctel, photocall) con su posición en el plano y su tamaño (`w`, `h`; vacío = automático, solo lo cambia el superadmin) y, en las rectangulares, en qué cabeceras hay silla (`head_side`) y si las sillas de los lados largos van en los dos o todas en uno (`long_side`). En las mesas, también las flores colocadas (`flowers`: hasta 12, `[{ id, x, y, w, r }]`: posición desde el centro en fracción del ancho y el fondo, ancho en unidades del plano y giro) |
| `catalog_items` | catálogo del equipo (antes `flowers`): categoría (`flor` / `silla`), nombre, nota, foto sin fondo (`cutout`), su proporción (`aspect`) y `props` (sillas: `model` y `color`). Lo ve cualquier usuario con sesión; solo el superadmin añade, cambia o borra (al borrar una flor, sale de las mesas que la llevaban; al borrar una silla, las bodas y mesas que la llevaban vuelven a la de siempre). `weddings.chair_id` y `wedding_tables.chair_id` guardan la silla de la boda y la de cada mesa; solo el superadmin las cambia |
| `wedding_guests` | invitados: grupo / familia, lado de la pareja, teléfono, correo, edad, tipo de invitado, asistencia, menú especial, notas y mesa + silla asignadas (teléfono y correo no salen en el enlace mágico) |
| `wedding_timeline` | timing (minuto a minuto) del día: hora de inicio y fin, momento, lugar, responsable y notas |
| `budget_items` | partidas del presupuesto: categoría, concepto, proveedor, **contratado** (sí/no), cuenta bancaria del proveedor (IBAN, a dónde transferir), estimado, real, pagado, fecha de pago y **gestión** (`fee_pct`: el % de honorarios que cobra el equipo sobre esa partida; 0 = no se cobra) |
| `wedding_share_links` | enlace mágico de cada boda: token aleatorio, qué se comparte (presupuesto, mesas) y cuántas veces lo han abierto. Solo superadmin |
| `wedding_forms` | formulario de confirmación de cada boda: token del enlace general, abierto / cerrado, fecha límite, textos y diseño (`settings`) y preguntas (`questions`). Lo edita solo el superadmin; la pareja puede verlo |
| `wedding_rsvp_responses` | respuestas al formulario: invitado de la lista (o ninguno, si respondió con otro nombre), si viene y las respuestas a cada pregunta. Llegan por `submit_rsvp`; el superadmin las borra o las vincula a un invitado |
| `wedding_notes` | notas internas del equipo sobre cada boda (la pareja no las ve) |
| `wedding_overview` (vista) | cada boda con sus totales de presupuesto, para el panel admin |

Permisos (RLS en la base de datos, no en el navegador):
- **pareja**: ve y edita solo su perfil, su boda y sus partidas. No puede cambiar su rol ni el estado de su boda.
- **superadmin**: ve y edita todas las bodas y presupuestos, decide sobre qué partidas cobra gestión y a qué porcentaje (10 % por defecto; la pareja no lo ve ni puede cambiarlo, y no sale en el enlace mágico), cambia estados, escribe notas internas, cambia roles y elimina cuentas (`set_user_role`, `admin_delete_user`). No puede cambiarse el rol ni borrarse a sí misma.
- Sin sesión: no ve nada.

El registro público siempre crea una cuenta **pareja** (con su boda).

**Compartir el progreso (enlace mágico)**: en el detalle de una boda, *Compartir progreso* genera un enlace `compartir.html#<token>` para enviar a la pareja (copiar, WhatsApp o correo). Muestra los datos de la celebración y, si se marca, el presupuesto por proveedor (contratado o no, abonado, saldos pendientes y la cuenta bancaria a la que transferir cada uno) y el plan de mesas. Lo lee la función `get_shared_wedding(token)`, que nunca devuelve correos, teléfonos, notas internas ni notas de invitados. *Generar uno nuevo* invalida el anterior; *Desactivar enlace* lo borra. Las visitas del equipo no cuentan en el contador.

**Formulario de confirmación (RSVP)**: en la pestaña *Formulario* del detalle de una boda, el superadmin crea el formulario (sale con 4 preguntas de ejemplo) y decide:
- **Textos**: título, bienvenida, gracias (si viene / si no), si se muestran fecha y lugar, fecha límite (después se cierra solo, hora de Colombia) y el mensaje para enviar el enlace (`{nombre}`, `{pareja}`, `{fecha}`, `{enlace}`).
- **Diseño**: tema (Clásico, Botánico, Dorado, Playa, Moderno, Noche), color de acento, tipografía de los títulos y adorno.
- **Imágenes**: logo de la boda (arriba, en tres tamaños y, si ya lleva los nombres, ocultándolos) e imagen de portada. Se suben desde el editor (botón o arrastrando; PNG, JPG, WebP, GIF o SVG de hasta 5 MB) al bucket público `wedding-assets` de Supabase Storage (`<wedding_id>/<logo|portada>-<marca>.<ext>`; solo el superadmin sube o borra) o se pega un enlace `https://`. Al guardar, descartar o eliminar el formulario se borran las imágenes que ya no se usan.
- **Preguntas**: la de asistencia va siempre; además, respuesta corta, párrafo, una opción, varias opciones, sí / no, número y dos especiales que se guardan en la ficha del invitado: **Menú** (rellena su menú) y **Alergias** (añade «Alergias: …» a sus notas). Cada una puede ser obligatoria y / o solo para quien asiste.

Hay dos enlaces. El **personal** de cada invitado (`confirmar.html#<rsvp_token>`, botones *WhatsApp* y *Copiar enlace* en *Invitados* y en *Respuestas*, o todos en CSV) ya sabe quién responde. El **general** (`confirmar.html#<token>`, para grupos) pide el nombre y, si coincide con un único invitado de la lista (sin importar tildes ni mayúsculas), la respuesta es suya (salvo que ese invitado ya haya respondido con su enlace personal: esa respuesta solo se cambia desde su enlace, para que nadie la cambie escribiendo su nombre en el general); si no, queda «fuera de la lista» con un botón *Añadir a la lista*. Al responder, el invitado queda **Confirmado** o **No viene** (y, si no viene, se le quita la silla en *Mesas*). Las respuestas se validan en la base de datos contra las preguntas (`submit_rsvp`), se ven en *Respuestas* y se descargan en CSV. *Nuevo enlace* cambia el general sin tocar los personales; con el interruptor se cierra el formulario.

**Bodas creadas por el equipo**: en *Nueva boda* el superadmin da de alta la boda con un correo de contacto (y, si quiere, partidas de presupuesto base y un checklist de 16 tareas con fechas calculadas). Cuando la pareja se registra con ese correo y lo **confirma**, la boda se vincula a su cuenta en lugar de crearse otra vacía. Para nombrar superadmin a alguien, que se registre en el sitio y después:

    npm run db:admin -- correo@ejemplo.com            # superadmin
    npm run db:admin -- correo@ejemplo.com --pareja   # volver a pareja

## Ver en local
Con Docker abierto:

    npm run local:start   # Supabase local con las migraciones y supabase/seed.sql
    npm run local:web     # sitio en http://127.0.0.1:8000

En `localhost` el sitio usa el Supabase local, no el de producción. Usuarios de prueba:

| Rol | Correo | Contraseña |
|---|---|---|
| superadmin | `admin@local.test` | `admin1234` |
| pareja | `pareja@local.test` | `pareja1234` |

- Studio (tablas, usuarios): http://127.0.0.1:55323 · correos de registro / recuperación: http://127.0.0.1:55324
- `npm run local:reset` borra la base local y vuelve a aplicar migraciones y seed.
- `npm run db:admin -- correo@ejemplo.com --local` cambia roles en local.
- Para probar en local contra producción: en la consola del navegador, `localStorage.setItem("lamore.db", "remote")`.
- Los puertos son 553xx (no los 543xx por defecto) para no chocar con otros proyectos de Supabase.
