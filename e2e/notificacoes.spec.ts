import { prisma } from "@/lib/prisma";
import { makePage, makeUser } from "../tests/helpers";
import { expect, login, test } from "./apoio";

test("liga as notificações no Perfil, recebe uma com o app aberto e, ao tocar, vai para a página", async ({ page, context, baseURL }) => {
    const { user, workspace } = await makeUser("Ana Souza");
    const target = await makePage(workspace.id, user, "Metas");
    await context.grantPermissions(["notifications"]);
    // A inscrição de verdade fala com o Google e não existe na janela anônima dos testes. O resto é real.
    await page.addInitScript(() => {
        const bytes = (size: number) => btoa(String.fromCharCode(...new Uint8Array(size).fill(4))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
        let current: object | null = null;
        PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
        PushManager.prototype.subscribe = async (options) => {
            const endpoint = "https://fcm.googleapis.com/fcm/send/teste";
            const key = options!.applicationServerKey as Uint8Array;
            current = {
                endpoint, options: { applicationServerKey: key.buffer }, unsubscribe: async () => { current = null; return true; },
                toJSON: () => ({ endpoint, keys: { p256dh: bytes(65), auth: bytes(16) } }),
            };
            return current as PushSubscription;
        };
    });
    const devices = () => prisma.pushSubscription.count({ where: { userId: user.id } });

    await login(page, user.email);
    await page.goto("/perfil");
    const toggle = page.getByRole("switch", { name: "Notificações neste aparelho" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(await devices()).toBe(1);

    // Entrega como o navegador entregaria.
    const cdp = await context.newCDPSession(page);
    const registered = new Promise<string>((resolve) =>
        cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.deliverPushMessage", {
        origin: baseURL!,
        registrationId: await registered,
        data: JSON.stringify({ title: "Bia mencionou você", body: "Oi @Ana · Metas", url: `/paginas/${target.id}`, tag: "n1" }),
    });
    const shown = () => page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body]));
    await expect.poll(shown).toEqual([["Bia mencionou você", "Oi @Ana · Metas"]]);

    const [worker] = context.serviceWorkers();
    await worker.evaluate(async () => {
        const scope = globalThis as unknown as { registration: ServiceWorkerRegistration; dispatchEvent(e: Event): void };
        // Só um toque de verdade pode trazer a janela para a frente.
        (globalThis as unknown as { WindowClient: { prototype: object } }).WindowClient.prototype = Object.assign(
            (globalThis as unknown as { WindowClient: { prototype: object } }).WindowClient.prototype, { focus: async () => {} });
        const [notification] = await scope.registration.getNotifications();
        const Click = (globalThis as unknown as { NotificationEvent: new (type: string, init: object) => Event }).NotificationEvent;
        scope.dispatchEvent(new Click("notificationclick", { notification }));
    });
    await expect(page).toHaveURL(`/paginas/${target.id}`);

    await page.goto("/perfil");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(await devices()).toBe(0);
});
