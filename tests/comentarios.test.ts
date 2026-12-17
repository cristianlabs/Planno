import { beforeEach, expect, it } from "vitest";
import * as comment from "@/app/api/comments/[commentId]/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import { commentsVersion } from "@/lib/comments-version";
import { addMember, call, loginAs, makeBoard, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let board: Awaited<ReturnType<typeof makeBoard>>;

beforeEach(async () => {
    ana = await makeUser("Ana");
    board = await makeBoard(ana.workspace.id, ana.user, 1);
    loginAs(ana.user);
});

const ask = (since?: string) =>
    call(comments.GET, { method: "GET", params: { pageId: board.page.id }, url: `http://localhost/api${since === undefined ? "" : `?since=${since}`}` });
const send = (body: string, rowId: string | null = null) => call(comments.POST, { params: { pageId: board.page.id }, body: { body, rowId } });
const remove = (commentId: string) => call(comment.DELETE, { method: "DELETE", params: { commentId } });
/** A versão que a tela calcula com a lista que tem. */
const versionOf = (list: { createdAt: string }[]) => commentsVersion(list.length, list.at(-1)?.createdAt);

it("só devolve os comentários da página quando algum entrou ou saiu", async () => {
    const empty = versionOf((await ask()).json);
    expect(await ask(empty)).toEqual({ status: 204, json: null });

    const first = (await send("Um")).json;
    const one = await ask(empty);
    expect(one).toMatchObject({ status: 200, json: [{ body: "Um" }] });
    expect((await ask(versionOf(one.json))).status).toBe(204);

    // Entrou um e saiu outro: a quantidade é a mesma, mas a lista não.
    await new Promise((r) => setTimeout(r, 5));
    const second = (await send("Dois")).json;
    await remove(first.id);
    const two = await ask(versionOf(one.json));
    expect(two).toMatchObject({ status: 200, json: [{ body: "Dois" }] });

    await remove(second.id);
    expect(await ask(versionOf(two.json))).toEqual({ status: 200, json: [] });
});

it("comentário num card não conta como mudança na página", async () => {
    const empty = versionOf([]);
    expect((await send("No card", board.rows[0].id)).status).toBe(201);
    expect((await ask(empty)).status).toBe(204);
});

it("convidado acompanha; quem é de fora ou não entrou, não, mesmo acertando a versão", async () => {
    const gil = await makeUser("Gil");
    loginAs(gil.user);
    expect((await ask(versionOf([]))).status).toBe(404);
    await addMember(ana.workspace.id, gil.user, "GUEST");
    expect((await ask(versionOf([]))).status).toBe(204);
    loginAs(null);
    expect((await ask(versionOf([]))).status).toBe(401);
});
