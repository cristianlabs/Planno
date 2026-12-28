import { beforeEach, describe, expect, it, vi } from "vitest";
import * as automations from "@/app/api/databases/[dbId]/automations/route";
import * as automation from "@/app/api/databases/[dbId]/automations/[automationId]/route";
import * as rows from "@/app/api/databases/[dbId]/rows/route";
import * as checklistItem from "@/app/api/databases/[dbId]/rows/[rowId]/checklist/[itemId]/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as cron from "@/app/api/cron/avisos/route";
import { conditionMet, type AutomationAction, type AutomationCondition, type AutomationTrigger } from "@/lib/automations";
import { activityText } from "@/lib/card-history-text";
import { localDate } from "@/lib/cards";
import { prisma } from "@/lib/prisma";
import { runChecklistAutomations, runOverdueAutomations, runStaleAutomations } from "@/lib/run-automations";
import { addMember, call, flushAfter, loginAs, makeBoard, makeUser } from "./helpers";
import { state } from "./state";

let ana: Awaited<ReturnType<typeof makeUser>>;
let bia: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;
let due: { id: string };
let doneAt: { id: string };
let people: { id: string };
let checked: { id: string };

beforeEach(async () => {
    ana = await makeUser("Ana");
    bia = await makeUser("Bia");
    await addMember(ana.workspace.id, bia.user);
    board = await makeBoard(ana.workspace.id, ana.user, 2);
    const field = (name: string, type: "DATE" | "PERSON" | "CHECKBOX", order: number) =>
        prisma.databaseProperty.create({ data: { databaseId: board.db.id, name, type, order } });
    due = await field("Prazo", "DATE", 2);
    doneAt = await field("Concluído em", "DATE", 3);
    people = await field("Responsável", "PERSON", 4);
    checked = await field("Revisado", "CHECKBOX", 5);
    loginAs(ana.user);
});

const params = () => ({ dbId: board.db.id });
const rule = (trigger: AutomationTrigger, ...actions: AutomationAction[]) =>
    call(automations.POST, { params: params(), body: { trigger, actions } });
const ruleIf = (trigger: AutomationTrigger, conditions: AutomationCondition[], ...actions: AutomationAction[]) =>
    call(automations.POST, { params: params(), body: { trigger, conditions, actions } });
const move = (rowId: string, value: string | null) =>
    call(rows.PATCH, { method: "PATCH", params: params(), body: { rowId, propertyId: board.status.id, value } });
const setValue = (rowId: string, propertyId: string, value: unknown) =>
    call(values.PUT, { method: "PUT", params: params(), body: { rowId, propertyId, value } });
const valueOf = async (rowId: string, propertyId: string) =>
    (await prisma.databaseValue.findUnique({ where: { rowId_propertyId: { rowId, propertyId } } }))?.value ?? null;

