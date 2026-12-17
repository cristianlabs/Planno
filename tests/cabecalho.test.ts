import { beforeEach, expect, it } from "vitest";
import * as header from "@/app/api/pages/[pageId]/header/route";
import * as page from "@/app/api/pages/[pageId]/route";
import { addMember, call, loginAs, makePage, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let pageId: string;

beforeEach(async () => {
    ana = await makeUser("Ana");
    pageId = (await makePage(ana.workspace.id, ana.user)).id;
    loginAs(ana.user);
});

const ask = () => call(header.GET, { method: "GET", params: { pageId } });

it("devolve só o título e o ícone, já com a última mudança", async () => {
    await call(page.PATCH, { method: "PATCH", params: { pageId }, body: { title: "Novo nome", icon: "🚀" } });
    expect(await ask()).toEqual({ status: 200, json: { title: "Novo nome", icon: "🚀" } });
    await call(page.PATCH, { method: "PATCH", params: { pageId }, body: { icon: null } });
    expect((await ask()).json).toEqual({ title: "Novo nome", icon: null });
});

it("convidado acompanha; quem é de fora ou não entrou, não", async () => {
    const gil = await makeUser("Gil");
    loginAs(gil.user);
    expect((await ask()).status).toBe(404);
    await addMember(ana.workspace.id, gil.user, "GUEST");
    expect((await ask()).status).toBe(200);
    loginAs(null);
    expect((await ask()).status).toBe(401);
});
