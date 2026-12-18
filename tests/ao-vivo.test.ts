import { beforeEach, describe, expect, it } from "vitest";
import * as database from "@/app/api/databases/[dbId]/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as trash from "@/app/api/databases/[dbId]/rows/[rowId]/trash/route";
import * as duplicate from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as checklist from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/route";
import * as checklistItem from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/[itemId]/route";
import * as properties from "@/app/api/databases/[dbId]/properties/route";
import * as property from "@/app/api/databases/[dbId]/properties/[propId]/route";
import * as views from "@/app/api/databases/[dbId]/views/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import * as comment from "@/app/api/comments/[commentId]/route";
import * as attachments from "@/app/api/pages/[pageId]/attachments/route";
import * as attachment from "@/app/api/attachments/[attachmentId]/route";
import { boardChanged } from "@/lib/board";
import { type BoardChanges, withChanges } from "@/lib/board-changes";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
let dbId: string;
let rowId: string;

beforeEach(async () => {
    ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user, 3);
    dbId = board.db.id;
    rowId = board.rows[0].id;
    loginAs(ana.user);
});

const version = async () => (await prisma.database.findUniqueOrThrow({ where: { id: dbId } })).version;

const ask = (since?: number) =>
    call(database.GET, { method: "GET", params: { dbId }, url: `http://localhost/api${since === undefined ? "" : `?since=${since}`}` });

const setTitle = (value: string) =>
    call(values.PUT, { method: "PUT", params: { dbId }, body: { rowId, propertyId: board.title.id, value } });

describe("perguntar se o quadro mudou", () => {
    it("não devolve nada enquanto a versão é a mesma, e devolve o quadro quando muda", async () => {
        const first = await ask();
        expect(first.status).toBe(200);
        expect(first.json.version).toBe(await version());
        expect(await ask(first.json.version)).toEqual({ status: 204, json: null });

        await setTitle("Mudou");
        const next = await ask(first.json.version);
        expect(next.status).toBe(200);
        expect(next.json.version).toBeGreaterThan(first.json.version);
        expect(next.json.rows[0].values).toContainEqual({ propertyId: board.title.id, value: "Mudou" });
        expect((await ask(next.json.version)).status).toBe(204);
    });

    it("conta todas as mudanças feitas ao mesmo tempo", async () => {
        const before = await version();
        const all = await Promise.all(["a", "b", "c", "d", "e"].map(setTitle));
        expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
        expect(await version()).toBe(before + 5);
    });

    it("convidado acompanha; quem é de fora ou não entrou, não, mesmo acertando a versão", async () => {
        const gil = await makeUser("Gil");
        await addMember(ana.workspace.id, gil.user, "GUEST");
        loginAs(gil.user);
        expect((await ask(0)).status).toBe(204);

        loginAs((await makeUser("Bia")).user);
        expect((await ask(0)).status).toBe(404);
        loginAs(null);
        expect((await ask(0)).status).toBe(401);
    });
});

const sendComment = (row: string | null) => call(comments.POST, { params: { pageId: board.page.id }, body: { body: "Oi", rowId: row } });

