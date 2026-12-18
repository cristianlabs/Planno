import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createClient() {
    const adapter = new PrismaPg({
        connectionString: process.env.DATABASE_URL!,
    })
    return new PrismaClient({
        adapter,
        log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
        // Cópia do texto da página só para a busca, preenchida pelo banco: não precisa ir para o app.
        omit: { block: { searchText: true } },
        // Os tipos com `omit` não batem com os das transações; para o resto do app, é o cliente de sempre.
    }) as unknown as PrismaClient
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;