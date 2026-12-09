import { beforeEach, describe, expect, it } from "vitest";
import * as signup from "@/app/api/users/route";
import * as members from "@/app/api/workspaces/[workspaceId]/members/route";
import * as answer from "@/app/api/invites/[inviteId]/route";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { PASSWORD, addMember, call, flushAfter, loginAs, mails, makeUser } from "./helpers";

const newAccount = (email: string, invite?: string) => ({ name: "Pessoa Nova", email, password: PASSWORD, invite });

/** Convida pela rota e devolve o código que foi no link. */
async function invite(workspaceId: string, email: string) {
    const res = await call(members.POST, { params: { workspaceId }, body: { email, role: "MEMBER" } });
    expect(res.status).toBe(201);
    const token = new URL(res.json.link).pathname.split("/").pop()!;
    return { res, token, id: res.json.invite.id as string };
}

describe("cadastro", () => {
    it("a primeira conta de um banco vazio entra sem convite", async () => {
        const res = await call(signup.POST, { body: newAccount("primeira@litto.test") });
        expect(res.status).toBe(201);
        expect(await prisma.workspaceMember.count({ where: { userId: res.json.user.id, role: "OWNER" } })).toBe(1);
    });

    it("depois disso, sem convite, não entra ninguém, tenha o e-mail conta ou não", async () => {
        const { user } = await makeUser("Ana");
        const fresh = await call(signup.POST, { body: newAccount("nova@litto.test") });
        const taken = await call(signup.POST, { body: newAccount(user.email) });
        expect(fresh.status).toBe(403);
        expect(taken).toEqual(fresh);
        expect(await prisma.user.count()).toBe(1);
    });

    it("recusa um convite inventado ou de outro e-mail", async () => {
        const ana = await makeUser("Ana");
        loginAs(ana.user);
        const { token } = await invite(ana.workspace.id, "convidada@litto.test");
        expect((await call(signup.POST, { body: newAccount("convidada@litto.test", "inventado") })).status).toBe(400);
        expect((await call(signup.POST, { body: newAccount("outra@litto.test", token) })).status).toBe(400);
        expect(await prisma.user.count()).toBe(1);
    });

    it("com o convite certo, cria a conta já dentro do workspace e gasta o convite", async () => {
        const ana = await makeUser("Ana");
        loginAs(ana.user);
        const { token } = await invite(ana.workspace.id, "convidada@litto.test");
        loginAs(null);

        const res = await call(signup.POST, { body: newAccount("Convidada@Litto.test", token) });
        expect(res.status).toBe(201);
        expect(res.json.workspaceId).toBe(ana.workspace.id);
        const joined = await prisma.workspaceMember.findFirst({ where: { workspaceId: ana.workspace.id, userId: res.json.user.id } });
        expect(joined?.role).toBe("MEMBER");
        expect(await prisma.invite.count()).toBe(0);
        expect((await call(signup.POST, { body: newAccount("convidada@litto.test", token) })).status).toBe(400);
    });

    it("dez cadastros ao mesmo tempo com o mesmo convite criam uma conta só", async () => {
        const ana = await makeUser("Ana");
        loginAs(ana.user);
        const { token } = await invite(ana.workspace.id, "corrida@litto.test");
        const results = await Promise.all(
            Array.from({ length: 10 }, () => call(signup.POST, { body: newAccount("corrida@litto.test", token) }))
        );
        expect(results.filter((r) => r.status === 201)).toHaveLength(1);
        expect(results.every((r) => [201, 400, 409].includes(r.status))).toBe(true);
        expect(await prisma.user.count({ where: { email: "corrida@litto.test" } })).toBe(1);
        expect(await prisma.workspace.count()).toBe(2);
    });
});

