import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Kept on globalThis so development hot reloads don't open a new pool each time.
const g = globalThis as unknown as { __db?: Db & { $client: Pool } };

export function db() {
  if (!g.__db) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    g.__db = drizzle(new Pool({ connectionString: process.env.DATABASE_URL, max: 10 }), { schema });
  }
  return g.__db;
}
