import { createECDH, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateRequestDetails } from "web-push";
import * as push from "@/app/api/push/route";
import * as pushTest from "@/app/api/push/teste/route";
import * as cron from "@/app/api/cron/avisos/route";
import * as notifications from "@/app/api/notifications/route";
import * as comments from "@/app/api/pages/[pageId]/comments/route";
import * as values from "@/app/api/databases/[dbId]/values/route";
import * as users from "@/app/api/users/[userId]/route";
import { pushMessage } from "@/lib/push";
import { pushKeys, pushOptions } from "@/lib/push-service";
import { prisma } from "@/lib/prisma";
import { addMember, call, flushAfter, loginAs, makeBoard, makePage, makeUser, PASSWORD } from "./helpers";
import { state } from "./state";

type Account = Awaited<ReturnType<typeof makeUser>>;

/** Chaves como as que um navegador gera. */
function deviceKeys() {
    const curve = createECDH("prime256v1");
    curve.generateKeys();
    return { p256dh: curve.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };
}
const address = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const subscribe = (name: string, extra: object = {}) =>
    call(push.POST, { body: { endpoint: address(name), keys: deviceKeys(), ...extra } });
const devices = async (userId: string) =>
    (await prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((s) => s.endpoint.split("/").at(-1));
const pushed = () => state.pushes.map((p) => [p.endpoint.split("/").at(-1), p.message.title, p.message.body]);

let ana: Account;
let bia: Account;
beforeEach(async () => {
    ana = await makeUser("Ana");
    bia = await makeUser("Bia");
    await addMember(ana.workspace.id, bia.user);
});

describe("aparelhos", () => {
    it("liga, confirma sem repetir, troca de endereço e desliga", async () => {
        loginAs(ana.user);
        expect((await subscribe("a1")).status).toBe(201);
        expect((await subscribe("a1")).status).toBe(201);
        expect(await devices(ana.user.id)).toEqual(["a1"]);
        await subscribe("a2", { replaces: address("a1") });
        expect(await devices(ana.user.id)).toEqual(["a2"]);
        await call(push.DELETE, { method: "DELETE", body: { endpoint: address("a2") } });
        expect(await devices(ana.user.id)).toEqual([]);
    });

    it("o aparelho passa para quem entrou nele, e ninguém desliga o de outra pessoa", async () => {
        loginAs(ana.user);
        await subscribe("tablet");
        loginAs(bia.user);
        await call(push.DELETE, { method: "DELETE", body: { endpoint: address("tablet") } });
        expect(await devices(ana.user.id)).toEqual(["tablet"]);
        await subscribe("tablet");
        expect(await devices(ana.user.id)).toEqual([]);
        expect(await devices(bia.user.id)).toEqual(["tablet"]);
    });

    it("guarda os 10 mais recentes", async () => {
        loginAs(ana.user);
        for (let i = 0; i < 12; i++) await subscribe(`n${i}`);
        expect((await devices(ana.user.id)).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `n${i + 2}`).sort());
    });

    it("recusa quem não entrou, chaves erradas e endereços que não são de um serviço de notificações", async () => {
        expect((await subscribe("a1")).status).toBe(401);
        expect((await call(push.GET, { method: "GET" })).status).toBe(401);
        loginAs(ana.user);
        for (const endpoint of [
            "http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://postgres:5432/",
            "https://fcm.googleapis.com.exemplo.com/x", "https://fcm.googleapis.com:8443/x", "https://exemplo.com/fcm.googleapis.com", "texto",
        ]) expect((await call(push.POST, { body: { endpoint, keys: deviceKeys() } })).status, endpoint).toBe(422);
        for (const endpoint of [
            "https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-par02p.notify.windows.com/w/?token=abc",
        ]) expect((await call(push.POST, { body: { endpoint, keys: deviceKeys() } })).status, endpoint).toBe(201);
        expect((await call(push.POST, { body: { endpoint: address("x"), keys: { p256dh: "curta", auth: "curta" } } })).status).toBe(422);
    });

    it("trocar a senha desliga todos os aparelhos", async () => {
        loginAs(ana.user);
        await subscribe("a1");
        const res = await call(users.PATCH, { method: "PATCH", params: { userId: ana.user.id }, body: { currentPassword: PASSWORD, newPassword: "OutraSenha9" } });
        expect(res.status).toBe(200);
        expect(await devices(ana.user.id)).toEqual([]);
    });

    it("o teste vai só para o aparelho pedido, e diz quando o serviço recusou", async () => {
        loginAs(ana.user);
        await subscribe("a1");
        await subscribe("a2");
        const test = (name: string) => call(pushTest.POST, { body: { endpoint: address(name) } });
        expect((await test("a2")).status).toBe(200);
        expect(pushed()).toEqual([["a2", "Tudo certo!", expect.any(String)]]);
        state.refusedPushes.set(address("a1"), 403);
        expect((await test("a1")).status).toBe(502);
        loginAs(bia.user);
        expect((await test("a2")).status).toBe(404);
    });
});

