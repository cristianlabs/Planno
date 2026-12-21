import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cron from "@/app/api/cron/resumo-semanal/route";
import * as users from "@/app/api/users/[userId]/route";
import * as workspace from "@/app/api/workspaces/[workspaceId]/route";
import * as member from "@/app/api/workspaces/[workspaceId]/members/[memberId]/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as notifications from "@/app/api/notifications/route";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { openTasks } from "@/lib/tasks";
import { addMember, call, loginAs, makeBoard, makeUser, mails } from "./helpers";

const SECRET = "segredo-de-teste";
/** 8h em Brasília de cada dia, a hora do disparo. 7/12/2026 é uma segunda. */
const at = (date: string) => new Date(`${date}T11:00:00Z`);

type Person = { id: string; email: string; name: string };
let ana: Awaited<ReturnType<typeof makeUser>>;

/** Quadro com Responsável e Prazo. Os cards são da Ana, a menos que se diga outra pessoa. */
async function makeTaskBoard(workspaceId: string, owner: Person, title = "Quadro") {
    const b = await makeBoard(workspaceId, owner);
    await prisma.page.update({ where: { id: b.page.id }, data: { title } });
    const person = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Responsável", type: "PERSON", order: 2 } });
    const date = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Prazo", type: "DATE", order: 3 } });
    let order = 0;
    const card = (name: string, due: string | null, { people = [ana.user.id], status = "todo" } = {}) =>
        prisma.databaseRow.create({
            data: {
                databaseId: b.db.id,
                order: order++,
                values: {
                    create: [
                        { propertyId: b.title.id, value: name },
                        { propertyId: person.id, value: people },
                        { propertyId: b.status.id, value: status },
                        ...(due ? [{ propertyId: date.id, value: due }] : []),
                    ],
                },
            },
        });
    return { ...b, card };
}

/** Chama a rota do cron como a Vercel chamaria, com ou sem o segredo. */
async function fire(secret: string | null = SECRET) {
    const req = new Request("http://localhost/api/cron/resumo-semanal", {
        headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
    });
    const res = await cron.GET(req);
    return { status: res.status, json: await res.json() };
}

const membership = (workspaceId: string, userId: string) =>
    prisma.workspaceMember.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId, userId } } });

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at("2026-12-07"));
    vi.stubEnv("CRON_SECRET", SECRET);
    ana = await makeUser("Ana");
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("disparo", () => {
    it("só o agendador, com o segredo certo, dispara o envio", async () => {
        expect((await fire(null)).status).toBe(401);
        expect((await fire("errado")).status).toBe(401);
        vi.stubEnv("CRON_SECRET", "");
        expect((await fire("")).status).toBe(503);
        expect(mails()).toEqual([]);
    });
});