describe("automações do quadro", () => {
    it("ao entrar em Feito, preenche a data de conclusão; ao voltar, limpa", async () => {
        expect((await rule({ type: "ENTERED", optionId: "done" }, { type: "SET_TODAY", propertyId: doneAt.id })).status).toBe(201);
        await rule({ type: "ENTERED", optionId: "todo" }, { type: "CLEAR", propertyId: doneAt.id });
        const card = board.rows[0].id;

        const moved = await move(card, "done");
        expect(moved.json.automated).toBe(true);
        expect(await valueOf(card, doneAt.id)).toBe(localDate());

        // Pela célula de status, e não arrastando, vale o mesmo.
        const back = await setValue(card, board.status.id, "todo");
        expect(back.json.automated).toBe(true);
        expect(await valueOf(card, doneAt.id)).toBeNull();

        // Mudar outra coisa não dispara nada.
        expect((await setValue(card, checked.id, true)).json.automated).toBe(false);
    });

    it("o histórico do card mostra o que foi a automação, e não a pessoa", async () => {
        await rule({ type: "ENTERED", optionId: "done" }, { type: "SET_TODAY", propertyId: doneAt.id });
        await move(board.rows[0].id, "done");
        const history = await prisma.cardActivity.findMany({ where: { rowId: board.rows[0].id }, orderBy: { createdAt: "asc" } });
        const auto = history.find((h) => (h.data as { propertyId?: string }).propertyId === doneAt.id)!;
        expect(auto.actorId).toBeNull();
        expect((auto.data as { automation: string }).automation).toBe("Quando um card entrar em “Feito”, preencher “Concluído em” com a data de hoje");
        expect(activityText(auto as never)).toMatch(/^definiu Concluído em/);
    });

    it("card criado: põe a responsável e avisa ela, mas não avisa quem criou", async () => {
        await rule({ type: "CREATED" }, { type: "ASSIGN", propertyId: people.id, userId: bia.user.id });
        await rule({ type: "CREATED" }, { type: "ASSIGN", propertyId: people.id, userId: ana.user.id });
        const created = await call(rows.POST, { params: params(), body: { values: [{ propertyId: board.title.id, value: "Novo" }] } });
        expect(created.status).toBe(201);
        // A resposta já vem com o que as automações preencheram.
        expect(created.json.values.find((v: { propertyId: string }) => v.propertyId === people.id).value).toEqual([bia.user.id, ana.user.id]);
        const notes = await prisma.notification.findMany();
        expect(notes.map((n) => [n.userId, n.type, (n.data as { authorName: string }).authorName])).toEqual([[bia.user.id, "ASSIGNED", "Uma automação"]]);
        await flushAfter();
    });

    it("card criado já numa coluna conta como entrar nela", async () => {
        await rule({ type: "ENTERED", optionId: "doing" }, { type: "CHECK", propertyId: checked.id, checked: true });
        const created = await call(rows.POST, { params: params(), body: { values: [{ propertyId: board.status.id, value: "doing" }] } });
        expect(await valueOf(created.json.id, checked.id)).toBe(true);
    });

    it("avisa os responsáveis, menos quem moveu", async () => {
        await rule({ type: "ENTERED", optionId: "done" }, { type: "NOTIFY" });
        await setValue(board.rows[0].id, people.id, [ana.user.id, bia.user.id]);
        await prisma.notification.deleteMany();
        await move(board.rows[0].id, "done");
        const notes = await prisma.notification.findMany();
        expect(notes).toHaveLength(1);
        expect(notes[0]).toMatchObject({ userId: bia.user.id, type: "AUTOMATION", data: { body: "Card 0", event: "entrou em “Feito”" } });
        await flushAfter();
    });

    it("o que uma automação muda não dispara outras", async () => {
        await rule({ type: "ENTERED", optionId: "doing" }, { type: "SET_OPTION", propertyId: board.status.id, optionId: "done" });
        await rule({ type: "ENTERED", optionId: "done" }, { type: "CHECK", propertyId: checked.id, checked: true });
        await move(board.rows[0].id, "doing");
        expect(await valueOf(board.rows[0].id, board.status.id)).toBe("done");
        expect(await valueOf(board.rows[0].id, checked.id)).toBeNull();
    });

    it("mover para Feito por automação conclui o card que se repete", async () => {
        await prisma.databaseRow.update({ where: { id: board.rows[0].id }, data: { repeat: "WEEKLY" } });
        await rule({ type: "ENTERED", optionId: "doing" }, { type: "SET_OPTION", propertyId: board.status.id, optionId: "done" });
        await move(board.rows[0].id, "doing");
        expect(await prisma.databaseRow.count({ where: { repeatOfId: board.rows[0].id } })).toBe(1);
    });

    it("automação desligada, ou com o campo excluído, não age", async () => {
        const off = await rule({ type: "ENTERED", optionId: "done" }, { type: "SET_TODAY", propertyId: doneAt.id });
        await call(automation.PATCH, { method: "PATCH", params: { ...params(), automationId: off.json.id }, body: { enabled: false } });
        await rule({ type: "ENTERED", optionId: "done" }, { type: "CHECK", propertyId: checked.id, checked: true });
        await prisma.databaseProperty.delete({ where: { id: checked.id } });
        const moved = await move(board.rows[0].id, "done");
        expect(moved.json.automated).toBe(false);
        expect(await valueOf(board.rows[0].id, doneAt.id)).toBeNull();
    });

    it("uma regra com várias ações faz todas, na ordem, e o histórico mostra a regra inteira", async () => {
        const created = await rule(
            { type: "ENTERED", optionId: "done" },
            { type: "SET_TODAY", propertyId: doneAt.id },
            { type: "CHECK", propertyId: checked.id, checked: true },
            { type: "ASSIGN", propertyId: people.id, userId: bia.user.id },
            { type: "NOTIFY" },
        );
        expect(created.status).toBe(201);
        expect(created.json.actions).toHaveLength(4);
        const card = board.rows[0].id;
        await setValue(card, people.id, [ana.user.id]);

        expect((await move(card, "done")).json.automated).toBe(true);
        expect(await valueOf(card, doneAt.id)).toBe(localDate());
        expect(await valueOf(card, checked.id)).toBe(true);
        expect(await valueOf(card, people.id)).toEqual([ana.user.id, bia.user.id]);

        // A Bia, posta pela regra, recebe só o aviso de atribuição; a Ana, que moveu, nenhum.
        const notes = await prisma.notification.findMany({ where: { data: { path: ["rowId"], equals: card } } });
        expect(notes.map((n) => [n.userId, n.type])).toEqual([[bia.user.id, "ASSIGNED"]]);

        const history = await prisma.cardActivity.findMany({ where: { rowId: card, actorId: null } });
        expect(history).toHaveLength(3);
        expect(new Set(history.map((h) => (h.data as { automation: string }).automation))).toEqual(new Set([
            "Quando um card entrar em “Feito”, preencher “Concluído em” com a data de hoje, marcar “Revisado”, pôr Bia em “Responsável” e avisar os responsáveis",
        ]));
    });

    it("recusa ações que se desfazem, nenhuma ou mais de 5, e com um campo excluído nenhuma age", async () => {
        const done = { type: "ENTERED", optionId: "done" } as const;
        expect((await rule(done, { type: "SET_TODAY", propertyId: doneAt.id }, { type: "CLEAR", propertyId: doneAt.id })).json.error)
            .toBe("Duas ações mexem em “Concluído em”.");
        expect((await rule(done, { type: "NOTIFY" }, { type: "NOTIFY" })).json.error).toBe("A regra já avisa os responsáveis.");
        expect((await rule(done, { type: "ASSIGN", propertyId: people.id, userId: bia.user.id }, { type: "CLEAR", propertyId: people.id })).status).toBe(422);
        expect((await rule(done)).status).toBe(422);
        expect((await rule(done, ...Array.from({ length: 6 }, (_, i) => ({ type: "ASSIGN", propertyId: people.id, userId: `u${i}` }) as const))).status).toBe(422);
        // Duas pessoas no mesmo campo de pessoa podem.
        expect((await rule(done, { type: "ASSIGN", propertyId: people.id, userId: bia.user.id }, { type: "ASSIGN", propertyId: people.id, userId: ana.user.id })).status).toBe(201);

        await prisma.boardAutomation.deleteMany();
        await rule(done, { type: "CHECK", propertyId: checked.id, checked: true }, { type: "SET_TODAY", propertyId: doneAt.id });
        await prisma.databaseProperty.delete({ where: { id: doneAt.id } });
        expect((await move(board.rows[0].id, "done")).json.automated).toBe(false);
        expect(await valueOf(board.rows[0].id, checked.id)).toBeNull();
    });

    it("com condições, só age no card em que todas valem", async () => {
        const tags = await prisma.databaseProperty.create({
            data: { databaseId: board.db.id, name: "Etiquetas", type: "MULTI_SELECT", order: 6, config: { options: [{ id: "cli", name: "Cliente", color: "blue" }, { id: "int", name: "Interno", color: "gray" }] } },
        });
        const created = await ruleIf(
            { type: "ENTERED", optionId: "done" },
            [{ type: "HAS", propertyId: tags.id, valueId: "cli" }, { type: "EMPTY", propertyId: people.id }],
            { type: "CHECK", propertyId: checked.id, checked: true },
        );
        expect(created.status).toBe(201);
        expect(created.json.conditions).toHaveLength(2);
        const [a, b] = board.rows.map((r) => r.id);

        // Só uma das duas vale: tem a etiqueta, mas já tem responsável.
        await setValue(a, tags.id, ["int", "cli"]);
        await setValue(a, people.id, [bia.user.id]);
        expect((await move(a, "done")).json.automated).toBe(false);
        expect(await valueOf(a, checked.id)).toBeNull();

        // As duas valem.
        await setValue(b, tags.id, ["cli"]);
        expect((await move(b, "done")).json.automated).toBe(true);
        expect(await valueOf(b, checked.id)).toBe(true);
        const auto = await prisma.cardActivity.findFirstOrThrow({ where: { rowId: b, actorId: null } });
        expect((auto.data as { automation: string }).automation)
            .toBe("Quando um card entrar em “Feito”, se “Etiquetas” tiver “Cliente” e “Responsável” estiver vazio, marcar “Revisado”");

        // A opção da condição foi excluída: a regra para, em vez de agir em todos.
        await prisma.databaseProperty.update({ where: { id: tags.id }, data: { config: { options: [] } } });
        await setValue(b, checked.id, false);
        await move(b, "todo");
        expect((await move(b, "done")).json.automated).toBe(false);
    });

    it("a condição vê o que a regra anterior da lista mudou", async () => {
        const free: AutomationCondition[] = [{ type: "EMPTY", propertyId: people.id }];
        await ruleIf({ type: "CREATED" }, free, { type: "ASSIGN", propertyId: people.id, userId: bia.user.id });
        await ruleIf({ type: "CREATED" }, free, { type: "ASSIGN", propertyId: people.id, userId: ana.user.id });
        const created = await call(rows.POST, { params: params(), body: { values: [{ propertyId: board.title.id, value: "Novo" }] } });
        expect(await valueOf(created.json.id, people.id)).toEqual([bia.user.id]);
    });

    it("cada condição, com valor, sem valor e com o que não existe mais", () => {
        const field = (type: string) => ({ id: "f", name: "F", type, order: 0, config: { options: [{ id: "x", name: "X", color: "" }, { id: "y", name: "Y", color: "" }] } }) as never;
        const met = (type: string, condition: object, value: unknown) =>
            conditionMet({ propertyId: "f", ...condition } as AutomationCondition, field(type), value, [{ id: "p" }]);
        const has = { type: "HAS", valueId: "x" }, lacks = { type: "LACKS", valueId: "x" }, empty = { type: "EMPTY" }, filled = { type: "FILLED" };

        expect([met("SELECT", has, "x"), met("SELECT", has, "y"), met("SELECT", has, null)]).toEqual([true, false, false]);
        expect([met("SELECT", lacks, "x"), met("SELECT", lacks, "y"), met("SELECT", lacks, undefined)]).toEqual([false, true, true]);
        expect([met("MULTI_SELECT", has, ["y", "x"]), met("MULTI_SELECT", lacks, []), met("MULTI_SELECT", empty, [])]).toEqual([true, true, true]);
        // Quem saiu do workspace e opção excluída não contam.
        expect([met("PERSON", empty, ["saiu"]), met("PERSON", filled, ["saiu", "p"]), met("SELECT", empty, "excluida")]).toEqual([true, true, true]);
        expect([met("TEXT", empty, "  "), met("NUMBER", filled, 0), met("DATE", filled, "2026-12-24")]).toEqual([true, true, true]);
        // Caixa nunca mexida está desmarcada.
        expect([met("CHECKBOX", { type: "CHECKED", checked: false }, null), met("CHECKBOX", { type: "CHECKED", checked: true }, true)]).toEqual([true, true]);
    });

    it("recusa condições que não servem, se contradizem ou passam de 3", async () => {
        const done = { type: "ENTERED", optionId: "done" } as const;
        const notify = { type: "NOTIFY" } as const;
        const refused = async (...conditions: AutomationCondition[]) => {
            const res = await ruleIf(done, conditions, notify);
            expect(res.status).toBe(422);
            return res.json.error;
        };
        expect(await refused({ type: "EMPTY", propertyId: "nada" })).toBe("O campo da condição não existe mais.");
        expect(await refused({ type: "EMPTY", propertyId: checked.id })).toBe("O campo “Revisado” mudou de tipo.");
        expect(await refused({ type: "HAS", propertyId: people.id, valueId: "fora" })).toBe("A pessoa da condição não está mais no workspace.");
        expect(await refused({ type: "HAS", propertyId: board.status.id, valueId: "todo" })).toMatch(/^A regra já espera/);
        expect(await refused({ type: "FILLED", propertyId: due.id }, { type: "EMPTY", propertyId: due.id })).toBe("As condições de “Prazo” nunca valem juntas.");
        expect(await refused({ type: "LACKS", propertyId: people.id, valueId: bia.user.id }, { type: "HAS", propertyId: people.id, valueId: bia.user.id })).toMatch(/nunca valem juntas/);
        await refused(...Array.from({ length: 4 }, () => ({ type: "FILLED", propertyId: due.id }) as const));
        // Duas pessoas no mesmo card podem, e a coluna vale quando o gatilho é outro.
        expect((await ruleIf(done, [{ type: "HAS", propertyId: people.id, valueId: ana.user.id }, { type: "HAS", propertyId: people.id, valueId: bia.user.id }], notify)).status).toBe(201);
        expect((await ruleIf({ type: "OVERDUE" }, [{ type: "HAS", propertyId: board.status.id, valueId: "doing" }], notify)).status).toBe(201);
    });

    it("recusa regras que não servem para o quadro, convidados e mais de 20", async () => {
        expect((await rule({ type: "ENTERED", optionId: "nada" }, { type: "NOTIFY" })).status).toBe(422);
        expect((await rule({ type: "CREATED" }, { type: "SET_TODAY", propertyId: checked.id })).json.error).toBe("O campo “Revisado” mudou de tipo.");
        const outsider = await makeUser("Caio");
        expect((await rule({ type: "CREATED" }, { type: "ASSIGN", propertyId: people.id, userId: outsider.user.id })).status).toBe(422);
        // Campo de outro quadro.
        const other = await makeBoard(ana.workspace.id, ana.user);
        expect((await rule({ type: "CREATED" }, { type: "SET_OPTION", propertyId: other.status.id, optionId: "done" })).status).toBe(422);

        const guest = await makeUser("Gil");
        await addMember(ana.workspace.id, guest.user, "GUEST");
        loginAs(guest.user);
        expect((await rule({ type: "CREATED" }, { type: "NOTIFY" })).status).toBe(403);
        expect((await call(automations.GET, { method: "GET", params: params() })).status).toBe(403);
        loginAs(outsider.user);
        expect((await call(automations.GET, { method: "GET", params: params() })).status).toBe(404);

        loginAs(ana.user);
        for (let i = 0; i < 20; i++) expect((await rule({ type: "CREATED" }, { type: "NOTIFY" })).status).toBe(201);
        expect((await rule({ type: "CREATED" }, { type: "NOTIFY" })).status).toBe(422);
        expect((await call(automations.GET, { method: "GET", params: params() })).json).toHaveLength(20);
    });

    it("excluir a automação de outro quadro não funciona", async () => {
        const mine = await rule({ type: "CREATED" }, { type: "NOTIFY" });
        const other = await makeBoard(ana.workspace.id, ana.user);
        const res = await call(automation.DELETE, { method: "DELETE", params: { dbId: other.db.id, automationId: mine.json.id } });
        expect(res.status).toBe(404);
        expect(await prisma.boardAutomation.count()).toBe(1);
    });
});

