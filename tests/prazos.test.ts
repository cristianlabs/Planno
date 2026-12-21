import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as notifications from "@/app/api/notifications/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import { localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
let person: { id: string };
let date: { id: string };

/** Quadro da Ana com Responsável e Prazo. */
async function setup(workspaceId: string) {
    const b = await makeBoard(workspaceId, ana.user);
    const p = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Responsável", type: "PERSON", order: 2 } });
    const d = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Prazo", type: "DATE", order: 3 } });
    return { b, p, d };
}

afterEach(() => vi.useRealTimers());

beforeEach(async () => {
    ana = await makeUser("Ana");
    ({ b: board, p: person, d: date } = await setup(ana.workspace.id));
    loginAs(ana.user);
});

let count = 0;
/** Card com título, prazo daqui a `days` dias e, por padrão, a Ana como responsável. */
async function card(days: number | null, { people = [ana.user.id], status = "todo", db = board.db.id, title = board.title.id, personId = person.id, dateId = date.id, statusId = board.status.id } = {}) {
    const values = [
        { propertyId: title, value: `Card ${++count}` },
        { propertyId: personId, value: people },
        { propertyId: statusId, value: status },
        ...(days === null ? [] : [{ propertyId: dateId, value: localDate(days) }]),
    ];
    return prisma.databaseRow.create({ data: { databaseId: db, order: count, values: { create: values } } });
}

const bell = async () => {
    const res = await call(notifications.GET, { method: "GET" });
    expect(res.status).toBe(200);
    return res.json as { type: string; data: { rowId: string; due: string; body: string } }[];
};
const dueNotices = async () => (await bell()).filter((n) => n.type === "DUE");

describe("aviso de prazo no sino", () => {
    it("avisa dos cards que vencem hoje e amanhã e dos atrasados desta semana", async () => {
        const today = await card(0);
        const tomorrow = await card(1);
        const late = await card(-3);
        await card(2);
        await card(-8);
        await card(null);

        const notices = await dueNotices();
        expect(notices.map((n) => n.data.rowId).sort()).toEqual([today.id, tomorrow.id, late.id].sort());
        const todayNotice = notices.find((n) => n.data.rowId === today.id)!;
        expect(todayNotice.data.due).toBe(localDate());
        expect(todayNotice.data.body).toMatch(/^Card \d+$/);
    });

    it("avisa uma vez só, mesmo com várias abas consultando ao mesmo tempo", async () => {
        await card(0);
        await Promise.all(Array.from({ length: 6 }, () => bell()));
        await bell();
        expect(await prisma.notification.count({ where: { type: "DUE" } })).toBe(1);
    });

    it("avisa de novo quando o prazo muda, no recálculo seguinte, em até 10 minutos", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(`${localDate()}T12:00:00-03:00`));
        const c = await card(1);
        await bell();
        await prisma.databaseValue.update({
            where: { rowId_propertyId: { rowId: c.id, propertyId: date.id } },
            data: { value: localDate(0) },
        });
        vi.setSystemTime(new Date(Date.now() + 9 * 60_000));
        expect((await dueNotices()).map((n) => n.data.due)).toEqual([localDate(1)]);
        vi.setSystemTime(new Date(Date.now() + 60_000));
        expect((await dueNotices()).map((n) => n.data.due).sort()).toEqual([localDate(0), localDate(1)]);
    });

    it("não avisa de card concluído nem de card de outra pessoa", async () => {
        const bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user);
        await card(0, { status: "done" });
        await card(0, { people: [bruno.user.id] });
        expect(await dueNotices()).toEqual([]);

        loginAs(bruno.user);
        expect(await dueNotices()).toHaveLength(1);
    });

    it("não avisa de páginas arquivadas, na lixeira ou de workspaces que a pessoa deixou", async () => {
        const carla = await makeUser("Carla");
        const membership = await addMember(carla.workspace.id, ana.user);
        const other = await setup(carla.workspace.id);
        await card(0, { db: other.b.db.id, title: other.b.title.id, personId: other.p.id, dateId: other.d.id, statusId: other.b.status.id });
        await prisma.workspaceMember.delete({ where: { id: membership.id } });

        await card(0);
        await prisma.page.update({ where: { id: board.page.id }, data: { archived: true } });
        expect(await dueNotices()).toEqual([]);
        await prisma.page.update({ where: { id: board.page.id }, data: { archived: false, deleted: true } });
        expect(await dueNotices()).toEqual([]);
    });

    it("quem deixa de ser responsável perde o aviso", async () => {
        const c = await card(0);
        expect(await dueNotices()).toHaveLength(1);
        const res = await call(values.PUT, {
            method: "PUT", params: { dbId: board.db.id }, body: { rowId: c.id, propertyId: person.id, value: [] },
        });
        expect(res.status).toBe(200);
        expect(await dueNotices()).toEqual([]);
    });

    it("cada pessoa só vê os próprios avisos", async () => {
        const bruno = await makeUser("Bruno");
        await card(0);
        await bell();
        loginAs(bruno.user);
        expect(await bell()).toEqual([]);
    });
});
