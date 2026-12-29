import { createServer } from "node:http";

// Limitamos la escucha a este equipo mientras la API es de desarrollo local.
const host = "127.0.0.1";
const port = 4000;

const server = createServer((request, response) => {
  // Separamos la consulta para reconocer la misma ruta aunque reciba parámetros.
  const pathname = request.url?.split("?", 1)[0];
  response.setHeader("Content-Type", "application/json; charset=utf-8");

  if (request.method === "GET" && pathname === "/api/health") {
    response.statusCode = 200;
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  response.statusCode = 404;
  response.end(JSON.stringify({ message: "Ruta no encontrada." }));
});

server.listen(port, host, () => {
  process.stdout.write(`Roda API escuchando en http://${host}:${port}\n`);
});
