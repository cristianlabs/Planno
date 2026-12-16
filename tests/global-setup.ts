import { execSync } from "node:child_process";
import { Client } from "pg";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test-db";

/** Número da trava que diz "há testes rodando neste banco". Qualquer número fixo serve. */
const RUN_LOCK = 734_201;

/**
 * Cria o banco de teste, se ainda não existir, e aplica as migrations. Roda uma vez por execução.
 *
 * Cada teste começa apagando todas as tabelas. Duas execuções ao mesmo tempo (um terminal e o
 * editor, por exemplo) apagariam os dados uma da outra, com dezenas de falhas sem sentido. Por isso
 * a execução segura uma trava do Postgres até o fim, e uma segunda execução para logo, avisando.
 * Se o processo morrer, a conexão cai e a trava se solta sozinha.
 */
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

    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1, hashtext($2)) AS locked", [RUN_LOCK, name]);
    if (!rows[0].locked) {
        await client.end();
        throw new Error(`Outra execução dos testes está usando o banco "${name}". Espere ela terminar e rode de novo.`);
    }

    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);

    try {
        execSync("npx prisma migrate deploy", {
            stdio: "pipe",
            env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DATABASE_URL_UNPOOLED: TEST_DATABASE_URL },
        });
    } catch (e) {
        await client.end();
        throw e;
    }

    // A conexão fica aberta, segurando a trava, até a execução acabar.
    return async () => {
        await client.end();
    };
}
