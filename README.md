# Roda

Roda ayuda a un taller a registrar una reparación, preparar su presupuesto y compartir el avance con el cliente mediante un enlace. El taller trabaja con una cuenta; el cliente consulta desde el celular y aprueba o rechaza el presupuesto con un código al correo registrado.

Por ejemplo: una moto ingresa por ruido al frenar. El taller propone pastillas, limpieza y mano de obra por **105.000 COP**. El cliente ve los conceptos y confirma ese importe. Si después aparece otro costo, responde a una propuesta de incremento sin perder el presupuesto anterior.

[Manual con capturas](MANUAL.md) · [Arquitectura](docs/ARCHITECTURE.md)

## Alcance y límites

Incluye registro y acceso de talleres, listado con búsqueda y filtros, órdenes con fotos, seis etapas, presupuesto desglosado, seguimiento público, aprobación por correo e incrementos. Las fotos solo se muestran al cliente cuando el taller lo permite. El seguimiento no expone sus datos de contacto ni las notas privadas.

Quedan fuera pagos, facturación, inventario, agenda, envío automático por WhatsApp y trabajo sin conexión. Compartir abre un mensaje que la persona debe revisar y enviar. Aprobar no cobra ni cambia por sí solo la etapa de la reparación. Las pruebas locales con dobles de Google y correo no acreditan funcionamiento con proveedores reales.

## Servidor Node local

Con dependencias ya preparadas, Node **26.15.0** y pnpm **12.10.0**:

```sh
pnpm start:node
```

Abrí `http://127.0.0.1:5180`. Compila React y el adaptador TypeScript, aplica migraciones y guarda SQLite en `data/node/roda.db` y fotos en `data/node/photos/`. `RODA_NODE_DATA` selecciona otro directorio y `RODA_NODE_PORT` otro puerto. Reiniciar con el mismo directorio conserva órdenes, fotos y sesiones vigentes. El arranque interactivo de Node se ha probado con Node 26. La CI usa Node 24 para tipos, pruebas unitarias, formato y compilación.

El arranque interactivo de este corte mantiene correo y Google desactivados. Recuperación de contraseña, aprobación de $0 e incrementos pasaron con transporte de correo simulado en la entrada separada de pruebas. Eso no habilita el correo del arranque normal: la demo interactiva se inicia por separado con `pnpm start:node:demo`. No configura proveedores reales.

```sh
pnpm test:node
pnpm test:e2e:node
```

El primer comando verifica el contrato de SQLite y fotos. El segundo recorre la interfaz y ejecuta por separado los casos con correo simulado. El Worker es el entorno de producción descrito en la arquitectura.

### Demo interactiva Node: aprobación sin proveedor real

Este recorrido empieza registrando un taller nuevo; no incluye una cuenta demo precargada. La opción **Entrar con cuenta demo** con órdenes precargadas pertenece al preview Worker explicado más abajo.

```sh
pnpm start:node:demo
```

Abrí la URL impresa, por defecto `http://127.0.0.1:5181`. Registrá taller y cliente con correos ficticios terminados en `.test`. El código de aprobación aparece en la terminal como «Correo de prueba», junto al identificador de orden; no llega a una bandeja real. El [manual](MANUAL.md) recorre creación, aprobación y reparación.

La demo crea un directorio temporal nuevo cada vez y lo elimina al terminar normalmente. No sirve para conservar trabajo real. `pnpm start:node` usa almacenamiento persistente y mantiene los proveedores desactivados: son modos distintos. La demo desactiva la inyección de errores; para demostrar reversión usá las pruebas aisladas indicadas abajo.

## Arranque local disponible: Worker

Requisitos del entorno local: Node `26.15.0`, pnpm `12.10.0`, Wrangler `4.171.0` disponible en `PATH` y dependencias del proyecto preparadas. El manifiesto admite otras versiones de Node, pero no se probaron todas. Wrangler no está declarado como dependencia raíz: si falta el comando, el arranque se detiene. No se ha reproducido una instalación desde cero en otro equipo.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

El primer comando prepara dependencias; el segundo compila, aplica migraciones **locales** y sirve la aplicación en `http://127.0.0.1:5188`. Registrá un taller, creá una orden y abrí su enlace público en otra ventana. Los datos y fotos persisten en `.wrangler/state`; conservá esa carpeta si querés mantenerlos. `RODA_PORT` permite elegir otro puerto.

Para explorar datos de ejemplo sin usar clientes reales:

```sh
bash scripts/demo-preview/start.sh
```

