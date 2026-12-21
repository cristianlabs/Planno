import { beforeEach, describe, expect, it } from "vitest";
import * as report from "@/app/api/databases/[dbId]/report/route";
import { weekStart } from "@/lib/board-report";
import { localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

const DAY = 86_400_000;
let ana: Awaited<ReturnType<typeof makeUser>>;
let bia: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
let due: { id: string };
let people: { id: string };

beforeEach(async () => {
    ana = await makeUser("Ana");
    bia = await makeUser("Bia");
    await addMember(ana.workspace.id, bia.user);
    board = await makeBoard(ana.workspace.id, ana.user, 4);
    due = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Prazo", type: "DATE", order: 2 } });
    people = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 3 } });
    loginAs(ana.user);
});

const get = async () => (await call(report.GET, { method: "GET", params: { dbId: board.db.id } })).json;
const set = (rowId: string, propertyId: string, value: unknown) =>
    prisma.databaseValue.create({ data: { rowId, propertyId, value: value as never } });
/** Uma mudança de status no histórico, como a tela grava, há `daysAgo` dias. */
const moved = (rowId: string, from: string, to: string, daysAgo: number) =>
    prisma.cardActivity.create({
        data: {
            rowId, actorId: ana.user.id, type: "VALUE", createdAt: new Date(Date.now() - daysAgo * DAY),
            data: { propertyId: board.status.id, property: "Status", propertyType: "SELECT", from, to },
        },
    });

describe("relatório do quadro", () => {
    it("semana começa na segunda", () => {
        expect(weekStart("2026-12-21")).toBe("2026-12-21"); // segunda
        expect(weekStart("2026-12-27")).toBe("2026-12-21"); // domingo
        expect(weekStart("2027-01-01")).toBe("2026-12-28");
    });

    it("abertos, atrasados e de quem são os atrasados", async () => {
        const [a, b, c, d] = board.rows;
        const outsider = await makeUser("Caio");
        await set(a.id, due.id, localDate(-1));
        await set(a.id, people.id, [ana.user.id, bia.user.id]);
        await set(b.id, due.id, localDate(-3));
        await set(b.id, people.id, [bia.user.id]);
        await set(c.id, due.id, localDate(-2));
        await set(c.id, people.id, [outsider.user.id]); // não é do workspace: conta como sem responsável
        await set(d.id, due.id, localDate(-5));
        await set(d.id, board.status.id, "done"); // concluído não está atrasado

        const r = await get();
        expect(r).toMatchObject({ open: 3, overdue: 3, hasColumns: true, hasDue: true });
        expect(r.overdueByPerson).toEqual([
            { id: bia.user.id, name: "Bia", count: 2 },
            { id: ana.user.id, name: "Ana", count: 1 },
            { id: null, name: "Sem responsável", count: 1 },
        ]);
    });

    it("concluídos por semana, só a entrada em Feito", async () => {
        const [a, b, c] = board.rows;
        await moved(a.id, "Fazendo", "Feito", 0);
        await moved(b.id, "A fazer", "Feito", 2);
        await moved(c.id, "Fazendo", "Feito", 14);
        await moved(c.id, "Feito", "Fazendo", 13); // reaberto: não conta
        await moved(c.id, "Feito", "Feito", 1); // nada mudou de verdade
        await moved(a.id, "Fazendo", "Feito", 100); // antes das 8 semanas

        const r = await get();
        expect(r.weeks).toHaveLength(8);
        expect(r.weeks.at(-1).start).toBe(weekStart(localDate()));
        expect(r.weeks.reduce((n: number, w: { done: number }) => n + w.done, 0)).toBe(3);
        expect(r.doneLast7).toBe(2);
        const byWeek = new Map(r.weeks.map((w: { start: string; done: number }) => [w.start, w.done]));
        const weekOf = (daysAgo: number) => weekStart(new Date(Date.now() - daysAgo * DAY).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
        expect(byWeek.get(weekOf(14))).toBe(1);
    });

    it("tempo médio em cada coluna, do histórico", async () => {
        const [a, b, c] = board.rows;
        await prisma.databaseRow.update({ where: { id: a.id }, data: { createdAt: new Date(Date.now() - 10 * DAY) } });
        await moved(a.id, "A fazer", "Fazendo", 8); // 2 dias em A fazer
        await moved(a.id, "Fazendo", "Feito", 5); // 3 dias em Fazendo
        await prisma.databaseRow.update({ where: { id: b.id }, data: { createdAt: new Date(Date.now() - 6 * DAY) } });
        await moved(b.id, "A fazer", "Fazendo", 2); // 4 dias em A fazer
        // Criado antes da janela de 90 dias: a primeira estada não dá para medir.
        await prisma.databaseRow.update({ where: { id: c.id }, data: { createdAt: new Date(Date.now() - 200 * DAY) } });
        await moved(c.id, "A fazer", "Fazendo", 4);
        // Mudança com data anterior à criação do card não vira tempo negativo.
        const [, , , d] = board.rows;
        await moved(d.id, "A fazer", "Fazendo", 3);
        await prisma.databaseRow.update({ where: { id: d.id }, data: { createdAt: new Date(Date.now() - DAY) } });

        const r = await get();
        const byName = Object.fromEntries(r.timeInColumn.map((t: { name: string }) => [t.name, t]));
        expect(Object.keys(byName)).toEqual(["A fazer", "Fazendo"]); // Feito é o fim, não é tempo de espera
        expect(byName["A fazer"].stays).toBe(2);
        expect(byName["A fazer"].averageDays).toBeCloseTo(3, 1);
        expect(byName["Fazendo"].stays).toBe(1);
        expect(byName["Fazendo"].averageDays).toBeCloseTo(3, 1);
    });

    it("quadro sem prazo nem histórico, e quem pode ver", async () => {
        await prisma.databaseProperty.delete({ where: { id: due.id } });
        const r = await get();
        expect(r).toMatchObject({ hasDue: false, overdue: 0, doneLast7: 0 });
        expect(r.timeInColumn.every((t: { averageDays: number | null }) => t.averageDays === null)).toBe(true);

        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect((await call(report.GET, { method: "GET", params: { dbId: board.db.id } })).status).toBe(200);
        loginAs((await makeUser("Caio")).user);
        expect((await call(report.GET, { method: "GET", params: { dbId: board.db.id } })).status).toBe(404);
    });
});
