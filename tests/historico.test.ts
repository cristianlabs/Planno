import { beforeEach, describe, expect, it } from "vitest";
import * as history from "@/app/api/databases/[dbId]/rows/[rowId]/history/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as row from "@/app/api/databases/[dbId]/rows/[rowId]/route";
import * as trash from "@/app/api/databases/[dbId]/rows/[rowId]/trash/route";
import * as duplicate from "@/app/api/databases/[dbId]/rows/[rowId]/duplicate/route";
import * as checklist from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/route";
import * as checklistItem from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/[itemId]/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as attachments from "@/app/api/pages/[pageId]/attachments/route";
import * as attachment from "@/app/api/attachments/[attachmentId]/route";
import { MERGE_WINDOW_MS } from "@/lib/card-history";
import { activityText, activityWhen } from "@/lib/card-history-text";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

type Activity = { type: string; data: Record<string, unknown>; actor: { name: string } | null };

describe("histórico do card", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let bia: Awaited<ReturnType<typeof makeUser>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;
    let dbId: string;
    let rowId: string;

    /** O histórico do card, do mais antigo ao mais recente, já em texto. */
    const lines = async (id = rowId) => {
        const res = await call(history.GET, { method: "GET", params: { dbId, rowId: id } });
        expect(res.status).toBe(200);
        return (res.json as Activity[]).reverse().map((a) => `${a.actor?.name ?? "?"} ${activityText(a)}`);
    };
    const setValue = (propertyId: string, value: unknown, id = rowId) =>
        call(values.PUT, { method: "PUT", params: { dbId }, body: { rowId: id, propertyId, value } });
    const move = (value: string | null, id = rowId) =>
        call(rows.PATCH, { method: "PATCH", params: { dbId }, body: { rowId: id, propertyId: board.status.id, value } });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        bia = await makeUser("Bia");
        await addMember(ana.workspace.id, bia.user);
        board = await makeBoard(ana.workspace.id, ana.user, 2);
        dbId = board.db.id;
        rowId = board.rows[0].id;
        loginAs(ana.user);
    });

    it("registra quem criou o card", async () => {
        const created = await call(rows.POST, { params: { dbId }, body: { values: [{ propertyId: board.title.id, value: "Novo" }] } });
        expect(created.status).toBe(201);
        expect(await lines(created.json.id)).toEqual(["Ana criou o card"]);
    });

    it("registra a troca de coluna com os nomes das opções, e não registra mexer só na posição", async () => {
        await move("todo");
        await move("doing");
        loginAs(bia.user);
        await move("doing"); // Só mudou de posição na mesma coluna.
        await move(null);
        expect(await lines()).toEqual([
            "Ana definiu Status: “A fazer”",
            "Ana mudou Status de “A fazer” para “Fazendo”",
            "Bia limpou Status (era “Fazendo”)",
        ]);
    });

    it("junta edições seguidas do mesmo campo pela mesma pessoa, e apaga a linha se o valor voltou", async () => {
        await setValue(board.title.id, "Card 0 revisado");
        await setValue(board.title.id, "Card 0 final");
        expect(await lines()).toEqual(["Ana renomeou de “Card 0” para “Card 0 final”"]);

        await setValue(board.title.id, "Card 0");
        expect(await lines()).toEqual([]);

        await setValue(board.title.id, "Card 0 final");
        loginAs(bia.user);
        await setValue(board.title.id, "Card zero");
        expect(await lines()).toEqual([
            "Ana renomeou de “Card 0” para “Card 0 final”",
            "Bia renomeou de “Card 0 final” para “Card zero”",
        ]);
    });

    it("não junta edições separadas por mais tempo que a janela, nem quando outra coisa aconteceu no meio", async () => {
        await setValue(board.title.id, "A");
        await prisma.cardActivity.updateMany({ where: { rowId }, data: { createdAt: new Date(Date.now() - MERGE_WINDOW_MS - 1000) } });
        await setValue(board.title.id, "B");
        await move("todo");
        await setValue(board.title.id, "C");
        expect(await lines()).toEqual([
            "Ana renomeou de “Card 0” para “A”",
            "Ana renomeou de “A” para “B”",
            "Ana definiu Status: “A fazer”",
            "Ana renomeou de “B” para “C”",
        ]);
    });

    it("registra edições de um texto longo mesmo depois do corte, sem confundir com voltar ao original", async () => {
        const description = await prisma.databaseProperty.create({ data: { databaseId: dbId, name: "Descrição", type: "TEXT", order: 2 } });
        const long = "x".repeat(300);
        await prisma.databaseValue.create({ data: { rowId, propertyId: description.id, value: `${long} original` } });
        await setValue(description.id, `${long} a`);
        expect(await lines()).toEqual(["Ana editou Descrição"]);
        // O começo é igual ao original, mas o texto não voltou a ser o original: a linha fica.
        await setValue(description.id, `${long} b`);
        expect(await lines()).toEqual(["Ana editou Descrição"]);
        const [entry] = await prisma.cardActivity.findMany({ where: { rowId } });
        expect((entry.data as { to: string }).to).toHaveLength(120);
    });

    it("não registra salvar o mesmo valor", async () => {
        await setValue(board.title.id, "Card 0");
        expect(await lines()).toEqual([]);
    });

    it("escreve responsáveis pelo nome e ignora quem não é membro", async () => {
        const person = await prisma.databaseProperty.create({ data: { databaseId: dbId, name: "Responsável", type: "PERSON", order: 2 } });
        const outsider = await makeUser("Caio");
        await setValue(person.id, [outsider.user.id]);
        expect(await lines()).toEqual([]);
        await setValue(person.id, [bia.user.id, ana.user.id]);
        expect(await lines()).toEqual(["Ana definiu Responsável: “Bia, Ana”"]);
    });

    it("registra a checklist, mas não a troca de posição dos itens", async () => {
        const params = { dbId, rowId };
        const { json: a } = await call(checklist.POST, { params, body: { text: "Comprar tinta" } });
        const update = (body: unknown) => call(checklistItem.PATCH, { method: "PATCH", params: { ...params, itemId: a.id }, body });
        await update({ done: true });
        await update({ done: false });
        await update({ text: "Comprar tinta branca" });
        await update({ order: 10 });
        await call(checklistItem.DELETE, { method: "DELETE", params: { ...params, itemId: a.id } });
        expect(await lines()).toEqual([
            "Ana adicionou “Comprar tinta” à checklist",
            "Ana concluiu “Comprar tinta”",
            "Ana reabriu “Comprar tinta”",
            "Ana renomeou o item “Comprar tinta” para “Comprar tinta branca”",
            "Ana tirou “Comprar tinta branca” da checklist",
        ]);
    });

    it("registra anexos enviados e removidos", async () => {
        const form = new FormData();
        form.append("file", new File(["oi"], "orcamento.pdf", { type: "application/pdf" }));
        form.append("rowId", rowId);
        const req = new Request("http://localhost/api", { method: "POST", body: form });
        const res = await attachments.POST(req, { params: Promise.resolve({ pageId: board.page.id }) });
        expect(res.status).toBe(201);
        const { id } = await res.json();
        const removed = await call(attachment.DELETE, { method: "DELETE", params: { attachmentId: id } });
        expect(removed.status).toBe(200);
        expect(await lines()).toEqual(["Ana anexou “orcamento.pdf”", "Ana removeu o anexo “orcamento.pdf”"]);
    });

    it("a cópia de um card começa o próprio histórico, citando o original", async () => {
        await move("doing");
        const copy = await call(duplicate.POST, { params: { dbId, rowId } });
        expect(copy.status).toBe(201);
        expect(await lines(copy.json.id)).toEqual(["Ana criou o card como cópia de “Card 0”"]);
        expect(await lines()).toEqual(["Ana definiu Status: “Fazendo”"]);
    });

    it("convidados leem; quem é de fora, ou um card de outro quadro, dá 404", async () => {
        await move("todo");
        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect(await lines()).toEqual(["Ana definiu Status: “A fazer”"]);

        const other = await makeBoard(bia.workspace.id, bia.user, 1);
        loginAs(ana.user);
        const wrongDb = await call(history.GET, { method: "GET", params: { dbId, rowId: other.rows[0].id } });
        expect(wrongDb.status).toBe(404);

        loginAs((await makeUser("Davi")).user);
        const outsider = await call(history.GET, { method: "GET", params: { dbId, rowId } });
        expect(outsider.status).toBe(404);

        loginAs(null);
        expect((await call(history.GET, { method: "GET", params: { dbId, rowId } })).status).toBe(401);
    });

    it("um convidado não muda o card, então nada entra no histórico", async () => {
        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect((await move("done")).status).toBe(403);
        loginAs(ana.user);
        expect(await lines()).toEqual([]);
    });

    it("some quando o card é apagado de vez, e fica sem nome quando a conta é excluída", async () => {
        loginAs(bia.user);
        await move("todo");
        await prisma.workspace.delete({ where: { id: bia.workspace.id } });
        await prisma.user.delete({ where: { id: bia.user.id } });
        loginAs(ana.user);
        expect(await lines()).toEqual(["? definiu Status: “A fazer”"]);

        expect((await call(row.DELETE, { method: "DELETE", params: { dbId, rowId } })).status).toBe(200);
        expect(await prisma.cardActivity.count({ where: { rowId } })).toBe(2);
        expect((await call(trash.DELETE, { method: "DELETE", params: { dbId, rowId } })).status).toBe(200);
        expect(await prisma.cardActivity.count({ where: { rowId } })).toBe(0);
    });
});