describe("conteúdo do e-mail", () => {
    it("separa atrasados, próximos 7 dias e sem prazo, e deixa de fora o resto", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user, "Sprint");
        const late = await board.card("Pagar fornecedor", "2026-12-03");
        await board.card("Enviar proposta", "2026-12-07");
        await board.card("Ligar para cliente", "2026-12-08");
        await board.card("Revisar contrato", "2026-12-13");
        await board.card("Daqui a 7 dias", "2026-12-14");
        await board.card("Já feito", "2026-12-08", { status: "done" });
        await board.card("De outra pessoa", "2026-12-08", { people: [] });
        await board.card("Ideia solta", null);

        expect((await fire()).json).toEqual({ sent: 1, nothingToSend: 0, failed: 0, continues: false });
        expect(mails()).toHaveLength(1);
        const mail = mails()[0];
        expect(mail.to).toBe(ana.user.email);
        expect(mail.subject).toBe("Seus cards em Workspace de Ana: 1 atrasado, 3 nos próximos 7 dias");

        const text = mail.text;
        expect(text).toContain('no workspace "Workspace de Ana" para os próximos 7 dias, de 07/12 a 13/12');
        const section = (name: string) => text.split(`${name.toUpperCase()} (`)[1]?.split("\n\n")[0] ?? "";
        expect(section("Atrasados")).toContain("Pagar fornecedor (Sprint · venceu em 03/12)");
        expect(section("Próximos 7 dias")).toContain("Enviar proposta (Sprint · hoje)");
        expect(section("Próximos 7 dias")).toContain("Ligar para cliente (Sprint · amanhã)");
        expect(section("Próximos 7 dias")).toContain("Revisar contrato (Sprint · domingo, 13/12)");
        expect(section("Sem prazo")).toContain("Ideia solta (Sprint)");
        for (const left of ["Daqui a 7 dias", "Já feito", "De outra pessoa"]) expect(text).not.toContain(left);
        expect(text).toContain(`https://planno.test/paginas/${board.page.id}?card=${late.id}`);
        expect(text).toContain("https://planno.test/perfil");
        expect(mail.html).toContain(`href="https://planno.test/paginas/${board.page.id}?card=${late.id}"`);
    });

    it("protege o HTML contra títulos com código", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user, "<script>x</script>");
        await board.card('<img src=x onerror="alert(1)">', "2026-12-08");
        await fire();
        const html = mails()[0].html!;
        expect(html).not.toContain("<img src=x");
        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    });

    it("cada workspace manda o seu e-mail, só com os cards dele", async () => {
        const bruno = await makeUser("Bruno");
        await addMember(bruno.workspace.id, ana.user);
        await (await makeTaskBoard(ana.workspace.id, ana.user, "Pessoal")).card("Minha tarefa", "2026-12-08");
        await (await makeTaskBoard(bruno.workspace.id, bruno.user, "Equipe")).card("Tarefa da equipe", "2026-12-09");
        await fire();
        expect(mails().map((m) => m.subject).sort()).toEqual([
            "Seus cards em Workspace de Ana: 1 nos próximos 7 dias",
            "Seus cards em Workspace de Bruno: 1 nos próximos 7 dias",
        ]);
        const fromBruno = mails().find((m) => m.subject.includes("Bruno"))!;
        expect(fromBruno.text).toContain("Tarefa da equipe");
        expect(fromBruno.text).not.toContain("Minha tarefa");
        expect(fromBruno.text).toContain('o proprietário do workspace "Workspace de Bruno" escolheu enviá-lo a você');
    });
});

describe("o proprietário escolhe o dia", () => {
    it("o e-mail sai só no dia escolhido", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-10");
        loginAs(ana.user);
        const res = await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { digestDay: 3 } });
        expect(res.status).toBe(200);
        expect(res.json.digestDay).toBe(3);

        await fire(); // segunda
        vi.setSystemTime(at("2026-12-08"));
        await fire(); // terça
        expect(mails()).toEqual([]);

        vi.setSystemTime(at("2026-12-09"));
        await fire(); // quarta
        expect(mails()).toHaveLength(1);
        expect(mails()[0].text).toContain("de 09/12 a 15/12");
    });

    it("com \"Não enviar\", ninguém recebe", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        loginAs(ana.user);
        await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { digestDay: null } });
        for (const day of ["07", "08", "09", "10", "11", "12", "13"]) {
            vi.setSystemTime(at(`2026-12-${day}`));
            await fire();
        }
        expect(mails()).toEqual([]);
    });

    it("dia fora de 0 a 6 é recusado", async () => {
        loginAs(ana.user);
        const res = await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { digestDay: 7 } });
        expect(res.status).toBe(422);
    });

    it("trocar o dia no meio da semana não manda o resumo duas vezes", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", null);
        await fire(); // segunda, no dia padrão
        expect(mails()).toHaveLength(1);

        loginAs(ana.user);
        await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { digestDay: 3 } });
        vi.setSystemTime(at("2026-12-09"));
        await fire(); // quarta da mesma semana
        expect(mails()).toHaveLength(1);

        vi.setSystemTime(at("2026-12-16"));
        await fire(); // quarta seguinte
        expect(mails()).toHaveLength(2);
    });
});

