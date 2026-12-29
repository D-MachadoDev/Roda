<p align="center">
  <img src="assets/roda-icon.svg" alt="Insignia de Roda: una ficha ámbar con una llave inglesa" width="88">
</p>

<h1 align="center">Roda</h1>

<p align="center">Gestión de trabajos de servicio para talleres de distintos rubros.</p>

<p align="center">
  <img src="https://img.shields.io/badge/estado-dise%C3%B1o%20y%20contratos-8A5300?style=flat-square&amp;labelColor=1C1F24" alt="Estado: diseño y contratos; todavía no hay aplicación ejecutable">
  <img src="https://img.shields.io/badge/flujo-orden%20de%20servicio-8A5300?style=flat-square&amp;labelColor=1C1F24" alt="Primer flujo: orden de servicio">
  <img src="https://img.shields.io/badge/moneda-COP-8A5300?style=flat-square&amp;labelColor=1C1F24" alt="Presupuestos en pesos colombianos">
</p>

<p align="center">
  <img src="assets/roda-readme-cover.png" alt="Ilustración conceptual de Roda: el taller gestiona órdenes de distintos equipos y el cliente consulta el presupuesto desde su celular" width="1000">
</p>

<p align="center"><em>Concepto visual del primer flujo: una orden compartida entre taller y cliente.</em></p>

## Qué es Roda y para quién sirve

Roda se construye para organizar trabajos de servicio. Su primer caso de uso son los talleres de distintos rubros que reciben equipos o vehículos para diagnóstico y reparación. La intención es que el taller y su cliente puedan seguir el mismo trabajo desde la recepción hasta la entrega.

## Qué problema resuelve

Cuando la información de un trabajo queda repartida entre conversaciones, fotos y apuntes, cuesta saber qué se recibió, qué se diagnosticó, qué presupuesto aceptó el cliente y en qué estado está la reparación. Roda busca reunir ese recorrido en un registro común.

## <img src="assets/roda-icon.svg" alt="" width="24" height="24"> Cómo funcionará el primer flujo

El flujo inicial se organizará alrededor de una **orden de servicio**: el registro de un trabajo recibido por un taller. Reunirá al cliente, el equipo o vehículo, el problema reportado, el presupuesto, las fotos y los cambios de estado. «Orden de servicio» nombra este registro en el primer flujo; no define todos los tipos de servicio que Roda podría incorporar.

El recorrido previsto empieza con la recepción del trabajo, continúa con el diagnóstico y la decisión sobre el presupuesto, y termina con la entrega. El taller registrará los avances y el cliente consultará el seguimiento. El contrato local exige al menos un concepto de presupuesto al crear una orden, aunque puede tener un valor de 0 COP; el presupuesto que se someta a decisión será el vigente después del diagnóstico.

El mismo trabajo tendrá dos vistas:

- **Taller:** registrará el trabajo, preparará el presupuesto y actualizará el avance.
- **Cliente:** seguirá la orden desde un enlace sin crear una cuenta. Para aprobar o rechazar el presupuesto deberá confirmar su decisión con un código SMS.

**Si se aprueba:** recibido → en diagnóstico → esperando aprobación → en reparación → listo para entregar → entregado. **Si se rechaza:** se registra el rechazo y no comienza la reparación.

El diagrama muestra ambas rutas del recorrido previsto:

```mermaid
flowchart TB
  accTitle: Recorrido previsto de una orden de servicio en Roda
  accDescr: Una orden pasa por recepción, diagnóstico y aprobación. Si el cliente aprueba el presupuesto con un código SMS, avanza por reparación hasta entrega. Si rechaza, se registra el rechazo y no comienza la reparación.
  A["Recibido"] --> B["En diagnóstico"] --> C["Esperando aprobación"]
  C --> D{"Decisión con código SMS"}
  D -->|"Aprueba"| E["En reparación"]
  D -->|"Rechaza"| X["Rechazo registrado"]
  E --> F["Listo para entregar"] --> G["Entregado"]
  classDef stage fill:#292E35,color:#FFFFFF,stroke:#808A96;
  classDef decision fill:#F2AE1C,color:#1C1F24,stroke:#B77800;
  classDef outcome fill:#3B3030,color:#FFFFFF,stroke:#A57878;
  class A,B,C,E,F,G stage;
  class D decision;
  class X outcome;
```

## <img src="assets/roda-icon.svg" alt="" width="24" height="24"> Funcionalidades principales

El alcance definido para el primer flujo de Roda comprende:

- **Cuenta del taller:** registrar el taller, iniciar y cerrar sesión, y mantener sus órdenes separadas de las de otros talleres.
- **Recepción del trabajo:** crear una orden con los datos del cliente y del equipo o vehículo, el problema reportado, un presupuesto desglosado en pesos colombianos y fotos opcionales.
- **Panel de órdenes:** buscar, filtrar por estado y consultar el detalle de cada trabajo, incluido el presupuesto y sus fotos.
- **Avance de la orden:** cambiar de etapa, añadir notas y consultar el historial. Si un cambio falla, conservar las notas sin enviar. Las etapas de reparación y entrega requieren la aprobación del presupuesto vigente, incluso cuando el total es cero.
- **Seguimiento del cliente:** compartir un enlace para consultar el avance, las fotos y el presupuesto sin abrir una cuenta. El cliente puede aprobarlo o rechazarlo mediante un código de un solo uso enviado por SMS; sin proveedor de SMS configurado, esa decisión no se habilita. La respuesta queda registrada con fecha y hora.
- **Compartir el enlace:** copiarlo o abrir un mensaje de WhatsApp para enviarlo desde el taller; Roda no envía mensajes de WhatsApp automáticamente.
- **Uso en distintos dispositivos:** interfaz adaptable a celular y computador, con tema claro u oscuro e instalación como aplicación web.

