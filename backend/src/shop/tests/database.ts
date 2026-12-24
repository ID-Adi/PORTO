import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as embedded } from "drizzle-orm/pglite";
import { migrate as migrateEmbedded } from "drizzle-orm/pglite/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../../db/schema/index.js";

/**
 * PGlite secara bawaan. SHOP_TEST_DATABASE_URL menjalankan suite yang sama di Postgres dengan banyak koneksi.
 * Setiap suite membuat database sementara sendiri. Host selain loopback ditolak supaya data nyata tidak tersentuh.
 */
export async function testDatabase() {
  const url = process.env.SHOP_TEST_DATABASE_URL;
  if (!url) {
    const pg = new PGlite(), db = embedded(pg, { schema });
    return { db, migrate: (folder: string) => migrateEmbedded(db, { migrationsFolder: folder }), reopen: () => embedded(pg, { schema }), close: () => pg.close() };
  }
  const target = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(target.hostname)) throw Error("TEST_DATABASE_MUST_BE_LOCAL");
  const name = "shop_test_" + randomBytes(6).toString("hex"), root = postgres(url, { max: 1 });
  await root.unsafe(`create database ${name}`);
  target.pathname = "/" + name;
  const client = postgres(target.href, { max: 8, onnotice: () => {} }), db = drizzle(client, { schema });
  return { db: db as unknown as ReturnType<typeof embedded<typeof schema>>, migrate: (folder: string) => migrate(db, { migrationsFolder: folder }), reopen: () => db as unknown as ReturnType<typeof embedded<typeof schema>>,
    async close() { await client.end(); await root.unsafe(`drop database ${name} with (force)`); await root.end(); } };
}