Abrí **`http://localhost:5178`**, elegí **Entrar con cuenta demo** y seguí el [recorrido del manual](MANUAL.md#en-el-taller). Esta demo usa almacenamiento separado en `.wrangler/demo-preview`. `localhost` es necesario para habilitar ese acceso: usar `127.0.0.1` no es equivalente. `RODA_DEMO_PORT` y `RODA_DEMO_STATE` permiten separar puerto y almacenamiento.

La demo guarda los códigos de correo localmente. Tras solicitarlos desde el seguimiento, su bandeja de prueba es `/api/demo-email/messages?token=<token-del-seguimiento>` en el mismo origen `localhost`. Ese recurso no sustituye un correo real ni debe habilitarse como bandeja pública.

### Buzón de acceso de la demo Worker

El operador local ejecuta `node scripts/demo-preview/read-mailbox.mjs` desde la raíz
del proyecto, después de solicitar un mensaje desde `localhost`. Si inició la demo con
`RODA_DEMO_PORT` o `RODA_DEMO_STATE`, usa los mismos valores al ejecutar el lector.
Abrí la ruta `bandeja.html` que imprime el comando como archivo local. Volvé a ejecutar
el lector para actualizar la lista. Los enlaces duran 30 minutos y sirven una sola vez.

La bandeja de acceso acepta únicamente destinatarios ficticios `.test`. El archivo
queda dentro de la carpeta privada de la demo y contiene los enlaces de acceso. Conservá
esa carpeta para uso del operador local y evitá compartir el archivo. La bandeja de
códigos de presupuesto del paso anterior tiene su propio recorrido.

**Recuperar contraseña.** Registrá un taller con un correo ficticio como
`recuperacion@roda.example.test` y cerrá sesión. Elegí **¿Olvidaste tu contraseña?**
y solicita el enlace para ese correo. En el archivo local elegí **Restablecer contraseña**,
guardá la nueva clave y volvé a entrar con ella.

**Entrar sin contraseña.** Elegí **Recibir enlace sin contraseña** y solicita el mensaje
para `enlace@roda.example.test`, la cuenta de prueba habilitada para ese método.
En el archivo local elegí **Entrar al taller**. El enlace abre **Taller de enlace Roda**.
La cuenta que se registra con contraseña sigue usando su propio método.

Con una demo activa y su mismo puerto y carpeta de datos, los controles son
`node apps/worker/test/demo-mailbox.mjs` y `node apps/worker/test/demo-auth-browser.mjs`.

**Correo real opcional.** En el Worker de producción el correo requiere un origen HTTPS
en `PUBLIC_APP_URL`, un remitente `EMAIL_FROM` que pertenezca a un dominio verificado en
Resend y `RESEND_API_KEY` como secreto del Worker. Solo el titular o su operador autorizado
puede configurar esas variables y el secreto en el entorno de despliegue, y autorizar
para qué destinatarios se verifica el envío. El buzón local usa únicamente la demo y no
acredita entrega real.

## Decisiones principales

| Decisión                                                   | Motivo y costo                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Esquemas y tipos en [shared](packages/shared/src/index.ts) | Cliente y servidor comparten reglas y mensajes; un cambio exige comprobar ambos consumidores.                                                                                                                                                                                                  |
| Worker único, D1 para registros y R2 para fotos            | Un servidor atiende API e interfaz; separa imágenes de datos estructurados. El adaptador Node reutiliza las reglas con SQLite y archivos locales; el Worker conserva D1/R2 para su entorno.                                                                                                    |
| Enlace público sin cuenta de cliente                       | Reduce pasos para consultar una reparación. Quien tenga el enlace puede ver esa orden: debe compartirse con cuidado.                                                                                                                                                                           |
| Aprobación ligada a los conceptos vigentes                 | Un importe igual no significa un presupuesto igual. Editar conceptos invalida la aprobación anterior; incluso un presupuesto de $0 necesita confirmación para reparar.                                                                                                                         |
| Versión y clave de operación para escrituras               | Permiten detectar conflictos y resolver un reintento sin duplicar el efecto. Una respuesta perdida exige consultar antes de iniciar otra operación.                                                                                                                                            |
| Etapa confirmada visible durante el envío                  | Evita presentar como realizado un avance rechazado. El destino se anuncia como «Por confirmar». El historial sí agrega inmediatamente una entrada provisional con la nota y la etapa pedida; la retira si falla antes de escribir y la sustituye por una confirmada al completar el reintento. |

Los detalles de persistencia, privacidad y aprobación tienen su fuente en [Arquitectura](docs/ARCHITECTURE.md).

## Funciones y pruebas

La tabla enlaza las pruebas que ejercitan cada comportamiento.

| Punto                            | Dónde está                                                                                                            | Cómo demostrarlo y límite actual                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. TypeScript estricto           | [Configuración común](tsconfig.base.json), [web](apps/web/tsconfig.json), [Worker](apps/worker/tsconfig.json)         | `pnpm typecheck`. `strict` y `noUncheckedIndexedAccess` están habilitados. [Adaptador Node](apps/node/tsconfig.json): Node 26 probado, Node 24 pendiente.                                                                                                                                                                                                                                           |
| 2. Validación compartida         | [Esquemas](packages/shared/src/index.ts), [prueba de validación](e2e/keyboard-order-validation.spec.ts)               | Nombre de una letra: compara el mensaje del formulario con HTTP 400 y verifica cero altas.                                                                                                                                                                                                                                                                                                          |
| 3. Cambio optimista y reversión  | [Prueba de etapas](e2e/order-stage.spec.ts), [vista de etapas](apps/web/src/order-detail/OrderDetailWithStage.tsx)    | El candidato conserva la etapa confirmada durante un 500, la nota y el historial, y guarda una vez al reintentar. La [prueba en Node](apps/node/test/browser/states.spec.ts) también cubre el historial provisional, reversión y confirmación. [Reproducir fallo](#provocar-un-fallo-seguro-y-local).                                                                                               |
| 4. Filtros y página en la URL    | [Listado](e2e/orders-list.spec.ts), [regreso del detalle](e2e/order-detail.spec.ts)                                   | Buscar, filtrar, cambiar página, recargar y usar Atrás conserva el contexto; el listado requiere sesión.                                                                                                                                                                                                                                                                                            |
| 5. Respuestas antiguas           | [Listado](e2e/orders-list.spec.ts)                                                                                    | Retiene la búsqueda Alfa, responde Beta y libera Alfa: Beta debe permanecer. También comprueba cancelación.                                                                                                                                                                                                                                                                                         |
| 6. Carga, error y vacío          | [Listado](e2e/orders-list.spec.ts), [detalle](e2e/order-detail.spec.ts), [seguimiento](e2e/tracking.spec.ts)          | Separar carga pendiente, error con reintento, taller vacío, búsqueda sin coincidencias y orden inexistente. La evidencia de listado no acredita todos los estados de todas las vistas; [Estados por vista en Node](apps/node/test/browser/states.spec.ts) cubre acceso, listado/tarjetas/tabla, detalle y seguimiento a 390 y 1440 px: carga, error/reintento y vacío o inexistente según la vista. |
| 7. Solo teclado                  | [Recorrido de teclado](e2e/keyboard-order-validation.spec.ts), [navegación](e2e/brand-navigation.spec.ts)             | Registrar, corregir, crear, buscar, abrir, cambiar etapa y volver con foco comprobado. No equivale a una auditoría completa con lector de pantalla.                                                                                                                                                                                                                                                 |
| 8. E2E y arranque con un comando | [Configuración Playwright](playwright.config.ts), [scripts](package.json), [arranque local](scripts/local-worker.mjs) | Tras preparar herramientas, `pnpm dev` inicia la app y `pnpm test:e2e` levanta servicios aislados. [Configuración Node](playwright.node.config.ts) inicia el servidor real para los escenarios ordinarios y la entrada con transporte simulado para correo. Primera instalación limpia pendiente.                                                                                                   |

## Verificación reproducible

Desde la raíz, con las herramientas y Chromium de Playwright ya disponibles:

```sh
pnpm check
pnpm typecheck
pnpm build
pnpm test
pnpm test:worker
ALLOW_SIMULATED_ERRORS=true pnpm test:e2e
```

La bandera del último comando hace explícito el caso obligatorio de 500 local. La suite ejecuta los casos normales y luego los de proveedores dobles. No omitas ese caso al presentar la comprobación completa. Las pruebas de Worker incluyen almacenamiento nuevo, reapertura y privacidad en Chromium. No afirman entrega real de correo, OAuth real ni instalación en un equipo limpio.

### Auditoría local de Lighthouse

`pnpm audit:lighthouse` recorre el preview Worker con datos sintéticos en móvil y escritorio. Usa Wrangler y Chromium locales. Genera informes HTML y JSON, capturas y un `summary.json` en un subdirectorio de `test-results/`. Podés elegir el directorio padre con `RODA_LIGHTHOUSE_DIR`. La auditoría prepara almacenamiento local temporal y no necesita credenciales de producción.

### Provocar un fallo seguro y local

Usá únicamente el servidor efímero que inicia Playwright, sin proveedores ni datos reales. No hace falta abrir una orden existente ni activar errores en una aplicación publicada:

```sh
ALLOW_SIMULATED_ERRORS=true pnpm exec playwright test e2e/order-stage.spec.ts -g "previews a pending history entry, withdraws it on 500 and saves once on retry"
```

La prueba crea una orden sintética, intenta pasar de Recibido a En diagnóstico e incorpora `x-simulate-error: 500` solo en esa petición local. Espera `ORDER_STATUS_SIMULATED_FAILURE`, conserva Recibido y la nota, comprueba que versión e historial no cambiaron y reintenta sin inyección: debe existir un único cambio guardado. Un fallo genérico o una respuesta perdida no garantiza que no hubo escritura: el [caso de respuesta perdida](e2e/order-stage.spec.ts) comprueba la resolución del mismo intento.

## Decisiones y planificación

[Decisiones de arquitectura](docs/decisiones/README.md) · [Plan de entrega](docs/PLANIFICACION.md) · [Verificación de una versión](docs/RELEASE.md)

## Uso de IA

Se utilizó asistencia de IA para implementar, probar y documentar Roda. Los resultados se contrastan con el código y las pruebas enlazadas.

Un caso concreto fue el avance ofrecido desde tarjetas y tabla para una orden en diagnóstico con presupuesto de **$0** sin aprobación. La interfaz permitía pedir reparación, pero el servidor lo rechazaba con `409 BUDGET_APPROVAL_REQUIRED`. La corrección comparte la regla entre listado y detalle, explica el bloqueo y mantiene el camino para pedir aprobación del presupuesto de cero pesos. [Prueba del caso](e2e/stage-availability.spec.ts).