describe("envio", () => {
    it("menção chega a todos os aparelhos da pessoa, e não ao de quem escreveu", async () => {
        loginAs(ana.user);
        await subscribe("ana");
        loginAs(bia.user);
        await subscribe("b1");
        await subscribe("b2");
        loginAs(ana.user);
        const page = await makePage(ana.workspace.id, ana.user, "Metas");
        const res = await call(comments.POST, { params: { pageId: page.id }, body: { body: "Oi @Bia", mentionIds: [bia.user.id] } });
        expect(res.status).toBe(201);
        expect(res.json.body).toBe("Oi @Bia");
        await flushAfter();
        expect(pushed().sort()).toEqual([["b1", "Ana mencionou você", "Oi @Bia · Metas"], ["b2", "Ana mencionou você", "Oi @Bia · Metas"]]);
        expect(state.pushes[0].message.url).toBe(`/paginas/${page.id}`);
    });

    it("card atribuído avisa uma vez e abre o card", async () => {
        loginAs(bia.user);
        await subscribe("b1");
        loginAs(ana.user);
        const board = await makeBoard(ana.workspace.id, ana.user, 1);
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        const assign = (value: string[]) =>
            call(values.PUT, { method: "PUT", params: { dbId: board.db.id }, body: { rowId: board.rows[0].id, propertyId: person.id, value } });
        await assign([bia.user.id]);
        await assign([bia.user.id, ana.user.id]);
        await flushAfter();
        expect(pushed()).toEqual([["b1", "Ana atribuiu um card a você", "Card 0 · Quadro"]]);
        expect(state.pushes[0].message.url).toBe(`/paginas/${board.page.id}?card=${board.rows[0].id}`);
    });

    it("esquece o aparelho que não existe mais, e mantém o que falhou por outro motivo", async () => {
        loginAs(bia.user);
        for (const name of ["sumiu", "falhou", "ok"]) await subscribe(name);
        state.refusedPushes.set(address("sumiu"), 410);
        state.refusedPushes.set(address("falhou"), 500);
        loginAs(ana.user);
        const page = await makePage(ana.workspace.id, ana.user);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        await call(comments.POST, { params: { pageId: page.id }, body: { body: "Oi", mentionIds: [bia.user.id] } });
        await flushAfter();
        // O endereço do aparelho não vai para o log.
        expect(JSON.stringify(log.mock.calls)).not.toContain("fcm.googleapis.com");
        log.mockRestore();
        expect(pushed().map((p) => p[0])).toEqual(["ok"]);
        expect(await devices(bia.user.id)).toEqual(["falhou", "ok"]);
    });
});

