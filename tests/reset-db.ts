import { prisma } from "@/lib/prisma";
import { assertTestDatabase } from "./test-db";

/** Apaga tudo do banco de teste, menos o registro das migrations. Recusa qualquer outro banco. */
export async function resetDatabase() {
    assertTestDatabase(process.env.DATABASE_URL!);
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
}
