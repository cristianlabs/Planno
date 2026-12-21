import { beforeEach, describe, expect, it } from "vitest";
import * as live from "@/app/api/live/route";
import * as content from "@/app/api/pages/[pageId]/content/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import * as pages from "@/app/api/pages/route";
import * as database from "@/app/api/databases/[dbId]/route";
import * as notifications from "@/app/api/notifications/route";
import { commentsVersion } from "@/lib/comments-version";
import type { LiveQuestion } from "@/lib/live";
import { prisma } from "@/lib/prisma";
import { call, loginAs, makeBoard, makePage, makeUser } from "./helpers";

/** As perguntas "mudou algo?" das telas abertas, todas num pedido só (/api/live). */
describe("perguntas ao vivo", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let page: Awaited<ReturnType<typeof makePage>>;
    let board: Awaited<ReturnType<typeof makeBoard>>;

    const askAll = async (questions: LiveQuestion[]) => {
        const res = await call(live.POST, { body: { questions } });
        return res.status === 200 ? (res.json as { answers: (boolean | null)[] }).answers : res.status;
    };
    const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        page = await makePage(ana.workspace.id, ana.user, "Plano");
        board = await makeBoard(ana.workspace.id, ana.user, 2);
        loginAs(ana.user);
    });

    it("responde se cada parte mudou, na ordem das perguntas", async () => {
        await call(content.PUT, { method: "PUT", params: { pageId: page.id }, body: { content: doc("oi"), version: null, editorId: "aba-1" } });
        const text = (await call(content.GET, { method: "GET", params: { pageId: page.id }, url: "http://localhost/api" })).json as { version: string };
        const list = await pages.GET(new Request(`http://localhost/api/pages?workspaceId=${ana.workspace.id}`));
        const listVersion = list.headers.get("X-List-Version")!;
        const boardVersion = String((await prisma.database.findUniqueOrThrow({ where: { id: board.db.id } })).version);

        const same: LiveQuestion[] = [
            { kind: "content", pageId: page.id, since: text.version, editorId: "aba-2" },
            { kind: "header", pageId: page.id, title: "Plano", icon: null },
            { kind: "comments", pageId: page.id, since: commentsVersion(0, null) },
            { kind: "pages", workspaceId: ana.workspace.id, since: listVersion },
            { kind: "board", dbId: board.db.id, since: boardVersion },
        ];
        expect(await askAll(same)).toEqual([false, false, false, false, false]);

        // Outra aba salva o texto, alguém comenta, renomeia a página e mexe no quadro.
        await call(content.PUT, { method: "PUT", params: { pageId: page.id }, body: { content: doc("tchau"), version: text.version, editorId: "aba-1" } });
        await call(comments.POST, { params: { pageId: page.id }, body: { body: "Olá" } });
        await prisma.page.update({ where: { id: page.id }, data: { title: "Plano novo" } });
        await prisma.database.update({ where: { id: board.db.id }, data: { version: { increment: 1 } } });
        expect(await askAll(same)).toEqual([true, true, true, true, true]);

        // A mudança da própria aba não conta como novidade.
        expect(await askAll([{ ...same[0], editorId: "aba-1" } as LiveQuestion])).toEqual([false]);
        // E a rota de sempre continua respondendo igual.
        const viaRoute = await database.GET(new Request(`http://localhost/api?since=${boardVersion}`), { params: Promise.resolve({ dbId: board.db.id }) });
        expect(viaRoute.status).toBe(200);
    });

    it("não conta nada de workspaces dos outros", async () => {
        const bia = await makeUser("Bia");
        const hers = await makePage(bia.workspace.id, bia.user, "Segredo");
        const herBoard = await makeBoard(bia.workspace.id, bia.user);
        expect(
            await askAll([
                { kind: "header", pageId: hers.id, title: "x", icon: null },
                { kind: "content", pageId: hers.id, since: "", editorId: "" },
                { kind: "comments", pageId: hers.id, since: "" },
                { kind: "pages", workspaceId: bia.workspace.id, since: "" },
                { kind: "board", dbId: herBoard.db.id, since: "0" },
                { kind: "header", pageId: page.id, title: "Plano", icon: null },
            ])
        ).toEqual([null, null, null, null, null, false]);
    });

    it("recusa sem sessão, pergunta desconhecida e perguntas demais", async () => {
        const one: LiveQuestion = { kind: "header", pageId: page.id, title: "Plano", icon: null };
        expect(await askAll(Array(11).fill(one))).toBe(422);
        expect(await askAll([{ kind: "senha" } as unknown as LiveQuestion])).toBe(422);
        loginAs(null);
        expect(await askAll([one])).toBe(401);
    });

    it("diz quando o sino tem aviso novo, lido em outra aba ou lembrete para criar", async () => {
        const bell = async () => {
            const res = await notifications.GET();
            return { list: (await res.json()) as unknown[], version: res.headers.get("X-Notifications-Version")! };
        };
        const first = await bell();
        expect(first.list).toEqual([]);
        expect(await askAll([{ kind: "notifications", since: first.version }])).toEqual([false]);

        // Um aviso novo para a Ana muda a resposta; um para a Bia, não.
        const bia = await makeUser("Bia");
        await prisma.notification.create({ data: { userId: bia.user.id, type: "MENTION", data: {} } });
        expect(await askAll([{ kind: "notifications", since: first.version }])).toEqual([false]);
        const created = await prisma.notification.create({ data: { userId: ana.user.id, type: "MENTION", data: {} } });
        expect(await askAll([{ kind: "notifications", since: first.version }])).toEqual([true]);

        const second = await bell();
        expect(second.list).toHaveLength(1);
        expect(await askAll([{ kind: "notifications", since: second.version }])).toEqual([false]);

        // Marcado como lido em outra aba.
        await prisma.notification.update({ where: { id: created.id }, data: { read: true } });
        expect(await askAll([{ kind: "notifications", since: second.version }])).toEqual([true]);
        const third = await bell();

        // Chegou a hora de um lembrete: a tela busca a lista, e a rota do sino cria os avisos.
        await prisma.user.update({ where: { id: ana.user.id }, data: { remindersCheckAt: new Date(Date.now() - 1000) } });
        expect(await askAll([{ kind: "notifications", since: third.version }])).toEqual([true]);
        await bell();
        expect(await askAll([{ kind: "notifications", since: (await bell()).version }])).toEqual([false]);
    });
});