describe("agendador de prazos e eventos", () => {
    const fire = async (secret = "segredo") => {
        const res = await cron.GET(new Request("http://localhost/api/cron/avisos", { headers: { authorization: `Bearer ${secret}` } }));
        return { status: res.status, json: await res.json() };
    };
    /** Horário de Brasília. */
    const at = (time: string) => vi.setSystemTime(new Date(`2026-12-10T${time}:00-03:00`));

    async function dueCards(due: string[]) {
        const board = await makeBoard(ana.workspace.id, ana.user, due.length);
        const person = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        const date = await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Prazo", type: "DATE", order: 3 } });
        await prisma.databaseValue.createMany({
            data: due.flatMap((value, i) => [
                { rowId: board.rows[i].id, propertyId: person.id, value: [bia.user.id] },
                { rowId: board.rows[i].id, propertyId: date.id, value },
            ]),
        });
    }
    const event = (title: string, start: string, data: object = {}) =>
        prisma.calendarEvent.create({
            data: { title, startAt: new Date(`2026-12-${start}:00-03:00`), remindMinutes: 30, remindEveryone: true, workspaceId: ana.workspace.id, createdById: ana.user.id, ...data },
        });

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.stubEnv("CRON_SECRET", "segredo");
        at("08:00");
        loginAs(bia.user);
        await subscribe("bia");
        loginAs(null);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    it("só o agendador entra", async () => {
        expect((await fire("errado")).status).toBe(401);
        vi.stubEnv("CRON_SECRET", "");
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        expect((await fire("")).status).toBe(503);
        log.mockRestore();
    });

    it("avisa do prazo uma vez só, a partir das 8h, e o sino não repete", async () => {
        await dueCards(["2026-12-10", "2026-12-11", "2026-12-20"]);
        at("00:05");
        expect((await fire()).json).toEqual({ people: 1, created: 0, failed: 0, continues: false });
        at("08:00");
        expect((await fire()).json.created).toBe(2);
        await fire();
        loginAs(bia.user);
        const bell = await call(notifications.GET, { method: "GET" });
        await flushAfter();
        expect(bell.json).toHaveLength(2);
        expect(pushed().sort()).toEqual([["bia", "Card 0", "vence hoje · Quadro"], ["bia", "Card 1", "vence amanhã · Quadro"]]);
    });

    it("muitos prazos no mesmo momento viram uma notificação", async () => {
        await dueCards(Array(5).fill("2026-12-10"));
        await fire();
        expect(pushed()).toEqual([["bia", "5 cards com prazo", expect.any(String)]]);
        expect(state.pushes[0].message.url).toBe("/tarefas");
    });

    it("lembrete de evento sai na hora pedida; o de dia inteiro espera a manhã", async () => {
        await event("Reunião", "10T09:00");
        await event("Feriado", "10T00:00", { allDay: true, remindMinutes: 0, endAt: new Date("2026-12-10T23:59:00-03:00") });
        at("00:05");
        await fire();
        expect(pushed()).toEqual([]);
        at("08:30");
        await fire();
        await fire();
        expect(pushed().sort()).toEqual([["bia", "Feriado", "é hoje"], ["bia", "Reunião", "começa às 09:00"]]);
    });

    it("quem não ligou em nenhum aparelho não é consultado, e o sino continua criando os avisos", async () => {
        await prisma.pushSubscription.deleteMany();
        await dueCards(["2026-12-10"]);
        expect((await fire()).json.people).toBe(0);
        loginAs(bia.user);
        expect((await call(notifications.GET, { method: "GET" })).json).toHaveLength(1);
    });
});

describe("chaves e texto", () => {
    it("as chaves saem sempre iguais do AUTH_SECRET e servem para cifrar e assinar de verdade", () => {
        expect(pushKeys()).toEqual(pushKeys());
        const request = generateRequestDetails({ endpoint: address("x"), keys: deviceKeys() }, "Olá", pushOptions());
        expect(String(request.headers.Authorization)).toContain(`k=${pushKeys().publicKey}`);
        expect(request.body!.toString()).not.toContain("Olá");
        const before = pushKeys().publicKey;
        vi.stubEnv("AUTH_SECRET", "outro");
        expect(pushKeys().publicKey).not.toBe(before);
        vi.unstubAllEnvs();
    });

    it("corta textos longos, para caber numa notificação", () => {
        const message = pushMessage({ id: "n", userId: "u", type: "MENTION", data: { authorName: "Ana", body: "a".repeat(5000), pageId: "p" } });
        expect(message.body.length).toBe(160);
    });
});
