import { beforeEach, describe, expect, it } from "vitest";
import * as duplicateRow from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as duplicatePage from "@/app/api/pages/[pageId]/duplicate/route";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

describe("duplicar card", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;

    const duplicate = (rowId: string, dbId = board.db.id) => call(duplicateRow.POST, { params: { dbId, rowId } });
    const order = async () =>
        (await prisma.databaseRow.findMany({
            where: { databaseId: board.db.id },
            orderBy: { order: "asc" },
            select: { values: { where: { propertyId: board.title.id }, select: { value: true } } },
        })).map((r) => r.values[0]?.value);

    beforeEach(async () => {
        ana = await makeUser("Ana");
        board = await makeBoard(ana.workspace.id, ana.user, 3);
        loginAs(ana.user);
    });

    it("copia campos, checklist e anexos, com (cópia) no título, logo abaixo do original", async () => {
        const row = board.rows[1];
        await prisma.databaseValue.create({ data: { rowId: row.id, propertyId: board.status.id, value: "doing" } });
        await prisma.databaseRow.update({ where: { id: row.id }, data: { hiddenFromDigest: true } });
        await prisma.checklistItem.createMany({
            data: [
                { rowId: row.id, text: "Primeiro", done: true, order: 1 },
                { rowId: row.id, text: "Segundo", order: 2 },
            ],
        });
        await prisma.attachment.create({
            data: { name: "foto.png", mimeType: "image/png", size: 3, data: Buffer.from("abc"), workspaceId: ana.workspace.id, rowId: row.id },
        });
        await prisma.comment.create({ data: { body: "Comentário", pageId: board.page.id, rowId: row.id, authorId: ana.user.id } });

        const res = await duplicate(row.id);
        expect(res.status).toBe(201);
        const copy = res.json;
        expect(copy.id).not.toBe(row.id);
        expect(copy.values).toEqual(expect.arrayContaining([
            { propertyId: board.title.id, value: "Card 1 (cópia)" },
            { propertyId: board.status.id, value: "doing" },
        ]));
        expect(copy.checklist.map((i: { text: string; done: boolean }) => [i.text, i.done])).toEqual([["Primeiro", true], ["Segundo", false]]);
        expect(copy.hiddenFromDigest).toBe(false);

        expect(await order()).toEqual(["Card 0", "Card 1", "Card 1 (cópia)", "Card 2"]);

        const files = await prisma.attachment.findMany({ where: { rowId: copy.id } });
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({ name: "foto.png", mimeType: "image/png", size: 3, workspaceId: ana.workspace.id });
        expect(Buffer.from(files[0].data!).toString()).toBe("abc");
        expect(await prisma.comment.count({ where: { rowId: copy.id } })).toBe(0);

        // O original continua como estava.
        expect(await prisma.checklistItem.count({ where: { rowId: row.id } })).toBe(2);
        expect(await prisma.attachment.count({ where: { rowId: row.id } })).toBe(1);
    });

    it("o último card é copiado para o fim", async () => {
        await duplicate(board.rows[2].id);
        expect(await order()).toEqual(["Card 0", "Card 1", "Card 2", "Card 2 (cópia)"]);
    });

    it("sem espaço entre dois cards, renumera e ainda põe a cópia logo abaixo", async () => {
        // 1 e o número seguinte a ele: não cabe nada no meio.
        await prisma.databaseRow.update({ where: { id: board.rows[0].id }, data: { order: 1 } });
        await prisma.databaseRow.update({ where: { id: board.rows[1].id }, data: { order: 1 + Number.EPSILON } });
        await prisma.databaseRow.update({ where: { id: board.rows[2].id }, data: { order: 5 } });
        await duplicate(board.rows[0].id);
        expect(await order()).toEqual(["Card 0", "Card 0 (cópia)", "Card 1", "Card 2"]);
        // Cada card com a sua posição: nenhum empate.
        const orders = await prisma.databaseRow.findMany({ where: { databaseId: board.db.id }, select: { order: true } });
        expect(new Set(orders.map((r) => r.order)).size).toBe(4);
    });

    it("a cópia pode ser movida como qualquer card", async () => {
        const { json: copy } = await duplicate(board.rows[0].id);
        const res = await call(rows.PATCH, {
            method: "PATCH",
            params: { dbId: board.db.id },
            body: { rowId: copy.id, propertyId: board.status.id, value: "done", afterId: board.rows[2].id },
        });
        expect(res.status).toBe(200);
        expect(await order()).toEqual(["Card 0", "Card 1", "Card 2", "Card 0 (cópia)"]);
    });

    it("card de outra tabela é 404; convidado não duplica; quem é de fora não vê", async () => {
        const other = await makeBoard(ana.workspace.id, ana.user, 1);
        expect((await duplicate(other.rows[0].id)).status).toBe(404);

        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        expect((await duplicate(board.rows[0].id)).status).toBe(404);
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        expect((await duplicate(board.rows[0].id)).status).toBe(403);
        expect(await prisma.databaseRow.count({ where: { databaseId: board.db.id } })).toBe(3);
    });
});

