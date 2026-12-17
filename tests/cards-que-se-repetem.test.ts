import { beforeEach, describe, expect, it } from "vitest";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as duplicate from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as checklist from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import { createFromTemplate, templateContent } from "@/lib/board-templates";
import { addDays, nextDue } from "@/lib/card-repeat";
import { activityText } from "@/lib/card-history-text";
import { localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

describe("próximo prazo", () => {
    // 2026-12-04 é uma sexta.
    it("dia, dia útil e semana", () => {
        expect(nextDue("DAILY", "2026-12-04", "2026-12-04").due).toBe("2026-12-05");
        expect(nextDue("WEEKDAYS", "2026-12-04", "2026-12-04").due).toBe("2026-12-07");
        expect(nextDue("WEEKLY", "2026-12-04", "2026-12-04").due).toBe("2026-12-11");
    });

    it("concluído antes do prazo, conta a partir do prazo", () => {
        expect(nextDue("WEEKLY", "2026-12-04", "2026-12-01").due).toBe("2026-12-11");
        expect(nextDue("DAILY", "2026-12-04", "2026-12-01").due).toBe("2026-12-05");
    });

    it("concluído atrasado, pula os prazos que já passaram, mas aceita hoje", () => {
        expect(nextDue("WEEKLY", "2026-12-04", "2026-12-20").due).toBe("2026-12-25");
        expect(nextDue("WEEKLY", "2026-12-04", "2026-12-18").due).toBe("2026-12-18");
        expect(nextDue("DAILY", "2026-12-04", "2026-12-20").due).toBe("2026-12-20");
        expect(nextDue("WEEKDAYS", "2026-12-04", "2026-12-20").due).toBe("2026-12-21");
        expect(nextDue("MONTHLY", "2026-09-10", "2026-12-20").due).toBe("2027-01-10");
        expect(nextDue("DAILY", "0001-01-01", "2026-12-20").due).toBe("2026-12-20");
    });

    it("sem prazo, conta a partir de hoje", () => {
        expect(nextDue("DAILY", null, "2026-12-04").due).toBe("2026-12-05");
        expect(nextDue("MONTHLY", null, "2026-12-04").due).toBe("2027-01-04");
    });

    it("dia 31 cai no fim dos meses curtos e volta a ser 31", () => {
        const feb = nextDue("MONTHLY", "2027-01-31", "2027-01-31");
        expect(feb).toEqual({ due: "2027-02-28", day: 31 });
        expect(nextDue("MONTHLY", feb.due, feb.due, feb.day)).toEqual({ due: "2027-03-31", day: 31 });
        // Se a pessoa escolheu outro dia depois, vale o dela.
        expect(nextDue("MONTHLY", "2027-02-10", "2027-02-10", 31).due).toBe("2027-03-10");
    });

    it("29 de fevereiro todo ano", () => {
        const next = nextDue("YEARLY", "2028-02-29", "2028-02-29");
        expect(next.due).toBe("2029-02-28");
        expect(nextDue("YEARLY", "2031-02-28", "2031-02-28", next.day).due).toBe("2032-02-29");
    });
});

describe("cards que se repetem", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let bia: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;
    let dbId: string;
    let rowId: string;
    let date: { id: string };
    const today = localDate();

    const property = (name: string, type: "DATE" | "PERSON" | "CHECKBOX" | "TEXT", order: number) =>
        prisma.databaseProperty.create({ data: { databaseId: dbId, name, type, order } });
    const setValue = (propertyId: string, value: unknown, id = rowId) =>
        call(values.PUT, { method: "PUT", params: { dbId }, body: { rowId: id, propertyId, value } });
    const move = (value: string | null, id = rowId) =>
        call(rows.PATCH, { method: "PATCH", params: { dbId }, body: { rowId: id, propertyId: board.status.id, value } });
    const setRepeat = (repeat: unknown, id = rowId) =>
        call(row.PATCH, { method: "PATCH", params: { dbId, rowId: id }, body: { repeat } });
    const card = async (id: string) => {
        const found = await prisma.databaseRow.findUniqueOrThrow({ where: { id }, include: { values: true, checklist: true, activities: true } });
        return { ...found, get: (propertyId: string) => found.values.find((v) => v.propertyId === propertyId)?.value ?? null };
    };
    const count = () => prisma.databaseRow.count({ where: { databaseId: dbId } });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        bia = await makeUser("Bia");
        await addMember(ana.workspace.id, bia.user);
        board = await makeBoard(ana.workspace.id, ana.user, 2);
        dbId = board.db.id;
        rowId = board.rows[0].id;
        loginAs(ana.user);
        date = await property("Prazo", "DATE", 2);
        await setValue(date.id, today);
        await move("doing");
    });

    it("ao concluir, cria o próximo na primeira coluna, com o prazo seguinte, e a repetição passa para ele", async () => {
        const start = await property("Início", "DATE", 3);
        const person = await property("Responsável", "PERSON", 4);
        const paid = await property("Pago", "CHECKBOX", 5);
        const notes = await property("Descrição", "TEXT", 6);
        await setValue(start.id, addDays(today, -2));
        await setValue(person.id, [bia.user.id]);
        await setValue(paid.id, true);
        await setValue(notes.id, "Conferir o troco");
        await prisma.checklistItem.createMany({ data: [{ rowId, text: "Contar", done: true, order: 0 }, { rowId, text: "Anotar", order: 1 }] });
        expect((await setRepeat("WEEKLY")).status).toBe(200);

        const res = await move("done");
        const due = addDays(today, 7);
        expect(res.json.repeat).toEqual({ created: expect.any(String), due });

        const next = await card(res.json.repeat.created);
        expect(next.get(board.title.id)).toBe("Card 0");
        expect(next.get(board.status.id)).toBe("todo");
        expect(next.get(date.id)).toBe(due);
        expect(next.get(start.id)).toBe(addDays(today, 5));
        expect(next.get(person.id)).toEqual([bia.user.id]);
        expect(next.get(paid.id)).toBeNull();
        expect(next.get(notes.id)).toBe("Conferir o troco");
        expect(next.checklist.map((i) => [i.text, i.done])).toEqual([["Contar", false], ["Anotar", false]]);
        expect(next.repeat).toBe("WEEKLY");
        expect(next.activities.map((a) => activityText({ type: a.type, data: a.data as Record<string, unknown> }))).toEqual([
            "concluiu o card anterior, e a repetição criou este",
        ]);

        const done = await card(rowId);
        expect(done.repeat).toBeNull();
        expect(done.get(board.status.id)).toBe("done");
        expect(done.get(date.id)).toBe(today);
    });

    it("concluir pela janela do card também cria o próximo", async () => {
        await setRepeat("DAILY");
        const res = await setValue(board.status.id, "done");
        expect((await card(res.json.repeat.created)).get(date.id)).toBe(addDays(today, 1));
    });

    it("sem repetição, ou sem concluir, nada é criado", async () => {
        expect((await move("done")).json.repeat).toBeNull();
        await setRepeat("DAILY", board.rows[1].id);
        expect((await move("doing", board.rows[1].id)).json.repeat).toBeNull();
        expect(await count()).toBe(2);
    });

    it("duas pessoas concluindo ao mesmo tempo criam um só", async () => {
        await setRepeat("DAILY");
        await Promise.all([move("done"), setValue(board.status.id, "done"), move("done")]);
        expect(await count()).toBe(3);
    });

    it("reabrir logo depois desfaz o próximo e devolve a repetição", async () => {
        await setRepeat("MONTHLY");
        await move("done");
        expect((await move("doing")).json.repeat).toEqual({ undone: true });
        expect(await count()).toBe(2);
        expect((await card(rowId)).repeat).toBe("MONTHLY");

        await move("done");
        expect(await count()).toBe(3);
    });

    it("reabrir não apaga o próximo se alguém já mexeu nele", async () => {
        await setRepeat("DAILY");
        const { json } = await move("done");
        await call(checklist.POST, { params: { dbId, rowId: json.repeat.created }, body: { text: "Novo item" } });
        expect((await move("doing")).json.repeat).toBeNull();
        expect(await count()).toBe(3);
        expect((await card(rowId)).repeat).toBeNull();
    });

    it("quadro sem data e responsável que saiu do workspace", async () => {
        await prisma.databaseProperty.delete({ where: { id: date.id } });
        const person = await property("Responsável", "PERSON", 4);
        await setValue(person.id, [bia.user.id, ana.user.id]);
        await setRepeat("DAILY");
        await prisma.workspaceMember.deleteMany({ where: { userId: bia.user.id, workspaceId: ana.workspace.id } });
        const { json } = await move("done");
        expect(json.repeat.due).toBeNull();
        expect((await card(json.repeat.created)).get(person.id)).toEqual([ana.user.id]);
    });

    it("membro define a repetição; convidado e quem é de fora, não; valor errado é recusado", async () => {
        loginAs(bia.user);
        expect((await setRepeat("WEEKLY")).status).toBe(200);
        expect((await setRepeat("SEMPRE")).status).toBe(422);
        expect((await call(row.PATCH, { method: "PATCH", params: { dbId, rowId }, body: {} })).status).toBe(422);
        // O resumo semanal continua só com o proprietário, mesmo junto com a repetição.
        expect((await call(row.PATCH, { method: "PATCH", params: { dbId, rowId }, body: { repeat: null, hiddenFromDigest: true } })).status).toBe(403);
        expect((await card(rowId)).repeat).toBe("WEEKLY");

        const caio = await makeUser("Caio");
        loginAs(caio.user);
        expect((await setRepeat(null)).status).toBe(404);
        await addMember(ana.workspace.id, caio.user, "GUEST");
        expect((await setRepeat(null)).status).toBe(403);
    });

    it("a cópia de um card não se repete; o modelo de quadro guarda a repetição", async () => {
        await setRepeat("WEEKLY");
        const copy = await call(duplicate.POST, { params: { dbId, rowId } });
        expect(copy.json.repeat).toBeNull();

        const content = await prisma.$transaction((tx) => templateContent(tx, dbId, true));
        const pageId = await prisma.$transaction((tx) =>
            createFromTemplate(tx, { name: "Rotina", icon: null, workspaceId: ana.workspace.id, content }, ana.user.id));
        const created = await prisma.databaseRow.findMany({ where: { database: { pageId } }, orderBy: { order: "asc" } });
        expect(created.map((r) => r.repeat)).toEqual(["WEEKLY", null, null]);
    });
});