describe("toda mudança no quadro sobe a versão", () => {
    const item = () => prisma.checklistItem.create({ data: { rowId, text: "Item" } });

    const changes: Record<string, () => Promise<{ status: number }>> = {
        "mudar um campo": () => setTitle("Novo"),
        "mudar o responsável": async () => {
            const person = await prisma.databaseProperty.create({ data: { databaseId: dbId, name: "Responsável", type: "PERSON", order: 2 } });
            return call(values.PUT, { method: "PUT", params: { dbId }, body: { rowId, propertyId: person.id, value: [ana.user.id] } });
        },
        "criar um card": () => call(rows.POST, { params: { dbId }, body: { values: [] } }),
        "mover um card": () =>
            call(rows.PATCH, { method: "PATCH", params: { dbId }, body: { rowId, propertyId: board.status.id, value: "doing", afterId: board.rows[1].id } }),
        "mover para uma coluna vazia": () =>
            call(rows.PATCH, { method: "PATCH", params: { dbId }, body: { rowId, propertyId: board.status.id, value: "done" } }),
        "duplicar um card": () => call(duplicate.POST, { params: { dbId, rowId } }),
        "mandar para a lixeira": () => call(row.DELETE, { method: "DELETE", params: { dbId, rowId } }),
        "restaurar da lixeira": async () => {
            await prisma.databaseRow.update({ where: { id: rowId }, data: { deletedAt: new Date() } });
            return call(trash.PATCH, { method: "PATCH", params: { dbId, rowId } });
        },
        "tirar do resumo semanal": () => call(row.PATCH, { method: "PATCH", params: { dbId, rowId }, body: { hiddenFromDigest: true } }),
        "adicionar item na checklist": () => call(checklist.POST, { params: { dbId, rowId }, body: { text: "Item" } }),
        "marcar item da checklist": async () =>
            call(checklistItem.PATCH, { method: "PATCH", params: { dbId, rowId, itemId: (await item()).id }, body: { done: true } }),
        "excluir item da checklist": async () =>
            call(checklistItem.DELETE, { method: "DELETE", params: { dbId, rowId, itemId: (await item()).id } }),
        "criar um campo": () => call(properties.POST, { params: { dbId }, body: { name: "Extra", type: "TEXT" } }),
        "renomear um campo": () => call(property.PATCH, { method: "PATCH", params: { dbId, propId: board.status.id }, body: { name: "Etapa" } }),
        "criar uma coluna": () =>
            call(property.PATCH, {
                method: "PATCH",
                params: { dbId, propId: board.status.id },
                body: { option: { action: "add", option: { id: "nova", name: "Nova", color: "red" } } },
            }),
        "excluir um campo": () => call(property.DELETE, { method: "DELETE", params: { dbId, propId: board.status.id } }),
        "comentar no card": () => sendComment(rowId),
        "excluir um comentário do card": async () => {
            const { id } = await prisma.comment.create({ data: { body: "Oi", pageId: board.page.id, rowId, authorId: ana.user.id } });
            return call(comment.DELETE, { method: "DELETE", params: { commentId: id } });
        },
        "anexar um arquivo": () => {
            const body = new FormData();
            body.set("file", new File(["texto"], "nota.txt"));
            body.set("rowId", rowId);
            return attachments.POST(new Request("http://localhost/api", { method: "POST", body }), { params: Promise.resolve({ pageId: board.page.id }) });
        },
        "excluir um anexo": async () => {
            const { id } = await prisma.attachment.create({
                data: { name: "nota.txt", mimeType: "text/plain", size: 1, data: new Uint8Array([1]), workspaceId: ana.workspace.id, rowId },
            });
            return call(attachment.DELETE, { method: "DELETE", params: { attachmentId: id } });
        },
        "adicionar uma visão": () => call(views.POST, { params: { dbId }, body: { type: "CALENDAR" } }),
    };

    // A tela que pede só as mudanças chega ao mesmo quadro que buscaria inteiro.
    it.each(Object.entries(changes))("só as mudanças: %s", async (_name, change) => {
        // Os cards criados direto no banco ainda não têm versão: uma mudança qualquer dá a eles.
        await boardChanged(prisma, dbId);
        const old = (await ask()).json;
        await change();
        const partial = await call(database.GET, { method: "GET", params: { dbId }, url: `http://localhost/api?since=${old.version}&changes=1` });
        const full = (await ask()).json;
        expect(partial.status).toBe(200);
        expect("changed" in partial.json).toBe(true);
        const changes = partial.json as BoardChanges;
        const { changed: _c, removed: _r, total, ...rest } = changes;
        expect({ ...full, ...rest, rows: withChanges(old.rows, changes) }).toEqual(full);
        expect(total).toBe(full.rows.length);
        expect(changes.changed.length).toBeLessThanOrEqual(2);
    });

    it.each(Object.entries(changes))("%s", async (_name, change) => {
        const before = await version();
        const res = await change();
        expect(res.status).toBeGreaterThanOrEqual(200);
        expect(res.status).toBeLessThan(300);
        expect(await version()).toBe(before + 1);
    });
});

it("um comentário da página, fora dos cards, não faz o quadro ser buscado de novo", async () => {
    expect((await sendComment(null)).status).toBe(201);
    expect(await version()).toBe(0);
});

it("um pedido recusado não sobe a versão", async () => {
    const gil = await makeUser("Gil");
    await addMember(ana.workspace.id, gil.user, "GUEST");
    loginAs(gil.user);
    expect((await setTitle("Não pode")).status).toBe(403);
    expect((await sendComment(rowId)).status).toBe(403);
    expect((await call(row.DELETE, { method: "DELETE", params: { dbId, rowId } })).status).toBe(403);
    expect(await version()).toBe(0);
});

describe("só as mudanças do quadro", () => {
    const changesSince = async (since: number) =>
        (await call(database.GET, { method: "GET", params: { dbId }, url: `http://localhost/api?since=${since}&changes=1` })).json;

    beforeEach(async () => {
        await boardChanged(prisma, dbId);
    });

    it("um card gravado depois de a versão subir ainda vem nas mudanças", async () => {
        const start = await version();
        await prisma.$transaction(async (tx) => {
            await boardChanged(tx, dbId);
            await tx.databaseValue.updateMany({ where: { rowId, propertyId: board.title.id }, data: { value: "Depois" } });
        });
        const first = await changesSince(start);
        expect(first.changed.map((r: { id: string }) => r.id)).toEqual([rowId]);
        // Continua vindo até a próxima mudança dar uma versão a ele, e então para.
        await setTitle("De novo");
        expect((await changesSince(first.version)).changed.map((r: { id: string }) => r.id)).toEqual([rowId]);
        await call(views.POST, { params: { dbId }, body: { type: "CALENDAR" } });
        expect((await changesSince(await version() - 1)).changed).toEqual([]);
    });

    it("conta os cards, para a tela notar um card apagado de vez", async () => {
        const start = await version();
        await prisma.databaseRow.delete({ where: { id: board.rows[2].id } });
        await setTitle("Outro");
        const changes = await changesSince(start);
        expect(changes.total).toBe(2);
        expect(changes.removed).toEqual([]);
    });

    it("tela antiga, versão inválida ou mudanças demais recebem o quadro inteiro", async () => {
        const start = await version();
        await setTitle("Mudou");
        const old = await call(database.GET, { method: "GET", params: { dbId }, url: `http://localhost/api?since=${start}` });
        expect(old.json.rows).toHaveLength(3);
        expect((await changesSince(-1)).rows).toHaveLength(3);

        await prisma.databaseRow.createMany({ data: Array.from({ length: 300 }, (_, i) => ({ databaseId: dbId, order: 10 + i })) });
        await boardChanged(prisma, dbId);
        const many = await changesSince(start);
        expect(many.changed).toBeUndefined();
        expect(many.rows).toHaveLength(303);
    });
});