describe("duplicar página", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;

    const duplicate = (pageId: string) => call(duplicatePage.POST, { params: { pageId } });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });

    it("copia o texto e as subpáginas, ao lado da original", async () => {
        const parent = await makePage(ana.workspace.id, ana.user, "Pasta");
        const page = await prisma.page.create({
            data: {
                title: "Plano", icon: "🎯", cover: "azul", archived: false, workspaceId: ana.workspace.id, parentId: parent.id, createdById: ana.user.id,
                blocks: { create: { type: "TEXT", order: 0, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Metas" }] }] } } },
            },
        });
        const child = await prisma.page.create({ data: { title: "Etapa 1", workspaceId: ana.workspace.id, parentId: page.id, createdById: ana.user.id, archived: true } });
        await prisma.page.create({ data: { title: "Etapa 1.1", workspaceId: ana.workspace.id, parentId: child.id, createdById: ana.user.id } });
        await prisma.page.create({ data: { title: "Apagada", workspaceId: ana.workspace.id, parentId: page.id, createdById: ana.user.id, deleted: true } });
        await prisma.comment.create({ data: { body: "Oi", pageId: page.id, authorId: ana.user.id } });
        await prisma.favorite.create({ data: { userId: ana.user.id, pageId: page.id } });

        const res = await duplicate(page.id);
        expect(res.status).toBe(201);
        expect(res.json).toMatchObject({ title: "Plano (cópia)", icon: "🎯", parentId: parent.id, favorite: false, deleted: false });

        const copy = await prisma.page.findUniqueOrThrow({
            where: { id: res.json.id },
            include: { blocks: true, comments: true, favorites: true, children: { include: { children: true } } },
        });
        expect(copy.cover).toBe("azul");
        expect(copy.createdById).toBe(ana.user.id);
        expect(copy.blocks[0].content).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Metas" }] }] });
        expect(copy.comments).toEqual([]);
        expect(copy.favorites).toEqual([]);
        // A subpágina na lixeira não vai; as outras vão com o título original e o arquivamento delas.
        expect(copy.children.map((c) => [c.title, c.archived, c.children.map((g) => g.title)])).toEqual([["Etapa 1", true, ["Etapa 1.1"]]]);
        expect(copy.children[0].id).not.toBe(child.id);

        // A original não mudou.
        expect(await prisma.page.count({ where: { parentId: page.id } })).toBe(2);
        expect(await prisma.page.count({ where: { parentId: child.id } })).toBe(1);
    });

    it("cópia de página arquivada aparece na lista", async () => {
        const page = await prisma.page.create({ data: { title: "Velha", workspaceId: ana.workspace.id, createdById: ana.user.id, archived: true } });
        expect((await duplicate(page.id)).json.archived).toBe(false);
    });

    it("copia o quadro: campos, visões e cards ligados aos campos novos", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user, 2);
        await prisma.databaseView.create({ data: { databaseId: board.db.id, name: "Quadro", type: "KANBAN", config: { cols: 3 } } });
        await prisma.databaseValue.create({ data: { rowId: board.rows[1].id, propertyId: board.status.id, value: "done" } });
        await prisma.checklistItem.create({ data: { rowId: board.rows[0].id, text: "Item", done: true } });
        await prisma.attachment.create({
            data: { name: "a.txt", mimeType: "text/plain", size: 1, data: Buffer.from("x"), workspaceId: ana.workspace.id, rowId: board.rows[0].id },
        });

        const res = await duplicate(board.page.id);
        expect(res.status).toBe(201);
        const db = await prisma.database.findUniqueOrThrow({
            where: { pageId: res.json.id },
            include: {
                page: true,
                properties: { orderBy: { order: "asc" } },
                views: true,
                rows: { orderBy: { order: "asc" }, include: { values: { include: { property: true } }, checklist: true, attachments: true } },
            },
        });
        expect(db.page.isDatabase).toBe(true);
        expect(db.id).not.toBe(board.db.id);
        expect(db.properties.map((p) => [p.name, p.type])).toEqual([["Nome", "TITLE"], ["Status", "SELECT"]]);
        expect(db.properties.every((p) => p.id !== board.title.id && p.id !== board.status.id)).toBe(true);
        expect(db.properties[1].config).toEqual(board.status.config);
        expect(db.views).toMatchObject([{ name: "Quadro", type: "KANBAN", config: { cols: 3 } }]);

        // Os cards copiados apontam para os campos da cópia, não para os do quadro original.
        expect(db.rows.map((r) => r.values.map((v) => [v.property.databaseId, v.property.name, v.value]))).toEqual([
            [[db.id, "Nome", "Card 0"]],
            expect.arrayContaining([[db.id, "Nome", "Card 1"], [db.id, "Status", "done"]]),
        ]);
        expect(db.rows[0].checklist).toMatchObject([{ text: "Item", done: true }]);
        expect(db.rows[0].attachments).toMatchObject([{ name: "a.txt" }]);

        // A original continua com os seus.
        expect(await prisma.databaseRow.count({ where: { databaseId: board.db.id } })).toBe(2);
        expect(await prisma.databaseValue.count({ where: { property: { databaseId: board.db.id } } })).toBe(3);
    });

    it("página na lixeira, de fora ou de convidado não é duplicada", async () => {
        const trashed = await prisma.page.create({ data: { title: "X", workspaceId: ana.workspace.id, createdById: ana.user.id, deleted: true } });
        expect((await duplicate(trashed.id)).status).toBe(404);

        const page = await makePage(ana.workspace.id, ana.user, "Minha");
        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        expect((await duplicate(page.id)).status).toBe(404);
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        expect((await duplicate(page.id)).status).toBe(403);
        expect(await prisma.page.count({ where: { workspaceId: ana.workspace.id } })).toBe(2);
    });

    it("com mais de 100 subpáginas, recusa sem copiar nada", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Grande");
        await prisma.page.createMany({
            data: Array.from({ length: 100 }, (_, i) => ({ title: `Sub ${i}`, workspaceId: ana.workspace.id, parentId: page.id, createdById: ana.user.id })),
        });
        const res = await duplicate(page.id);
        expect(res.status).toBe(422);
        expect(res.json.code).toBe("TOO_MANY_PAGES");
        expect(await prisma.page.count({ where: { workspaceId: ana.workspace.id } })).toBe(101);

        // Também conta as subpáginas mais fundas: 100 no total até o segundo nível, mais uma no terceiro.
        const sub = await prisma.page.findFirstOrThrow({ where: { title: "Sub 1" } });
        await prisma.page.deleteMany({ where: { title: "Sub 2" } });
        await prisma.page.create({ data: { title: "Neta", workspaceId: ana.workspace.id, parentId: sub.id, createdById: ana.user.id } });
        expect((await duplicate(page.id)).status).toBe(422);
        await prisma.page.deleteMany({ where: { title: "Neta" } });

        // Com exatamente 100 páginas no total, ainda copia.
        expect((await duplicate(page.id)).status).toBe(201);
    });
});