describe("o proprietário escolhe quem recebe", () => {
    let bruno: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeTaskBoard>>;

    beforeEach(async () => {
        bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user);
        board = await makeTaskBoard(ana.workspace.id, ana.user);
        await board.card("Da Ana", "2026-12-08");
        await board.card("Do Bruno", "2026-12-08", { people: [bruno.user.id] });
        loginAs(ana.user);
    });

    it("quem é desmarcado não recebe, e quem é marcado de novo volta a receber", async () => {
        const m = await membership(ana.workspace.id, bruno.user.id);
        const params = { workspaceId: ana.workspace.id, memberId: m.id };
        const off = await call(member.PATCH, { method: "PATCH", params, body: { receivesDigest: false } });
        expect(off.json.receivesDigest).toBe(false);
        await fire();
        expect(mails().map((x) => x.to)).toEqual([ana.user.email]);

        await call(member.PATCH, { method: "PATCH", params, body: { receivesDigest: true } });
        await fire();
        expect(mails().map((x) => x.to).sort()).toEqual([ana.user.email, bruno.user.email].sort());
    });

    it("o proprietário também pode se desmarcar", async () => {
        const own = await membership(ana.workspace.id, ana.user.id);
        const res = await call(member.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id, memberId: own.id }, body: { receivesDigest: false } });
        expect(res.status).toBe(200);
        await fire();
        expect(mails().map((x) => x.to)).toEqual([bruno.user.email]);
    });

    it("quem desligou no Perfil não recebe, mesmo marcado pelo proprietário", async () => {
        loginAs(bruno.user);
        await call(users.PATCH, { method: "PATCH", params: { userId: bruno.user.id }, body: { weeklyDigest: false } });
        await fire();
        expect(mails().map((x) => x.to)).toEqual([ana.user.email]);
    });
});

describe("o proprietário tira um card do resumo", () => {
    it("o card sai só do e-mail: continua em Minhas tarefas e no aviso de prazo do sino", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user);
        const hidden = await board.card("Fora do resumo", "2026-12-07");
        await board.card("No resumo", "2026-12-08");
        loginAs(ana.user);
        const res = await call(row.PATCH, { method: "PATCH", params: { dbId: board.db.id, rowId: hidden.id }, body: { hiddenFromDigest: true } });
        expect(res.status).toBe(200);

        await fire();
        expect(mails()[0].text).toContain("No resumo");
        expect(mails()[0].text).not.toContain("Fora do resumo");

        expect((await openTasks(ana.user.id, ana.workspace.id)).map((t) => t.title)).toContain("Fora do resumo");
        const bell = await call(notifications.GET, { method: "GET" });
        expect(bell.json.some((n: { type: string; data: { rowId: string } }) => n.type === "DUE" && n.data.rowId === hidden.id)).toBe(true);
    });

    it("com o card de volta, ele entra no resumo de novo", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user);
        const c = await board.card("Volta", "2026-12-08");
        loginAs(ana.user);
        const params = { dbId: board.db.id, rowId: c.id };
        await call(row.PATCH, { method: "PATCH", params, body: { hiddenFromDigest: true } });
        await call(row.PATCH, { method: "PATCH", params, body: { hiddenFromDigest: false } });
        await fire();
        expect(mails()[0].text).toContain("Volta");
    });

    it("quem só tinha cards tirados do resumo não recebe e-mail", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user);
        const c = await board.card("Único", "2026-12-08");
        loginAs(ana.user);
        await call(row.PATCH, { method: "PATCH", params: { dbId: board.db.id, rowId: c.id }, body: { hiddenFromDigest: true } });
        expect((await fire()).json).toEqual({ sent: 0, nothingToSend: 1, failed: 0, continues: false });
    });
});

