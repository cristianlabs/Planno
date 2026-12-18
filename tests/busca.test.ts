import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as search from "@/app/api/search/route";
import { prisma } from "@/lib/prisma";
import { fold, type SearchResult } from "@/lib/search";
import { addMember, call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

describe("busca", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;

    const find = async (q: string) =>
        (await call(search.GET, { method: "GET", url: `http://localhost/api/search?q=${encodeURIComponent(q)}` })).json as SearchResult[];

    const event = (data: Partial<{ title: string; description: string; startAt: Date; allDay: boolean; repeat: string; workspaceId: string }> = {}) =>
        prisma.calendarEvent.create({
            data: { title: "Evento", startAt: new Date("2026-12-17T12:00:00Z"), workspaceId: ana.workspace.id, createdById: ana.user.id, ...data },
        });

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });
    afterEach(() => vi.useRealTimers());

    it("encontra eventos pelo título, sem ligar para acentos, com o link para o mês do evento", async () => {
        const ev = await event({ title: "Reunião de orçamento", startAt: new Date("2027-01-20T13:00:00Z") });
        const [result] = await find("orcamento");
        expect(result).toMatchObject({ kind: "event", title: "Reunião de orçamento", href: `/calendario?mes=2027-01&evento=${ev.id}` });
        expect(result.detail).toContain("20 de jan");
        expect(result.detail).toContain("2027");
        expect(result.detail).toContain("10:00");
    });

    it("o mês do link é o de Brasília: 31/12 às 22h não vira janeiro", async () => {
        const ev = await event({ title: "Réveillon", startAt: new Date("2027-01-01T01:00:00Z") });
        const [result] = await find("reveillon");
        expect(result.href).toBe(`/calendario?mes=2026-12&evento=${ev.id}`);
        expect(result.detail).toContain("31 de dez");
    });

    it("encontra eventos pela descrição e mostra o trecho", async () => {
        await event({ title: "Visita", description: "Levar o contrato assinado" });
        const [result] = await find("contrato");
        expect(result).toMatchObject({ kind: "event", title: "Visita", snippet: { match: "contrato" } });
    });

    it("evento que se repete abre na próxima vez que acontece", async () => {
        const ev = await event({ title: "Daily", startAt: new Date("2026-10-01T12:00:00Z"), repeat: "WEEKLY" });
        const [result] = await find("daily");
        expect(result.href).toBe(`/calendario?mes=2026-12&evento=${ev.id}&inicio=${encodeURIComponent("2026-12-17T12:00:00.000Z")}`);
        expect(result.detail).toMatch(/^Repete · /);
        // No ano atual, a data fica curta, sem o ano.
        expect(result.detail).not.toContain("2026");
    });

    it("pula o dia excluído da repetição", async () => {
        const ev = await event({ title: "Daily", startAt: new Date("2026-10-01T12:00:00Z"), repeat: "WEEKLY" });
        await prisma.calendarEvent.update({ where: { id: ev.id }, data: { skipDates: [new Date("2026-12-17T12:00:00Z")] } });
        const [result] = await find("daily");
        expect(result.href).toContain(encodeURIComponent("2026-12-24T12:00:00.000Z"));
    });

    it("encontra comentários de páginas e de cards, com quem comentou", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Planejamento");
        const { page: board, rows } = await makeBoard(ana.workspace.id, ana.user, 1);
        await prisma.comment.create({ data: { body: "Falta revisar o fornecedor", pageId: page.id, authorId: ana.user.id } });
        await prisma.comment.create({ data: { body: "O fornecedor ligou hoje", pageId: board.id, rowId: rows[0].id, authorId: ana.user.id } });

        const results = await find("fornecedor");
        expect(results.map((r) => [r.kind, r.title, r.href])).toEqual(
            expect.arrayContaining([
                ["comment", "Planejamento", `/paginas/${page.id}`],
                ["comment", "Card 0", `/paginas/${board.id}?card=${rows[0].id}`],
            ])
        );
        expect(results).toHaveLength(2);
        expect(results[0]).toMatchObject({ detail: "Comentário de Ana", snippet: { match: "fornecedor" } });
    });

    it("comentário de página na lixeira não aparece", async () => {
        const page = await prisma.page.create({ data: { title: "Velha", workspaceId: ana.workspace.id, createdById: ana.user.id, deleted: true } });
        await prisma.comment.create({ data: { body: "fornecedor antigo", pageId: page.id, authorId: ana.user.id } });
        expect(await find("fornecedor")).toEqual([]);
    });

    it("não mostra eventos nem comentários de workspaces de outras pessoas", async () => {
        const bruno = await makeUser("Bruno");
        const page = await makePage(bruno.workspace.id, bruno.user, "Do Bruno");
        await prisma.comment.create({ data: { body: "segredo do bruno", pageId: page.id, authorId: bruno.user.id } });
        await event({ title: "Segredo do Bruno", workspaceId: bruno.workspace.id });
        expect(await find("segredo")).toEqual([]);

        // Ao entrar no workspace, passa a ver.
        await addMember(bruno.workspace.id, ana.user);
        expect((await find("segredo")).map((r) => r.kind)).toEqual(["event", "comment"]);
    });

    it("agrupa por tipo: páginas, cards, eventos e comentários", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Campanha de verão");
        const { db, title } = await makeBoard(ana.workspace.id, ana.user);
        await prisma.databaseRow.create({ data: { databaseId: db.id, order: 0, values: { create: [{ propertyId: title.id, value: "Arte da campanha" }] } } });
        await prisma.comment.create({ data: { body: "Aprovar a campanha", pageId: page.id, authorId: ana.user.id } });
        await event({ title: "Lançamento da campanha" });

        expect((await find("campanha")).map((r) => r.kind)).toEqual(["page", "card", "event", "comment"]);
    });

    it("mostra no máximo 8 de cada tipo", async () => {
        for (let i = 0; i < 10; i++) await event({ title: `Treino ${i}` });
        await makePage(ana.workspace.id, ana.user, "Treino da equipe");
        const results = await find("treino");
        expect(results.filter((r) => r.kind === "event")).toHaveLength(8);
        expect(results.filter((r) => r.kind === "page")).toHaveLength(1);
    });

    it("encontra cards pelo texto da checklist, com o trecho e o link do card", async () => {
        const { page: board, rows } = await makeBoard(ana.workspace.id, ana.user, 2);
        await prisma.checklistItem.createMany({
            data: [
                { rowId: rows[1].id, text: "Ligar para a gráfica", order: 1 },
                { rowId: rows[1].id, text: "Revisar a gráfica de novo", order: 2 },
            ],
        });
        const results = await find("grafica");
        // Dois itens no mesmo card: o card aparece uma vez só.
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ kind: "card", title: "Card 1", href: `/paginas/${board.id}?card=${rows[1].id}`, snippet: { match: "gráfica" } });
    });

    it("se o título do card também combina, ele vem primeiro e sem trecho", async () => {
        const { db, title } = await makeBoard(ana.workspace.id, ana.user);
        const other = await prisma.databaseRow.create({ data: { databaseId: db.id, order: 0, values: { create: [{ propertyId: title.id, value: "Outro" }] } } });
        const row = await prisma.databaseRow.create({ data: { databaseId: db.id, order: 1, values: { create: [{ propertyId: title.id, value: "Gráfica nova" }] } } });
        await prisma.checklistItem.create({ data: { rowId: row.id, text: "Escolher a gráfica" } });
        await prisma.checklistItem.create({ data: { rowId: other.id, text: "Pagar a gráfica" } });
        const results = await find("grafica");
        expect(results.map((r) => [r.title, r.snippet?.match])).toEqual([["Gráfica nova", undefined], ["Outro", "gráfica"]]);
    });

    it("checklist de card em outro workspace, ou em quadro na lixeira, não aparece", async () => {
        const bruno = await makeUser("Bruno");
        const theirs = await makeBoard(bruno.workspace.id, bruno.user, 1);
        await prisma.checklistItem.create({ data: { rowId: theirs.rows[0].id, text: "segredo do bruno" } });
        const mine = await makeBoard(ana.workspace.id, ana.user, 1);
        await prisma.checklistItem.create({ data: { rowId: mine.rows[0].id, text: "segredo da lixeira" } });
        await prisma.page.update({ where: { id: mine.page.id }, data: { deleted: true } });
        expect(await find("segredo")).toEqual([]);
    });

    it("acha o texto do corpo da página, também depois de editar, e trata % e _ como letras", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Sem pista no título");
        const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
        const block = await prisma.block.create({ data: { pageId: page.id, type: "TEXT", content: doc("Orçamento da OBRA com 10% de desconto") } });
        expect((await find("orcamento da obra")).map((r) => r.title)).toEqual(["Sem pista no título"]);
        expect((await find("10% de")).map((r) => r.title)).toEqual(["Sem pista no título"]);
        expect(await find("10_de")).toEqual([]);

        await prisma.block.update({ where: { id: block.id }, data: { content: doc("Cronograma novo") } });
        expect(await find("orcamento")).toEqual([]);
        expect((await find("cronograma")).map((r) => r.title)).toEqual(["Sem pista no título"]);
        // A cópia do texto para a busca fica só no banco.
        expect(await prisma.block.findUniqueOrThrow({ where: { id: block.id } })).not.toHaveProperty("searchText");
    });

    it("o banco ignora acentos e maiúsculas exatamente como o app", async () => {
        // Menos o İ turco, que já era diferente: o JavaScript o transforma em duas letras.
        const letters = Array.from({ length: 0x250 - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).filter((c) => c !== "İ").join("") + " Ação É ÇÃO ñ Ü";
        const [{ folded }] = await prisma.$queryRaw<{ folded: string }[]>`SELECT planno_fold(${letters}) AS folded`;
        expect(folded).toBe(fold(letters));
    });

    it("com 2 letras, também ignora acentos e maiúsculas, mesmo com o acento guardado à parte", async () => {
        const board = await makeBoard(ana.workspace.id, ana.user, 3);
        const titles = ["Reunião do RH", "Ação de TI", "Cão".normalize("NFD")];
        for (const [i, row] of board.rows.entries())
            await prisma.databaseValue.updateMany({ where: { rowId: row.id, propertyId: board.title.id }, data: { value: titles[i] } });
        await prisma.checklistItem.create({ data: { rowId: board.rows[0].id, text: "Ligar pro Zé" } });

        const cards = async (q: string) => (await find(q)).filter((r) => r.kind === "card").map((r) => r.title).sort();
        expect(await cards("rh")).toEqual(["Reunião do RH"]);
        expect(await cards("ti")).toEqual(["Ação de TI"]);
        expect(await cards("ÇA")).toEqual(["Ação de TI", "Cão".normalize("NFD")].sort());
        expect(await cards("ze")).toEqual(["Reunião do RH"]);
        expect(await cards("[a")).toEqual([]);
    });
});
