/**
 * Banco só dos testes. Ele é apagado antes de cada teste, por isso o nome precisa terminar em _test:
 * assim um endereço errado nunca apaga o banco de desenvolvimento ou o de produção.
 */
export const TEST_DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? "postgresql://taskflow:taskflow@localhost:5434/taskflow_test";

export function assertTestDatabase(url: string) {
    const name = new URL(url).pathname.slice(1);
    if (!name.endsWith("_test")) throw new Error(`Os testes só rodam num banco terminado em _test, e não em "${name}".`);
    return name;
}
