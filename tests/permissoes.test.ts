import { beforeEach, describe, expect, it } from "vitest";
import * as pages from "@/app/api/pages/route";
import * as page from "@/app/api/pages/[pageId]/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as property from "@/app/api/databases/[dbId]/properties/[propId]/route";
import * as member from "@/app/api/workspaces/[workspaceId]/members/[memberId]/route";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

/** Ana e Bruno, cada um com seu workspace. Bruno tenta mexer no que é da Ana. */
let ana: Awaited<ReturnType<typeof makeUser>>;
let bruno: Awaited<ReturnType<typeof makeUser>>;
let anaBoard: Awaited<ReturnType<typeof makeBoard>>;

beforeEach(async () => {
    ana = await makeUser("Ana");
    bruno = await makeUser("Bruno");
    anaBoard = await makeBoard(ana.workspace.id, ana.user, 2);
});

describe("sem login", () => {
    it("recusa com 401", async () => {
        const res = await call(page.GET, { method: "GET", params: { pageId: anaBoard.page.id } });
        expect(res.status).toBe(401);
    });
});

describe("páginas de outro workspace", () => {
    beforeEach(() => loginAs(bruno.user));

    it("não lê, não edita e não apaga", async () => {
        const params = { pageId: anaBoard.page.id };
        expect((await call(page.GET, { method: "GET", params })).status).toBe(404);
        expect((await call(page.PATCH, { method: "PATCH", params, body: { title: "Invadido" } })).status).toBe(404);
        expect((await call(page.DELETE, { method: "DELETE", params })).status).toBe(404);
        expect((await prisma.page.findUnique({ where: { id: anaBoard.page.id } }))?.title).toBe("Quadro");
    });

    it("não lista nem cria páginas no workspace dela", async () => {
        const url = `http://localhost/api/pages?workspaceId=${ana.workspace.id}`;
        expect((await call(pages.GET, { method: "GET", url })).status).toBe(401);
        const res = await call(pages.POST, { body: { title: "Intrusa", workspaceId: ana.workspace.id } });
        expect(res.status).toBe(403);
    });

    it("não pendura uma página sua debaixo de uma página dela", async () => {
        const res = await call(pages.POST, {
            body: { title: "Filha", workspaceId: bruno.workspace.id, parentId: anaBoard.page.id },
        });
        expect(res.status).toBe(404);
    });
});

describe("tabelas de outro workspace", () => {
    beforeEach(() => loginAs(bruno.user));

    it("não cria, não move e não apaga cards", async () => {
        const params = { dbId: anaBoard.db.id };
        const card = anaBoard.rows[0];
        expect((await call(rows.POST, { params, body: {} })).status).toBe(404);
        const move = { rowId: card.id, propertyId: anaBoard.status.id, value: "done" };
        expect((await call(rows.PATCH, { method: "PATCH", params, body: move })).status).toBe(404);
        expect((await call(row.DELETE, { method: "DELETE", params: { ...params, rowId: card.id } })).status).toBe(404);
        expect(await prisma.databaseRow.count({ where: { databaseId: anaBoard.db.id } })).toBe(2);
    });

    it("não usa a própria tabela para mexer em cards e campos dela", async () => {
        const mine = await makeBoard(bruno.workspace.id, bruno.user, 1);
        const params = { dbId: mine.db.id };
        const card = anaBoard.rows[0];

        const value = await call(values.PUT, {
            method: "PUT", params, body: { rowId: card.id, propertyId: anaBoard.title.id, value: "Invadido" },
        });
        expect(value.status).toBe(404);
        const mixed = await call(values.PUT, {
            method: "PUT", params, body: { rowId: mine.rows[0].id, propertyId: anaBoard.title.id, value: "x" },
        });
        expect(mixed.status).toBe(404);
        const foreignRow = await call(values.PUT, {
            method: "PUT", params, body: { rowId: card.id, propertyId: mine.title.id, value: "Invadido" },
        });
        expect(foreignRow.status).toBe(404);
        expect(await prisma.databaseValue.count({ where: { rowId: card.id, propertyId: mine.title.id } })).toBe(0);

        const move = { rowId: card.id, propertyId: mine.status.id, value: "done" };
        expect((await call(rows.PATCH, { method: "PATCH", params, body: move })).status).toBe(404);
        expect((await call(row.DELETE, { method: "DELETE", params: { ...params, rowId: card.id } })).status).toBe(404);

        const prop = { ...params, propId: anaBoard.status.id };
        expect((await call(property.PATCH, { method: "PATCH", params: prop, body: { name: "x" } })).status).toBe(404);
        expect((await call(property.DELETE, { method: "DELETE", params: prop })).status).toBe(404);

        const title = await prisma.databaseValue.findFirst({ where: { rowId: card.id, propertyId: anaBoard.title.id } });
        expect(title?.value).toBe("Card 0");
        expect(await prisma.databaseProperty.count({ where: { databaseId: anaBoard.db.id } })).toBe(2);
    });
});

