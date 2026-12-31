# Roda

Construí Roda para que un taller registre una reparación, acuerde su presupuesto y mantenga al cliente al día mediante un enlace. El taller entra con su cuenta. El cliente consulta la orden desde el celular y confirma decisiones de presupuesto con un código por correo.

## Cómo lo pruebo en local

Uso Node.js 24, pnpm 12.6.0 y Wrangler 4.171.0. Los manifiestos incluyen recursos locales de ejemplo. Mantengo las credenciales de proveedores fuera del repositorio.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Abro `http://127.0.0.1:5188`, registro un taller, creo una orden y abro su enlace público en otra ventana. La aplicación conserva las órdenes y fotos dentro de `.wrangler/state` en este equipo. Puedo usar otro puerto con `RODA_PORT`.

Para ver órdenes de ejemplo, uso `bash scripts/demo-preview/start.sh` y abro `http://localhost:5178`. Ese entorno guarda sus datos por separado y solo permite el acceso de prueba en su origen local. Para probar una aprobación, solicito el código en el seguimiento de la moto y consulto la bandeja local en `/api/demo-email/messages?token=<token-del-seguimiento>`. Los códigos se quedan en la demo.

## Qué puedo hacer

- Buscar por orden, placa, cliente o equipo, filtrar por etapa y alternar entre tarjetas y tabla.
- Registrar el problema, adjuntar o eliminar fotos y preparar el presupuesto. La placa o el serial aparece en la vista previa al escribirlo.
- Editar un presupuesto antes de la aprobación. Si cambia el costo durante la reparación, presento un incremento con el total anterior, el nuevo total y el motivo.
- Compartir manualmente el enlace por WhatsApp. El cliente puede consultar la etapa, las fotos compartidas y aprobar o rechazar un importe mediante un código por correo.
- Solicitar un enlace de recuperación de contraseña si el correo del taller usa ese método y el envío está configurado.

## Cómo verifico el proyecto

```sh
pnpm check
pnpm typecheck
pnpm build
pnpm test
pnpm test:worker
pnpm test:e2e
```

Probé el arranque con dependencias existentes. Sigue pendiente repetir la instalación en un equipo limpio. Con `pnpm test:worker` compruebo los límites de fotos en una base nueva y comparo los datos históricos antes y después de reabrir el Worker. Las pruebas en Chromium requieren el navegador de Playwright, también para la comprobación de privacidad de `pnpm test:worker`. Pruebo localmente Google y Resend con respuestas de prueba. Para usar proveedores reales, hace falta configurar los servicios y verificar el dominio. [Manual del taller](MANUAL.md) · [Arquitectura](docs/ARCHITECTURE.md)
