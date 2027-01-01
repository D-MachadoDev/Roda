# Plan de entrega de Roda

Este plan cubre la revisión móvil y la preparación de una versión de Roda. Cada paso tiene un resultado que otra persona puede comprobar.

1. **Fijar la referencia.** Identificar la versión publicada, los recorridos de taller y cliente y la captura del aviso. Separar los archivos versionados de los datos locales del taller. Se puede empezar a editar cuando el contenido de la copia de trabajo coincide con la referencia.
2. **Reproducir el problema.** Activar el aviso de actualización en una sesión local con órdenes sintéticas. Medir cuánto ancho recibe el mensaje y dónde quedan los botones. Recorrer acceso, filtros, tarjetas y tabla, alta, detalle, fotos y seguimiento público a 320 y 390 píxeles, con texto normal y ampliado. Comparar el mismo caso en escritorio. Registrar el paso exacto y el efecto sobre la tarea.
3. **Corregir y probar.** Dar al mensaje espacio de lectura y preservar las acciones de actualizar, instalar cuando corresponda y cerrar. Corregir otros fallos reproducidos. Verificar que se pueda llegar al último control, activarlo y volver. Registrar motor de navegador, tamaño y datos usados. Una emulación no acredita una prueba en el teléfono físico.
4. **Actualizar la documentación.** Enlazar las decisiones y revisar los recorridos, comandos y referencias afectados por el cambio.
5. **Comprobar la versión.** Usar la [lista de verificación](RELEASE.md) para identificar el código y los activos, comprobar su configuración y preparar la reversión.

**Criterio funcional transversal.** Registrar un taller, crear una orden, abrir el seguimiento sin sesión, aprobar el presupuesto de prueba y comprobar la etapa desde el taller tras recargar. Mantener el aislamiento de datos y la recuperación de un intento incierto. Los [comandos y límites del entorno](../README.md) permiten repetir las pruebas.

[Decisiones de arquitectura](decisiones/README.md)