describe("texto do histórico", () => {
    it("descreve campos de cada tipo", () => {
        const value = (propertyType: string, from: string, to: string) =>
            activityText({ type: "VALUE", data: { property: "Campo", propertyType, from, to } });
        expect(value("CHECKBOX", "", "✓")).toBe("marcou Campo");
        expect(value("CHECKBOX", "✓", "")).toBe("desmarcou Campo");
        expect(value("TEXT", "a", "b")).toBe("editou Campo");
        expect(value("TEXT", "a", "")).toBe("apagou Campo");
        expect(value("TITLE", "", "Novo")).toBe("deu o título “Novo”");
        expect(value("TITLE", "Velho", "")).toBe("apagou o título “Velho”");
        expect(value("DATE", "01/12/2026", "05/12/2026")).toBe("mudou Campo de “01/12/2026” para “05/12/2026”");
        expect(activityText({ type: "CREATED", data: { copyOf: "" } })).toBe("criou o card como cópia de outro");
        expect(activityText({ type: "OUTRA_COISA", data: {} })).toBe("alterou o card");
    });

    it("diz quando foi de um jeito curto", () => {
        const now = new Date(2026, 11, 16, 15, 0);
        const at = (d: Date) => activityWhen(d.toISOString(), now);
        expect(at(new Date(2026, 11, 16, 14, 59, 40))).toBe("agora");
        expect(at(new Date(2026, 11, 16, 14, 35))).toBe("há 25 min");
        expect(at(new Date(2026, 11, 16, 9, 5))).toBe("hoje, 09:05");
        expect(at(new Date(2026, 11, 15, 23, 50))).toBe("ontem, 23:50");
        expect(at(new Date(2026, 11, 3, 18, 0))).toBe("03/12, 18:00");
        expect(at(new Date(2025, 11, 3, 18, 0))).toBe("03/12/2025, 18:00");
    });
});
