import { getSchema } from "@tiptap/core";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { StarterKit } from "@tiptap/starter-kit";
import { beforeEach, describe, expect, it } from "vitest";
import * as content from "@/app/api/pages/[pageId]/content/route";
import { replaceChanged } from "@/lib/live-text";
import { prisma } from "@/lib/prisma";
import { addMember, call, loginAs, makePage, makeUser } from "./helpers";

const p = (text: string) => ({ type: "paragraph", ...(text && { content: [{ type: "text", text }] }) });
const doc = (...nodes: object[]) => ({ type: "doc", content: nodes });

describe("rota do texto", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;
    let pageId: string;

    beforeEach(async () => {
        ana = await makeUser("Ana");
        pageId = (await makePage(ana.workspace.id, ana.user)).id;
        loginAs(ana.user);
    });

    const ask = (since: string, editorId = "tela-bia") =>
        call(content.GET, { method: "GET", params: { pageId }, url: `http://localhost/api?${new URLSearchParams({ since, editorId })}` });
    const save = (text: string, version: string | null, editorId = "tela-ana") =>
        call(content.PUT, { method: "PUT", params: { pageId }, body: { content: doc(p(text)), version, editorId } });

    it("devolve o texto só quando outra tela mudou, com quem está escrevendo", async () => {
        expect(await ask("")).toEqual({ status: 204, json: null });
        await save("um", null);
        const first = await ask("");
        expect(first).toMatchObject({ status: 200, json: { content: doc(p("um")), editing: "Ana" } });
        expect((await ask(first.json.version)).status).toBe(204);
        // A própria tela que salvou não recebe de volta o que ela escreveu.
        expect((await ask("", "tela-ana")).status).toBe(204);
    });

    it("quem recebeu o texto novo salva por cima sem conflito; quem não recebeu, não", async () => {
        await save("um", null);
        expect((await save("velho", null, "tela-bia")).status).toBe(409);
        const { version } = (await ask("")).json;
        expect((await save("um dois", version, "tela-bia")).status).toBe(200);
        expect((await ask("", "tela-ana")).json.content).toEqual(doc(p("um dois")));
    });

    it("uma mudança antiga chega sem dizer que alguém está escrevendo", async () => {
        await save("um", null);
        await prisma.$executeRaw`UPDATE blocks SET updated_at = updated_at - interval '1 minute' WHERE page_id = ${pageId}`;
        expect((await ask("")).json).toMatchObject({ content: doc(p("um")), editing: null });
    });

    it("convidado acompanha; quem é de fora ou não entrou, não", async () => {
        const gil = await makeUser("Gil");
        loginAs(gil.user);
        expect((await ask("")).status).toBe(404);
        await addMember(ana.workspace.id, gil.user, "GUEST");
        expect((await ask("")).status).toBe(204);
        loginAs(null);
        expect((await ask("")).status).toBe(401);
    });
});

describe("troca só o que mudou", () => {
    const schema = getSchema([StarterKit, TaskList, TaskItem.configure({ nested: true })]);
    const node = (json: object) => schema.nodeFromJSON(json);
    const list = (type: string, ...items: string[]) => ({ type, content: items.map((i) => ({ type: "listItem", content: [p(i)] })) });
    const tasks = (checked: boolean) => ({ type: "taskList", content: [{ type: "taskItem", attrs: { checked }, content: [p("x")] }] });

    const docs = {
        vazio: doc(p("")),
        curto: doc(p("aa")),
        repetido: doc(p("aaa")),
        doisParagrafos: doc(p("aa"), p("aa")),
        titulo: doc({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "aa" }] }),
        negrito: doc({ type: "paragraph", content: [{ type: "text", text: "aa", marks: [{ type: "bold" }] }] }),
        lista: doc(p("a"), list("bulletList", "um", "dois"), p("fim")),
        numerada: doc(p("a"), list("orderedList", "um", "dois", "três"), p("fim")),
        tarefa: doc(tasks(false)),
        tarefaFeita: doc(tasks(true)),
        citacao: doc({ type: "blockquote", content: [p("aa"), list("bulletList", "um")] }),
    };

    it("de qualquer texto para qualquer outro, o resultado é igual ao que veio do servidor", () => {
        for (const [a, from] of Object.entries(docs))
            for (const [b, to] of Object.entries(docs)) {
                const tr = replaceChanged(EditorState.create({ doc: node(from) }).tr, node(to));
                expect(tr.doc.toJSON(), `${a} → ${b}`).toEqual(node(to).toJSON());
                if (a === b) expect(tr.docChanged).toBe(false);
            }
    });

    it("o cursor continua na mesma palavra quando o texto muda antes ou depois dela", () => {
        const state = EditorState.create({ doc: node(doc(p("começo"), p("meu cursor"), p("fim"))) });
        const withCursor = () => state.tr.setSelection(TextSelection.create(state.doc, 12));
        for (const next of [
            doc(p("começo bem maior"), p("meu cursor"), p("fim")),
            doc(p("meu cursor"), p("fim")),
            doc(p("começo"), p("meu cursor"), p("outro fim"), p("e mais")),
        ]) {
            const { selection } = replaceChanged(withCursor(), node(next));
            expect(selection.$from.parent.textContent).toBe("meu cursor");
            expect(selection.$from.parentOffset).toBe(3);
        }
    });
});
