import { beforeEach, describe, expect, it } from "vitest";
import * as content from "@/app/api/pages/[pageId]/content/route";
import * as version from "@/app/api/pages/[pageId]/versions/[versionId]/route";
import * as versions from "@/app/api/pages/[pageId]/versions/route";
import { BIG_CUT, MAX_VERSIONS, VERSION_WINDOW_MS } from "@/lib/page-versions";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makePage, makeUser } from "./helpers";

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("versões da página", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let bia: Awaited<ReturnType<typeof makeUser>>;
    let pageId: string;

    /** Salva como o editor: com a versão que está no banco, então sem conflito. */
    const save = async (body: object, extra: object = {}) => {
        const block = await prisma.block.findFirst({ where: { pageId } });
        return call(content.PUT, {
            method: "PUT", params: { pageId }, body: { content: body, version: block?.updatedAt.toISOString() ?? null, editorId: "aba", ...extra },
        });
    };
    const write = (text: string) => save(doc(text));
    const list = () => call(versions.GET, { method: "GET", params: { pageId } });
    const open = (versionId: string, id = pageId) => call(version.GET, { method: "GET", params: { pageId: id, versionId } });
    const restore = (versionId: string, id = pageId) => call(version.POST, { params: { pageId: id, versionId } });
    const current = async () => (await call(content.GET, { method: "GET", params: { pageId } })).json.content;
    /** Autor e texto de cada versão, da mais recente à mais antiga, como a tela recebe. */
    const history = async () => {
        const { json } = await list();
        const lines: string[] = [];
        for (const v of json) lines.push(`${v.author?.name ?? "?"}: ${(await open(v.id)).json.content.content[0].content[0].text}`);
        return lines;
    };
    /** Faz de conta que tudo até aqui aconteceu há mais tempo. */
    const later = () => prisma.$executeRaw`
        UPDATE page_versions SET created_at = created_at - make_interval(secs => ${VERSION_WINDOW_MS / 1000 + 1}),
            saved_at = saved_at - make_interval(secs => ${VERSION_WINDOW_MS / 1000 + 1})`;

    beforeEach(async () => {
        ana = await makeUser("Ana");
        bia = await makeUser("Bia");
        await addMember(ana.workspace.id, bia.user);
        pageId = (await makePage(ana.workspace.id, ana.user)).id;
        loginAs(ana.user);
    });

    it("junta os salvamentos seguidos da mesma pessoa, e separa por pessoa e por tempo", async () => {
        await write("a");
        await write("ab");
        expect(await history()).toEqual(["Ana: ab"]);
        loginAs(bia.user);
        await write("abc");
        await later();
        await write("abcd");
        expect(await history()).toEqual(["Bia: abcd", "Bia: abc", "Ana: ab"]);
    });

    it("quem escreve sem parar ganha versões novas: o tempo conta do começo", async () => {
        await write("a");
        await later();
        await prisma.pageVersion.updateMany({ data: { savedAt: new Date() } });
        await write("ab");
        expect(await history()).toEqual(["Ana: ab", "Ana: a"]);
    });

    it("apagar um trecho grande, ou uma imagem, não perde o texto de antes", async () => {
        const long = "x".repeat(BIG_CUT + 5);
        await write(long);
        await write("curto");
        expect(await history()).toEqual(["Ana: curto", `Ana: ${long}`]);

        await save({ type: "doc", content: [...doc("curto").content, { type: "image", attrs: { src: "/api/attachments/x" } }] });
        await write("curto");
        expect((await list()).json).toHaveLength(3);
    });

    it("salvar o mesmo texto não cria versão, nem troca o autor", async () => {
        await write("igual");
        loginAs(bia.user);
        await write("igual");
        expect(await history()).toEqual(["Ana: igual"]);
    });

    it("o texto que já existia antes do histórico vira a primeira versão", async () => {
        await prisma.block.create({ data: { pageId, type: "TEXT", content: doc("antigo") } });
        expect((await list()).json).toEqual([]);
        await write("novo");
        expect(await history()).toEqual(["Ana: novo", "?: antigo"]);
    });

    it("restaurar volta o texto e guarda o de agora; editar depois não mexe na versão restaurada", async () => {
        await write("primeiro");
        await later();
        await write("segundo");
        const first = (await list()).json[1];
        loginAs(bia.user);
        expect((await restore(first.id)).status).toBe(200);
        expect(await current()).toEqual(doc("primeiro"));
        expect(await history()).toEqual(["Bia: primeiro", "Ana: segundo", "Ana: primeiro"]);
        expect((await list()).json[0].restoredFrom).toBe(first.savedAt);

        await write("primeiro e mais");
        expect(await history()).toEqual(["Bia: primeiro e mais", "Bia: primeiro", "Ana: segundo", "Ana: primeiro"]);
    });

    it("quem está com a página aberta recebe conflito depois de uma restauração, em vez de gravar por cima", async () => {
        await write("primeiro");
        await later();
        await write("segundo");
        const stale = (await prisma.block.findFirstOrThrow({ where: { pageId } })).updatedAt.toISOString();
        await restore((await list()).json[1].id);
        expect((await save(doc("terceiro"), { version: stale })).status).toBe(409);
        expect(await current()).toEqual(doc("primeiro"));
        expect((await list()).json).toHaveLength(3);
    });

    it("a cópia criada num conflito começa com a própria versão", async () => {
        await write("primeiro");
        const res = await save(doc("outro"), { version: null, editorId: "outra aba", copyOnConflict: true });
        pageId = res.json.copy.id;
        expect(await history()).toEqual(["Ana: outro"]);
    });

    it("guarda só as versões mais recentes", async () => {
        await prisma.pageVersion.createMany({
            data: Array.from({ length: MAX_VERSIONS }, (_, i) => ({ pageId, content: doc(`v${i}`), createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })),
        });
        await write("nova");
        const lines = await history();
        expect(lines).toHaveLength(MAX_VERSIONS);
        expect(lines[0]).toBe("Ana: nova");
        expect(lines.at(-1)).toBe("?: v1");
    });

    it("convidados e pessoas de fora não veem nem restauram; a versão precisa ser da página da URL", async () => {
        await write("segredo");
        const { id } = (await list()).json[0];
        const other = await makePage(ana.workspace.id, ana.user, "Outra");
        expect((await open(id, other.id)).status).toBe(404);
        expect((await restore(id, other.id)).status).toBe(404);

        const statuses = async () => [(await list()).status, (await open(id)).status, (await restore(id)).status];
        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect(await statuses()).toEqual([403, 403, 403]);
        loginAs((await makeUser("Davi")).user);
        expect(await statuses()).toEqual([404, 404, 404]);
        loginAs(null);
        expect(await statuses()).toEqual([401, 401, 401]);
    });

    it("some com a página, e fica sem nome quando a conta é excluída", async () => {
        loginAs(bia.user);
        await write("da Bia");
        await prisma.workspace.delete({ where: { id: bia.workspace.id } });
        await prisma.user.delete({ where: { id: bia.user.id } });
        loginAs(ana.user);
        expect(await history()).toEqual(["?: da Bia"]);
        await prisma.page.delete({ where: { id: pageId } });
        expect(await prisma.pageVersion.count()).toBe(0);
    });
});