describe("automações de responsável e de caixa", () => {
    let card: string;
    const statusOf = () => valueOf(card, board.status.id);
    const assign = (...userIds: string[]) => setValue(card, people.id, userIds);
    const toDoing: AutomationAction = { type: "SET_OPTION", propertyId: "", optionId: "doing" };
    const toDone: AutomationAction = { type: "SET_OPTION", propertyId: "", optionId: "done" };

    beforeEach(() => {
        card = board.rows[0].id;
        toDoing.propertyId = toDone.propertyId = board.status.id;
    });

    it("responsável definido move o card; trocar, acrescentar ou tirar pessoas, não", async () => {
        expect((await rule({ type: "ASSIGNED", propertyId: people.id }, toDoing)).status).toBe(201);
        // Quem não é do workspace não conta: o campo continua vazio.
        expect((await assign("ninguem")).json.automated).toBe(false);
        expect((await assign(bia.user.id)).json).toMatchObject({ value: [bia.user.id], automated: true });
        expect(await statusOf()).toBe("doing");
        const auto = await prisma.cardActivity.findFirstOrThrow({ where: { rowId: card, actorId: null } });
        expect((auto.data as { automation: string }).automation).toBe("Quando “Responsável” for preenchido, mover para “Fazendo”");

        await move(card, "todo");
        for (const list of [[bia.user.id, ana.user.id], [ana.user.id], []]) expect((await assign(...list)).json.automated).toBe(false);
        expect(await statusOf()).toBe("todo");
        // Vazio de novo, e com alguém outra vez.
        expect((await assign(ana.user.id)).json.automated).toBe(true);
        await flushAfter();
    });

    it("só o campo da regra conta, e a condição pode olhar quem entrou", async () => {
        const reviewer = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Revisor", type: "PERSON", order: 6 } });
        await ruleIf({ type: "ASSIGNED", propertyId: people.id }, [{ type: "HAS", propertyId: people.id, valueId: bia.user.id }], toDoing);
        expect((await setValue(card, reviewer.id, [bia.user.id])).json.automated).toBe(false);
        expect((await assign(ana.user.id)).json.automated).toBe(false);
        await assign();
        expect((await assign(bia.user.id)).json.automated).toBe(true);
        await flushAfter();
    });

    it("quem entrou no campo recebe só o aviso de atribuição; os outros do card, o da regra", async () => {
        const reviewer = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Revisor", type: "PERSON", order: 6 } });
        const caio = await makeUser("Caio");
        await addMember(ana.workspace.id, caio.user);
        await setValue(card, reviewer.id, [caio.user.id]);
        await prisma.notification.deleteMany();
        await rule({ type: "ASSIGNED", propertyId: people.id }, { type: "NOTIFY" });
        await assign(bia.user.id);
        const notes = await prisma.notification.findMany({ orderBy: { type: "asc" } });
        expect(notes.map((n) => [n.userId, n.type])).toEqual([[bia.user.id, "ASSIGNED"], [caio.user.id, "AUTOMATION"]]);
        expect(notes[1].data).toMatchObject({ event: "teve “Responsável” preenchido" });
        await flushAfter();
    });

    it("caixa marcada move o card; a regra de desmarcar é outra, e repetir o mesmo valor não conta", async () => {
        await rule({ type: "CHECKED", propertyId: checked.id, checked: true }, toDone);
        await rule({ type: "CHECKED", propertyId: checked.id, checked: false }, toDoing);
        // Nunca marcada e gravada como desmarcada: não mudou.
        expect((await setValue(card, checked.id, false)).json.automated).toBe(false);
        expect((await setValue(card, checked.id, true)).json.automated).toBe(true);
        expect(await statusOf()).toBe("done");
        await move(card, "todo");
        expect((await setValue(card, checked.id, true)).json.automated).toBe(false);
        expect((await setValue(card, checked.id, false)).json.automated).toBe(true);
        expect(await statusOf()).toBe("doing");
        await flushAfter();
    });

    it("duas pessoas preenchendo ou marcando ao mesmo tempo: a regra age uma vez", async () => {
        const caio = await makeUser("Caio");
        await addMember(ana.workspace.id, caio.user);
        const reviewer = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Revisor", type: "PERSON", order: 6 } });
        await setValue(card, reviewer.id, [caio.user.id]);
        await prisma.notification.deleteMany();
        await rule({ type: "ASSIGNED", propertyId: people.id }, { type: "NOTIFY" });
        await rule({ type: "CHECKED", propertyId: checked.id, checked: true }, { type: "NOTIFY" });
        const both = async (save: () => Promise<unknown>) => {
            // O card fica travado até as duas chegarem: as duas leram o valor de antes.
            let saves: Promise<unknown>[] = [];
            await prisma.$transaction(async (tx) => {
                await tx.$queryRaw`SELECT id FROM database_rows WHERE id = ${card} FOR UPDATE`;
                saves = [save(), save()];
                await new Promise((r) => setTimeout(r, 300));
            });
            await Promise.all(saves);
        };
        await both(() => assign(bia.user.id));
        expect(await prisma.notification.count({ where: { userId: caio.user.id } })).toBe(1);
        expect(await prisma.notification.count({ where: { userId: bia.user.id, type: "ASSIGNED" } })).toBe(1);
        await prisma.notification.deleteMany();
        await both(() => setValue(card, checked.id, true));
        expect(await prisma.notification.count({ where: { userId: caio.user.id } })).toBe(1);
        await flushAfter();
    });

    it("a mudança feita por uma automação não dispara estas regras", async () => {
        await rule({ type: "ENTERED", optionId: "doing" }, { type: "ASSIGN", propertyId: people.id, userId: bia.user.id }, { type: "CHECK", propertyId: checked.id, checked: true });
        await rule({ type: "ASSIGNED", propertyId: people.id }, toDone);
        await rule({ type: "CHECKED", propertyId: checked.id, checked: true }, toDone);
        await move(card, "doing");
        expect(await valueOf(card, checked.id)).toBe(true);
        expect(await statusOf()).toBe("doing");
        await flushAfter();
    });

    it("recusa campo de outro tipo e condição que o gatilho já diz; sem o campo, não age", async () => {
        expect((await rule({ type: "ASSIGNED", propertyId: checked.id }, toDoing)).status).toBe(422);
        expect((await rule({ type: "CHECKED", propertyId: "nada", checked: true }, toDone)).status).toBe(422);
        const assigned: AutomationTrigger = { type: "ASSIGNED", propertyId: people.id };
        expect((await ruleIf(assigned, [{ type: "EMPTY", propertyId: people.id }], toDoing)).json.error).toBe("A regra já espera “Responsável” ser preenchido. Escolha outra condição.");
        expect((await ruleIf({ type: "CHECKED", propertyId: checked.id, checked: true }, [{ type: "CHECKED", propertyId: checked.id, checked: false }], toDone)).status).toBe(422);
    });
});

