import { beforeEach, describe, expect, it } from "vitest";
import * as events from "@/app/api/calendar/events/route";
import * as event from "@/app/api/calendar/events/[eventId]/route";
import * as cardsRoute from "@/app/api/calendar/cards/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as views from "@/app/api/databases/[dbId]/views/route";
import * as newDatabase from "@/app/api/pages/[pageId]/database/route";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let bruno: Awaited<ReturnType<typeof makeUser>>;

const start = "2026-12-10T13:00:00.000Z";
const create = (body: Record<string, unknown>) =>
    call(events.POST, { body: { workspaceId: ana.workspace.id, title: "Reunião", startAt: start, ...body } });
const update = (eventId: string, body: Record<string, unknown>) =>
    call(event.PATCH, { method: "PATCH", params: { eventId }, body });
const list = (query: Record<string, string> = {}) =>
    call(events.GET, {
        method: "GET",
        url: `http://localhost/api/calendar/events?${new URLSearchParams({ workspaceId: ana.workspace.id, ...query })}`,
    });

beforeEach(async () => {
    ana = await makeUser("Ana");
    bruno = await makeUser("Bruno");
    loginAs(ana.user);
});

describe("evento ligado a uma página", () => {
    it("o evento devolve a página ligada, com título e ícone", async () => {
        const page = await prisma.page.update({ where: { id: (await makePage(ana.workspace.id, ana.user, "Lançamento")).id }, data: { icon: "🚀" } });
        const res = await create({ pageId: page.id });
        expect(res.status).toBe(201);
        expect(res.json.page).toEqual({ id: page.id, title: "Lançamento", icon: "🚀" });

        const all = await list();
        expect(all.json.map((e: { page: unknown }) => e.page)).toEqual([{ id: page.id, title: "Lançamento", icon: "🚀" }]);
    });

    it("o calendário da página mostra só os eventos dela", async () => {
        const a = await makePage(ana.workspace.id, ana.user, "A");
        const b = await makePage(ana.workspace.id, ana.user, "B");
        await create({ title: "Da A", pageId: a.id });
        await create({ title: "Da B", pageId: b.id });
        await create({ title: "Solto" });
        expect((await list({ pageId: a.id })).json.map((e: { title: string }) => e.title)).toEqual(["Da A"]);
        expect((await list()).json).toHaveLength(3);
    });

    it("dá para ligar, trocar e desligar a página de um evento já criado", async () => {
        const a = await makePage(ana.workspace.id, ana.user, "A");
        const b = await makePage(ana.workspace.id, ana.user, "B");
        const { json: ev } = await create({});
        expect(ev.page).toBeNull();

        expect((await update(ev.id, { pageId: a.id })).json.page.id).toBe(a.id);
        expect((await update(ev.id, { pageId: b.id })).json.page.id).toBe(b.id);
        // Mudar só o título não mexe na página.
        expect((await update(ev.id, { title: "Outro" })).json.page.id).toBe(b.id);
        expect((await update(ev.id, { pageId: null })).json.page).toBeNull();
        expect((await prisma.calendarEvent.findUniqueOrThrow({ where: { id: ev.id } })).pageId).toBeNull();
    });

    it("não liga página de outro workspace, nem ao criar nem ao editar", async () => {
        const other = await makePage(bruno.workspace.id, bruno.user, "Do Bruno");
        expect((await create({ pageId: other.id })).status).toBe(404);

        const { json: ev } = await create({});
        expect((await update(ev.id, { pageId: other.id })).status).toBe(404);
        expect((await prisma.calendarEvent.findUniqueOrThrow({ where: { id: ev.id } })).pageId).toBeNull();
    });

    it("mesmo sendo membro dos dois workspaces, a página tem que ser do workspace do evento", async () => {
        await addMember(bruno.workspace.id, ana.user);
        const other = await makePage(bruno.workspace.id, bruno.user, "Do Bruno");
        const { json: ev } = await create({});
        expect((await update(ev.id, { pageId: other.id })).status).toBe(404);
    });

    it("página na lixeira não pode ser ligada e deixa de aparecer nos eventos", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Vai para a lixeira");
        const { json: ev } = await create({ pageId: page.id });
        await prisma.page.update({ where: { id: page.id }, data: { deleted: true, deletedAt: new Date() } });

        expect((await list()).json[0].page).toBeNull();
        expect((await create({ pageId: page.id })).status).toBe(404);
        expect((await update(ev.id, { pageId: page.id })).status).toBe(404);
    });

    it("excluir a página de vez mantém o evento, só sem a página", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const { json: ev } = await create({ pageId: page.id });
        await prisma.page.delete({ where: { id: page.id } });
        const kept = await prisma.calendarEvent.findUniqueOrThrow({ where: { id: ev.id } });
        expect(kept.pageId).toBeNull();
    });

    it("convidado não liga página a evento", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const { json: ev } = await create({});
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        loginAs(bruno.user);
        expect((await update(ev.id, { pageId: page.id })).status).toBe(403);
        expect((await call(events.POST, { body: { workspaceId: ana.workspace.id, title: "X", startAt: start, pageId: page.id } })).status).toBe(403);
    });
});

