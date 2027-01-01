# Decisiones de arquitectura de Roda

Estos registros describen la implementación vigente. Se documentaron al preparar la revisión móvil y se pueden contrastar con el código enlazado.

## ADR 001 · Compartir la API entre Node y Cloudflare

**Estado.** Implementada.

**Contexto.** El taller necesita ejecutar una demo local y usar la aplicación publicada. Si la API local acepta una transición que producción rechaza, la demo enseña un flujo incorrecto.

**Decisión.** Los dos entornos llaman al [mismo manejador](../../apps/worker/src/index.ts). El [servidor Node](../../apps/node/src/host.ts) traduce la petición HTTP y proporciona adaptadores de SQLite y del sistema de archivos. En el Worker esas interfaces las satisfacen D1 y R2.

**Alternativas y coste.** Duplicar las rutas facilitaría usar una biblioteca nativa distinta en cada entorno, pero obligaría a mantener dos implementaciones de permisos y transiciones. Usar solo el emulador del Worker acercaría el entorno local al despliegue, a costa de perder el arranque directo en Node. Compartir rutas exige comprobar por separado las garantías de cada adaptador.

**Comprobación.** El [contrato Node](../../apps/node/test/server.test.mjs) cubre transacciones y reapertura. Las [pruebas del Worker](../../apps/worker/test) cubren su almacenamiento local. Un resultado en un entorno por sí solo no acredita el otro.

## ADR 002 · Conservar la identidad del intento al cambiar de etapa

**Estado.** Implementada.

**Contexto.** El taller pulsa Guardar. Si el servidor escribe y la respuesta se pierde, la persona sigue viendo una operación pendiente. Un nuevo intento independiente podría aplicar el mismo cambio dos veces.

**Decisión.** La [vista de etapa](../../apps/web/src/order-detail/OrderStage.tsx) presenta el cambio pendiente y distingue la etapa confirmada. El servidor [registra el intento](../../apps/worker/src/order-attempts.ts). La resolución usa la identidad del mismo intento y comprueba el resultado antes de presentar el historial como confirmado.

**Alternativas y coste.** Desactivar Guardar mientras hay una petición evita algunos dobles clics, pero no resuelve una respuesta perdida. Leer solo el estado actual tampoco identifica quién aplicó una transición. Conservar el intento añade persistencia y exige aislar la recuperación por taller y orden.

**Comprobación.** En [la prueba de etapa](../../e2e/order-stage.spec.ts) un fallo antes de escribir y una respuesta perdida después de escribir tienen resultados distintos. Al recuperarse debe quedar una sola entrada confirmada.

## ADR 003 · Consultar la orden por enlace y verificar la decisión sobre el presupuesto

**Estado.** Implementada.

**Contexto.** Un cliente debe consultar la reparación sin registrar una cuenta. El enlace puede reenviarse y el importe puede cambiar después de abrir la página.

**Decisión.** Separar la consulta pública de la decisión. El cliente solicita un código, revisa el presupuesto vigente y confirma la decisión. La [verificación](../../apps/worker/src/public-budget-verify.ts) y la [escritura de la decisión](../../apps/worker/src/public-budget-commit.ts) vinculan la operación al presupuesto correspondiente. La aprobación también se exige cuando el total es cero.

**Alternativas y coste.** Una cuenta por cliente añadiría registro y recuperación de acceso. Permitir decidir con el enlace solo reduciría un paso, pero cualquier destinatario de un reenvío podría decidir. El código añade una dependencia del correo. En la demo local se lee en la terminal para destinatarios de prueba.

**Comprobación.** [Decisión pública](../../e2e/tracking.spec.ts), [disponibilidad de etapas](../../e2e/stage-availability.spec.ts) y [recorrido de la demo](../../MANUAL.md). La entrega por un proveedor real requiere comprobación propia.
