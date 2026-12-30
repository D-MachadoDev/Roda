import { createApiServer } from "./app.js";
import { openDatabase } from "./db/client.js";

// Limitamos la escucha a este equipo mientras la API es de desarrollo local.
const host = "127.0.0.1";
const port = 4000;

const database = openDatabase();
const server = createApiServer({ database });

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  server.close(() => {
    database.close();
  });
}

server.on("error", (error) => {
  console.error(`No se pudo iniciar Roda API en http://${host}:${port}:`, error);
  database.close();
  process.exitCode = 1;
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(port, host, () => {
  process.stdout.write(`Roda API escuchando en http://${host}:${port}\n`);
  if (process.connected) process.send?.("roda:api-listening");
});
