import { beforeEach, expect, it } from "vitest";
import * as page from "@/app/api/pages/[pageId]/route";
import * as pages from "@/app/api/pages/route";
import { usePagesStore, type PageItem } from "@/stores/pages";
import { addMember, loginAs, makePage, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let bia: Awaited<ReturnType<typeof makeUser>>;
let pageId: string;

beforeEach(async () => {
    ana = await makeUser("Ana");
    bia = await makeUser("Bia");
    await addMember(ana.workspace.id, bia.user);
    pageId = (await makePage(ana.workspace.id, ana.user)).id;
    loginAs(ana.user);
});

async function ask(since = "") {
    const res = await pages.GET(new Request(`http://localhost/api?${new URLSearchParams({ workspaceId: ana.workspace.id, since })}`));
    const text = await res.text();
    return { status: res.status, version: res.headers.get("X-List-Version") ?? "", list: (text ? JSON.parse(text) : null) as PageItem[] };
}
const patch = (body: object) =>
    page.PATCH(new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ pageId }) });

it("só devolve a lista quando alguma página mudou", async () => {
    let { version } = await ask();
    expect(await ask(version)).toEqual({ status: 204, version: "", list: null });

    for (const change of [{ title: "Outro nome" }, { icon: "🚀" }, { archived: true }, { deleted: true }]) {
        await patch(change);
        const next = await ask(version);
        expect(next.list[0]).toMatchObject(change);
        version = next.version;
        expect((await ask(version)).status).toBe(204);
    }

    await makePage(ana.workspace.id, bia.user);
    expect((await ask(version)).list).toHaveLength(2);
});

it("o favorito de uma pessoa não muda a lista da outra", async () => {
    const { version } = await ask();
    loginAs(bia.user);
    await patch({ favorite: true });
    expect((await ask(version)).list[0].favorite).toBe(true);
    loginAs(ana.user);
    expect((await ask(version)).status).toBe(204);
});

it("uma página criada aqui que já chegou ao vivo não aparece duas vezes", async () => {
    const { list } = await ask();
    usePagesStore.getState().setPages(list);
    usePagesStore.getState().addPage(list[0]);
    expect(usePagesStore.getState().pages).toHaveLength(1);
});
