import { beforeEach, describe, expect, it } from "vitest";
import * as duplicate from "@/app/api/pages/[pageId]/duplicate/route";
import * as share from "@/app/api/pages/[pageId]/share/route";
import * as file from "@/app/api/public/[token]/attachments/[attachmentId]/route";
import { prisma } from "@/lib/prisma";
import { isPublicProperty, publicCell, publicContent } from "@/lib/share";
import { addMember, call, loginAs, makePage, makeUser } from "./helpers";

describe("link público", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let page: Awaited<ReturnType<typeof makePage>>;

    const publish = (pageId = page.id) => call(share.POST, { params: { pageId } });
    const unpublish = (pageId = page.id) => call(share.DELETE, { method: "DELETE", params: { pageId } });
    const getFile = async (token: string, attachmentId: string) => {
        const res = await file.GET(new Request("http://localhost"), { params: Promise.resolve({ token, attachmentId }) });
        return { status: res.status, type: res.headers.get("content-type"), body: res.status === 200 ? Buffer.from(await res.arrayBuffer()).toString() : null };
    };
    const attach = (name: string, workspaceId = ana.workspace.id, rowId?: string) =>
        prisma.attachment.create({ data: { name, mimeType: "image/png", size: 3, data: Buffer.from(name), workspaceId, rowId } });
    const setText = (pageId: string, ids: string[]) =>
        prisma.block.create({
            data: {
                pageId, type: "TEXT", order: 0,
                content: { type: "doc", content: ids.map((id) => ({ type: "image", attrs: { src: `/api/attachments/${id}` } })) },
            },
        });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        page = await makePage(ana.workspace.id, ana.user, "Pública");
        loginAs(ana.user);
    });

    it("publicar cria um link longo e aleatório; publicar de novo devolve o mesmo", async () => {
        const first = await publish();
        expect(first.status).toBe(200);
        expect(first.json.shareToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(first.json.path).toBe(`/p/${first.json.shareToken}`);
        expect((await publish()).json.shareToken).toBe(first.json.shareToken);

        const other = await makePage(ana.workspace.id, ana.user, "Outra");
        expect((await publish(other.id)).json.shareToken).not.toBe(first.json.shareToken);
    });

    it("tirar do ar apaga o link; publicar de novo cria outro", async () => {
        const { json: first } = await publish();
        expect((await unpublish()).status).toBe(200);
        expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).shareToken).toBeNull();
        const { json: again } = await publish();
        expect(again.shareToken).not.toBe(first.shareToken);
    });

    it("convidado não publica nem tira do ar; quem é de fora nem vê", async () => {
        const { json } = await publish();
        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        expect((await publish()).status).toBe(404);
        expect((await unpublish()).status).toBe(404);
        await addMember(ana.workspace.id, bruno.user, "GUEST");
        expect((await publish()).status).toBe(403);
        expect((await unpublish()).status).toBe(403);
        expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).shareToken).toBe(json.shareToken);

        await prisma.workspaceMember.updateMany({ where: { userId: bruno.user.id }, data: { role: "MEMBER" } });
        expect((await unpublish()).status).toBe(200);
    });

    it("página na lixeira não é publicada", async () => {
        await prisma.page.update({ where: { id: page.id }, data: { deleted: true } });
        expect((await publish()).status).toBe(404);
    });

    it("a cópia de uma página publicada não sai publicada", async () => {
        await publish();
        const { json } = await call(duplicate.POST, { params: { pageId: page.id } });
        expect((await prisma.page.findUniqueOrThrow({ where: { id: json.id } })).shareToken).toBeNull();
    });

    it("o link serve as imagens do texto da página, e só elas, sem precisar entrar", async () => {
        const inText = await attach("foto");
        const notInText = await attach("outra");
        await setText(page.id, [inText.id]);
        const { json } = await publish();
        loginAs(null);

        expect(await getFile(json.shareToken, inText.id)).toEqual({ status: 200, type: "image/png", body: "foto" });
        expect((await getFile(json.shareToken, notInText.id)).status).toBe(404);
        expect((await getFile("codigo-errado", inText.id)).status).toBe(404);
    });

    it("imagem de outro workspace, colada no texto, não sai pelo link", async () => {
        const bruno = await makeUser("Bruno");
        const theirs = await attach("segredo", bruno.workspace.id);
        await setText(page.id, [theirs.id]);
        const { json } = await publish();
        expect((await getFile(json.shareToken, theirs.id)).status).toBe(404);
    });

    it("anexo de card não sai pelo link, mesmo citado no texto", async () => {
        const board = await prisma.database.create({ data: { pageId: page.id } });
        const row = await prisma.databaseRow.create({ data: { databaseId: board.id } });
        const onCard = await attach("card", ana.workspace.id, row.id);
        await setText(page.id, [onCard.id]);
        const { json } = await publish();
        expect((await getFile(json.shareToken, onCard.id)).status).toBe(404);
    });

    it("depois de tirar do ar, ou com a página na lixeira, as imagens param de abrir", async () => {
        const img = await attach("foto");
        await setText(page.id, [img.id]);
        const { json } = await publish();
        await prisma.page.update({ where: { id: page.id }, data: { deleted: true } });
        expect((await getFile(json.shareToken, img.id)).status).toBe(404);
        await prisma.page.update({ where: { id: page.id }, data: { deleted: false } });
        expect((await getFile(json.shareToken, img.id)).status).toBe(200);
        await unpublish();
        expect((await getFile(json.shareToken, img.id)).status).toBe(404);
    });
});

