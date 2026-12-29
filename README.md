<h1 align="center"><img src="assets/roda-icon.svg" alt="" width="44" height="44"> Roda</h1>

<p align="center">Con Roda busco organizar trabajos de servicio para talleres de distintos rubros.</p>

<p align="center">
  <img src="https://img.shields.io/badge/flujo-orden%20de%20servicio-8A5300?style=flat-square&amp;labelColor=1C1F24" alt="Primer flujo: orden de servicio">
  <img src="https://img.shields.io/badge/moneda-COP-8A5300?style=flat-square&amp;labelColor=1C1F24" alt="Presupuestos en pesos colombianos">
</p>

<p align="center">
  <img src="assets/roda-readme-cover.png" alt="Ilustración del flujo propuesto: panel del taller y consulta del cliente sobre la misma orden" width="1000">
</p>

<p align="center"><em>Concepto visual de mi primer flujo: una orden compartida entre taller y cliente.</em></p>

## Qué es Roda y para quién sirve

Diseñé Roda para organizar trabajos de servicio en talleres de distintos rubros que reciben equipos o vehículos para diagnóstico y reparación. El taller y su cliente seguirán el mismo trabajo desde la recepción hasta la entrega.

## Qué problema resuelve

Cuando la información de un trabajo queda repartida entre conversaciones, fotos y apuntes, cuesta saber qué se recibió, qué se diagnosticó, qué presupuesto aceptó el cliente y en qué estado está la reparación. Con Roda busco reunir ese recorrido en un registro común.

## <img src="assets/roda-icon.svg" alt="" width="24" height="24"> Cómo funcionará el primer flujo

Organizo el primer flujo alrededor de la **orden de servicio**, el registro que reúne los datos del cliente, el equipo o vehículo, el problema reportado, el presupuesto, las fotos y los cambios de estado.

El taller registrará los avances y el cliente consultará el seguimiento. En el contrato compartido pido al menos un concepto de presupuesto al crear una orden, aunque puede tener un valor de 0 COP; el presupuesto que se someta a decisión será el vigente después del diagnóstico.

El mismo trabajo tendrá dos vistas:

- **Taller:** registrará el trabajo, preparará el presupuesto y actualizará el avance.
- **Cliente:** seguirá la orden desde un enlace sin crear una cuenta. Para aprobar o rechazar el presupuesto deberá confirmar su decisión con un código SMS.

```mermaid
flowchart TB
  accTitle: Recorrido de una orden de servicio en Roda
  accDescr: Una orden pasa por recepción, diagnóstico y aprobación. Si el cliente aprueba el presupuesto con un código SMS, avanza por reparación hasta entrega. Si rechaza, se registra el rechazo y no comienza la reparación.
  A["Recibido"] --> B["En diagnóstico"] --> C["Esperando aprobación"]
  C --> D{"Decisión con código SMS"}
  D -->|"Aprueba"| E["En reparación"]
  D -->|"Rechaza"| X["Rechazo registrado<br/>Sin reparación"]
  E --> F["Listo para entregar"] --> G["Entregado"]
  classDef stage fill:#292E35,color:#FFFFFF,stroke:#808A96;
  classDef decision fill:#F2AE1C,color:#1C1F24,stroke:#B77800;
  classDef outcome fill:#3B3030,color:#FFFFFF,stroke:#A57878;
  class A,B,C,E,F,G stage;
  class D decision;
  class X outcome;
```

## <img src="assets/roda-icon.svg" alt="" width="24" height="24"> Funcionalidades principales

Definí para el primer flujo de Roda este alcance:

- **Cuenta del taller:** registrar el taller, iniciar y cerrar sesión, y mantener sus órdenes separadas de las de otros talleres.
- **Recepción del trabajo:** crear una orden con los datos del cliente y del equipo o vehículo, el problema reportado, un presupuesto desglosado en pesos colombianos y fotos opcionales.
- **Panel de órdenes:** buscar, filtrar por estado y consultar el detalle de cada trabajo, incluido el presupuesto y sus fotos.
- **Avance de la orden:** cambiar de etapa, añadir notas y consultar el historial. Si un cambio falla, conservar las notas sin enviar. Las etapas de reparación y entrega requieren la aprobación del presupuesto vigente, incluso cuando el total es cero.
- **Seguimiento del cliente:** compartir un enlace para consultar el avance, las fotos y el presupuesto sin abrir una cuenta. El cliente puede aprobarlo o rechazarlo mediante un código de un solo uso enviado por SMS. La respuesta queda registrada con fecha y hora.
- **Compartir el enlace:** copiarlo o abrir un mensaje de WhatsApp para que el taller lo envíe al cliente.
- **Uso en distintos dispositivos:** interfaz adaptable a celular y computador, con tema claro u oscuro e instalación como aplicación web.

## Criterios de diseño

- **Un trabajo, dos perspectivas:** quiero que el taller registre y actualice la orden y que el cliente consulte el mismo recorrido y decida sobre el presupuesto desde su enlace.
- **Separación entre talleres:** mantendré a cada taller con acceso únicamente a sus propias órdenes; el servidor comprobará esa autorización en cada operación privada.
- **Decisiones verificables:** cada aprobación o rechazo quedará vinculado al presupuesto vigente y a la confirmación con un código de un solo uso.
- **Datos compartidos:** en `packages/shared/` defino estados, validaciones y tipos de la orden para la interfaz y el servidor. Sus pruebas incluyen presupuestos de 0 COP.

## Stack tecnológico

Construyo el backend con **Node.js y TypeScript**. Uso Zod para las validaciones, Vitest para las pruebas y Biome para revisar el código.

<p>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-292E35?style=flat-square&amp;logo=nodedotjs&amp;logoColor=5FA04E" alt="Node.js"></a>
  <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/pnpm-292E35?style=flat-square&amp;logo=pnpm&amp;logoColor=F69220" alt="pnpm"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-292E35?style=flat-square&amp;logo=typescript&amp;logoColor=3178C6" alt="TypeScript"></a>
  <a href="https://zod.dev/"><img src="https://img.shields.io/badge/Zod-292E35?style=flat-square&amp;logo=zod&amp;logoColor=3E67B1" alt="Zod"></a>
  <a href="https://vitest.dev/"><img src="https://img.shields.io/badge/Vitest-292E35?style=flat-square&amp;logo=vitest&amp;logoColor=6E9F18" alt="Vitest"></a>
  <a href="https://biomejs.dev/"><img src="https://img.shields.io/badge/Biome-292E35?style=flat-square&amp;logo=biome&amp;logoColor=60A5FA" alt="Biome"></a>
</p>

Para la interfaz elegí **React, Vite y Tailwind CSS**.

<p>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-292E35?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React"></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-292E35?style=flat-square&amp;logo=vite&amp;logoColor=8B82FF" alt="Vite"></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-292E35?style=flat-square&amp;logo=tailwindcss&amp;logoColor=06B6D4" alt="Tailwind CSS"></a>
</p>
