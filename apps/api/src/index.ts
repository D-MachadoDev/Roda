import { createApiServer } from "./app.js";

// Limitamos la escucha a este equipo mientras la API es de desarrollo local.
const host = "127.0.0.1";
const port = 4000;

const server = createApiServer();

server.listen(port, host, () => {
  process.stdout.write(`Roda API escuchando en http://${host}:${port}\n`);
});
