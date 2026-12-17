/** Notificações neste aparelho, do lado do navegador. */

/** Quem ligou as notificações neste navegador. Outra pessoa que entrar nele não recebe nada até ligar também. */
const OWNER_KEY = "planno-notificacoes";

/**
 * "install": iPhone ou iPad no navegador, onde só funciona com o app na tela de início.
 * "blocked": a pessoa recusou a permissão, e só ela pode mudar isso nos ajustes.
 */
export type PushState = "unsupported" | "install" | "blocked" | "off" | "on";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

const owner = () => {
    try {
        return localStorage.getItem(OWNER_KEY);
    } catch {
        return null; // Navegação que bloqueia o armazenamento.
    }
};

export function pushState(userId: string): PushState {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isApple() ? "install" : "unsupported";
    if (Notification.permission === "denied") return "blocked";
    return Notification.permission === "granted" && owner() === userId ? "on" : "off";
}

const register = async () => {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    return navigator.serviceWorker.ready;
};

async function request(method: string, path: string, body?: unknown) {
    const res = await fetch(`/api/push${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) throw new Error(data?.error ?? "Não foi possível concluir. Confira a conexão e tente de novo.");
    return data;
}

const toBytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((byte, i) => byte === b[i]);

/** Inscreve o aparelho e avisa o servidor. Se já está inscrito com a mesma chave, só confirma. */
async function subscribe() {
    const [registration, { publicKey }] = await Promise.all([register(), request("GET", "")]);
    const key = toBytes(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    let replaces: string | undefined;
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
        replaces = subscription.endpoint;
        await subscription.unsubscribe();
        subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = subscription.toJSON();
    await request("POST", "", { endpoint, keys, replaces });
}

/** Chame num clique: os navegadores só mostram o pedido de permissão assim. Devolve a situação nova. */
export async function enablePush(userId: string): Promise<PushState> {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
    await subscribe();
    localStorage.setItem(OWNER_KEY, userId);
    return "on";
}

const currentSubscription = async () => (await navigator.serviceWorker?.getRegistration("/"))?.pushManager?.getSubscription() ?? null;

export async function disablePush() {
    const subscription = await currentSubscription();
    if (subscription) {
        await request("DELETE", "", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
    }
    localStorage.removeItem(OWNER_KEY);
}

export async function testPush() {
    const subscription = await currentSubscription();
    await request("POST", "/teste", { endpoint: subscription?.endpoint ?? "nenhum" });
}

/** Ao abrir o app: o endereço do aparelho muda de tempos em tempos, e o servidor precisa do atual. */
export async function refreshPush(userId: string) {
    if (pushState(userId) === "on") await subscribe();
}

/** Ao sair: os avisos param de chegar aqui, e voltam quando a mesma pessoa entrar de novo. */
export async function pausePush() {
    const subscription = await currentSubscription();
    if (subscription) await request("DELETE", "", { endpoint: subscription.endpoint });
}