Esta lista describe el producto que se está construyendo. La base local solo implementa por ahora las reglas compartidas de datos; aún no ofrece la aplicación para usar esas funciones.

## Criterios de diseño

- **Un trabajo, dos perspectivas:** el taller registra y actualiza la orden; el cliente consulta el mismo recorrido y decide sobre el presupuesto desde su enlace.
- **Separación entre talleres:** las órdenes de un taller no deben quedar disponibles para otro. Esta regla requerirá comprobaciones de autorización en el servidor cuando exista.
- **Decisiones verificables:** la aprobación del presupuesto deberá exigir un código de un solo uso. Si no hay transporte SMS configurado, la aplicación deberá bloquear la decisión en vez de aparentar una confirmación.
- **Datos compartidos:** la base local define estados, validaciones y tipos de la orden en un paquete común para que la futura interfaz y el servidor usen el mismo contrato. Incluye presupuestos de 0 COP; las pruebas actuales cubren ese contrato, no la aplicación completa.

## Stack tecnológico

**Base de código local.** Estas herramientas están declaradas en los manifiestos del proyecto y se usan para sus reglas compartidas y comprobaciones:

<p>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-292E35?style=flat-square&amp;logo=nodedotjs&amp;logoColor=5FA04E" alt="Node.js"></a>
  <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/pnpm-292E35?style=flat-square&amp;logo=pnpm&amp;logoColor=F69220" alt="pnpm"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-292E35?style=flat-square&amp;logo=typescript&amp;logoColor=3178C6" alt="TypeScript"></a>
  <a href="https://zod.dev/"><img src="https://img.shields.io/badge/Zod-292E35?style=flat-square&amp;logo=zod&amp;logoColor=3E67B1" alt="Zod"></a>
  <a href="https://vitest.dev/"><img src="https://img.shields.io/badge/Vitest-292E35?style=flat-square&amp;logo=vitest&amp;logoColor=6E9F18" alt="Vitest"></a>
  <a href="https://biomejs.dev/"><img src="https://img.shields.io/badge/Biome-292E35?style=flat-square&amp;logo=biome&amp;logoColor=60A5FA" alt="Biome"></a>
</p>

**Aplicación prevista.** La interfaz y los servicios todavía no forman parte de esta base:

<p>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-292E35?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React, previsto"></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-292E35?style=flat-square&amp;logo=vite&amp;logoColor=8B82FF" alt="Vite, previsto"></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-292E35?style=flat-square&amp;logo=tailwindcss&amp;logoColor=06B6D4" alt="Tailwind CSS, previsto"></a>
  <a href="https://developers.cloudflare.com/workers/"><img src="https://img.shields.io/badge/Cloudflare-292E35?style=flat-square&amp;logo=cloudflare&amp;logoColor=F38020" alt="Cloudflare Workers, D1 y R2, previstos"></a>
</p>

La aplicación está planteada con React, Vite y Tailwind CSS para la web, y Cloudflare Workers, D1 y R2 para el servidor y los datos. Todavía no hay una implementación ejecutable de esa arquitectura en este repositorio.

## Preparar la base de código local

Estos pasos corresponden a la base de código local, que aún no se ha publicado en GitHub. Preparan sus dependencias; **no instalan una aplicación de Roda lista para usar**. Todavía no hay interfaz, servidor ni comando para iniciarlos.

Se necesita [Node.js](https://nodejs.org/en/download) compatible con la configuración del proyecto (por ejemplo, la rama 24). Con Node.js instalado, se puede instalar la versión de [pnpm](https://pnpm.io/installation) fijada por el proyecto:

```sh
npm install -g pnpm@12.6.0
```

Desde la raíz de la base de código local:

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile --ignore-scripts
```

`--frozen-lockfile` instala las versiones registradas en `pnpm-lock.yaml` sin modificarlo. `--ignore-scripts` evita ejecutar scripts de instalación de las dependencias; esta es la forma usada para preparar la base local. Los comandos de la siguiente sección comprueban las reglas de datos, no el funcionamiento de una aplicación completa.

El envío de códigos SMS tampoco se obtiene al instalar paquetes: necesita un proveedor externo y comprobar que entrega mensajes a celulares colombianos. Ninguno está integrado ni configurado en esta base. La instalación completa se documentará con comandos reproducidos en un entorno limpio cuando existan la interfaz, el servidor y el almacenamiento local.

## Desarrollo

La configuración local define estos comandos para comprobar los cambios:

```sh
pnpm typecheck
pnpm test
pnpm check
```

- `pnpm typecheck` comprueba que los tipos de TypeScript sean coherentes, sin generar archivos.
- `pnpm test` ejecuta las pruebas de las reglas compartidas con Vitest.
- `pnpm check` revisa formato y problemas de código con Biome. No sustituye a las otras dos comprobaciones.

`pnpm` organiza los paquetes del proyecto, TypeScript revisa los tipos, Vitest comprueba el comportamiento y Biome reúne formato y análisis en una herramienta. Las reglas que compartirán la futura interfaz y el servidor están en `packages/shared/` de la base local. Estas comprobaciones aún no prueban un recorrido completo con pantalla, servidor y base de datos.