describe("cards com prazo no calendário", () => {
    /** Quadro com Prazo; cada card recebe o prazo e o status dados. */
    async function boardWithDates(workspaceId: string, owner: typeof ana.user, title = "Quadro") {
        const b = await makeBoard(workspaceId, owner);
        await prisma.page.update({ where: { id: b.page.id }, data: { title } });
        const date = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Prazo", type: "DATE", order: 2 } });
        let order = 0;
        const card = (name: string, due: string | null, status = "todo") =>
            prisma.databaseRow.create({
                data: {
                    databaseId: b.db.id,
                    order: order++,
                    values: {
                        create: [
                            { propertyId: b.title.id, value: name },
                            { propertyId: b.status.id, value: status },
                            ...(due ? [{ propertyId: date.id, value: due }] : []),
                        ],
                    },
                },
            });
        return { ...b, card };
    }
    const month = (query: Record<string, string> = {}) =>
        call(cardsRoute.GET, {
            method: "GET",
            url: `http://localhost/api/calendar/cards?${new URLSearchParams({ workspaceId: ana.workspace.id, from: "2026-12-01", to: "2026-12-31", ...query })}`,
        });

    it("traz os cards com prazo no mês, de todos os quadros, inclusive os concluídos", async () => {
        const sprint = await boardWithDates(ana.workspace.id, ana.user, "Sprint");
        const late = await sprint.card("Primeiro dia", "2026-12-01");
        await sprint.card("Último dia", "2026-12-31", "done");
        await sprint.card("Mês que vem", "2027-01-01");
        await sprint.card("Mês passado", "2026-11-30");
        await sprint.card("Sem prazo", null);
        await (await boardWithDates(ana.workspace.id, ana.user, "Outro quadro")).card("Do outro", "2026-12-15");

        const res = await month();
        expect(res.status).toBe(200);
        expect(res.json.map((c: { title: string; due: string; done: boolean }) => [c.title, c.due, c.done]).sort()).toEqual([
            ["Do outro", "2026-12-15", false],
            ["Primeiro dia", "2026-12-01", false],
            ["Último dia", "2026-12-31", true],
        ]);
        const first = res.json.find((c: { id: string }) => c.id === late.id);
        expect(first.page).toEqual({ id: sprint.page.id, title: "Sprint", icon: null });
    });

    it("no calendário de um quadro, só os cards dele", async () => {
        const a = await boardWithDates(ana.workspace.id, ana.user, "A");
        await a.card("Da A", "2026-12-10");
        await (await boardWithDates(ana.workspace.id, ana.user, "B")).card("Da B", "2026-12-10");
        expect((await month({ pageId: a.page.id })).json.map((c: { title: string }) => c.title)).toEqual(["Da A"]);
    });

    it("quadros na lixeira, arquivados ou de outro workspace ficam de fora", async () => {
        const trash = await boardWithDates(ana.workspace.id, ana.user);
        await trash.card("Na lixeira", "2026-12-10");
        await prisma.page.update({ where: { id: trash.page.id }, data: { deleted: true } });
        const archived = await boardWithDates(ana.workspace.id, ana.user);
        await archived.card("Arquivado", "2026-12-10");
        await prisma.page.update({ where: { id: archived.page.id }, data: { archived: true } });
        await (await boardWithDates(bruno.workspace.id, bruno.user)).card("Do Bruno", "2026-12-10");
        expect((await month()).json).toEqual([]);
    });

    it("convidado vê os cards; quem não é do workspace, não", async () => {
        await (await boardWithDates(ana.workspace.id, ana.user)).card("Card", "2026-12-10");
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        loginAs(bruno.user);
        expect((await month()).json).toHaveLength(1);

        const carla = await makeUser("Carla");
        loginAs(carla.user);
        expect((await month()).status).toBe(403);
        loginAs(null);
        expect((await month()).status).toBe(401);
    });

    it("período inválido é recusado", async () => {
        expect((await month({ from: "2026-12-31", to: "2026-12-01" })).status).toBe(400);
        expect((await month({ from: "ontem" })).status).toBe(400);
    });

    it("arrastar o card para outro dia muda o prazo dele, com o que o calendário recebe", async () => {
        const board = await boardWithDates(ana.workspace.id, ana.user);
        await board.card("Mover", "2026-12-10");
        const [card] = (await month()).json;
        const res = await call(values.PUT, {
            method: "PUT",
            params: { dbId: card.databaseId },
            body: { rowId: card.id, propertyId: card.datePropertyId, value: "2026-12-22" },
        });
        expect(res.status).toBe(200);
        expect((await month()).json.map((c: { due: string }) => c.due)).toEqual(["2026-12-22"]);
    });
});

