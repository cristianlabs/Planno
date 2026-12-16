import { beforeEach, describe, expect, it } from "vitest";
import * as attachment from "@/app/api/attachments/[attachmentId]/route";
import * as database from "@/app/api/databases/[dbId]/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as checklist from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/route";
import * as duplicate from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as history from "@/app/api/databases/[dbId]/rows/[rowId]/history/route";
import * as rowTrash from "@/app/api/databases/[dbId]/rows/[rowId]/trash/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as notifications from "@/app/api/notifications/route";
import * as attachments from "@/app/api/pages/[pageId]/attachments/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import * as pageDuplicate from "@/app/api/pages/[pageId]/duplicate/route";
import * as search from "@/app/api/search/route";
import * as trash from "@/app/api/trash/route";
import { activityText } from "@/lib/card-history-text";
import { localDate } from "@/lib/cards";
import { loadExportPage } from "@/lib/export-page";
import { prisma } from "@/lib/prisma";
import { datedCards, openTasks } from "@/lib/tasks";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

describe("lixeira de cards", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let bia: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;
    let dbId: string;
    let rowId: string;

    const remove = (id = rowId) => call(row.DELETE, { method: "DELETE", params: { dbId, rowId: id } });
    const restore = (id = rowId) => call(rowTrash.PATCH, { method: "PATCH", params: { dbId, rowId: id } });
    const purge = (id = rowId) => call(rowTrash.DELETE, { method: "DELETE", params: { dbId, rowId: id } });
    const list = (workspaceId = ana.workspace.id) =>
        call(trash.GET, { method: "GET", url: `http://localhost/api/trash?workspaceId=${workspaceId}` });
    const trashedIds = async () => (await list()).json.cards.map((c: { id: string }) => c.id);
    const boardIds = async () =>
        (await call(database.GET, { method: "GET", params: { dbId } })).json.rows.map((r: { id: string }) => r.id);

    beforeEach(async () => {
        ana = await makeUser("Ana");
        bia = await makeUser("Bia");
        await addMember(ana.workspace.id, bia.user);
        board = await makeBoard(ana.workspace.id, ana.user, 3);
        dbId = board.db.id;
        rowId = board.rows[1].id;
        loginAs(ana.user);
    });

    it("excluir tira o card do quadro e mostra na lixeira; restaurar devolve tudo no mesmo lugar", async () => {
        const all = board.rows.map((r) => r.id);
        await call(values.PUT, { method: "PUT", params: { dbId }, body: { rowId, propertyId: board.status.id, value: "doing" } });
        await call(checklist.POST, { params: { dbId, rowId }, body: { text: "Item" } });
        await call(comments.POST, { params: { pageId: board.page.id }, body: { body: "Comentário", rowId } });

        loginAs(bia.user);
        expect((await remove()).status).toBe(200);
        expect(await boardIds()).toEqual([all[0], all[2]]);
        loginAs(ana.user);
        expect((await list()).json).toMatchObject({
            canPurge: true,
            cards: [{ id: rowId, databaseId: dbId, title: "Card 1", deletedBy: "Bia", page: { id: board.page.id, title: "Quadro" } }],
        });

        expect((await restore()).status).toBe(200);
        expect(await boardIds()).toEqual(all);
        expect(await trashedIds()).toEqual([]);
        const card = await prisma.databaseRow.findUniqueOrThrow({ where: { id: rowId }, include: { values: true, checklist: true, comments: true } });
        expect(card.values.find((v) => v.propertyId === board.status.id)?.value).toBe("doing");
        expect(card.checklist).toHaveLength(1);
        expect(card.comments).toHaveLength(1);
        const lines = (await call(history.GET, { method: "GET", params: { dbId, rowId } })).json;
        expect(lines.slice(0, 2).map(activityText)).toEqual(["restaurou o card da lixeira", "mandou o card para a lixeira"]);
    });

    it("repetir a ação não faz nada: cada uma só vale no estado certo", async () => {
        expect((await restore()).status).toBe(404);
        expect((await purge()).status).toBe(404); // Fora da lixeira não se apaga de vez.
        expect(await prisma.databaseRow.count({ where: { id: rowId } })).toBe(1);
        await remove();
        expect((await remove()).status).toBe(404);
        expect(await prisma.cardActivity.count({ where: { rowId, type: "TRASHED" } })).toBe(1);
    });

    it("na lixeira, o card não pode ser aberto, mudado, comentado nem copiado", async () => {
        const params = { dbId, rowId };
        const pageId = board.page.id;
        const file = await prisma.attachment.create({
            data: { name: "a.txt", mimeType: "text/plain", size: 1, data: new Uint8Array([1]), workspaceId: ana.workspace.id, rowId },
        });
        await call(comments.POST, { params: { pageId }, body: { body: "Antes", rowId } });
        await remove();

        const move = { rowId, propertyId: board.status.id, value: "done" };
        expect((await call(values.PUT, { method: "PUT", params: { dbId }, body: move })).status).toBe(404);
        expect((await call(rows.PATCH, { method: "PATCH", params: { dbId }, body: move })).status).toBe(404);
        expect((await call(row.PATCH, { method: "PATCH", params, body: { hiddenFromDigest: true } })).status).toBe(404);
        expect((await call(checklist.POST, { params, body: { text: "x" } })).status).toBe(404);
        expect((await call(history.GET, { method: "GET", params })).status).toBe(404);
        expect((await call(duplicate.POST, { params })).status).toBe(404);
        expect((await call(comments.POST, { params: { pageId }, body: { body: "x", rowId } })).status).toBe(404);
        expect((await call(attachment.DELETE, { method: "DELETE", params: { attachmentId: file.id } })).status).toBe(404);
        const url = `http://localhost/api?rowId=${rowId}`;
        expect((await call(comments.GET, { method: "GET", params: { pageId }, url })).json).toEqual([]);
        expect((await call(attachments.GET, { method: "GET", params: { pageId }, url })).json).toEqual([]);

        const form = new FormData();
        form.append("file", new File(["oi"], "b.txt"));
        form.append("rowId", rowId);
        const upload = await attachments.POST(new Request("http://localhost/api", { method: "POST", body: form }), { params: Promise.resolve({ pageId }) });
        expect(upload.status).toBe(404);
    });

    it("some da busca, das tarefas, do calendário, da exportação e da cópia do quadro, e volta ao restaurar", async () => {
        const today = localDate();
        const person = await prisma.databaseProperty.create({ data: { databaseId: dbId, name: "Responsável", type: "PERSON", order: 2 } });
        const date = await prisma.databaseProperty.create({ data: { databaseId: dbId, name: "Prazo", type: "DATE", order: 3 } });
        await prisma.databaseValue.createMany({
            data: [
                { rowId, propertyId: person.id, value: [ana.user.id] },
                { rowId, propertyId: date.id, value: today },
            ],
        });
        await prisma.checklistItem.create({ data: { rowId, text: "palavra rara" } });
        await call(comments.POST, { params: { pageId: board.page.id }, body: { body: "palavra rara", rowId } });

        const seen = async () => ({
            search: (await call(search.GET, { method: "GET", url: "http://localhost/api/search?q=palavra+rara" })).json.length,
            tasks: (await openTasks(ana.user.id)).length,
            calendar: (await datedCards(ana.workspace.id, today, today)).length,
            exported: (await loadExportPage(board.page.id, ana.user.id))!.cards!.rows.length,
        });
        expect(await seen()).toEqual({ search: 2, tasks: 1, calendar: 1, exported: 3 });
        await remove();
        expect(await seen()).toEqual({ search: 0, tasks: 0, calendar: 0, exported: 2 });

        const copy = await call(pageDuplicate.POST, { params: { pageId: board.page.id } });
        expect(copy.status).toBe(201);
        expect(await prisma.databaseRow.count({ where: { database: { pageId: copy.json.id } } })).toBe(2);

        await restore();
        expect(await seen()).toMatchObject({ search: 2, tasks: 1, calendar: 1, exported: 3 });
    });

    it("comentários da própria página continuam na busca", async () => {
        await call(comments.POST, { params: { pageId: board.page.id }, body: { body: "recado geral" } });
        const found = await call(search.GET, { method: "GET", url: "http://localhost/api/search?q=recado+geral" });
        expect(found.json).toHaveLength(1);
    });

    it("os avisos do card somem do sino enquanto ele está na lixeira, e para sempre se for apagado", async () => {
        await call(comments.POST, { params: { pageId: board.page.id }, body: { body: "Veja", rowId, mentionIds: [bia.user.id] } });
        const bell = async () => {
            loginAs(bia.user);
            const { json } = await call(notifications.GET, { method: "GET" });
            loginAs(ana.user);
            return json.length;
        };
        expect(await bell()).toBe(1);
        await remove();
        expect(await bell()).toBe(0);
        await restore();
        expect(await bell()).toBe(1);
        await remove();
        expect((await purge()).status).toBe(200);
        expect(await prisma.notification.count()).toBe(0);
        expect(await prisma.databaseRow.count({ where: { id: rowId } })).toBe(0);
        expect(await prisma.comment.count({ where: { rowId } })).toBe(0);
    });

    it("membros restauram, mas só proprietários e administradores apagam de vez; convidados não fazem nada", async () => {
        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect((await remove()).status).toBe(403);

        loginAs(bia.user);
        await remove();
        expect((await list()).json).toMatchObject({ canPurge: false, cards: [{ id: rowId }] });
        expect((await purge()).status).toBe(403);

        loginAs(guest.user);
        expect((await list()).json).toEqual({ canPurge: false, cards: [] });
        expect((await restore()).status).toBe(403);
        expect((await purge()).status).toBe(403);

        loginAs(bia.user);
        expect((await restore()).status).toBe(200);
    });

    it("quem é de fora não vê, não restaura e não apaga, nem usando o próprio quadro na URL", async () => {
        await remove();
        const davi = await makeUser("Davi");
        const other = await makeBoard(davi.workspace.id, davi.user);
        loginAs(davi.user);
        expect((await list()).status).toBe(404);
        expect((await restore()).status).toBe(404);
        expect((await purge()).status).toBe(404);
        const params = { dbId: other.db.id, rowId };
        expect((await call(rowTrash.PATCH, { method: "PATCH", params })).status).toBe(404);
        expect((await call(rowTrash.DELETE, { method: "DELETE", params })).status).toBe(404);
        loginAs(null);
        expect((await list()).status).toBe(401);
        expect((await restore()).status).toBe(401);
        expect((await purge()).status).toBe(401);
        expect((await prisma.databaseRow.findUniqueOrThrow({ where: { id: rowId } })).deletedAt).not.toBeNull();
    });

    it("com o quadro inteiro na lixeira, os cards dele não aparecem separados", async () => {
        await remove();
        await prisma.page.update({ where: { id: board.page.id }, data: { deleted: true } });
        expect(await trashedIds()).toEqual([]);
        await prisma.page.update({ where: { id: board.page.id }, data: { deleted: false } });
        expect(await trashedIds()).toEqual([rowId]);
    });
});
