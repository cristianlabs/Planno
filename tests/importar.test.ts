import { beforeEach, describe, expect, it } from "vitest";
import * as importRoute from "@/app/api/databases/[dbId]/import/route";
import { decodeCsv, parseCsv } from "@/lib/csv";
import { cleanTrello, convertColumn, MAX_IMPORT_ROWS, parseCheckbox, parseDate, parseNumber, suggestTargets } from "@/lib/import-cards";
import { prisma } from "@/lib/prisma";
import type { DbProperty, PropertyConfig } from "@/types/database";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

describe("leitura do CSV", () => {
    it("lê vírgula, ponto e vírgula e tabulação, com aspas e quebras de linha na célula", () => {
        expect(parseCsv('Nome,Nota\r\n"Um, dois","disse ""oi""\r\nfim"\r\n')).toEqual({
            headers: ["Nome", "Nota"], rows: [["Um, dois", 'disse "oi"\nfim']],
        });
        expect(parseCsv("Nome;Valor\nA;1,5").rows).toEqual([["A", "1,5"]]);
        expect(parseCsv("Nome\tValor\nA\t1").rows).toEqual([["A", "1"]]);
        expect(parseCsv('﻿sep=;\nNome, completo;B\nA;1').headers).toEqual(["Nome, completo", "B"]);
    });

    it("ignora linhas e colunas vazias, completa linhas curtas e nomeia colunas sem cabeçalho", () => {
        expect(parseCsv("Nome;;;\nA;x;;\n;;;\nB\n")).toEqual({ headers: ["Nome", "Coluna 2"], rows: [["A", "x"], ["B", ""]] });
    });

    it("recusa planilha sem dados, aspas abertas e arquivo do Excel", () => {
        expect(() => parseCsv("Nome;Valor\n")).toThrow("ao menos uma linha");
        expect(() => parseCsv('Nome\n"aberta')).toThrow("aspas");
        expect(() => decodeCsv(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow("CSV");
    });

    it("entende os acentos do Excel no Windows e do UTF-8", () => {
        expect(decodeCsv(new Uint8Array([0x41, 0xe7, 0xe3, 0x6f]))).toBe("Ação");
        expect(decodeCsv(new TextEncoder().encode("Ação"))).toBe("Ação");
    });
});

describe("conversão dos valores", () => {
    it("datas são dia/mês/ano, e as que não existem são recusadas", () => {
        expect(["04/12/2026", "4-12-26", "2026-12-04", "04/12/2026 10:30", "2026-12-04 10:30"].map(parseDate)).toEqual(Array(5).fill("2026-12-04"));
        expect(parseDate("2026-12-05T01:00:00.000Z")).toBe("2026-12-04"); // ainda dia 4 no Brasil
        expect(["31/02/2026", "12/25/2026", "amanhã", "10/2026"].map(parseDate)).toEqual([null, null, null, null]);
    });

    it("números no formato brasileiro e no americano", () => {
        expect(["1.234,56", "R$ 1.234,56", "1,234.56", "1234.56"].map(parseNumber)).toEqual(Array(4).fill(1234.56));
        expect(["1.234", "-5", "0.125", "abc", "1,2,3x", "10%"].map(parseNumber)).toEqual([1234, -5, 0.125, null, null, null]);
    });

    it("caixas de seleção", () => {
        expect(["Sim", "x", "NÃO", "false", "talvez"].map(parseCheckbox)).toEqual([true, true, false, false, null]);
    });

    it("opções: reaproveita sem ligar para acento e maiúscula, e cria cada nova uma vez só", () => {
        const options = [{ id: "a", name: "Não iniciado", color: "gray" }];
        const result = convertColumn("SELECT", ["nao iniciado", "Novo", "NOVO", ""], options, []);
        expect(result.options.map((o) => o.name)).toEqual(["Não iniciado", "Novo"]);
        const created = result.options[1].id;
        expect(result.values).toEqual(["a", created, created, null]);
        expect(options).toHaveLength(1);
    });

    it("pessoas pelo nome; nome desconhecido ou repetido fica de fora e é avisado", () => {
        const people = [{ id: "1", name: "Ana" }, { id: "2", name: "João" }, { id: "3", name: "Bia" }, { id: "4", name: "Bia" }];
        expect(convertColumn("PERSON", ["ana, Joao", "Ana; Zé", "Bia"], [], people)).toMatchObject({
            values: [["1", "2"], ["1"], null], rejected: ["Zé", "Bia"], rejectedRows: 2,
        });
    });
});

describe("sugestão de colunas", () => {
    const property = (id: string, name: string, type: DbProperty["type"], order = 0) => ({ id, name, type, order, config: null });
    const properties = [
        property("n", "Nome", "TITLE"), property("s", "Status", "SELECT"), property("r", "Responsável", "PERSON"),
        property("d", "Descrição", "TEXT"), property("p", "Prazo", "DATE"), property("e", "Etiquetas", "MULTI_SELECT"),
    ];

    it("reconhece nomes iguais e parecidos, e sugere o tipo dos campos novos", () => {
        const sheet = { headers: ["Tarefa", "situação", "Prazo", "Valor", "CEP", "Início"], rows: [["A", "x", "01/01/2026", "10,5", "01310", "02/01/2026"]] };
        expect(suggestTargets(sheet, properties)).toEqual([
            { propertyId: "n" }, { propertyId: "s" }, { propertyId: "p" }, { create: "NUMBER" }, { create: "TEXT" }, { create: "DATE" },
        ]);
    });

    it("sem um nome conhecido, a primeira coluna é o título", () => {
        expect(suggestTargets({ headers: ["Assunto", "Status"], rows: [["A", "x"]] }, properties)).toEqual([{ propertyId: "n" }, { propertyId: "s" }]);
    });

    it("do Trello, pega o que o quadro usa e tira as cores das etiquetas", () => {
        const sheet = cleanTrello({
            headers: ["Card ID", "Card Name", "Labels", "Card Description", "Due Date", "List Name", "Board ID"],
            rows: [["1", "A", "Urgente (red), Casa (blue_dark)", "t", "", "Doing", "9"]],
        });
        expect(sheet.rows[0][2]).toBe("Urgente, Casa");
        expect(suggestTargets(sheet, properties)).toEqual([
            null, { propertyId: "n" }, { propertyId: "e" }, { propertyId: "d" }, { propertyId: "p" }, { propertyId: "s" }, null,
        ]);
    });
});

describe("importação para o quadro", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;
    beforeEach(async () => {
        ana = await makeUser("Ana");
        board = await makeBoard(ana.workspace.id, ana.user, 2);
        loginAs(ana.user);
    });
    const send = (columns: unknown, rows: unknown) => call(importRoute.POST, { params: { dbId: board.db.id }, body: { columns, rows } });
    const title = () => ({ name: "Nome", target: { propertyId: board.title.id } });
    const load = () => prisma.database.findUniqueOrThrow({
        where: { id: board.db.id },
        include: { properties: { orderBy: { order: "asc" } }, rows: { orderBy: { order: "asc" }, include: { values: true, activities: true } } },
    });

    it("cria os cards no fim, na ordem da planilha, com opções e campos novos", async () => {
        const bia = await makeUser("Bia");
        await addMember(ana.workspace.id, bia.user);
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        const res = await send(
            [title(), { name: "Situação", target: { propertyId: board.status.id } }, { name: "Quem", target: { propertyId: person.id } }, { name: "Valor", target: { create: "NUMBER" } }, { name: "Área", target: { create: "SELECT" } }],
            [["Um", "a fazer", "Bia", "1.234,50", "Casa"], ["Dois", "Esperando", "Zé", "caro", "casa"]]
        );
        expect(res).toEqual({ status: 201, json: { imported: 2 } });

        const db = await load();
        expect(db.version).toBe(1);
        expect(db.properties.map((p) => [p.name, p.type])).toEqual([["Nome", "TITLE"], ["Status", "SELECT"], ["Responsável", "PERSON"], ["Valor", "NUMBER"], ["Área", "SELECT"]]);
        const options = (db.properties[1].config as unknown as PropertyConfig).options!;
        expect(options.map((o) => o.name)).toEqual(["A fazer", "Fazendo", "Feito", "Esperando"]);
        expect(options[2].done).toBe(true);
        const [area] = (db.properties[4].config as unknown as PropertyConfig).options!;

        const values = (i: number) => db.properties.map((p) => db.rows[i].values.find((v) => v.propertyId === p.id)?.value);
        expect(db.rows.map((r) => r.order)).toEqual([0, 1, 2, 3]);
        expect(values(2)).toEqual(["Um", "todo", [bia.user.id], 1234.5, area.id]);
        expect(values(3)).toEqual(["Dois", options[3].id, undefined, undefined, area.id]);
        expect(db.rows[2].activities).toMatchObject([{ type: "CREATED", actorId: ana.user.id }]);
        expect(await prisma.notification.count()).toBe(0);
    });

    it("recusa convidado, quem não é do workspace e quem não entrou", async () => {
        const bia = await makeUser("Bia");
        loginAs(bia.user);
        expect((await send([title()], [["X"]])).status).toBe(404);
        await addMember(ana.workspace.id, bia.user, "GUEST");
        expect((await send([title()], [["X"]])).status).toBe(403);
        loginAs(null);
        expect((await send([title()], [["X"]])).status).toBe(401);
        expect(await prisma.databaseRow.count()).toBe(2);
    });

    it("recusa dados errados sem gravar nada", async () => {
        const other = await makeBoard(ana.workspace.id, ana.user);
        const create = { name: "Novo", target: { create: "TEXT" } };
        expect((await send([title(), title()], [["X", "Y"]])).status).toBe(422);
        expect((await send([title()], [["X", "sobra"]])).status).toBe(422);
        expect((await send([title()], [])).status).toBe(422);
        expect((await send([{ name: "T", target: { create: "TITLE" } }], [["X"]])).status).toBe(422);
        expect((await send([title()], Array(MAX_IMPORT_ROWS + 1).fill(["X"]))).status).toBe(422);
        // Campo de outro quadro
        expect((await send([create, { name: "T", target: { propertyId: other.title.id } }], [["X", "Y"]])).status).toBe(409);
        const db = await load();
        expect([db.rows.length, db.properties.length, db.version]).toEqual([2, 2, 0]);
    });

    it("aceita a planilha no limite de linhas", async () => {
        const rows = Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => [`Card ${i}`, "Fazendo", "texto", "1", "a, b"]);
        const res = await send([title(), { name: "S", target: { propertyId: board.status.id } }, ...["TEXT", "NUMBER", "MULTI_SELECT"].map((create) => ({ name: create, target: { create } }))], rows);
        expect(res.status).toBe(201);
        expect(await prisma.databaseValue.count({ where: { row: { databaseId: board.db.id } } })).toBe(MAX_IMPORT_ROWS * 5 + 2);
    }, 30_000);
});
