import { readFile } from "node:fs/promises";
import pg from "pg";

// Usa DATABASE_URL o, si no existe, las variables PGHOST, PGUSER, PGPASSWORD y PGDATABASE.
export const base = new pg.Pool({ connectionString: process.env.DATABASE_URL || undefined });
base.on("error", (error) => console.error("PostgreSQL:", error.message));

export const consulta = async (sql, valores) => (await base.query(sql, valores)).rows;
export const prepararBase = async () => base.query(await readFile(new URL("esquema.sql", import.meta.url), "utf8"));
