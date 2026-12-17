// Recebe as notificações com o app fechado. Não guarda páginas nem arquivos: sem internet, o Planno não abre.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
    let message = {};
    try {
        message = event.data?.json() ?? {};
    } catch {
        // Aviso ilegível: mostra o texto padrão. O navegador exige que todo aviso apareça.
    }
    event.waitUntil(
        self.registration.showNotification(message.title ?? "Litto Planno", {
            body: message.body ?? "Você tem um aviso novo.",
            icon: "/icon-192.png",
            tag: message.tag,
            lang: "pt-BR",
            data: { url: message.url },
        })
    );
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    // Só endereços deste site.
    const url = new URL(event.notification.data?.url ?? "/inicio", self.location.origin);
    const target = url.origin === self.location.origin ? url.href : `${self.location.origin}/inicio`;
    event.waitUntil(open(target));
});

/** Usa a janela do Planno que já estiver aberta, ou abre uma. */
async function open(url) {
    const [client] = await self.clients.matchAll({ type: "window" });
    if (!client) return self.clients.openWindow(url);
    try {
        await client.focus();
        if (client.url !== url) await client.navigate(url);
    } catch {
        await self.clients.openWindow(url);
    }
}
