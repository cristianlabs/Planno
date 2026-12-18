import { beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import * as reset from "@/app/api/password-reset/route";
import { prisma } from "@/lib/prisma";
import { call, flushAfter, mails, makeUser } from "./helpers";

const NEW_PASSWORD = "NovaSenha99";

async function requestLink(email: string) {
    const res = await call(reset.POST, { body: { email } });
    await flushAfter();
    return res;
}

const tokenFrom = (text: string) => new URL(text.match(/https:\/\/\S+/)![0]).searchParams.get("token")!;

describe("esqueci minha senha", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    beforeEach(async () => {
        ana = await makeUser("Ana");
    });

    it("responde igual para e-mail com e sem conta, e só manda e-mail para quem tem", async () => {
        const known = await requestLink(ana.user.email);
        const unknown = await requestLink("ninguem@litto.test");
        expect(known).toEqual(unknown);
        expect(mails().map((m) => m.to)).toEqual([ana.user.email]);
        expect(mails()[0].text).toContain("https://planno.test/redefinir-senha?token=");
    });

    it("não manda outro link antes de um minuto", async () => {
        await requestLink(ana.user.email);
        await requestLink(ana.user.email);
        expect(mails()).toHaveLength(1);
    });

    it("troca a senha uma vez, derruba as sessões abertas e libera o bloqueio de login", async () => {
        await prisma.session.create({ data: { id: "aberta", userId: ana.user.id } });
        await prisma.loginAttempt.create({ data: { key: `${ana.user.email}|1.2.3.4`, count: 10, expiresAt: new Date(Date.now() + 60_000) } });
        await requestLink(ana.user.email);
        const token = tokenFrom(mails()[0].text);

        const res = await call(reset.PUT, { method: "PUT", body: { token, password: NEW_PASSWORD } });
        expect(res.status).toBe(200);
        const user = await prisma.user.findUniqueOrThrow({ where: { id: ana.user.id } });
        expect(await bcrypt.compare(NEW_PASSWORD, user.password)).toBe(true);
        expect(await prisma.session.count({ where: { userId: ana.user.id } })).toBe(0);
        expect(await prisma.loginAttempt.count({ where: { key: { startsWith: `${ana.user.email}|` } } })).toBe(0);

        const again = await call(reset.PUT, { method: "PUT", body: { token, password: "OutraSenha77" } });
        expect(again.status).toBe(400);
    });

    it("link vencido ou inventado não troca nada", async () => {
        await prisma.session.create({ data: { id: "aberta", userId: ana.user.id } });
        await requestLink(ana.user.email);
        const token = tokenFrom(mails()[0].text);
        await prisma.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
        expect((await call(reset.PUT, { method: "PUT", body: { token, password: NEW_PASSWORD } })).status).toBe(400);
        expect((await call(reset.PUT, { method: "PUT", body: { token: "inventado", password: NEW_PASSWORD } })).status).toBe(400);
        const user = await prisma.user.findUniqueOrThrow({ where: { id: ana.user.id } });
        expect(await bcrypt.compare(NEW_PASSWORD, user.password)).toBe(false);
        expect(await prisma.session.count({ where: { userId: ana.user.id } })).toBe(1);
    });

    it("exige senha forte também aqui", async () => {
        await requestLink(ana.user.email);
        const token = tokenFrom(mails()[0].text);
        expect((await call(reset.PUT, { method: "PUT", body: { token, password: "fraca" } })).status).toBe(422);
    });
});
