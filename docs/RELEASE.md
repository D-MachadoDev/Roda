# Verificar una versión de Roda

- Registrá la revisión del código y las huellas de los activos compilados. Si cambia el código o la configuración, repetí los controles afectados.
- Ejecutá los [controles del proyecto](../README.md#verificación-reproducible) con la versión de pnpm del manifiesto. Registrá la versión de Node, los comandos y cualquier control pendiente. Probá con un taller y clientes ficticios.
- Para el aviso de actualización, comprobá que se pueda leer, actualizar y cerrar en móvil y escritorio. Usá órdenes de ejemplo con contenido largo y comprobá el recorrido con teclado y texto ampliado.
- El punto de entrada del Worker es [`apps/worker/src/index.ts`](../apps/worker/src/index.ts). La [configuración local](../wrangler.jsonc) apunta a recursos locales. El despliegue requiere la configuración validada del servicio de destino, incluidas las vinculaciones `DB`, `PHOTOS` y `ASSETS`. Conservá los secretos en el entorno de despliegue.
- Compilá los activos web y verificá que el paquete del Worker no incluya las entradas de [demo](../scripts/demo-preview/) ni de [pruebas](../apps/worker/test/). Comprobá también que producción ignore las solicitudes de fallo simulado.
- Antes de desplegar, identificá la revisión recuperable y su versión en el servicio. Después, cotejá la versión visible y comprobá el inicio y la salud con peticiones de lectura.

[Arquitectura](ARCHITECTURE.md) · [Plan de entrega](PLANIFICACION.md)
