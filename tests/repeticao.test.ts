import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as events from "@/app/api/calendar/events/route";
import * as event from "@/app/api/calendar/events/[eventId]/route";
import * as notifications from "@/app/api/notifications/route";
import { prisma } from "@/lib/prisma";
import { occurrences } from "@/lib/recurrence";
import { addMember, call, loginAs, makeUser } from "./helpers";

const d = (iso: string) => new Date(iso);
const starts = (list: { startAt: Date | string }[]) => list.map((o) => new Date(o.startAt).toISOString());

describe("regra de repetição", () => {
    const base = { endAt: null, repeatUntil: null, skipDates: [] };

    it("toda semana, no mesmo horário de Brasília", () => {
        // Quinta, 10h em Brasília (13h UTC).
        const ev = { ...base, startAt: d("2026-12-03T13:00:00Z"), repeat: "WEEKLY" };
        expect(starts(occurrences(ev, d("2026-12-01T00:00:00Z"), d("2026-12-31T23:59:59Z")))).toEqual([
            "2026-12-03T13:00:00.000Z", "2026-12-10T13:00:00.000Z", "2026-12-17T13:00:00.000Z",
            "2026-12-24T13:00:00.000Z", "2026-12-31T13:00:00.000Z",
        ]);
    });

    it("todo mês no dia 31 pula os meses sem dia 31", () => {
        const ev = { ...base, startAt: d("2027-01-31T12:00:00Z"), repeat: "MONTHLY" };
        expect(starts(occurrences(ev, d("2027-01-01T00:00:00Z"), d("2027-06-30T23:59:59Z")))).toEqual([
            "2027-01-31T12:00:00.000Z", "2027-03-31T12:00:00.000Z", "2027-05-31T12:00:00.000Z",
        ]);
    });

    it("todo ano em 29 de fevereiro só acontece nos anos bissextos", () => {
        const ev = { ...base, startAt: d("2028-02-29T12:00:00Z"), repeat: "YEARLY" };
        expect(starts(occurrences(ev, d("2028-01-01T00:00:00Z"), d("2033-12-31T00:00:00Z")))).toEqual([
            "2028-02-29T12:00:00.000Z", "2032-02-29T12:00:00.000Z",
        ]);
    });

    it("todo dia respeita a data final, os dias excluídos e a duração", () => {
        const ev = {
            startAt: d("2026-12-01T13:00:00Z"),
            endAt: d("2026-12-01T14:30:00Z"),
            repeat: "DAILY",
            repeatUntil: d("2026-12-05T02:59:59Z"), // fim do dia 4 em Brasília
            skipDates: [d("2026-12-03T13:00:00Z")],
        };
        const list = occurrences(ev, d("2026-11-01T00:00:00Z"), d("2026-12-31T00:00:00Z"));
        expect(starts(list)).toEqual(["2026-12-01T13:00:00.000Z", "2026-12-02T13:00:00.000Z", "2026-12-04T13:00:00.000Z"]);
        expect(list[2].endAt?.toISOString()).toBe("2026-12-04T14:30:00.000Z");
    });

    it("evento diário antigo, sem fim, não percorre anos inteiros nem passa do período", () => {
        const ev = { ...base, startAt: d("2020-01-01T13:00:00Z"), repeat: "DAILY" };
        const list = occurrences(ev, d("2026-12-10T00:00:00Z"), d("2026-12-12T23:59:59Z"));
        expect(starts(list)).toEqual(["2026-12-10T13:00:00.000Z", "2026-12-11T13:00:00.000Z", "2026-12-12T13:00:00.000Z"]);
    });

    it("evento que não repete aparece uma vez, se começar no período", () => {
        const ev = { ...base, startAt: d("2026-12-10T13:00:00Z"), repeat: null };
        expect(occurrences(ev, d("2026-12-01T00:00:00Z"), d("2026-12-31T00:00:00Z"))).toHaveLength(1);
        expect(occurrences(ev, d("2027-01-01T00:00:00Z"), d("2027-01-31T00:00:00Z"))).toHaveLength(0);
    });
});

