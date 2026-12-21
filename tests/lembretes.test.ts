import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as events from "@/app/api/calendar/events/route";
import * as event from "@/app/api/calendar/events/[eventId]/route";
import * as notifications from "@/app/api/notifications/route";
import { prisma } from "@/lib/prisma";
import { remindersFor } from "@/lib/reminders";
import { addMember, call, loginAs, makePage, makeUser } from "./helpers";

let ana: Awaited<ReturnType<typeof makeUser>>;
let bruno: Awaited<ReturnType<typeof makeUser>>;

/** Reunião às 14h de Brasília (17h UTC) de 17/12. */
const START = "2026-12-17T17:00:00.000Z";
const at = (iso: string) => vi.setSystemTime(new Date(iso));

const create = (body: Record<string, unknown> = {}) =>
    call(events.POST, { body: { workspaceId: ana.workspace.id, title: "Reunião", startAt: START, remindMinutes: 30, ...body } });
const update = (eventId: string, body: Record<string, unknown>) => call(event.PATCH, { method: "PATCH", params: { eventId }, body });

/** O que o sino da pessoa mostra de lembretes de evento agora. */
async function bell(user: typeof ana.user) {
    loginAs(user);
    const res = await call(notifications.GET, { method: "GET" });
    return (res.json as { type: string; data: Record<string, unknown> }[]).filter((n) => n.type === "EVENT");
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("2026-12-15T12:00:00.000Z");
    ana = await makeUser("Ana");
    bruno = await makeUser("Bruno");
    await addMember(ana.workspace.id, bruno.user);
    loginAs(ana.user);
});

afterEach(() => vi.useRealTimers());

describe("lembrete de evento no sino", () => {
    it("chega na hora pedida, uma vez só, com o evento e a página", async () => {
        const page = await makePage(ana.workspace.id, ana.user, "Lançamento");
        const { json: ev } = await create({ pageId: page.id });

        at("2026-12-17T16:29:00.000Z");
        expect(await bell(ana.user)).toEqual([]);

        at("2026-12-17T16:31:00.000Z");
        const [reminder] = await bell(ana.user);
        expect(reminder.data).toEqual({ eventId: ev.id, body: "Reunião", startAt: START, allDay: false, pageId: page.id, pageTitle: "Lançamento" });

        await bell(ana.user);
        expect(await bell(ana.user)).toHaveLength(1);
    });

    it("por padrão vai só para quem criou; com \"avisar todos\", para os membros do workspace", async () => {
        const carla = await makeUser("Carla");
        await create({ title: "Só minha" });
        await create({ title: "De todos", remindEveryone: true });
        at("2026-12-17T16:45:00.000Z");

        expect((await bell(ana.user)).map((n) => n.data.body).sort()).toEqual(["De todos", "Só minha"]);
        expect((await bell(bruno.user)).map((n) => n.data.body)).toEqual(["De todos"]);
        expect(await bell(carla.user)).toEqual([]);
    });

    it("sem lembrete, ninguém é avisado", async () => {
        await create({ remindMinutes: null, remindEveryone: true });
        at("2026-12-17T16:59:00.000Z");
        expect(await bell(ana.user)).toEqual([]);
        expect(await bell(bruno.user)).toEqual([]);
    });

    it("quem só abre o app depois de o evento terminar não recebe mais o lembrete", async () => {
        await create({ title: "Com fim", endAt: "2026-12-17T18:30:00.000Z" });
        await create({ title: "Sem fim" });
        at("2026-12-17T17:50:00.000Z"); // depois de começar: os dois ainda valem
        expect(await bell(bruno.user)).toEqual([]);
        expect((await bell(ana.user)).map((n) => n.data.body).sort()).toEqual(["Com fim", "Sem fim"]);

        await prisma.notification.deleteMany();
        at("2026-12-17T18:10:00.000Z"); // o sem fim conta como de uma hora
        expect((await bell(ana.user)).map((n) => n.data.body)).toEqual(["Com fim"]);
    });

    it("evento de dia inteiro avisa no dia anterior", async () => {
        await create({ title: "Feriado", allDay: true, startAt: "2026-12-25T03:00:00.000Z", remindMinutes: 1440 });
        at("2026-12-24T02:59:00.000Z");
        expect(await bell(ana.user)).toEqual([]);
        at("2026-12-24T03:00:00.000Z");
        expect((await bell(ana.user))[0].data).toMatchObject({ body: "Feriado", allDay: true });
    });

    it("mudar o horário apaga o lembrete antigo e avisa de novo no horário novo", async () => {
        const { json: ev } = await create();
        at("2026-12-17T16:40:00.000Z");
        expect(await bell(ana.user)).toHaveLength(1);

        loginAs(ana.user);
        await update(ev.id, { startAt: "2026-12-18T17:00:00.000Z" });
        expect(await bell(ana.user)).toEqual([]);

        at("2026-12-18T16:40:00.000Z");
        const [again] = await bell(ana.user);
        expect(again.data.startAt).toBe("2026-12-18T17:00:00.000Z");
    });

    it("mudar só o título mantém o lembrete já enviado, sem voltar a aparecer como novo", async () => {
        const { json: ev } = await create();
        at("2026-12-17T16:40:00.000Z");
        await bell(ana.user);
        await call(notifications.PATCH, { method: "PATCH", body: {} }); // a Ana leu
        loginAs(ana.user);
        await update(ev.id, { title: "Reunião de pauta", color: "green", description: "Pauta" });
        const after = await bell(ana.user);
        expect(after).toHaveLength(1);
        expect((after[0] as unknown as { read: boolean }).read).toBe(true);
    });

    it("excluir o evento apaga os lembretes de todos", async () => {
        const { json: ev } = await create({ remindEveryone: true });
        at("2026-12-17T16:40:00.000Z");
        await bell(ana.user);
        await bell(bruno.user);
        expect(await prisma.notification.count({ where: { type: "EVENT" } })).toBe(2);

        loginAs(ana.user);
        await call(event.DELETE, { method: "DELETE", params: { eventId: ev.id } });
        expect(await prisma.notification.count({ where: { type: "EVENT" } })).toBe(0);
    });

    it("lembrete fora de 0 a 7 dias é recusado", async () => {
        expect((await create({ remindMinutes: -5 })).status).toBe(422);
        expect((await create({ remindMinutes: 7 * 24 * 60 + 1 })).status).toBe(422);
        expect((await create({ remindMinutes: 7 * 24 * 60 })).status).toBe(201);
    });
});

