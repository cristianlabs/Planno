import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as avisos from "@/app/api/cron/avisos/route";
import * as resumo from "@/app/api/cron/resumo-semanal/route";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { deliver } from "@/lib/push-service";
import { makeBoard, makeUser, mails } from "./helpers";
import { state } from "./state";

/** Relógio da rotina: cada envio "leva" 10 segundos, então o tempo de 40 s acaba no meio. */
let clock = 0;
const calls: string[] = [];

/** N pessoas, cada uma com um card dela vencendo hoje e um aparelho com as notificações ligadas. */
async function people(n: number) {
    for (let i = 0; i < n; i++) {
        const { user, workspace } = await makeUser(`Pessoa ${i}`);
        const b = await makeBoard(workspace.id, user, 1);
        const person = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Responsável", type: "PERSON", order: 2 } });
        const date = await prisma.databaseProperty.create({ data: { databaseId: b.db.id, name: "Prazo", type: "DATE", order: 3 } });
        await prisma.databaseValue.createMany({
            data: [{ rowId: b.rows[0].id, propertyId: person.id, value: [user.id] }, { rowId: b.rows[0].id, propertyId: date.id, value: "2026-12-07" }],
        });
        await prisma.pushSubscription.create({ data: { userId: user.id, endpoint: `https://fcm.googleapis.com/fcm/send/p${i}`, p256dh: "k", auth: "a" } });
    }
}

/** O disparo do agendador, e depois as rodadas que a rotina pede a si mesma, até não sobrar nada. */
async function fire(route: { GET: (req: Request) => Promise<Response> }, path: string, secret = "segredo") {
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        calls.push(`${url.pathname}${url.search}`);
        return route.GET(new Request(url, init));
    });
    const res = await route.GET(new Request(`http://localhost${path}`, { headers: { authorization: `Bearer ${secret}` } }));
    while (state.pending.length) await Promise.all(state.pending.splice(0));
    return { status: res.status, json: await res.json() };
}

beforeEach(() => {
    clock = 0;
    calls.length = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T11:00:00Z")); // segunda, 8h em Brasília
    vi.stubEnv("CRON_SECRET", "segredo");
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("rotina que não cabe no tempo de um pedido", () => {
    it("resumo semanal: manda 5 e-mails por vez e continua sozinho até todos receberem, uma vez cada", async () => {
        await people(12);
        vi.mocked(sendMail).mockImplementation(async (mail) => {
            clock += 10_000;
            state.mails.push(mail);
        });

        const first = await fire(resumo, "/api/cron/resumo-semanal");
        expect(first.json).toEqual({ sent: 5, nothingToSend: 0, failed: 0, continues: true });
        expect(calls.map((c) => c.split("&rodada=")[1])).toEqual(["1", "2"]);
        expect(calls.every((c) => c.startsWith("/api/cron/resumo-semanal?depois="))).toBe(true);

        const to = mails().map((m) => m.to).sort();
        expect(to).toHaveLength(12);
        expect(new Set(to).size).toBe(12);
    });

    it("avisos no celular: 10 pessoas por vez, e cada uma recebe o aviso do prazo uma vez", async () => {
        await people(25);
        vi.mocked(deliver).mockImplementation(async ({ endpoint }, payload) => {
            clock += 5_000;
            state.pushes.push({ endpoint, message: JSON.parse(payload as string) });
            return undefined as never;
        });

        const first = await fire(avisos, "/api/cron/avisos");
        expect(first.json).toEqual({ people: 10, created: 10, failed: 0, continues: true });
        expect(calls).toHaveLength(2);

        const endpoints = state.pushes.map((p) => p.endpoint);
        expect(endpoints).toHaveLength(25);
        expect(new Set(endpoints).size).toBe(25);
        expect(await prisma.notification.count({ where: { type: "DUE" } })).toBe(25);
    });

    it("cabendo no tempo, não chama a si mesma", async () => {
        await people(3);
        expect((await fire(resumo, "/api/cron/resumo-semanal")).json).toEqual({ sent: 3, nothingToSend: 0, failed: 0, continues: false });
        expect(calls).toEqual([]);
    });

    it("as rodadas seguintes também só entram com o segredo", async () => {
        const res = await resumo.GET(new Request("http://localhost/api/cron/resumo-semanal?depois=x&rodada=1", { headers: { authorization: "Bearer errado" } }));
        expect(res.status).toBe(401);
        expect(state.pending).toEqual([]);
    });
});
