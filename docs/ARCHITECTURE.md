# Arquitectura de Roda

## El recorrido de los datos

Uso un Cloudflare Worker como único servidor. Recibe las llamadas HTTP y sirve los archivos compilados de React. Uso D1 para talleres, sesiones, órdenes e historial, y R2 para imágenes. Defino esquemas Zod y tipos de ambos lados en [el paquete compartido](../packages/shared/src/index.ts).

| Componente                            | Responsabilidad                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Interfaz](../apps/web/src/main.tsx)  | Acceso, listado, alta y detalle privado; el seguimiento público tiene su propia vista.                    |
| [Worker](../apps/worker/src/index.ts) | Valida métodos y rutas, autentica, aplica reglas del taller y atiende el enlace público.                  |
| [Migraciones](../migrations)          | Definen el esquema D1. Los recursos de ejemplo de [Wrangler](../wrangler.jsonc) son para pruebas locales. |

## Sesiones y recuperación

Guardo contraseñas con PBKDF2 y cada token de sesión con su hash. Mantengo el nombre de cookie `ordentaller_session` para conservar la compatibilidad con sesiones existentes. En órdenes privadas, obtengo el taller de la sesión y uso su identificador en la consulta.

En [la recuperación](../apps/worker/src/password-reset.ts) devuelvo el mismo mensaje para correos conocidos y desconocidos. Solo emito enlaces para cuentas con contraseña. Guardo el hash del token y, en una sola transacción D1, actualizo la contraseña, consumo los enlaces del taller y cierro sus sesiones.

## Presupuestos y confirmación

Uso la versión de la orden para detectar dos escrituras concurrentes. Cuando edito antes de la aprobación, reemplazo los conceptos y dejo sin efecto los códigos anteriores en el mismo lote D1. Mantengo los incrementos en [una tabla separada](../migrations/0008_password_reset_and_budget_revisions.sql). Una orden con una propuesta pendiente no puede pasar a lista o entregada.

Envío los códigos de aprobación por Resend al correo registrado por el taller. El seguimiento público nunca devuelve ese correo. Si cambia, invalido los códigos pendientes en la misma transacción que guarda el nuevo correo. Vinculo cada código al presupuesto al que responde. En una propuesta, el hash incluye su identificador, conceptos y total. Uso una operación única de consumo dentro de la transacción para ligar los cambios a una sola confirmación. Si aprueba una propuesta, reemplazo los conceptos y registro el nuevo importe. Si rechaza, conservo el presupuesto aprobado y registro el resultado. [Flujo de aprobación por correo](../apps/worker/src/public-budget.ts) · [Cambios del taller](../apps/worker/src/order-budget.ts)

## Datos compartidos y pruebas

El enlace público muestra el avance y las fotos que el taller marcó como visibles. Oculto el teléfono y el correo del cliente, además de las notas privadas del historial. Compruebo el alcance de cada foto antes de servirla desde R2. Al eliminarla, borro primero su registro en D1 con el taller de la sesión y el identificador de la orden. Después elimino el objeto de R2. Si falla ese último paso, registro una advertencia y la imagen deja de estar disponible desde la aplicación.

Uso el mismo Worker en desarrollo y en pruebas de navegador. Las pruebas de proveedores cargan D1, R2 y respuestas sintéticas de Google y Resend. El resultado local no acredita el envío en vivo, las credenciales o el dominio.
