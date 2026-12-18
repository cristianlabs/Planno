import { beforeEach, describe, expect, it } from "vitest";
import { boardForPage, FULL_BOARD_LIMIT } from "@/lib/database-query";
import { prisma } from "@/lib/prisma";
import { makeBoard, makeUser } from "./helpers";

/** Quadro grande abre só com os primeiros cards de cada coluna, e a tela busca o resto. */
describe("primeira tela de um quadro grande", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    beforeEach(async () => {
        ana = await makeUser("Ana");
    });

    /** Quadro com `n` cards, um terço em cada coluna, na ordem 0, 1, 2… */
    async function boardWith(n: number) {
        const board = await makeBoard(ana.workspace.id, ana.user);
        await prisma.databaseRow.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: `${board.db.id}-${i}`, databaseId: board.db.id, order: i })) });
        await prisma.databaseValue.createMany({
            data: Array.from({ length: n }, (_, i) => ({ rowId: `${board.db.id}-${i}`, propertyId: board.status.id, value: ["todo", "doing", "done"][i % 3] })),
        });
        return board;
    }

    it("até o limite, vai inteiro", async () => {
        const board = await boardWith(FULL_BOARD_LIMIT);
        const db = await boardForPage(board.db.id);
        expect(db?.partial).toBe(false);
        expect(db?.rows).toHaveLength(FULL_BOARD_LIMIT);
    });

    it("acima do limite, vão os 20 primeiros de cada coluna, os da tabela e o card do link", async () => {
        const board = await boardWith(FULL_BOARD_LIMIT + 100);
        await prisma.databaseRow.create({ data: { id: `${board.db.id}-sem`, databaseId: board.db.id, order: 0.5 } });
        await prisma.databaseRow.update({ where: { id: `${board.db.id}-5` }, data: { deletedAt: new Date() } });
        const last = `${board.db.id}-${FULL_BOARD_LIMIT + 99}`;

        const db = (await boardForPage(board.db.id, last))!;
        expect(db.partial).toBe(true);
        const ids = new Set(db.rows.map((r) => r.id));
        const column = (status: string) => db.rows.filter((r) => r.values.some((v) => v.value === status));
        for (const status of ["todo", "doing", "done"]) expect(column(status)).toHaveLength(status === "done" ? 21 : 20);
        expect(ids.has(`${board.db.id}-sem`)).toBe(true);
        expect(ids.has(`${board.db.id}-5`)).toBe(false);
        expect(ids.has(last)).toBe(true);
        expect(db.rows.map((r) => r.order)).toEqual([...db.rows.map((r) => r.order)].sort((a, b) => a - b));
    });
});
