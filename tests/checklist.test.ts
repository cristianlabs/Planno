import { beforeEach, describe, expect, it } from "vitest";
import * as checklist from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/route";
import * as item from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/[itemId]/route";
import * as database from "@/app/api/databases/[dbId]/route";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

describe("checklist do card", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;
    let dbId: string;
    let rowId: string;

    const add = (text: string, row = rowId, db = dbId) => call(checklist.POST, { params: { dbId: db, rowId: row }, body: { text } });
    const update = (itemId: string, body: unknown, row = rowId, db = dbId) =>
        call(item.PATCH, { method: "PATCH", params: { dbId: db, rowId: row, itemId }, body });
    const remove = (itemId: string, row = rowId, db = dbId) => call(item.DELETE, { method: "DELETE", params: { dbId: db, rowId: row, itemId } });
    const loaded = async () => {
        const res = await call(database.GET, { method: "GET", params: { dbId } });
        return res.json.rows.find((r: { id: string }) => r.id === rowId).checklist as { text: string; done: boolean }[];
    };

    beforeEach(async () => {
        ana = await makeUser("Ana");
        board = await makeBoard(ana.workspace.id, ana.user, 2);
        dbId = board.db.id;
        rowId = board.rows[0].id;
        loginAs(ana.user);
    });

    it("adiciona itens no fim, e o quadro já vem com eles em ordem", async () => {
        const a = await add("  Comprar tinta  ");
        expect(a.status).toBe(201);
        expect(a.json).toMatchObject({ text: "Comprar tinta", done: false });
        await add("Pintar a parede");
        expect((await loaded()).map((i) => i.text)).toEqual(["Comprar tinta", "Pintar a parede"]);
    });

    it("marca, renomeia e exclui um item", async () => {
        const { json: a } = await add("Comprar tinta");
        expect((await update(a.id, { done: true })).json).toMatchObject({ done: true, text: "Comprar tinta" });
        expect((await update(a.id, { text: "Comprar tinta branca" })).json).toMatchObject({ done: true, text: "Comprar tinta branca" });
        expect((await remove(a.id)).status).toBe(200);
        expect(await loaded()).toEqual([]);
    });

    it("muda a posição de um item", async () => {
        const { json: a } = await add("A");
        await add("B");
        const { json: c } = await add("C");
        await update(c.id, { order: a.order - 1 });
        expect((await loaded()).map((i) => i.text)).toEqual(["C", "A", "B"]);
        // Item novo entra depois do último, mesmo que o último tenha sido movido para o fim.
        await update(a.id, { order: 10 });
        await add("D");
        expect((await loaded()).map((i) => i.text)).toEqual(["C", "B", "A", "D"]);
    });

    it("recusa item vazio, longo demais ou mudança vazia", async () => {
        expect((await add("   ")).status).toBe(422);
        expect((await add("x".repeat(501))).status).toBe(422);
        const { json: a } = await add("A");
        expect((await update(a.id, {})).status).toBe(422);
        expect((await update(a.id, { done: "sim" })).status).toBe(422);
    });

    it("aceita até 100 itens por card", async () => {
        await prisma.checklistItem.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ rowId, text: `Item ${i}`, order: i })) });
        expect((await add("Mais um")).status).toBe(422);
        // O limite é por card: o outro card continua aceitando.
        expect((await add("Mais um", board.rows[1].id)).status).toBe(201);
    });

    it("não mexe em item de outro card pelo endereço deste", async () => {
        const { json: other } = await add("Do outro card", board.rows[1].id);
        expect((await update(other.id, { done: true })).status).toBe(404);
        expect((await remove(other.id)).status).toBe(404);
        expect(await prisma.checklistItem.findUnique({ where: { id: other.id } })).toMatchObject({ done: false });
    });

    it("não aceita card de outra tabela no endereço", async () => {
        const otherBoard = await makeBoard(ana.workspace.id, ana.user, 1);
        expect((await add("x", otherBoard.rows[0].id)).status).toBe(404);
    });

    it("quem é de fora não vê nem mexe; convidado só vê", async () => {
        const { json: a } = await add("A");
        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        expect((await add("x")).status).toBe(404);
        expect((await update(a.id, { done: true })).status).toBe(404);
        expect((await remove(a.id)).status).toBe(404);

        const carla = await makeUser("Carla");
        await addMember(ana.workspace.id, carla.user, "GUEST");
        loginAs(carla.user);
        expect((await add("x")).status).toBe(403);
        expect((await update(a.id, { done: true })).status).toBe(403);
        expect((await remove(a.id)).status).toBe(403);
        expect(await loaded()).toHaveLength(1);
    });

    it("excluir o card apaga a checklist dele", async () => {
        await add("A");
        await prisma.databaseRow.delete({ where: { id: rowId } });
        expect(await prisma.checklistItem.count()).toBe(0);
    });
});
