import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cron from "@/app/api/cron/resumo-semanal/route";
import * as users from "@/app/api/users/[userId]/route";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser, mails } from "./helpers";

const SECRET = "segredo-de-teste";
// Segunda, 7 de dezembro de 2026, 8h em Brasília: a hora do disparo.
const MONDAY = new Date("2026-12-07T11:00:00Z");

let ana: Awaited<ReturnType<typeof makeUser>>;

/** Quadro com Responsável e Prazo. */
async function makeTaskBoard(workspaceId: string, owner: { id: string; email: string; name: string }, title = "Quadro") {
    const b = await makeBoard(workspaceId, owner);
    await prisma.page.update({ where: { id: b.page.id }, data: { title } });
    const person = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Responsável", type: "PERSON", order: 2 } });
    const date = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Prazo", type: "DATE", order: 3 } });
    let order = 0;
    /** Card com prazo (ou sem), por padrão da Ana e na coluna "A fazer". */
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
function callWith(secret: string | null) {
    const req = new Request("http://localhost/api/cron/resumo-semanal", {
        headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
    });
    return cron.GET(req).then(async (res) => ({ status: res.status, json: await res.json() }));
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MONDAY);
    vi.stubEnv("CRON_SECRET", SECRET);
    ana = await makeUser("Ana");
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("disparo", () => {
    it("só o agendador, com o segredo certo, dispara o envio", async () => {
        expect((await callWith(null)).status).toBe(401);
        expect((await callWith("errado")).status).toBe(401);
        vi.stubEnv("CRON_SECRET", "");
        expect((await callWith("")).status).toBe(503);
        expect(mails()).toEqual([]);
    });
});

describe("conteúdo do e-mail", () => {
    it("separa atrasados, desta semana e sem prazo, e deixa de fora o resto", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user, "Sprint");
        const late = await board.card("Pagar fornecedor", "2026-12-03");
        await board.card("Enviar proposta", "2026-12-07");
        await board.card("Revisar contrato", "2026-12-13");
        await board.card("Próxima semana", "2026-12-14");
        await board.card("Já feito", "2026-12-08", { status: "done" });
        await board.card("De outra pessoa", "2026-12-08", { people: [] });
        await board.card("Ideia solta", null);

        const res = await callWith(SECRET);
        expect(res.json).toEqual({ sent: 1, nothingToSend: 0, failed: 0 });
        expect(mails()).toHaveLength(1);
        const mail = mails()[0];
        expect(mail.to).toBe(ana.user.email);
        expect(mail.subject).toBe("Seus cards da semana: 1 atrasado, 2 para esta semana");

        const text = mail.text;
        expect(text).toContain("semana de 07/12 a 13/12");
        const section = (name: string) => text.split(`${name.toUpperCase()} (`)[1]?.split("\n\n")[0] ?? "";
        expect(section("Atrasados")).toContain("Pagar fornecedor (Sprint · venceu em 03/12)");
        expect(section("Esta semana")).toContain("Enviar proposta (Sprint · hoje)");
        expect(section("Esta semana")).toContain("Revisar contrato (Sprint · domingo, 13/12)");
        expect(section("Sem prazo")).toContain("Ideia solta (Sprint)");
        for (const left of ["Próxima semana", "Já feito", "De outra pessoa"]) expect(text).not.toContain(left);
        expect(text).toContain(`https://planno.test/paginas/${board.page.id}?card=${late.id}`);
        expect(text).toContain("https://planno.test/perfil");
        expect(mail.html).toContain(`href="https://planno.test/paginas/${board.page.id}?card=${late.id}"`);
    });

    it("protege o HTML contra títulos com código", async () => {
        const board = await makeTaskBoard(ana.workspace.id, ana.user, "<script>x</script>");
        await board.card('<img src=x onerror="alert(1)">', "2026-12-08");
        await callWith(SECRET);
        const html = mails()[0].html!;
        expect(html).not.toContain("<img src=x");
        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    });

    it("com cards de mais de um workspace, diz de qual é cada um", async () => {
        const bruno = await makeUser("Bruno");
        await addMember(bruno.workspace.id, ana.user);
        await (await makeTaskBoard(ana.workspace.id, ana.user, "Pessoal")).card("Minha tarefa", "2026-12-08");
        await (await makeTaskBoard(bruno.workspace.id, bruno.user, "Equipe")).card("Tarefa da equipe", "2026-12-09");
        await callWith(SECRET);
        expect(mails()[0].text).toContain("Tarefa da equipe (Equipe · Workspace de Bruno · quarta, 09/12)");
        expect(mails()[0].text).toContain("Minha tarefa (Pessoal · Workspace de Ana · terça, 08/12)");
    });
});

describe("quem recebe", () => {
    it("quem não tem nada pendente não recebe e-mail vazio", async () => {
        const res = await callWith(SECRET);
        expect(res.json).toEqual({ sent: 0, nothingToSend: 1, failed: 0 });
        expect(mails()).toEqual([]);
    });

    it("um e-mail por semana, mesmo com o disparo repetido ou simultâneo", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        await Promise.all([callWith(SECRET), callWith(SECRET), callWith(SECRET)]);
        await callWith(SECRET);
        expect(mails()).toHaveLength(1);

        vi.setSystemTime(new Date("2026-12-14T11:00:00Z"));
        await callWith(SECRET);
        expect(mails()).toHaveLength(2);
    });

    it("quem desliga no Perfil para de receber, e quem liga volta a receber", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        loginAs(ana.user);
        const params = { userId: ana.user.id };
        const off = await call(users.PATCH, { method: "PATCH", params, body: { weeklyDigest: false } });
        expect(off.json.weeklyDigest).toBe(false);
        await callWith(SECRET);
        expect(mails()).toEqual([]);

        await call(users.PATCH, { method: "PATCH", params, body: { weeklyDigest: true } });
        await callWith(SECRET);
        expect(mails()).toHaveLength(1);
    });

    it("ninguém muda a preferência de outra pessoa", async () => {
        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        const res = await call(users.PATCH, { method: "PATCH", params: { userId: ana.user.id }, body: { weeklyDigest: false } });
        expect(res.status).toBe(403);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.user.id } })).weeklyDigest).toBe(true);
    });

    it("se o envio falha, um novo disparo na mesma semana tenta de novo", async () => {
        await (await makeTaskBoard(ana.workspace.id, ana.user)).card("Tarefa", "2026-12-08");
        vi.mocked(sendMail).mockRejectedValueOnce(new Error("SMTP fora do ar"));
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        expect((await callWith(SECRET)).json).toEqual({ sent: 0, nothingToSend: 0, failed: 1 });
        expect(error).toHaveBeenCalled();
        error.mockRestore();

        expect((await callWith(SECRET)).json).toEqual({ sent: 1, nothingToSend: 0, failed: 0 });
        expect(mails()).toHaveLength(1);
    });
});
