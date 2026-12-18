import { createECDH, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as push from "@/app/api/push/route";
import * as sessions from "@/app/api/users/[userId]/sessions/route";
import * as users from "@/app/api/users/[userId]/route";
import * as cron from "@/app/api/cron/exclusoes/route";
import { checkLogin } from "@/lib/login";
import { prisma } from "@/lib/prisma";
import { checkSession, endSession, SESSION_IDLE_MS, startSession } from "@/lib/sessions";
import { call, loginAs, makeUser, PASSWORD } from "./helpers";

type Account = Awaited<ReturnType<typeof makeUser>>;

const HOUR = 60 * 60 * 1000;
const later = (ms: number) => new Date(Date.now() + ms);

function deviceKeys() {
    const curve = createECDH("prime256v1");
    curve.generateKeys();
    return { p256dh: curve.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };
}

/** Liga as notificações num aparelho, com a pessoa conectada na sessão dada. */
async function subscribe(ana: Account, sessionId: string, name: string) {
    loginAs(ana.user, sessionId);
    const res = await call(push.POST, { body: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: deviceKeys() } });
    expect(res.status).toBe(201);
}

const devices = async (userId: string) =>
    (await prisma.pushSubscription.findMany({ where: { userId }, select: { endpoint: true } })).map((d) => d.endpoint.split("/").pop()).sort();

describe("sessões no banco", () => {
    let ana: Account;
    beforeEach(async () => {
        ana = await makeUser("Ana");
    });

    it("vale enquanto existe e é da mesma pessoa; sair encerra", async () => {
        const id = await startSession(ana.user.id);
        expect(await checkSession(id, ana.user.id)).toEqual({ name: "Ana", avatarColor: null });
        const bia = await makeUser("Bia");
        expect(await checkSession(id, bia.user.id)).toBeNull();
        expect(await checkSession("inventada", ana.user.id)).toBeNull();

        await endSession(id);
        expect(await checkSession(id, ana.user.id)).toBeNull();
    });

    it("acaba depois de 30 dias sem uso, e cada uso adia o prazo", async () => {
        const id = await startSession(ana.user.id);
        expect(await checkSession(id, ana.user.id, later(SESSION_IDLE_MS - HOUR))).not.toBeNull();
        // O uso acima foi gravado: contando dele, ainda não passou o prazo.
        expect(await checkSession(id, ana.user.id, later(SESSION_IDLE_MS + HOUR))).not.toBeNull();

        const idle = await startSession(ana.user.id);
        expect(await checkSession(idle, ana.user.id, later(SESSION_IDLE_MS + HOUR))).toBeNull();
    });

    it("grava o último uso no máximo uma vez por hora", async () => {
        const id = await startSession(ana.user.id);
        const seen = async () => (await prisma.session.findUniqueOrThrow({ where: { id } })).lastSeenAt.getTime();
        const first = await seen();
        await checkSession(id, ana.user.id, later(30 * 60 * 1000));
        expect(await seen()).toBe(first);
        await checkSession(id, ana.user.id, later(2 * HOUR));
        expect(await seen()).toBeGreaterThan(first);
    });

    it("a rotina diária apaga só as sessões sem uso há 30 dias", async () => {
        const old = await startSession(ana.user.id);
        const recent = await startSession(ana.user.id);
        await prisma.session.update({ where: { id: old }, data: { lastSeenAt: later(-SESSION_IDLE_MS - HOUR) } });
        process.env.CRON_SECRET = "segredo";
        const res = await cron.GET(new Request("http://localhost/api/cron/exclusoes", { headers: { authorization: "Bearer segredo" } }));
        expect((await res.json()).sessions).toBe(1);
        expect((await prisma.session.findMany({ select: { id: true } })).map((s) => s.id)).toEqual([recent]);
    });
});

describe("sair dos outros aparelhos", () => {
    let ana: Account;
    let here: string;
    let phone: string;
    let laptop: string;
    beforeEach(async () => {
        ana = await makeUser("Ana");
        [here, phone, laptop] = [await startSession(ana.user.id), await startSession(ana.user.id), await startSession(ana.user.id)];
    });

    it("conta os outros aparelhos, desconecta todos menos este e para as notificações deles", async () => {
        await subscribe(ana, here, "aqui");
        await subscribe(ana, phone, "celular");
        const bia = await makeUser("Bia");
        const biaSession = await startSession(bia.user.id);

        loginAs(ana.user, here);
        const params = Promise.resolve({ userId: ana.user.id });
        expect(await (await sessions.GET(new Request("http://localhost"), { params })).json()).toEqual({ others: 2 });

        const res = await sessions.DELETE(new Request("http://localhost", { method: "DELETE" }), { params });
        expect(await res.json()).toEqual({ ended: 2 });
        expect(await checkSession(here, ana.user.id)).not.toBeNull();
        expect(await checkSession(phone, ana.user.id)).toBeNull();
        expect(await checkSession(laptop, ana.user.id)).toBeNull();
        expect(await checkSession(biaSession, bia.user.id)).not.toBeNull();
        expect(await devices(ana.user.id)).toEqual(["aqui"]);
    });

    it("sair num aparelho para as notificações só dele", async () => {
        await subscribe(ana, here, "aqui");
        await subscribe(ana, phone, "celular");
        await endSession(phone);
        expect(await devices(ana.user.id)).toEqual(["aqui"]);
    });

    it("só a própria pessoa, conectada numa sessão", async () => {
        const bia = await makeUser("Bia");
        loginAs(bia.user, await startSession(bia.user.id));
        const params = Promise.resolve({ userId: ana.user.id });
        expect((await sessions.DELETE(new Request("http://localhost", { method: "DELETE" }), { params })).status).toBe(403);
        loginAs(ana.user);
        expect((await sessions.DELETE(new Request("http://localhost", { method: "DELETE" }), { params })).status).toBe(401);
        loginAs(null);
        expect((await sessions.GET(new Request("http://localhost"), { params })).status).toBe(401);
        expect(await prisma.session.count({ where: { userId: ana.user.id } })).toBe(3);
    });

    it("trocar a senha desconecta todos os aparelhos", async () => {
        loginAs(ana.user, here);
        const res = await call(users.PATCH, {
            method: "PATCH",
            params: { userId: ana.user.id },
            body: { currentPassword: PASSWORD, newPassword: "NovaSenha99" },
        });
        expect(res.status).toBe(200);
        expect(await prisma.session.count({ where: { userId: ana.user.id } })).toBe(0);
    });

    it("excluir a conta apaga as sessões", async () => {
        loginAs(ana.user, here);
        expect((await call(users.DELETE, { method: "DELETE", params: { userId: ana.user.id }, body: { password: PASSWORD } })).status).toBe(200);
        expect(await prisma.session.count()).toBe(0);
    });
});

describe("tempo do login", () => {
    it("e-mail sem conta também passa pela conferência de senha", async () => {
        const ana = await makeUser("Ana");
        const compare = vi.spyOn(bcrypt, "compare");
        try {
            expect((await checkLogin({ email: "ninguem@litto.test", password: "Errada123" }, "1.1.1.1")).user).toBeNull();
            expect(compare).toHaveBeenCalledTimes(1);
            expect((await checkLogin({ email: ana.user.email, password: "Errada123" }, "1.1.1.1")).user).toBeNull();
            expect(compare).toHaveBeenCalledTimes(2);
            expect((await checkLogin({ email: ana.user.email, password: PASSWORD }, "1.1.1.1")).user?.id).toBe(ana.user.id);
        } finally {
            compare.mockRestore();
        }
    });
});
