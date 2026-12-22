// Da permiso a un usuario para revisar denuncias y borrar cualquier video: npm run admin -- <usuario>
import { base, consulta } from "./base.js";

const nombre = process.argv[2];
if (!nombre) {
  console.error("Uso: npm run admin -- <usuario>");
  process.exitCode = 1;
} else {
  const [fila] = await consulta("UPDATE usuarios SET es_admin = true WHERE lower(usuario) = lower($1) RETURNING usuario", [nombre]);
  console.log(fila ? `${fila.usuario} ya es administrador.` : `No existe el usuario ${nombre}.`);
  if (!fila) process.exitCode = 1;
}
await base.end();
