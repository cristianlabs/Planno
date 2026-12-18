import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as users from "@/app/api/users/[userId]/route";
import * as deletion from "@/app/api/workspaces/[workspaceId]/deletion/route";
import * as transfer from "@/app/api/workspaces/[workspaceId]/transfer/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import * as events from "@/app/api/calendar/events/route";
import * as search from "@/app/api/search/route";
import * as cron from "@/app/api/cron/exclusoes/route";
import { deleteAccount } from "@/lib/delete-account";
import { deleteExpiredWorkspaces } from "@/lib/delete-workspace";
import { prisma } from "@/lib/prisma";
import { codeAt, stepAt } from "@/lib/totp";
import { confirmTwoFactor, startTwoFactor } from "@/lib/two-factor";
import { addMember, call, flushAfter, loginAs, makeBoard, makePage, makeUser, PASSWORD } from "./helpers";
import { state } from "./state";

type Account = Awaited<ReturnType<typeof makeUser>>;
const DAY = 24 * 60 * 60 * 1000;

let ana: Account;
let bia: Account;
beforeEach(async () => {
    ana = await makeUser("Ana");
    bia = await makeUser("Bia");
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const removeAccount = (userId: string, body: object = { password: PASSWORD }) => call(users.DELETE, { method: "DELETE", params: { userId }, body });
const schedule = (workspaceId: string, password = PASSWORD) => call(deletion.POST, { params: { workspaceId }, body: { password } });
const giveUp = (workspaceId: string) => call(deletion.DELETE, { method: "DELETE", params: { workspaceId } });
const give = (workspaceId: string, memberId: string, password = PASSWORD) =>
    call(transfer.POST, { params: { workspaceId }, body: { memberId, password } });
const exists = async (id: string) => (await prisma.workspace.count({ where: { id } })) === 1;

describe("excluir a conta", () => {
    it("apaga a pessoa, os workspaces só dela e os registros pelo e-mail", async () => {
        loginAs(ana.user);
        await makeBoard(ana.workspace.id, ana.user, 2);
        await prisma.invite.create({ data: { email: ana.user.email, role: "MEMBER", tokenHash: "x", workspaceId: bia.workspace.id, expiresAt: new Date(Date.now() + DAY) } });
        await prisma.loginAttempt.create({ data: { key: `${ana.user.email}|1.2.3.4`, count: 1, expiresAt: new Date(Date.now() + DAY) } });

        expect((await removeAccount(ana.user.id)).status).toBe(200);
        expect(await prisma.user.count({ where: { id: ana.user.id } })).toBe(0);
        expect(await exists(ana.workspace.id)).toBe(false);
        expect(await prisma.databaseRow.count()).toBe(0);
        expect(await prisma.invite.count()).toBe(0);
        expect(await prisma.loginAttempt.count({ where: { key: { startsWith: ana.user.email } } })).toBe(0);
        expect(await exists(bia.workspace.id)).toBe(true);
        await flushAfter();
        expect(state.mails.map((m) => m.to)).toEqual([ana.user.email]);
    });

    it("deixa nos workspaces dos outros o que ela escreveu, sem o autor, e sai dos cards e filtros", async () => {
        await addMember(bia.workspace.id, ana.user);
        const board = await makeBoard(bia.workspace.id, bia.user, 2);
        const page = await makePage(bia.workspace.id, ana.user, "Ata");
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        await prisma.databaseValue.createMany({
            data: [
                { rowId: board.rows[0].id, propertyId: person.id, value: [ana.user.id, bia.user.id] },
                { rowId: board.rows[1].id, propertyId: person.id, value: [bia.user.id] },
            ],
        });
        await prisma.boardFilter.createMany({ data: [ana, bia].map(({ user }) => ({ databaseId: board.db.id, name: user.name, person: user.id })) });
        loginAs(ana.user);
        await call(comments.POST, { params: { pageId: page.id }, body: { body: "Combinado na reunião" } });
        await prisma.calendarEvent.create({ data: { title: "Entrega", startAt: new Date(), workspaceId: bia.workspace.id, createdById: ana.user.id } });

        expect((await removeAccount(ana.user.id)).status).toBe(200);
        loginAs(bia.user);
        expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).createdById).toBeNull();
        const listed = await call(comments.GET, { method: "GET", params: { pageId: page.id } });
        expect(listed.json).toMatchObject([{ body: "Combinado na reunião", author: null }]);
        const range = new URLSearchParams({
            workspaceId: bia.workspace.id, from: new Date(Date.now() - DAY).toISOString(), to: new Date(Date.now() + DAY).toISOString(),
        });
        expect((await call(events.GET, { method: "GET", url: `http://localhost/api?${range}` })).json).toMatchObject([{ title: "Entrega", createdBy: null }]);
        const found = await call(search.GET, { method: "GET", url: "http://localhost/api?q=combinado" });
        expect(found.json).toMatchObject([{ kind: "comment", detail: "Comentário" }]);

        const values = await prisma.databaseValue.findMany({ where: { propertyId: person.id } });
        expect(values.map((v) => v.value)).toEqual([[bia.user.id], [bia.user.id]]);
        expect((await prisma.boardFilter.findMany()).map((f) => f.name)).toEqual(["Bia"]);
        expect((await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version).toBe(board.db.version + 1);
    });

    it("recusa enquanto a pessoa é proprietária de um workspace com mais gente, sem apagar nada", async () => {
        await addMember(ana.workspace.id, bia.user);
        const other = await prisma.workspace.create({ data: { name: "Só meu", ownerId: ana.user.id, members: { create: { userId: ana.user.id, role: "OWNER" } } } });
        loginAs(ana.user);
        const res = await removeAccount(ana.user.id);
        expect(res.status).toBe(409);
        expect(res.json.error).toContain("Workspace de Ana.");
        expect(await exists(other.id)).toBe(true);
        expect(await prisma.user.count({ where: { id: ana.user.id } })).toBe(1);
    });

    it("pede a senha, só vale para a própria conta e exige o código das duas etapas", async () => {
        loginAs(ana.user);
        expect((await removeAccount(bia.user.id)).status).toBe(403);
        expect((await removeAccount(ana.user.id, {})).status).toBe(422);
        expect((await removeAccount(ana.user.id, { password: "Errada123" })).status).toBe(422);

        const secret = (await startTwoFactor(ana.user.id))!;
        const recovery = (await confirmTwoFactor(ana.user.id, codeAt(secret, stepAt(new Date())))) as string[];
        expect((await removeAccount(ana.user.id)).json.error).toBe("Código obrigatório");
        expect((await removeAccount(ana.user.id, { password: PASSWORD, code: "000" })).status).toBe(422);
        expect(await prisma.user.count({ where: { id: ana.user.id } })).toBe(1);
        expect((await removeAccount(ana.user.id, { password: PASSWORD, code: recovery[0] })).status).toBe(200);
    });
});

describe("transferir o workspace", () => {
    it("troca os papéis, avisa a pessoa e libera a exclusão da conta", async () => {
        const member = await addMember(ana.workspace.id, bia.user);
        const page = await makePage(ana.workspace.id, ana.user);
        loginAs(ana.user);
        expect((await give(ana.workspace.id, member.id, "Errada123")).status).toBe(422);
        expect((await give(ana.workspace.id, member.id)).status).toBe(200);
        const roles = await prisma.workspaceMember.findMany({ where: { workspaceId: ana.workspace.id }, orderBy: { joinedAt: "asc" } });
        expect(roles.map((r) => [r.userId, r.role])).toEqual([[ana.user.id, "ADMIN"], [bia.user.id, "OWNER"]]);
        await flushAfter();
        expect(state.mails.map((m) => m.to)).toEqual([bia.user.email]);

        expect((await give(ana.workspace.id, member.id)).status).toBe(403);
        expect((await removeAccount(ana.user.id)).status).toBe(200);
        expect(await prisma.page.count({ where: { id: page.id } })).toBe(1);
    });

    it("não passa para convidado, nem para quem não é deste workspace", async () => {
        const guest = await addMember(ana.workspace.id, bia.user, "GUEST");
        const outsider = await prisma.workspaceMember.findFirstOrThrow({ where: { workspaceId: bia.workspace.id } });
        loginAs(ana.user);
        expect((await give(ana.workspace.id, guest.id)).status).toBe(422);
        expect((await give(ana.workspace.id, outsider.id)).status).toBe(422);
        loginAs((await makeUser("Caio")).user);
        expect((await give(ana.workspace.id, guest.id)).status).toBe(404);
    });

    it("transferir e excluir a conta de quem recebe, ao mesmo tempo, nunca leva o workspace junto", async () => {
        for (let i = 0; i < 8; i++) {
            const giver = await makeUser(`Dono ${i}`);
            const receiver = await makeUser(`Sai ${i}`);
            const member = await addMember(giver.workspace.id, receiver.user);
            loginAs(giver.user);
            const [given, left] = await Promise.all([give(giver.workspace.id, member.id), deleteAccount(receiver.user.id)]);
            expect([200, 409, 422]).toContain(given.status);
            const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: giver.workspace.id } });
            expect(workspace.ownerId).toBe(given.status === 200 ? receiver.user.id : giver.user.id);
            expect(left.shared.length).toBe(given.status === 200 ? 1 : 0);
        }
    });
});

