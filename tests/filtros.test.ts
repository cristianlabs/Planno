import { beforeEach, describe, expect, it } from "vitest";
import * as database from "@/app/api/databases/[dbId]/route";
import * as filters from "@/app/api/databases/[dbId]/filters/route";
import * as filter from "@/app/api/databases/[dbId]/filters/[filterId]/route";
import * as duplicatePage from "@/app/api/pages/[pageId]/duplicate/route";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
let dbId: string;

const LATE = { person: "", tag: "", due: "late" };

beforeEach(async () => {
    ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user);
    dbId = board.db.id;
    loginAs(ana.user);
});

const save = (name: unknown, criteria: unknown = LATE, db = dbId) => call(filters.POST, { params: { dbId: db }, body: { name, criteria } });
const update = (filterId: string, body: unknown, db = dbId) =>
    call(filter.PATCH, { method: "PATCH", params: { dbId: db, filterId }, body });
const remove = (filterId: string, db = dbId) => call(filter.DELETE, { method: "DELETE", params: { dbId: db, filterId } });
const version = async () => (await prisma.database.findUniqueOrThrow({ where: { id: dbId } })).version;
const list = async () => (await call(database.GET, { method: "GET", params: { dbId } })).json.savedFilters;

describe("filtros salvos", () => {
    it("salva, muda o nome e o que filtra, e exclui; cada mudança chega a quem está com o quadro aberto", async () => {
        const created = await save("  Atrasados  ");
        expect(created.status).toBe(201);
        const { id } = created.json;
        expect(created.json).toEqual({ id, name: "Atrasados", ...LATE });
        expect(await list()).toEqual([created.json]);
        expect(await version()).toBe(1);

        expect((await update(id, { name: "Da Ana" })).json).toEqual({ id, name: "Da Ana", ...LATE });
        const criteria = { person: ana.user.id, tag: "", due: "" };
        expect((await update(id, { criteria })).json).toEqual({ id, name: "Da Ana", ...criteria });
        expect(await version()).toBe(3);

        expect((await remove(id)).status).toBe(200);
        expect(await list()).toEqual([]);
        expect(await version()).toBe(4);
    });

    it("recusa nome repetido no mesmo quadro, ao criar e ao renomear, mas aceita em outro", async () => {
        await save("Um");
        const two = await save("Dois");
        expect((await save("Um")).status).toBe(409);
        expect((await update(two.json.id, { name: "Um" })).status).toBe(409);
        expect(await version()).toBe(2);

        const other = await makeBoard(ana.workspace.id, ana.user);
        expect((await save("Um", LATE, other.db.id)).status).toBe(201);
    });

    it("recusa nome vazio ou longo, nenhum filtro e prazo desconhecido", async () => {
        expect((await save(" ")).status).toBe(422);
        expect((await save("x".repeat(61))).status).toBe(422);
        expect((await save("Nada", { person: "", tag: "", due: "" })).status).toBe(422);
        expect((await save("Prazo", { ...LATE, due: "ontem" })).status).toBe(422);
        expect(await list()).toEqual([]);
    });

    it("convidado vê, mas não muda; quem é de fora ou não entrou não acessa", async () => {
        const { id } = (await save("Atrasados")).json;
        const gil = await makeUser("Gil");
        await addMember(ana.workspace.id, gil.user, "GUEST");
        const bia = await makeUser("Bia");

        for (const [user, status] of [[gil.user, 403], [bia.user, 404], [null, 401]] as const) {
            loginAs(user);
            expect((await save("Outro")).status).toBe(status);
            expect((await update(id, { name: "Outro" })).status).toBe(status);
            expect((await remove(id)).status).toBe(status);
        }
        loginAs(gil.user);
        expect(await list()).toMatchObject([{ name: "Atrasados" }]);
    });

    it("não alcança o filtro de outro quadro pela URL do próprio", async () => {
        const { id } = (await save("Atrasados")).json;
        const bia = await makeUser("Bia");
        const own = await makeBoard(bia.workspace.id, bia.user);
        loginAs(bia.user);
        expect((await update(id, { name: "Invadido" }, own.db.id)).status).toBe(404);
        expect((await remove(id, own.db.id)).status).toBe(404);
        loginAs(ana.user);
        expect(await list()).toMatchObject([{ name: "Atrasados" }]);
    });

    it("vão junto quando o quadro é duplicado", async () => {
        await save("Atrasados");
        const copy = await call(duplicatePage.POST, { params: { pageId: board.page.id } });
        expect(copy.status).toBe(201);
        const db = await prisma.database.findUniqueOrThrow({ where: { pageId: copy.json.id }, include: { savedFilters: true } });
        expect(db.savedFilters).toMatchObject([{ name: "Atrasados", ...LATE }]);
        expect(await list()).toHaveLength(1);
    });
});