describe("automações de checklist toda marcada", () => {
    let card: string;
    let items: string[];
    const itemParams = (itemId: string) => ({ dbId: board.db.id, rowId: card, itemId });
    const mark = (itemId: string, done = true) => call(checklistItem.PATCH, { method: "PATCH", params: itemParams(itemId), body: { done } });
    const remove = (itemId: string) => call(checklistItem.DELETE, { method: "DELETE", params: itemParams(itemId) });
    const statusOf = () => valueOf(card, board.status.id);

    beforeEach(async () => {
        card = board.rows[0].id;
        items = [];
        for (const [order, text] of ["Um", "Dois"].entries()) items.push((await prisma.checklistItem.create({ data: { rowId: card, text, order } })).id);
        // Outro card do quadro, com item pendente: não pode atrapalhar.
        await prisma.checklistItem.create({ data: { rowId: board.rows[1].id, text: "Outro" } });
        expect((await rule({ type: "CHECKLIST_DONE" }, { type: "SET_OPTION", propertyId: board.status.id, optionId: "done" }, { type: "NOTIFY" })).status).toBe(201);
        await setValue(card, people.id, [bia.user.id]);
        await prisma.notification.deleteMany();
    });

    it("move o card quando o último item é marcado, avisa e conta no histórico", async () => {
        expect((await mark(items[0])).json.automated).toBe(false);
        expect(await statusOf()).toBeNull();

        expect((await mark(items[1])).json).toMatchObject({ done: true, automated: true });
        expect(await statusOf()).toBe("done");
        expect(await prisma.notification.findMany()).toMatchObject([{ userId: bia.user.id, type: "AUTOMATION", data: { event: "teve a checklist toda marcada" } }]);
        const auto = await prisma.cardActivity.findFirstOrThrow({ where: { rowId: card, actorId: null } });
        expect((auto.data as { automation: string }).automation)
            .toBe("Quando a checklist de um card ficar toda marcada, mover para “Feito” e avisar os responsáveis");
        await flushAfter();
    });

    it("age de novo se um item for desmarcado e marcado, mas não ao mexer num que já estava marcado", async () => {
        await mark(items[0]);
        await mark(items[1]);
        await move(card, "doing");
        expect((await mark(items[1])).json.automated).toBe(false);
        expect((await call(checklistItem.PATCH, { method: "PATCH", params: itemParams(items[1]), body: { text: "Dois!" } })).json.automated).toBe(false);
        expect(await statusOf()).toBe("doing");

        expect((await mark(items[1], false)).json.automated).toBe(false);
        expect((await mark(items[1])).json.automated).toBe(true);
        expect(await statusOf()).toBe("done");
        await flushAfter();
    });

    it("excluir o item que faltava completa a checklist; excluir um marcado ou o último, não", async () => {
        await mark(items[0]);
        expect((await remove(items[1])).json).toEqual({ ok: true, automated: true });
        expect(await statusOf()).toBe("done");

        await move(card, "doing");
        expect((await remove(items[0])).json.automated).toBe(false);
        const only = await prisma.checklistItem.create({ data: { rowId: card, text: "Só este" } });
        expect((await remove(only.id)).json.automated).toBe(false);
        expect(await statusOf()).toBe("doing");
        await flushAfter();
    });

    it("duas pessoas marcando os dois últimos itens ao mesmo tempo: a segunda vê o item da primeira", async () => {
        // Card já marcado como mudado: o gatilho do banco não o trava de novo, e só a trava da regra protege.
        await prisma.$executeRaw`UPDATE database_rows SET changed_pending = true WHERE id = ${card}`;
        let second: ReturnType<typeof mark> | undefined;
        await prisma.$transaction(async (tx) => {
            // A primeira marcou o item dela, mas ainda não terminou de gravar.
            await tx.checklistItem.update({ where: { id: items[0] }, data: { done: true } });
            expect(await runChecklistAutomations(tx, board.db.id, card, bia.user.id)).toEqual({ changed: false, notifications: [] });
            second = mark(items[1]);
            await new Promise((r) => setTimeout(r, 300));
        });
        expect((await second!).json.automated).toBe(true);
        expect(await statusOf()).toBe("done");
        await flushAfter();
    });

    it("aceita condição na coluna", async () => {
        await prisma.boardAutomation.deleteMany();
        await ruleIf({ type: "CHECKLIST_DONE" }, [{ type: "HAS", propertyId: board.status.id, valueId: "doing" }], { type: "SET_OPTION", propertyId: board.status.id, optionId: "done" });
        for (const id of items) await mark(id);
        expect(await statusOf()).toBeNull();
        await mark(items[1], false);
        await move(card, "doing");
        await mark(items[1]);
        expect(await statusOf()).toBe("done");
    });
});