describe("conteúdo do link público", () => {
    it("troca os endereços dos arquivos do Planno pelos do link e lista os ids", () => {
        const { doc, attachments } = publicContent(
            {
                type: "doc",
                content: [
                    { type: "image", attrs: { src: "/api/attachments/abc", alt: "x" } },
                    { type: "paragraph", content: [
                        { type: "text", text: "pdf", marks: [{ type: "bold" }, { type: "link", attrs: { href: "/api/attachments/def", target: "_blank" } }] },
                        { type: "text", text: "site", marks: [{ type: "link", attrs: { href: "https://exemplo.com/api/attachments/zzz" } }] },
                    ] },
                ],
            },
            "TOK"
        );
        expect([...attachments]).toEqual(["abc", "def"]);
        expect(doc).toEqual({
            type: "doc",
            content: [
                { type: "image", attrs: { src: "/api/public/TOK/attachments/abc", alt: "x" } },
                { type: "paragraph", content: [
                    { type: "text", text: "pdf", marks: [{ type: "bold" }, { type: "link", attrs: { href: "/api/public/TOK/attachments/def", target: "_blank" } }] },
                    { type: "text", text: "site", marks: [{ type: "link", attrs: { href: "https://exemplo.com/api/attachments/zzz" } }] },
                ] },
            ],
        });
        expect(publicContent(null, "TOK")).toEqual({ doc: null, attachments: new Set() });
    });

    it("mostra os campos como texto e esconde Pessoa", () => {
        const options = { options: [{ id: "a", name: "A fazer" }, { id: "b", name: "Urgente" }] };
        expect(publicCell({ type: "SELECT", config: options }, "a")).toBe("A fazer");
        expect(publicCell({ type: "SELECT", config: options }, "sumiu")).toBe("");
        expect(publicCell({ type: "MULTI_SELECT", config: options }, ["a", "x", "b"])).toBe("A fazer, Urgente");
        expect(publicCell({ type: "DATE", config: null }, "2026-12-04")).toBe("04/12/2026");
        expect(publicCell({ type: "CHECKBOX", config: null }, true)).toBe("✓");
        expect(publicCell({ type: "CHECKBOX", config: null }, false)).toBe("");
        expect(publicCell({ type: "NUMBER", config: null }, 42)).toBe("42");
        expect(publicCell({ type: "TEXT", config: null }, "oi")).toBe("oi");
        expect(publicCell({ type: "TEXT", config: null }, null)).toBe("");
        expect(publicCell({ type: "PERSON", config: null }, ["user-1"])).toBe("");
        expect(["TITLE", "SELECT", "DATE", "PERSON"].filter((type) => isPublicProperty({ type, config: null }))).toEqual(["TITLE", "SELECT", "DATE"]);
    });
});