describe("só o proprietário decide", () => {
    let bruno: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeTaskBoard>>;
    let cardId: string;

    beforeEach(async () => {
        bruno = await makeUser("Bruno");
        board = await makeTaskBoard(ana.workspace.id, ana.user);
        cardId = (await board.card("Card", "2026-12-08")).id;
    });

    for (const role of ["ADMIN", "MEMBER"] as const) {
        it(`${role === "ADMIN" ? "admin" : "membro"} não muda o dia, quem recebe, nem tira card do resumo`, async () => {
            await addMember(ana.workspace.id, bruno.user, role);
            const own = await membership(ana.workspace.id, ana.user.id);
            loginAs(bruno.user);

            const day = await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { digestDay: 5 } });
            const who = await call(member.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id, memberId: own.id }, body: { receivesDigest: false } });
            const card = await call(row.PATCH, { method: "PATCH", params: { dbId: board.db.id, rowId: cardId }, body: { hiddenFromDigest: true } });
            expect([day.status, who.status, card.status]).toEqual([403, 403, 403]);

            const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: ana.workspace.id } });
            expect(ws.digestDay).toBe(1);
            expect((await membership(ana.workspace.id, ana.user.id)).receivesDigest).toBe(true);
            expect((await prisma.databaseRow.findUniqueOrThrow({ where: { id: cardId } })).hiddenFromDigest).toBe(false);
        });
    }

    it("admin continua podendo renomear o workspace e mudar papéis", async () => {
        await addMember(ana.workspace.id, bruno.user, "ADMIN");
        const carla = await makeUser("Carla");
        const m = await addMember(ana.workspace.id, carla.user, "MEMBER");
        loginAs(bruno.user);
        expect((await call(workspace.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id }, body: { name: "Novo nome" } })).status).toBe(200);
        expect((await call(member.PATCH, { method: "PATCH", params: { workspaceId: ana.workspace.id, memberId: m.id }, body: { role: "GUEST" } })).status).toBe(200);
    });

    it("proprietário de outro workspace não mexe nos cards nem nos membros deste", async () => {
        const own = await membership(ana.workspace.id, ana.user.id);
        loginAs(bruno.user);
        const card = await call(row.PATCH, { method: "PATCH", params: { dbId: board.db.id, rowId: cardId }, body: { hiddenFromDigest: true } });
        expect(card.status).toBe(404);
        const who = await call(member.PATCH, { method: "PATCH", params: { workspaceId: bruno.workspace.id, memberId: own.id }, body: { receivesDigest: false } });
        expect(who.status).toBe(404);
        const mine = await makeTaskBoard(bruno.workspace.id, bruno.user);
        const viaMyBoard = await call(row.PATCH, { method: "PATCH", params: { dbId: mine.db.id, rowId: cardId }, body: { hiddenFromDigest: true } });
        expect(viaMyBoard.status).toBe(404);
        expect((await prisma.databaseRow.findUniqueOrThrow({ where: { id: cardId } })).hiddenFromDigest).toBe(false);
    });
});

describe("envio", () => {
    it("um e-mail por semana, mesmo com o disparo repetido ou simultâneo", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        await Promise.all([fire(), fire(), fire()]);
        await fire();
        expect(mails()).toHaveLength(1);

        vi.setSystemTime(at("2026-12-14"));
        await fire();
        expect(mails()).toHaveLength(2);
    });

    it("quem não tem nada pendente não recebe e-mail vazio", async () => {
        expect((await fire()).json).toEqual({ sent: 0, nothingToSend: 1, failed: 0, continues: false });
        expect(mails()).toEqual([]);
    });

    it("se o envio falha, um novo disparo no mesmo dia tenta de novo", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        vi.mocked(sendMail).mockRejectedValueOnce(new Error("SMTP fora do ar"));
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        expect((await fire()).json).toEqual({ sent: 0, nothingToSend: 0, failed: 1, continues: false });
        expect(error).toHaveBeenCalled();
        error.mockRestore();

        expect((await fire()).json).toEqual({ sent: 1, nothingToSend: 0, failed: 0, continues: false });
        expect(mails()).toHaveLength(1);
    });
});