describe("convidar", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    beforeEach(async () => {
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });

    it("manda o link por e-mail, com o endereço do app", async () => {
        const { res } = await invite(ana.workspace.id, "convidada@litto.test");
        await flushAfter();
        expect(res.json.link).toMatch(/^https:\/\/planno\.test\/convite\//);
        expect(mails()).toHaveLength(1);
        expect(mails()[0].to).toBe("convidada@litto.test");
        expect(mails()[0].text).toContain(res.json.link);
    });

    it("responde igual para e-mail com conta e sem conta, e ninguém entra sem aceitar", async () => {
        const bruno = await makeUser("Bruno");
        const withAccount = (await invite(ana.workspace.id, bruno.user.email)).res;
        const without = (await invite(ana.workspace.id, "ninguem@litto.test")).res;
        expect(withAccount.status).toBe(without.status);
        expect(Object.keys(withAccount.json).sort()).toEqual(Object.keys(without.json).sort());
        expect(Object.keys(withAccount.json.invite).sort()).toEqual(Object.keys(without.json.invite).sort());
        expect(await prisma.workspaceMember.count({ where: { workspaceId: ana.workspace.id } })).toBe(1);
    });

    it("avisa quando a pessoa já é membro", async () => {
        const bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user);
        const res = await call(members.POST, { params: { workspaceId: ana.workspace.id }, body: { email: bruno.user.email } });
        expect(res.status).toBe(409);
    });

    it("só proprietário e admin convidam", async () => {
        const bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user, "MEMBER");
        loginAs(bruno.user);
        const res = await call(members.POST, { params: { workspaceId: ana.workspace.id }, body: { email: "x@litto.test" } });
        expect(res.status).toBe(403);
        const carla = await makeUser("Carla");
        loginAs(carla.user);
        const outsider = await call(members.POST, { params: { workspaceId: ana.workspace.id }, body: { email: "x@litto.test" } });
        expect(outsider.status).toBe(404);
    });
});

describe("responder ao convite", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let bruno: Awaited<ReturnType<typeof makeUser>>;
    let inviteId: string;

    beforeEach(async () => {
        ana = await makeUser("Ana");
        bruno = await makeUser("Bruno");
        loginAs(ana.user);
        inviteId = (await invite(ana.workspace.id, bruno.user.email)).id;
    });

    const isMember = () => prisma.workspaceMember.count({ where: { workspaceId: ana.workspace.id, userId: bruno.user.id } });

    it("só a conta convidada responde: nem quem convidou, nem outra pessoa", async () => {
        const carla = await makeUser("Carla");
        for (const someone of [ana.user, carla.user]) {
            loginAs(someone);
            expect((await call(answer.POST, { params: { inviteId }, body: { action: "accept" } })).status).toBe(404);
        }
        expect(await isMember()).toBe(0);
        expect(await prisma.invite.count()).toBe(1);
    });

    it("aceitar põe no workspace, e o convite não serve de novo", async () => {
        loginAs(bruno.user);
        const res = await call(answer.POST, { params: { inviteId }, body: { action: "accept" } });
        expect(res.json).toEqual({ ok: true, workspaceId: ana.workspace.id });
        expect(await isMember()).toBe(1);
        expect((await call(answer.POST, { params: { inviteId }, body: { action: "accept" } })).status).toBe(404);
    });

    it("recusar apaga o convite sem entrar", async () => {
        loginAs(bruno.user);
        const res = await call(answer.POST, { params: { inviteId }, body: { action: "decline" } });
        expect(res.json).toEqual({ ok: true, workspaceId: null });
        expect(await isMember()).toBe(0);
        expect(await prisma.invite.count()).toBe(0);
    });

    it("convite vencido não vale", async () => {
        await prisma.invite.update({ where: { id: inviteId }, data: { expiresAt: new Date(Date.now() - 1000) } });
        loginAs(bruno.user);
        expect((await call(answer.POST, { params: { inviteId }, body: { action: "accept" } })).status).toBe(404);
        expect(await isMember()).toBe(0);
    });

    it("resposta sem sentido volta 422", async () => {
        loginAs(bruno.user);
        expect((await call(answer.POST, { params: { inviteId }, body: { action: "talvez" } })).status).toBe(422);
    });

    it("guarda só o hash do código", async () => {
        const { token, id } = await invite(ana.workspace.id, "outra@litto.test");
        const stored = await prisma.invite.findUniqueOrThrow({ where: { id } });
        expect(stored.tokenHash).toBe(hashToken(token));
        expect(stored.tokenHash).not.toContain(token);
    });
});
