# Arquitectura de Roda

## Unas reglas, dos entornos

React consume la misma API y los [esquemas compartidos](../packages/shared/src/index.ts). El [manejador de rutas](../apps/worker/src/index.ts) conserva las reglas de autorización, presupuesto y seguimiento. El [adaptador Node](../apps/node/src/host.ts) transforma HTTP en Request/Response y sirve el frontend. Reutilizar esas reglas evita mantener dos API divergentes; implica conservar interfaces compatibles con el almacenamiento del Worker.

| Entorno    | Registros                   | Fotos               | Entrada                                                    |
| ---------- | --------------------------- | ------------------- | ---------------------------------------------------------- |
| Node local | SQLite, `data/node/roda.db` | `data/node/photos/` | `pnpm start:node`                                          |
| Worker     | D1                          | R2                  | `pnpm dev` en local; configuración Worker para publicación |

[SQLite](../apps/node/src/sqlite.ts) aplica migraciones 0001–0008 y lotes en transacciones. [Fotos locales](../apps/node/src/files.ts) conserva bytes y metadatos mediante renombrado atómico. La autorización ocurre antes de servirlas. El [contrato de almacenamiento](../apps/node/test/server.test.mjs) prueba aislamiento, fallo SQL con reversión, idempotencia, conflicto, reinicio con orden/sesión/fotos y eliminación de foto. Conservar el directorio elegido por RODA_NODE_DATA es necesario para recuperar esos datos tras reiniciar.

## Presupuesto y estado

La aprobación se liga al contenido vigente del presupuesto, incluso cuando totaliza cero. Editarlo invalida los códigos anteriores. Un incremento pendiente conserva el importe anterior hasta decidirse y bloquea marcar lista o entregar. El servidor mantiene esas guardas aunque el navegador muestre datos antiguos.

Al guardar una etapa, el historial agrega una entrada provisional; la insignia mantiene el estado confirmado. El fallo local previo a escribir retira la entrada provisional y conserva la nota; el reintento confirmado deja un solo efecto. Una respuesta perdida puede ocultar una escritura aplicada: se resuelve con la misma clave de operación, no creando otro intento.

## Privacidad y correo

La sesión determina el taller de las operaciones privadas. El enlace público no requiere cuenta y muestra solo fotos compartidas, sin contactos del cliente ni notas privadas. Quien tenga el enlace puede consultar la orden.

El inicio Node normal mantiene proveedores desactivados. La entrada separada de pruebas usa transporte simulado para recuperación, aprobación e incrementos. La demo interactiva `pnpm start:node:demo` permite aprobar con código de terminal para destinatarios `.test`, sin proveedor real; ninguna prueba local acredita envío real. Node 26.15.0 fue probado; Node 24 es objetivo de compilación con ejecución pendiente.

[Comandos y límites](../README.md) · [Manual](../MANUAL.md) · [Estados por vista](../apps/node/test/browser/states.spec.ts)
