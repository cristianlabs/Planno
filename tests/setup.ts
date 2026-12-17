import { afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "./reset-db";
import { state } from "./state";

// A sessão vem do teste, sem passar pelo login do NextAuth.
vi.mock("@/lib/auth", () => ({
    auth: vi.fn(async () => state.session),
    signIn: vi.fn(),
    signOut: vi.fn(),
    handlers: {},
}));

// E-mails ficam guardados para o teste conferir, em vez de sair para alguém.
vi.mock("@/lib/mail", () => ({
    sendMail: vi.fn(async (mail) => {
        state.mails.push(mail);
    }),
}));

// Fora de um servidor Next, o after() não tem pedido onde se pendurar: aqui ele roda na hora.
vi.mock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    after: (task: unknown) => {
        state.pending.push(Promise.resolve().then(() => (typeof task === "function" ? task() : task)));
    },
}));

beforeEach(async () => {
    state.session = null;
    state.mails = [];
    state.pending = [];
    await resetDatabase();
});

afterAll(async () => {
    await prisma.$disconnect();
});