describe("papéis", () => {
    it("convidado lê e favorita, mas não edita", async () => {
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        loginAs(bruno.user);
        const params = { pageId: anaBoard.page.id };
        expect((await call(page.GET, { method: "GET", params })).status).toBe(200);
        expect((await call(page.PATCH, { method: "PATCH", params, body: { favorite: true } })).status).toBe(200);
        expect((await call(page.PATCH, { method: "PATCH", params, body: { title: "Mudei" } })).status).toBe(403);
        expect((await call(rows.POST, { params: { dbId: anaBoard.db.id }, body: {} })).status).toBe(403);
    });

    it("membro não apaga páginas nem muda papéis", async () => {
        const m = await addMember(ana.workspace.id, bruno.user, "MEMBER");
        loginAs(bruno.user);
        expect((await call(page.DELETE, { method: "DELETE", params: { pageId: anaBoard.page.id } })).status).toBe(403);
        const params = { workspaceId: ana.workspace.id, memberId: m.id };
        expect((await call(member.PATCH, { method: "PATCH", params, body: { role: "ADMIN" } })).status).toBe(403);
    });

    it("admin não mexe no proprietário e ninguém vira proprietário", async () => {
        const m = await addMember(ana.workspace.id, bruno.user, "ADMIN");
        const owner = await prisma.workspaceMember.findFirstOrThrow({ where: { workspaceId: ana.workspace.id, role: "OWNER" } });
        loginAs(bruno.user);
        const ownerParams = { workspaceId: ana.workspace.id, memberId: owner.id };
        expect((await call(member.PATCH, { method: "PATCH", params: ownerParams, body: { role: "MEMBER" } })).status).toBe(400);
        expect((await call(member.DELETE, { method: "DELETE", params: ownerParams })).status).toBe(400);

        loginAs(ana.user);
        const self = { workspaceId: ana.workspace.id, memberId: m.id };
        expect((await call(member.PATCH, { method: "PATCH", params: self, body: { role: "OWNER" } })).status).toBe(422);
    });

    it("não muda o papel de um membro de outro workspace pela URL do seu", async () => {
        const carla = await makeUser("Carla");
        const outsider = await addMember(carla.workspace.id, bruno.user, "MEMBER");
        loginAs(ana.user);
        const params = { workspaceId: ana.workspace.id, memberId: outsider.id };
        expect((await call(member.PATCH, { method: "PATCH", params, body: { role: "ADMIN" } })).status).toBe(404);
        expect((await call(member.DELETE, { method: "DELETE", params })).status).toBe(404);
        expect((await prisma.workspaceMember.findUnique({ where: { id: outsider.id } }))?.role).toBe("MEMBER");
    });

    it("quem sai do workspace perde o acesso às páginas que criou lá", async () => {
        const m = await addMember(ana.workspace.id, bruno.user, "MEMBER");
        const own = await makePage(ana.workspace.id, bruno.user, "Do Bruno");
        loginAs(bruno.user);
        expect((await call(page.GET, { method: "GET", params: { pageId: own.id } })).status).toBe(200);

        loginAs(ana.user);
        const removed = await call(member.DELETE, { method: "DELETE", params: { workspaceId: ana.workspace.id, memberId: m.id } });
        expect(removed.status).toBe(200);

        loginAs(bruno.user);
        expect((await call(page.GET, { method: "GET", params: { pageId: own.id } })).status).toBe(404);
    });
});