describe("automações de prazo vencido", () => {
    beforeEach(async () => {
        await rule({ type: "OVERDUE" }, { type: "CHECK", propertyId: checked.id, checked: true });
        await rule({ type: "OVERDUE" }, { type: "NOTIFY" });
        await setValue(board.rows[0].id, people.id, [bia.user.id]);
        await setValue(board.rows[1].id, people.id, [bia.user.id]);
        await prisma.notification.deleteMany();
    });

    it("age uma vez por prazo vencido, e de novo se o prazo mudar e vencer", async () => {
        const [late, done] = board.rows;
        await setValue(late.id, due.id, localDate(-1));
        await setValue(done.id, due.id, localDate(-2));
        await move(done.id, "done");

        expect(await runOverdueAutomations()).toEqual({ cards: 1, notifications: 1, failed: 0 });
        expect(await valueOf(late.id, checked.id)).toBe(true);
        expect(await valueOf(done.id, checked.id)).toBeNull();
        const [note] = await prisma.notification.findMany();
        expect(note).toMatchObject({ userId: bia.user.id, type: "AUTOMATION", data: { event: `venceu em ${localDate(-1).split("-").reverse().slice(0, 2).join("/")}` } });
        expect(state.pushes).toEqual([]); // Bia não ligou as notificações no celular.

        // Já agiu: a próxima rotina não repete.
        expect(await runOverdueAutomations()).toEqual({ cards: 0, notifications: 0, failed: 0 });

        // Prazo adiado, mas que também já passou: age de novo.
        await setValue(late.id, checked.id, false);
        await setValue(late.id, due.id, localDate(-3));
        expect((await runOverdueAutomations()).cards).toBe(1);
        expect(await valueOf(late.id, checked.id)).toBe(true);
    });

    it("a condição do prazo vencido é conferida uma vez por prazo", async () => {
        await prisma.boardAutomation.deleteMany();
        await ruleIf({ type: "OVERDUE" }, [{ type: "EMPTY", propertyId: people.id }], { type: "CHECK", propertyId: checked.id, checked: true });
        const [free, taken] = board.rows.map((r) => r.id);
        await setValue(free, due.id, localDate(-1));
        await setValue(taken, due.id, localDate(-1));
        await setValue(free, people.id, []);
        await runOverdueAutomations();
        expect([await valueOf(free, checked.id), await valueOf(taken, checked.id)]).toEqual([true, null]);

        await setValue(taken, people.id, []);
        await runOverdueAutomations();
        expect(await valueOf(taken, checked.id)).toBeNull();
    });

    it("não age em prazo de hoje, sem prazo, nem vencido há mais de 7 dias", async () => {
        await setValue(board.rows[0].id, due.id, localDate());
        await setValue(board.rows[1].id, due.id, localDate(-8));
        expect((await runOverdueAutomations()).cards).toBe(0);
    });

    it("roda na rotina diária de avisos e atualiza quem está com o quadro aberto", async () => {
        vi.stubEnv("CRON_SECRET", "segredo");
        await setValue(board.rows[0].id, due.id, localDate(-1));
        const before = (await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version;
        const res = await cron.GET(new Request("http://localhost/api/cron/avisos", { headers: { authorization: "Bearer segredo" } }));
        expect((await res.json()).automations).toEqual({ cards: 1, notifications: 1, failed: 0 });
        expect((await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version).toBeGreaterThan(before);
    });
});

describe("automações de card parado", () => {
    let card: string;
    /** Como se o card tivesse entrado na coluna `days` dias atrás, às `hour` de Brasília. */
    const enteredAgo = async (rowId: string, days: number, hour = "12:00") => {
        // As mudanças de antes vão junto, para a última continuar sendo a mais nova.
        const { count } = await prisma.cardActivity.updateMany({
            where: { rowId, type: "VALUE", data: { path: ["propertyId"], equals: board.status.id } },
            data: { createdAt: new Date(`${localDate(-days)}T${hour}:00-03:00`) },
        });
        expect(count).toBeGreaterThan(0);
    };
    const stale = (days: number, optionId = "doing"): AutomationTrigger => ({ type: "STALE", optionId, days });
    const none = { cards: 0, notifications: 0, failed: 0 };

    beforeEach(async () => {
        card = board.rows[0].id;
        // Cards antigos: sem o histórico de coluna, contariam desde a criação.
        await prisma.databaseRow.updateMany({ data: { createdAt: new Date(`${localDate(-60)}T12:00:00-03:00`) } });
        await setValue(card, people.id, [bia.user.id]);
        await move(card, "doing");
        await prisma.notification.deleteMany();
    });

    it("avisa quando completa os dias, uma vez, e conta de novo se o card sair e voltar", async () => {
        expect((await rule(stale(5), { type: "NOTIFY" })).status).toBe(201);
        expect(await runStaleAutomations()).toEqual(none);
        // Ainda faltava um minuto para o dia virar em Brasília (em UTC, já era o dia seguinte).
        await enteredAgo(card, 4, "00:01");
        expect(await runStaleAutomations()).toEqual(none);
        await enteredAgo(card, 5, "23:59");
        expect(await runStaleAutomations()).toEqual({ cards: 1, notifications: 1, failed: 0 });
        expect(await prisma.notification.findMany()).toMatchObject([{ userId: bia.user.id, type: "AUTOMATION", data: { event: "está há 5 dias em “Fazendo”" } }]);

        // Já agiu. Editar o card não recomeça a contagem.
        await setValue(card, checked.id, true);
        expect(await runStaleAutomations()).toEqual(none);

        await move(card, "todo");
        await move(card, "doing");
        expect(await runStaleAutomations()).toEqual(none);
        await enteredAgo(card, 6);
        expect((await runStaleAutomations()).notifications).toBe(1);
    });

    it("card criado na coluna conta desde a criação; na lixeira ou em outra coluna, não conta", async () => {
        await rule(stale(30, "todo"), { type: "CHECK", propertyId: checked.id, checked: true });
        const born = board.rows[1].id;
        await prisma.databaseValue.create({ data: { rowId: born, propertyId: board.status.id, value: "todo" } });
        await prisma.databaseRow.update({ where: { id: born }, data: { deletedAt: new Date() } });
        expect(await runStaleAutomations()).toEqual(none);
        await prisma.databaseRow.update({ where: { id: born }, data: { deletedAt: null } });
        expect((await runStaleAutomations()).cards).toBe(1);
        expect([await valueOf(born, checked.id), await valueOf(card, checked.id)]).toEqual([true, null]);
    });

    it("duas regras com dias diferentes agem cada uma no seu dia; no mesmo dia, as duas agem", async () => {
        await rule(stale(3), { type: "SET_OPTION", propertyId: board.status.id, optionId: "todo" });
        await rule(stale(5), { type: "NOTIFY" });
        await enteredAgo(card, 3);
        expect(await runStaleAutomations()).toEqual({ cards: 1, notifications: 0, failed: 0 });
        expect(await valueOf(card, board.status.id)).toBe("todo");

        // A primeira move o card, mas a segunda já esperava por ele no mesmo dia.
        await move(card, "doing");
        await enteredAgo(card, 5);
        expect(await runStaleAutomations()).toEqual({ cards: 1, notifications: 1, failed: 0 });
        expect(await valueOf(card, board.status.id)).toBe("todo");
        // Mover pela automação também recomeça a contagem.
        expect(await runStaleAutomations()).toEqual(none);
    });

    it("duas rotinas ao mesmo tempo agem uma vez só", async () => {
        await rule(stale(2), { type: "NOTIFY" });
        await enteredAgo(card, 2);
        const runs = await Promise.all([runStaleAutomations(), runStaleAutomations()]);
        expect(runs.map((r) => r.failed)).toEqual([0, 0]);
        expect(await prisma.notification.count()).toBe(1);
    });

    it("não mexe no card que alguém está movendo na hora da rotina", async () => {
        await rule(stale(2), { type: "CHECK", propertyId: checked.id, checked: true });
        await enteredAgo(card, 2);
        let routine: ReturnType<typeof runStaleAutomations> | undefined;
        await prisma.$transaction(async (tx) => {
            await tx.databaseValue.update({ where: { rowId_propertyId: { rowId: card, propertyId: board.status.id } }, data: { value: "done" } });
            // A rotina ainda vê o card em Fazendo, e espera a mudança terminar.
            routine = runStaleAutomations();
            await new Promise((r) => setTimeout(r, 300));
        });
        expect(await routine).toEqual({ cards: 1, notifications: 0, failed: 0 });
        expect(await valueOf(card, checked.id)).toBeNull();
        expect(await prisma.automationRun.count()).toBe(0);
    });

    it("confere a condição ao completar os dias, e recusa condição na coluna, coluna que não existe e dias inválidos", async () => {
        const check: AutomationAction = { type: "CHECK", propertyId: checked.id, checked: true };
        expect((await ruleIf(stale(2), [{ type: "HAS", propertyId: board.status.id, valueId: "doing" }], check)).status).toBe(422);
        expect((await rule(stale(2, "nada"), check)).status).toBe(422);
        for (const days of [0, 1.5, 366]) expect((await rule(stale(days), check)).status).toBe(422);

        await ruleIf(stale(2), [{ type: "EMPTY", propertyId: people.id }], check);
        await enteredAgo(card, 2);
        expect((await runStaleAutomations()).cards).toBe(1);
        expect(await valueOf(card, checked.id)).toBeNull();
    });

    it("roda na rotina diária de avisos e atualiza quem está com o quadro aberto", async () => {
        vi.stubEnv("CRON_SECRET", "segredo");
        await rule(stale(1), { type: "CHECK", propertyId: checked.id, checked: true });
        await enteredAgo(card, 1);
        const before = (await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version;
        const res = await cron.GET(new Request("http://localhost/api/cron/avisos", { headers: { authorization: "Bearer segredo" } }));
        expect((await res.json()).stale).toEqual({ cards: 1, notifications: 0, failed: 0 });
        expect((await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version).toBeGreaterThan(before);
    });
});
