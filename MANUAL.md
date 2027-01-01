# Manual de Roda

Roda registra reparaciones, presupuestos y avances. El taller entra con su cuenta; el cliente abre un enlace y confirma el presupuesto. Las capturas son reales de ejecuciones locales con datos sintéticos. No muestran clientes, reparaciones ni proveedores reales.

Las capturas muestran recorridos con datos ficticios. La interfaz de la versión que ejecutes puede presentar los controles en otra posición.

## Preparar la demostración

Con las herramientas del proyecto ya preparadas, quien administra la aplicación ejecuta desde su carpeta:

```sh
pnpm start:node:demo
```

Abrí la dirección que imprime la terminal, normalmente `http://127.0.0.1:5181`. Conservá esa terminal abierta: ahí aparece el código de presupuesto únicamente para destinatarios terminados en `.test`. Las opciones de recuperar contraseña y acceder por enlace no entregan mensajes en esta demo; usá el alta y el acceso con contraseña para seguir este recorrido. Este modo empieza con datos temporales nuevos y los elimina al terminar normalmente. No cargues trabajo real.

Para conservar órdenes y fotos entre reinicios existe otro arranque, `pnpm start:node`, normalmente en `http://127.0.0.1:5180`. Guarda en `data/node/`; permite elegir otra carpeta con `RODA_NODE_DATA`. Ese modo mantiene el correo desactivado. Reiniciar la demo temporal no recupera sus datos anteriores.

## En el taller

1. En acceso elegí **Crear cuenta** y registrá **Taller Horizonte**, con correo ficticio `horizonte@example.test` y una contraseña de prueba que elijas. No uses credenciales reales.
2. En el listado vacío elegí crear una orden. Completá cliente **Camila de ejemplo**, un teléfono ficticio, correo **camila@example.test**, equipo **Motocicleta AKT NKD 125**, placa **SIM-12A** y problema «El freno delantero hace ruido al detenerse».
3. Agregá «Revisión del freno delantero», cantidad 1 y precio 32000 COP. Guardá y comprobá que la orden aparece. Buscá por placa o equipo si necesitás encontrarla; quitá filtros antes de concluir que falta.

![Listado vacío del taller sintético, con acceso para crear la primera orden.](docs/images/listado-vacio-1440.png)

![Detalle del ejemplo con placa SIM-12A y presupuesto de 32.000 COP.](docs/images/detalle-con-datos-1440.png)

4. Elegí **Esperando aprobación** en el selector de etapa y guardá. Reparación permanece bloqueada hasta aprobar, incluso si el presupuesto fuera de $0.
5. Elegí **Copiar enlace** y comprobá «Enlace copiado». Abrilo en una ventana privada para ver lo que verá el cliente. En la demo, ese enlace local solo funciona en el equipo que la ejecuta; no lo envíes a un cliente real.

## Como cliente

1. Revisá equipo, placa, conceptos y total. Elegí **Aprobar con código al correo** o rechazar si no estás de acuerdo.
2. En esta demo no llega correo: la persona que inició Node lee la línea **Correo de prueba** de la terminal, identifica la orden y te facilita los seis dígitos. Usá el código recién generado, no uno de una captura.
3. Escribilo en **Código de 6 dígitos** y elegí **Confirmar aprobación**. Pedir un código no guarda la decisión: comprobá que aparece **Presupuesto aprobado**.

![Cliente de la demo solicitando el código de aprobación del presupuesto.](docs/images/cliente-solicita-codigo.png)

![Seguimiento de la demo con presupuesto aprobado; aprobar no registra pago ni cambia automáticamente la etapa.](docs/images/cliente-presupuesto-aprobado.png)

## Continuar la reparación

Volvé a la ventana del taller, recargá el detalle y guardá **En reparación**. Comprobá la etapa y la entrada del historial. Después podés marcar listo y entregado cuando corresponda.

![Taller de la demo después de confirmar el avance a En reparación.](docs/images/taller-en-reparacion.png)