describe("eventos que se repetem no calendário", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;

    const create = (body: Record<string, unknown> = {}) =>
        call(events.POST, {
            body: { workspaceId: ana.workspace.id, title: "Daily", startAt: "2026-12-03T13:00:00.000Z", endAt: "2026-12-03T13:30:00.000Z", repeat: "WEEKLY", remindMinutes: null, ...body },
        });
    const update = (eventId: string, body: Record<string, unknown>) => call(event.PATCH, { method: "PATCH", params: { eventId }, body });
    const month = (from = "2026-12-01T03:00:00.000Z", to = "2027-01-01T02:59:59.000Z") =>
        call(events.GET, { method: "GET", url: `http://localhost/api/calendar/events?${new URLSearchParams({ workspaceId: ana.workspace.id, from, to })}` });

    beforeEach(async () => {
        ana = await makeUser("Ana");
        loginAs(ana.user);
    });

    it("o mês mostra cada vez que o evento acontece, inclusive o que começou em meses anteriores", async () => {
        const { json: ev } = await create({ startAt: "2026-10-01T13:00:00.000Z", endAt: "2026-10-01T13:30:00.000Z" });
        const res = await month();
        expect(res.status).toBe(200);
        expect(starts(res.json)).toEqual([
            "2026-12-03T13:00:00.000Z", "2026-12-10T13:00:00.000Z", "2026-12-17T13:00:00.000Z",
            "2026-12-24T13:00:00.000Z", "2026-12-31T13:00:00.000Z",
        ]);
        expect(res.json[1]).toMatchObject({ id: ev.id, endAt: "2026-12-10T13:30:00.000Z", occurrence: "2026-12-10T13:00:00.000Z", seriesStartAt: "2026-10-01T13:00:00.000Z" });
    });

    it("com data final, para nela; e não aparece nos meses depois", async () => {
        await create({ repeatUntil: "2026-12-18T02:59:59.999Z" });
        expect(starts((await month()).json)).toEqual(["2026-12-03T13:00:00.000Z", "2026-12-10T13:00:00.000Z", "2026-12-17T13:00:00.000Z"]);
        expect((await month("2027-01-01T03:00:00.000Z", "2027-02-01T02:59:59.000Z")).json).toEqual([]);
    });

    it("data final antes do início é recusada", async () => {
        expect((await create({ repeatUntil: "2026-12-01T00:00:00.000Z" })).status).toBe(422);
        const { json: ev } = await create();
        expect((await update(ev.id, { repeatUntil: "2026-12-01T00:00:00.000Z" })).status).toBe(422);
    });

    it("excluir só um dia tira aquela vez e mantém as outras", async () => {
        const { json: ev } = await create();
        const res = await update(ev.id, { skipOccurrence: "2026-12-10T13:00:00.000Z" });
        expect(res.status).toBe(200);
        expect(starts((await month()).json)).not.toContain("2026-12-10T13:00:00.000Z");
        expect((await month()).json).toHaveLength(4);
    });

    it("não exclui um dia que não é repetição do evento", async () => {
        const { json: ev } = await create();
        expect((await update(ev.id, { skipOccurrence: "2026-12-11T13:00:00.000Z" })).status).toBe(404);
        const { json: single } = await create({ repeat: null });
        expect((await update(single.id, { skipOccurrence: "2026-12-03T13:00:00.000Z" })).status).toBe(404);
    });

    it("mudar o horário leva junto os dias excluídos", async () => {
        const { json: ev } = await create();
        await update(ev.id, { skipOccurrence: "2026-12-10T13:00:00.000Z" });
        // Das 10h para as 11h, em todas as semanas.
        await update(ev.id, { startAt: "2026-12-03T14:00:00.000Z", endAt: "2026-12-03T14:30:00.000Z" });
        expect(starts((await month()).json)).toEqual([
            "2026-12-03T14:00:00.000Z", "2026-12-17T14:00:00.000Z", "2026-12-24T14:00:00.000Z", "2026-12-31T14:00:00.000Z",
        ]);
    });

    it("deixar de repetir volta a ser um evento só, sem data final nem dias excluídos", async () => {
        const { json: ev } = await create({ repeatUntil: "2027-03-01T00:00:00.000Z" });
        await update(ev.id, { skipOccurrence: "2026-12-10T13:00:00.000Z" });
        const res = await update(ev.id, { repeat: null });
        expect(res.json).toMatchObject({ repeat: null, repeatUntil: null, skipDates: [] });
        expect((await month()).json).toHaveLength(1);
    });

    it("repetição desconhecida é recusada", async () => {
        expect((await create({ repeat: "HOURLY" })).status).toBe(422);
    });
});

describe("lembrete de evento que se repete", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>;

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(d("2026-12-01T12:00:00Z"));
        ana = await makeUser("Ana");
        const bruno = await makeUser("Bruno");
        await addMember(ana.workspace.id, bruno.user);
        loginAs(ana.user);
    });
    afterEach(() => vi.useRealTimers());

    const bell = async () =>
        ((await call(notifications.GET, { method: "GET" })).json as { type: string; data: { startAt: string } }[]).filter((n) => n.type === "EVENT");

    it("avisa a cada semana, cada vez com o seu horário", async () => {
        await call(events.POST, {
            body: { workspaceId: ana.workspace.id, title: "Daily", startAt: "2026-10-01T13:00:00.000Z", repeat: "WEEKLY", remindMinutes: 30 },
        });
        vi.setSystemTime(d("2026-12-03T12:40:00Z"));
        expect((await bell()).map((n) => n.data.startAt)).toEqual(["2026-12-03T13:00:00.000Z"]);

        vi.setSystemTime(d("2026-12-10T12:40:00Z"));
        expect((await bell()).map((n) => n.data.startAt).sort()).toEqual(["2026-12-03T13:00:00.000Z", "2026-12-10T13:00:00.000Z"]);
    });

    it("excluir só um dia apaga o lembrete daquele dia e não avisa mais dele", async () => {
        const { json: ev } = await call(events.POST, {
            body: { workspaceId: ana.workspace.id, title: "Daily", startAt: "2026-12-03T13:00:00.000Z", repeat: "WEEKLY", remindMinutes: 30 },
        });
        vi.setSystemTime(d("2026-12-03T12:40:00Z"));
        expect(await bell()).toHaveLength(1);

        await call(event.PATCH, { method: "PATCH", params: { eventId: ev.id }, body: { skipOccurrence: "2026-12-03T13:00:00.000Z" } });
        expect(await bell()).toEqual([]);
        expect(await prisma.notification.count({ where: { type: "EVENT" } })).toBe(0);
    });
});
