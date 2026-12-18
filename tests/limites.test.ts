import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as attachments from "@/app/api/pages/[pageId]/attachments/route";
import * as content from "@/app/api/pages/[pageId]/content/route";
import * as members from "@/app/api/workspaces/[workspaceId]/members/route";
import * as reset from "@/app/api/password-reset/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import { MAX_PAGE_CONTENT_BYTES } from "@/lib/limits";
import { prisma } from "@/lib/prisma";
import { call, flushAfter, loginAs, makeBoard, makePage, makeUser } from "./helpers";
import { state } from "./state";

type Account = Awaited<ReturnType<typeof makeUser>>;

const doc = (...content: object[]) => ({ type: "doc", content });
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const image = (src: string) => ({ type: "image", attrs: { src } });

const savedContent = async (pageId: string) =>
    (await prisma.block.findFirstOrThrow({ where: { pageId, type: "TEXT" } })).content;

describe("convites", () => {
    it("até 30 por hora por pessoa, somando os workspaces", async () => {
        const ana = await makeUser("Ana");
        const other = await prisma.workspace.create({
            data: { name: "Outro", ownerId: ana.user.id, members: { create: { userId: ana.user.id, role: "OWNER" } } },
        });
        loginAs(ana.user);
        const invite = (workspaceId: string, i: number) =>
            call(members.POST, { params: { workspaceId }, body: { email: `pessoa${i}@litto.test` } });

        for (let i = 0; i < 30; i++) expect((await invite(i % 2 ? other.id : ana.workspace.id, i)).status).toBe(201);
        const refused = await invite(ana.workspace.id, 99);
        expect(refused.status).toBe(429);
        expect(refused.json.error).toContain("muitos convites");
        await flushAfter();
        expect(state.mails).toHaveLength(30);

        // Outra pessoa não é afetada.
        const bia = await makeUser("Bia");
        loginAs(bia.user);
        expect((await invite(bia.workspace.id, 1)).status).toBe(201);
    });
});

describe("links de nova senha", () => {
    const ask = (email: string, address = "9.9.9.9") =>
        reset.POST(new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": address },
            body: JSON.stringify({ email }),
        }));

    it("até 5 e-mails por hora para a mesma conta, sem revelar quem tem conta", async () => {
        const ana = await makeUser("Ana");
        for (let i = 0; i < 8; i++) {
            // Passa o minuto de espera entre um link e outro.
            await prisma.passwordReset.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60 * 1000) } });
            expect((await ask(ana.user.email, `1.1.1.${i}`)).status).toBe(200);
            await flushAfter();
        }
        expect(state.mails).toHaveLength(5);
    });

    it("até 20 pedidos por hora de um mesmo lugar, com ou sem conta", async () => {
        for (let i = 0; i < 20; i++) expect((await ask(`ninguem${i}@litto.test`)).status).toBe(200);
        const refused = await ask("mais.um@litto.test");
        expect(refused.status).toBe(429);
        expect((await ask("mais.um@litto.test", "8.8.8.8")).status).toBe(200);
        await flushAfter();
    });
});

describe("tamanho do texto", () => {
    let ana: Account;
    beforeEach(async () => {
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });

    it("página até 1 MB", async () => {
        const page = await makePage(ana.workspace.id, ana.user);
        const save = (text: string) =>
            call(content.PUT, { method: "PUT", params: { pageId: page.id }, body: { content: doc(paragraph(text)), version: null, editorId: "a" } });

        const big = await save("a".repeat(MAX_PAGE_CONTENT_BYTES));
        expect(big.status).toBe(413);
        expect(big.json.error).toContain("1 MB");
        expect((await save("a".repeat(MAX_PAGE_CONTENT_BYTES - 1000))).status).toBe(200);
    });

    it("campo do card até 100 KB", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user, 1);
        const set = (value: string) =>
            call(values.PUT, { method: "PUT", params: { dbId: board.db.id }, body: { rowId: board.rows[0].id, propertyId: board.title.id, value } });
        const big = await set("a".repeat(101 * 1024));
        expect(big.status).toBe(422);
        expect(big.json.error).toContain("100 KB");
        expect((await set("a".repeat(90 * 1024))).status).toBe(200);

        const created = await call(rows.POST, { params: { dbId: board.db.id }, body: { values: [{ propertyId: board.title.id, value: "a".repeat(101 * 1024) }] } });
        expect(created.status).toBe(422);
    });
});

describe("espaço dos anexos", () => {
    let ana: Account;
    let pageId: string;
    beforeEach(async () => {
        process.env.WORKSPACE_STORAGE_MB = "1";
        ana = await makeUser("Ana");
        pageId = (await makePage(ana.workspace.id, ana.user)).id;
        loginAs(ana.user);
    });
    afterEach(() => {
        delete process.env.WORKSPACE_STORAGE_MB;
    });

    const upload = (kb: number) => {
        const body = new FormData();
        body.set("file", new File([new Uint8Array(kb * 1024)], "arquivo.bin", { type: "application/octet-stream" }));
        return attachments.POST(new Request("http://localhost/api", { method: "POST", body }), { params: Promise.resolve({ pageId }) });
    };

    it("recusa o arquivo que passaria do limite do workspace", async () => {
        expect((await upload(600)).status).toBe(201);
        const refused = await upload(600);
        expect(refused.status).toBe(413);
        expect((await refused.json()).error).toContain("espaço de anexos");
        expect((await upload(300)).status).toBe(201);
    });

    it("envios ao mesmo tempo não passam juntos do limite", async () => {
        const results = await Promise.all([upload(400), upload(400), upload(400)]);
        expect(results.map((r) => r.status).sort()).toEqual([201, 201, 413]);
        const used = await prisma.attachment.aggregate({ where: { workspaceId: ana.workspace.id }, _sum: { size: true } });
        expect(used._sum.size).toBeLessThanOrEqual(1024 * 1024);
    });
});

describe("imagens de outros sites", () => {
    it("saem do texto ao salvar; as do Planno ficam", async () => {
        const ana = await makeUser("Ana");
        loginAs(ana.user);
        const page = await makePage(ana.workspace.id, ana.user);
        const body = doc(
            image("https://rastreador.example/pixel.gif"),
            image("/api/attachments/abc123"),
            { type: "blockquote", content: [image("//rastreador.example/x.png"), paragraph("fica")] },
        );
        expect((await call(content.PUT, { method: "PUT", params: { pageId: page.id }, body: { content: body, version: null, editorId: "a" } })).status).toBe(200);
        expect(await savedContent(page.id)).toEqual(doc(image("/api/attachments/abc123"), { type: "blockquote", content: [paragraph("fica")] }));
    });
});