describe("arrastar evento para outro dia", () => {
    it("quem criou ou um admin muda a data; outro membro não", async () => {
        const { json: ev } = await create({ endAt: "2026-12-10T14:30:00.000Z" });
        const moved = { startAt: "2026-12-12T13:00:00.000Z", endAt: "2026-12-12T14:30:00.000Z" };

        await addMember(ana.workspace.id, bruno.user, "MEMBER");
        loginAs(bruno.user);
        expect((await update(ev.id, moved)).status).toBe(403);

        const carla = await makeUser("Carla");
        await addMember(ana.workspace.id, carla.user, "ADMIN");
        loginAs(carla.user);
        const res = await update(ev.id, moved);
        expect(res.status).toBe(200);
        expect([res.json.startAt, res.json.endAt]).toEqual([moved.startAt, moved.endAt]);
    });
});

describe("visão Calendário no quadro", () => {
    const addView = (dbId: string, body?: unknown) => call(views.POST, { params: { dbId }, body });

    it("quadro novo já vem com Quadro, Tabela e Calendário", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const res = await call(newDatabase.POST, { params: { pageId: page.id }, body: { template: "board" } });
        expect(res.status).toBe(201);
        expect(res.json.views.map((v: { type: string }) => v.type)).toEqual(["KANBAN", "TABLE", "CALENDAR"]);
    });

    it("tabela simples continua só com a Tabela", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const res = await call(newDatabase.POST, { params: { pageId: page.id }, body: {} });
        expect(res.json.views.map((v: { type: string }) => v.type)).toEqual(["TABLE"]);
    });

    it("sem campo de data, adicionar o Calendário cria o Prazo; com campo, usa o que existe", async () => {
        const noDate = await makeBoard(ana.workspace.id, ana.user);
        const res = await addView(noDate.db.id, { type: "CALENDAR" });
        expect(res.status).toBe(201);
        expect(res.json.view).toMatchObject({ name: "Calendário", type: "CALENDAR" });
        expect(res.json.property).toMatchObject({ name: "Prazo", type: "DATE" });

        const withDate = await makeBoard(ana.workspace.id, ana.user);
        await prisma.databaseProperty.create({ data: { databaseId: withDate.db.id, name: "Entrega", type: "DATE", order: 2 } });
        const again = await addView(withDate.db.id, { type: "CALENDAR" });
        expect(again.json.property).toBeNull();
        expect(await prisma.databaseProperty.count({ where: { databaseId: withDate.db.id, type: "DATE" } })).toBe(1);
    });

    it("não cria um segundo calendário", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user);
        expect((await addView(board.db.id, { type: "CALENDAR" })).status).toBe(201);
        expect((await addView(board.db.id, { type: "CALENDAR" })).status).toBe(409);
        expect(await prisma.databaseView.count({ where: { databaseId: board.db.id, type: "CALENDAR" } })).toBe(1);
    });

    it("sem tipo, continua adicionando o quadro, como antes", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const table = await call(newDatabase.POST, { params: { pageId: page.id }, body: {} });
        const res = await addView(table.json.id);
        expect(res.status).toBe(201);
        expect(res.json.view.type).toBe("KANBAN");
        expect(res.json.property).toMatchObject({ name: "Status", type: "SELECT" });
    });

    it("tipo desconhecido é recusado, e convidado não adiciona visão", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user);
        expect((await addView(board.db.id, { type: "GALLERY" })).status).toBe(422);
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        loginAs(bruno.user);
        expect((await addView(board.db.id, { type: "CALENDAR" })).status).toBe(403);
    });
});
