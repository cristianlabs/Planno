import { beforeEach, describe, expect, it } from "vitest";
import * as exportRoute from "@/app/api/pages/[pageId]/export/route";
import { cellText, fileName } from "@/lib/export";
import { loadExportPage } from "@/lib/export-page";
import { toMarkdown } from "@/lib/markdown";
import { prisma } from "@/lib/prisma";
import { addMember, loginAs, makeBoard, makePage, makeUser } from "./helpers";

describe("exportar página", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;

    const exportMd = async (pageId: string) => {
        const res = await exportRoute.GET(new Request("http://localhost"), { params: Promise.resolve({ pageId }) });
        return { status: res.status, text: await res.text(), disposition: res.headers.get("content-disposition") };
    };

    beforeEach(async () => {
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });

    it("página de texto: título e texto, com o nome do arquivo no cabeçalho", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Ata: reunião");
        await prisma.block.create({
            data: { pageId: page.id, type: "TEXT", order: 0, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Olá" }] }] } },
        });
        const res = await exportMd(page.id);
        expect(res.status).toBe(200);
        expect(res.text).toBe("# Ata: reunião\n\nOlá\n");
        expect(res.disposition).toContain(`filename*=UTF-8''${encodeURIComponent("Ata reunião.md")}`);
    });

    it("quadro: os cards saem numa tabela, com status, datas e o nome do responsável", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user, 2);
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        const due = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Prazo", type: "DATE", order: 3 } });
        const [first, second] = board.rows;
        await prisma.databaseValue.createMany({
            data: [
                { rowId: first.id, propertyId: board.status.id, value: "doing" },
                { rowId: first.id, propertyId: person.id, value: [ana.user.id] },
                { rowId: first.id, propertyId: due.id, value: "2026-12-20" },
            ],
        });
        await prisma.databaseValue.updateMany({ where: { rowId: second.id, propertyId: board.title.id }, data: { value: "A | B\nlinha 2" } });
        // A ordem é a do quadro, e não a de criação.
        await prisma.databaseRow.update({ where: { id: second.id }, data: { order: -1 } });

        const res = await exportMd(board.page.id);
        expect(res.status).toBe(200);
        expect(res.text).toBe(
            [
                "# Quadro",
                "",
                "| Nome | Status | Responsável | Prazo |",
                "| --- | --- | --- | --- |",
                "| A \\| B<br>linha 2 |  |  |  |",
                "| Card 0 | Fazendo | Ana | 20/12/2026 |",
                "",
            ].join("\n")
        );
    });

    it("quem não é do workspace não exporta; sem login, 401", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Privada");
        const bruno = await makeUser("Bruno");
        loginAs(bruno.user);
        expect((await exportMd(page.id)).status).toBe(404);
        expect(await loadExportPage(page.id, bruno.user.id)).toBeNull();

        await addMember(ana.workspace.id, bruno.user, "GUEST");
        expect((await exportMd(page.id)).status).toBe(200);

        loginAs(null);
        expect((await exportMd(page.id)).status).toBe(401);
    });

    it("a versão para imprimir recebe os cards com os nomes das pessoas", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user, 1);
        const bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user);
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        await prisma.databaseValue.create({ data: { rowId: board.rows[0].id, propertyId: person.id, value: [bruno.user.id, "saiu-do-workspace", ana.user.id] } });

        const page = await loadExportPage(board.page.id, ana.user.id);
        expect(page?.cards).toEqual({ headers: ["Nome", "Status", "Responsável"], rows: [["Card 0", "", "Bruno, Ana"]] });
        expect(page?.doc).toBeNull();
    });

    it("textos dos campos", () => {
        const people = new Map([["u1", "Ana"], ["u2", "Bruno"]]);
        expect(cellText({ type: "PERSON", config: null }, ["u2", "u1"], people)).toBe("Bruno, Ana");
        expect(cellText({ type: "PERSON", config: null }, "u1", people)).toBe("");
        expect(cellText({ type: "SELECT", config: { options: [{ id: "a", name: "A fazer" }] } }, "a", people)).toBe("A fazer");
        expect(cellText({ type: "DATE", config: null }, "2026-01-05T00:00:00.000Z", people)).toBe("05/01/2026");
    });

    it("tabela no Markdown: campos especiais não quebram as colunas", () => {
        const md = toMarkdown("T", null, { headers: ["Nome*"], rows: [["a|b"], ["<x>"]] });
        expect(md).toBe("# T\n\n| Nome\\* |\n| --- |\n| a\\|b |\n| \\<x> |\n");
        expect(toMarkdown("T", null, { headers: [], rows: [] })).toBe("# T\n");
    });

    it("nome do arquivo sem caracteres proibidos", () => {
        expect(fileName('Plano: 2027/Q1 "final"?', "md")).toBe("Plano 2027Q1 final.md");
        expect(fileName("  ", "pdf")).toBe("pagina.pdf");
        expect(fileName("a".repeat(200), "md")).toBe(`${"a".repeat(120)}.md`);
    });
});