Si cambia el costo antes de aprobar, usá **Editar presupuesto**. Si ya estaba aprobado y aparece un costo mayor, usá **Reportar incremento**, explicá el motivo y revisá ambos totales. El importe anterior sigue vigente hasta la decisión del cliente; una propuesta pendiente impide marcar lista o entregada.

Para agregar una foto, elegí un archivo sintético y marcá **Mostrar al cliente** solo si querés compartirlo. Eliminarla exige confirmación; cancelar la conserva. Quien tenga el enlace puede ver esa orden y sus fotos compartidas, pero no los contactos ni las notas privadas.

## Qué significa un guardado pendiente

Las siguientes tres imágenes usan otra orden sintética, **Equipo de prueba**, para mostrar un fallo controlado. No continúan la moto ni se provoca ese fallo en la demo interactiva.

Al guardar, el historial agrega enseguida una entrada **Pendiente de confirmar**, mientras la insignia mantiene la etapa confirmada. Si el servidor falla antes de escribir, retira la entrada y conserva la nota editable. Reintentar deja una sola entrada confirmada.

![Entrada provisional en el historial durante el envío.](docs/images/historial-pendiente.png)

![Tras el fallo controlado, desaparece la entrada provisional y la nota sigue editable.](docs/images/historial-restaurado.png)

![Tras el reintento, aparece una sola entrada confirmada.](docs/images/historial-confirmado.png)

## Si algo no sale

| Lo que ves                                    | Qué hacer y cómo reconocer que se resolvió                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google no disponible                          | Usá el método de correo habilitado para tu cuenta. No crees otra cuenta para recuperar la existente.                                                                                                                                                                                                          |
| Olvidaste la contraseña                       | Elegí **¿Olvidaste tu contraseña?**. Si tu cuenta usa contraseña y el correo está configurado, recibís un enlace que vence en 30 minutos. Al cambiarla, volvé a entrar en tus dispositivos.                                                                                                                   |
| La orden no aparece                           | Quitá búsqueda y filtro de etapa. Revisá que entraste al taller correcto. Si hay un aviso de carga fallida, elegí reintentar; una carga fallida no significa que el taller esté vacío.                                                                                                                        |
| No llega el código                            | Confirmá con el taller el correo registrado y revisá correo no deseado. Si Roda pide esperar, esperá antes de pedir otro. Si no está disponible la verificación, contactá al taller. En la demo no llega un correo real: quien la administra lee «Correo de prueba» en la terminal de `pnpm start:node:demo`. |
| Código incorrecto, vencido o importe cambiado | Revisá el presupuesto actual y solicitá otro código con la opción disponible. No uses uno recibido para un importe o una propuesta anterior.                                                                                                                                                                  |
| No deja avanzar a reparación                  | Falta aprobación vigente, incluso con precio cero. Compartí el presupuesto y esperá la respuesta confirmada.                                                                                                                                                                                                  |
| No deja marcar lista o entregar               | Revisá si existe un incremento pendiente y resolvelo con el cliente.                                                                                                                                                                                                                                          |
| La orden cambió en otra sesión                | Revisá los datos actualizados antes de guardar otra vez. La nota puede conservarse para que no tengas que escribirla de nuevo.                                                                                                                                                                                |
| No se pudo confirmar si guardó                | No dupliques la orden ni el cambio. Consultá el estado y usá la recuperación ofrecida. Una desconexión puede ocurrir después de guardar.                                                                                                                                                                      |
| Enlace no disponible                          | Revisá que copiaste el enlace completo y pedile al taller uno válido. No necesitás iniciar sesión como taller para consultar el seguimiento.                                                                                                                                                                  |

La demo usa un transporte de correo local que acepta destinatarios `.test`. No prueba envío real. Recuperación de contraseña e incrementos también tienen pruebas automatizadas con transporte simulado; no se confunden con este recorrido manual de aprobación. Node 26 fue probado; Node 24 y una prueba con una persona sin conocimientos técnicos siguen pendientes.