describe("o sino não recalcula os avisos a cada consulta", () => {
    it("recalcula no máximo a cada 10 minutos, e só uma aba por vez", async () => {
        const runs = async () => (await Promise.all([remindersFor(ana.user.id), remindersFor(ana.user.id)])).filter(Boolean).length;
        expect(await runs()).toBe(1);
        at("2026-12-15T12:09:00.000Z");
        expect(await runs()).toBe(0);
        at("2026-12-15T12:10:00.000Z");
        expect(await runs()).toBe(1);
    });

    it("mesmo assim, o lembrete chega no minuto em que vence", async () => {
        await create();
        at("2026-12-17T16:25:00.000Z");
        expect(await bell(ana.user)).toEqual([]);
        at("2026-12-17T16:29:00.000Z");
        expect(await bell(ana.user)).toEqual([]);
        at("2026-12-17T16:30:00.000Z");
        expect(await bell(ana.user)).toHaveLength(1);
    });

    it("evento novo de outra pessoa entra no próximo minuto, sem esperar o recálculo", async () => {
        at("2026-12-17T16:25:00.000Z");
        expect(await bell(bruno.user)).toEqual([]);
        loginAs(ana.user);
        await create({ remindEveryone: true });
        at("2026-12-17T16:31:00.000Z");
        expect(await bell(bruno.user)).toHaveLength(1);
    });

    it("evento adiantado avisa na consulta seguinte, sem esperar o recálculo", async () => {
        const { json: ev } = await create();
        at("2026-12-17T16:25:00.000Z");
        expect(await bell(ana.user)).toEqual([]);
        await update(ev.id, { startAt: "2026-12-17T16:50:00.000Z" });
        at("2026-12-17T16:26:00.000Z");
        expect((await bell(ana.user)).map((n) => n.data.startAt)).toEqual(["2026-12-17T16:50:00.000Z"]);
    });
});