describe("excluir o workspace", () => {
    it("marca a data, avisa todos, e só apaga depois do prazo", async () => {
        await addMember(ana.workspace.id, bia.user);
        const page = await makePage(ana.workspace.id, ana.user);
        const kept = await makePage(bia.workspace.id, bia.user);
        for (const pageId of [page.id, kept.id])
            await prisma.notification.create({ data: { userId: bia.user.id, type: "MENTION", data: { pageId } } });
        loginAs(ana.user);
        expect((await schedule(ana.workspace.id, "Errada123")).status).toBe(422);
        const res = await schedule(ana.workspace.id);
        const deleteAt = new Date(res.json.deleteAt).getTime();
        expect(Math.round((deleteAt - Date.now()) / DAY)).toBe(7);
        await flushAfter();
        expect(state.mails.map((m) => m.to).sort()).toEqual([ana.user.email, bia.user.email]);
        expect((await schedule(ana.workspace.id)).status).toBe(409);

        expect((await deleteExpiredWorkspaces(new Date(deleteAt - 1000))).deleted).toBe(0);
        expect(await exists(ana.workspace.id)).toBe(true);
        expect((await deleteExpiredWorkspaces(new Date(deleteAt + 1000)))).toEqual({ deleted: 1, errors: [] });
        expect(await exists(ana.workspace.id)).toBe(false);
        expect(await exists(bia.workspace.id)).toBe(true);
        expect((await prisma.notification.findMany()).map((n) => n.data)).toEqual([{ pageId: kept.id }]);
    });

    it("dá para desistir, e aí nada é apagado", async () => {
        loginAs(ana.user);
        await schedule(ana.workspace.id);
        expect((await giveUp(ana.workspace.id)).status).toBe(200);
        expect((await deleteExpiredWorkspaces(new Date(Date.now() + 30 * DAY))).deleted).toBe(0);
        expect(await exists(ana.workspace.id)).toBe(true);
    });

    it("administrador não exclui nem desiste; quem é de fora nem sabe que existe", async () => {
        await addMember(ana.workspace.id, bia.user, "ADMIN");
        loginAs(bia.user);
        expect((await schedule(ana.workspace.id)).status).toBe(403);
        expect((await giveUp(ana.workspace.id)).status).toBe(403);
        loginAs((await makeUser("Caio")).user);
        expect((await schedule(ana.workspace.id)).status).toBe(404);
    });

    it("a rotina diária só atende o agendador", async () => {
        vi.stubEnv("CRON_SECRET", "segredo");
        await prisma.workspace.update({ where: { id: ana.workspace.id }, data: { deleteAt: new Date(Date.now() - DAY) } });
        expect((await cron.GET(new Request("http://localhost"))).status).toBe(401);
        expect(await exists(ana.workspace.id)).toBe(true);
        const res = await cron.GET(new Request("http://localhost", { headers: { authorization: "Bearer segredo" } }));
        expect(await res.json()).toEqual({ deleted: 1, failed: 0, sessions: 0, notifications: 0 });
    });
});
