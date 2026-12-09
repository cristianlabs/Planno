import { beforeEach, describe, expect, it } from "vitest";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as property from "@/app/api/databases/[dbId]/properties/[propId]/route";
import { MAX_OPTIONS, applyOptionChange } from "@/lib/options";
import { prisma } from "@/lib/prisma";
import type { PropertyConfig, SelectOption } from "@/types/database";
import { call, loginAs, makeBoard, makeUser } from "./helpers";

let board: Awaited<ReturnType<typeof makeBoard>>;

beforeEach(async () => {
    const ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user, 4);
    loginAs(ana.user);
});

/** Ids dos cards na ordem em que o quadro mostra. */
const order = async () =>
    (await prisma.databaseRow.findMany({ where: { databaseId: board.db.id }, orderBy: [{ order: "asc" }, { id: "asc" }] }))
        .map((r) => r.id);

const move = (rowId: string, neighbors: { afterId?: string; beforeId?: string }, value: string | null = "doing") =>
    call(rows.PATCH, {
        method: "PATCH",
        params: { dbId: board.db.id },
        body: { rowId, propertyId: board.status.id, value, ...neighbors },
    });

describe("mover cards", () => {
    it("põe o card entre os vizinhos e grava a coluna, sem regravar os outros", async () => {
        const [a, b, c, d] = board.rows.map((r) => r.id);
        const before = await prisma.databaseRow.findMany({ where: { id: { in: [a, b, c] } } });

        const res = await move(d, { afterId: a, beforeId: b });
        expect(res.status).toBe(200);
        expect(res.json.order).toBe(0.5);
        expect(await order()).toEqual([a, d, b, c]);

        const status = await prisma.databaseValue.findFirst({ where: { rowId: d, propertyId: board.status.id } });
        expect(status?.value).toBe("doing");
        const after = await prisma.databaseRow.findMany({ where: { id: { in: [a, b, c] } } });
        expect(after.map((r) => r.updatedAt.getTime()).sort()).toEqual(before.map((r) => r.updatedAt.getTime()).sort());
    });

    it("leva para o topo e para o fim", async () => {
        const [a, b, c, d] = board.rows.map((r) => r.id);
        await move(c, { beforeId: a });
        await move(a, { afterId: d });
        expect(await order()).toEqual([c, b, d, a]);
    });

    it("tirar o card da coluna grava o status vazio", async () => {
        const [a] = board.rows.map((r) => r.id);
        await move(a, {}, "done");
        await move(a, {}, null);
        const status = await prisma.databaseValue.findFirst({ where: { rowId: a, propertyId: board.status.id } });
        expect(status?.value).toBeNull();
    });

    it("quando acaba o espaço entre dois cards, renumera sem perder a ordem", async () => {
        const [a, b, c, d] = board.rows.map((r) => r.id);
        // Sempre logo depois de B (ordem 1): cada movimento corta o espaço pela metade até não caber mais nada.
        // Perto de zero o número com vírgula tem espaço quase sem fim, por isso o âncora não é A (ordem 0).
        for (let i = 0; i < 60; i++) {
            const card = i % 2 === 0 ? c : d;
            const rest = (await order()).filter((id) => id !== card);
            const res = await move(card, { afterId: b, beforeId: rest[rest.indexOf(b) + 1] });
            expect(res.status).toBe(200);
            expect((await order()).slice(0, 3)).toEqual([a, b, card]);
        }
        const final = await prisma.databaseRow.findMany({ where: { databaseId: board.db.id } });
        expect(new Set(final.map((r) => r.order)).size).toBe(4);
    });

    it("cards novos entram no fim", async () => {
        const res = await call(rows.POST, { params: { dbId: board.db.id }, body: {} });
        expect(res.status).toBe(201);
        expect((await order()).at(-1)).toBe(res.json.id);
    });
});

describe("colunas do quadro", () => {
    const options = async () =>
        ((await prisma.databaseProperty.findUniqueOrThrow({ where: { id: board.status.id } })).config as PropertyConfig).options!;

    const change = (option: unknown) =>
        call(property.PATCH, { method: "PATCH", params: { dbId: board.db.id, propId: board.status.id }, body: { option } });

    it("vinte colunas criadas ao mesmo tempo ficam todas salvas", async () => {
        const results = await Promise.all(
            Array.from({ length: 20 }, (_, i) => change({ action: "add", option: { id: `n${i}`, name: `Nova ${i}`, color: "red" } }))
        );
        expect(results.every((r) => r.status === 200)).toBe(true);
        expect(await options()).toHaveLength(23);
    });

    it("mudanças diferentes ao mesmo tempo não se apagam", async () => {
        await Promise.all([
            change({ action: "update", id: "todo", name: "Backlog" }),
            change({ action: "update", id: "done", step: -2 }),
            change({ action: "remove", id: "doing" }),
            change({ action: "add", option: { id: "rev", name: "Revisão", color: "pink" } }),
        ]);
        const names = (await options()).map((o) => o.name).sort();
        expect(names).toEqual(["Backlog", "Feito", "Revisão"]);
    });

    it("opção sem nome volta 422", async () => {
        expect((await change({ action: "add", option: { id: "x", name: " ", color: "red" } })).status).toBe(422);
    });
});

describe("applyOptionChange", () => {
    const list: SelectOption[] = [
        { id: "a", name: "A", color: "gray" },
        { id: "b", name: "B", color: "gray" },
        { id: "c", name: "C", color: "gray" },
    ];
    const ids = (options: SelectOption[]) => options.map((o) => o.id);

    it("anda com a opção para os lados, sem passar das pontas", () => {
        expect(ids(applyOptionChange(list, { action: "update", id: "a", step: 1 }))).toEqual(["b", "a", "c"]);
        expect(ids(applyOptionChange(list, { action: "update", id: "c", step: -5 }))).toEqual(["c", "a", "b"]);
        expect(ids(applyOptionChange(list, { action: "update", id: "a", step: 9 }))).toEqual(["b", "c", "a"]);
    });

    it("mudança numa opção que outra pessoa excluiu não faz nada", () => {
        expect(applyOptionChange(list, { action: "update", id: "z", name: "Z" })).toBe(list);
    });

    it("não repete id nem passa do limite", () => {
        expect(applyOptionChange(list, { action: "add", option: { id: "a", name: "Outra", color: "red" } })).toBe(list);
        const full = Array.from({ length: MAX_OPTIONS }, (_, i) => ({ id: `${i}`, name: `${i}`, color: "gray" }));
        expect(applyOptionChange(full, { action: "add", option: { id: "x", name: "X", color: "red" } })).toHaveLength(MAX_OPTIONS);
    });
});
