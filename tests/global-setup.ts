import { execSync } from "node:child_process";
import { Client } from "pg";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test-db";

/** Cria o banco de teste, se ainda não existir, e aplica as migrations. Roda uma vez por execução. */
export default async function setup() {
    const name = assertTestDatabase(TEST_DATABASE_URL);
    const admin = new URL(TEST_DATABASE_URL);
    admin.pathname = "/postgres";

    const client = new Client({ connectionString: admin.href });
    try {
        await client.connect();
    } catch (e) {
        throw new Error(`Não consegui conectar ao Postgres dos testes (${admin.host}). O Docker está rodando? ${e}`);
    }
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
    await client.end();

    execSync("npx prisma migrate deploy", {
        stdio: "pipe",
        env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DATABASE_URL_UNPOOLED: TEST_DATABASE_URL },
    });
}
