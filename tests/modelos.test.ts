import { beforeEach, describe, expect, it } from "vitest";
import * as templateOfPage from "@/app/api/pages/[pageId]/template/route";
import * as templates from "@/app/api/templates/[templateId]/route";
import { MAX_TEMPLATE_CARDS } from "@/lib/board-templates";
import { databaseContent } from "@/lib/database-query";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;

beforeEach(async () => {
    ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user, 2);
    loginAs(ana.user);
});

const save = (body: unknown = { name: "Projeto" }, pageId = board.page.id) => call(templateOfPage.POST, { params: { pageId }, body });
const create = (templateId: string) => call(templates.POST, { params: { templateId } });
const remove = (templateId: string) => call(templates.DELETE, { method: "DELETE", params: { templateId } });
const load = (pageId: string) => prisma.database.findUniqueOrThrow({ where: { pageId }, select: { id: true, ...databaseContent } });

describe("modelos de quadro", () => {
    it("sem os cards: cria um quadro vazio com os campos, visões e filtros, e nada ligado ao original", async () => {
        await prisma.page.update({ where: { id: board.page.id }, data: { icon: "🚀" } });
        await prisma.databaseView.createMany({ data: [{ databaseId: board.db.id, name: "Quadro", type: "KANBAN" }, { databaseId: board.db.id, name: "Tabela", type: "TABLE", order: 1 }] });
        for (const name of ["Zeca", "Abel"]) await prisma.boardFilter.create({ data: { databaseId: board.db.id, name, due: "late" } });

        const saved = await save({ name: "  Projeto  " });
        expect(saved).toMatchObject({ status: 201, json: { name: "Projeto" } });
        // O modelo não depende do quadro de origem.
        await prisma.page.delete({ where: { id: board.page.id } });

        const page = await create(saved.json.id);
        expect(page).toMatchObject({ status: 201, json: { title: "Projeto", icon: "🚀", parentId: null, favorite: false } });
        const db = await load(page.json.id);
        expect(db.rows).toEqual([]);
        expect(db.properties.map((p) => [p.name, p.type])).toEqual([["Nome", "TITLE"], ["Status", "SELECT"]]);
        expect(db.properties[1].config).toEqual(board.status.config);
        expect(db.properties.map((p) => p.id)).not.toContain(board.title.id);
        expect(db.views.map((v) => v.name)).toEqual(["Quadro", "Tabela"]);
        expect(db.savedFilters.map((f) => f.name)).toEqual(["Zeca", "Abel"]);
        expect(await prisma.page.findUnique({ where: { id: page.json.id } })).toMatchObject({ isDatabase: true, workspaceId: ana.workspace.id, createdById: ana.user.id });
    });

    it("com os cards: leva textos, status e checklist desmarcada; datas, responsáveis e lixeira ficam de fora", async () => {
        const property = (name: string, type: "DATE" | "PERSON", order: number) => prisma.databaseProperty.create({ data: { databaseId: board.db.id, name, type, order } });
        const [due, person] = [await property("Prazo", "DATE", 2), await property("Responsável", "PERSON", 3)];
        const [first, second] = board.rows;
        await prisma.databaseValue.createMany({ data: [
            { rowId: first.id, propertyId: board.status.id, value: "doing" },
            { rowId: first.id, propertyId: due.id, value: "2026-01-01" },
            { rowId: first.id, propertyId: person.id, value: [ana.user.id] },
        ] });
        await prisma.checklistItem.createMany({ data: [{ rowId: first.id, text: "B", order: 1 }, { rowId: first.id, text: "A", order: 0, done: true }] });
        await prisma.databaseRow.update({ where: { id: second.id }, data: { deletedAt: new Date() } });

        const { id } = (await save({ name: "Projeto", withCards: true })).json;
        expect((await prisma.boardTemplate.findUniqueOrThrow({ where: { id } })).cardCount).toBe(1);
        const pages = [(await create(id)).json.id, (await create(id)).json.id];
        for (const pageId of pages) {
            const db = await load(pageId);
            expect(db.properties.map((p) => p.name)).toEqual(["Nome", "Status", "Prazo", "Responsável"]);
            expect(db.rows).toHaveLength(1);
            const [row] = db.rows;
            expect(db.properties.map((p) => row.values.find((v) => v.propertyId === p.id)?.value)).toEqual(["Card 0", "doing", undefined, undefined]);
            expect(row.checklist.map((c) => [c.text, c.done])).toEqual([["A", false], ["B", false]]);
            expect(await prisma.cardActivity.findMany({ where: { rowId: row.id } })).toMatchObject([{ type: "CREATED", actorId: ana.user.id }]);
        }
    });

    it("nome repetido é recusado, a não ser para substituir; em outro workspace ele é livre", async () => {
        const first = await save();
        expect(await save()).toMatchObject({ status: 409, json: { code: "NAME_TAKEN" } });
        const replaced = await save({ name: "Projeto", withCards: true, replace: true });
        expect(replaced.json.id).toBe(first.json.id);
        expect(await prisma.boardTemplate.findMany()).toMatchObject([{ cardCount: 2 }]);

        const bia = await makeUser("Bia");
        const other = await makeBoard(bia.workspace.id, bia.user);
        loginAs(bia.user);
        expect((await save(undefined, other.page.id)).status).toBe(201);
    });

    it("convidado, gente de fora e quem não entrou não salvam, não usam e não excluem", async () => {
        const { id } = (await save()).json;
        const bia = await makeUser("Bia");
        const attempts = async () => [(await save({ name: "X" })).status, (await create(id)).status, (await remove(id)).status];
        loginAs(bia.user);
        expect(await attempts()).toEqual([404, 404, 404]);
        await addMember(ana.workspace.id, bia.user, "GUEST");
        expect(await attempts()).toEqual([403, 403, 403]);
        loginAs(null);
        expect(await attempts()).toEqual([401, 401, 401]);
        expect([await prisma.boardTemplate.count(), await prisma.page.count()]).toEqual([1, 1]);
    });

    it("excluir o modelo mantém os quadros criados com ele", async () => {
        const { id } = (await save()).json;
        const page = (await create(id)).json;
        expect((await remove(id)).status).toBe(200);
        expect((await create(id)).status).toBe(404);
        expect(await load(page.id)).toBeTruthy();
    });

    it("recusa página comum, nome vazio e quadro com cards demais", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        expect((await save(undefined, page.id)).status).toBe(404);
        expect((await save({ name: "  " })).status).toBe(422);
        await prisma.databaseRow.createMany({ data: Array.from({ length: MAX_TEMPLATE_CARDS }, (_, i) => ({ databaseId: board.db.id, order: i + 2 })) });
        expect((await save({ name: "Grande", withCards: true })).status).toBe(422);
        expect((await save({ name: "Grande" })).status).toBe(201);
    });
});
