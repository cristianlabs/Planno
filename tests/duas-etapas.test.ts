import { beforeEach, describe, expect, it, vi } from "vitest";
import * as reset from "@/app/api/password-reset/route";
import * as recovery from "@/app/api/two-factor/recovery/route";
import * as route from "@/app/api/two-factor/route";
import { checkLogin } from "@/lib/login";
import { prisma } from "@/lib/prisma";
import { codeAt, matchingStep, stepAt, toBase32, totpUri } from "@/lib/totp";
import { RECOVERY_CODES } from "@/lib/two-factor";
import { call, flushAfter, loginAs, mails, makeUser, PASSWORD } from "./helpers";

describe("códigos do aplicativo", () => {
    const secret = toBase32(Buffer.from("12345678901234567890"));

    it("bate com os exemplos da norma (RFC 6238)", () => {
        expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const)
            expect(codeAt(secret, stepAt(new Date(seconds * 1000)))).toBe(code);
    });

    it("aceita um intervalo de diferença no relógio, e não dois", () => {
        const now = new Date("2026-12-17T12:00:10Z");
        const at = (offset: number) => matchingStep(secret, codeAt(secret, stepAt(now) + offset), now);
        expect([-2, -1, 0, 1, 2].map((o) => at(o) !== null)).toEqual([false, true, true, true, false]);
        expect(matchingStep(secret, "abc", now)).toBeNull();
    });

    it("o QR code leva o segredo e a conta", () => {
        expect(totpUri("ABC", "a+b@litto.test")).toBe("otpauth://totp/Litto%20Planno:a%2Bb%40litto.test?secret=ABC&issuer=Litto%20Planno");
    });
});

describe("login em duas etapas", () => {
    let ana: Awaited<ReturnType<typeof makeUser>>["user"];
    /** Cada código vale uma vez: os testes andam no tempo para ter um código novo. */
    let clock: number;
    const now = () => new Date(clock);

    beforeEach(async () => {
        ana = (await makeUser("Ana")).user;
        loginAs(ana);
        clock = Date.now();
    });

    const start = (password = PASSWORD) => call(route.POST, { body: { password } });
    const confirm = (code: string) => call(route.PUT, { method: "PUT", body: { code } });
    const turnOff = (code: string, password = PASSWORD) => call(route.DELETE, { method: "DELETE", body: { password, code } });
    const login = async (code?: string, password = PASSWORD, address = "1.1.1.1") => {
        const { user, problem } = await checkLogin({ email: ana.email, password, code }, address, now());
        return user ? "entrou" : problem ?? "senha errada";
    };
    const row = () => prisma.twoFactor.findUnique({ where: { userId: ana.id } });

    async function turnOn() {
        const { secret } = (await start()).json;
        const { status, json } = await confirm(codeAt(secret, stepAt(now())));
        expect(status).toBe(200);
        clock += 30_000;
        return { next: () => codeAt(secret, stepAt(now())), secret: secret as string, codes: json.recoveryCodes as string[] };
    }

    it("quem não ligou entra só com a senha, mesmo com uma ativação pela metade", async () => {
        expect(await login()).toBe("entrou");
        await start();
        expect(await login()).toBe("entrou");
    });

    it("ligado, pede o código só depois da senha certa, e cada código vale uma vez", async () => {
        const { next } = await turnOn();
        expect(await login(undefined, "Errada123")).toBe("senha errada");
        expect(await login(next(), "Errada123")).toBe("senha errada");
        expect(await login()).toBe("two_factor_required");
        expect(await login("  ")).toBe("two_factor_required");
        expect(await login("000000")).toBe("two_factor_wrong");
        const code = next();
        expect(await login(`${code.slice(0, 3)} ${code.slice(3)}`)).toBe("entrou");
        expect(await login(code)).toBe("two_factor_wrong");
        clock += 30_000;
        expect(await login(next())).toBe("entrou");
    });

    it("o mesmo código em logins simultâneos entra uma vez só", async () => {
        const { next, codes } = await turnOn();
        for (const code of [next(), codes[0]]) {
            const results = await Promise.all([login(code), login(code), login(code)]);
            expect(results.filter((r) => r === "entrou")).toHaveLength(1);
        }
    });

    it("código de recuperação entra uma vez, com ou sem traços e maiúsculas", async () => {
        const { codes } = await turnOn();
        expect(new Set(codes).size).toBe(RECOVERY_CODES);
        expect(await login(codes[0].toUpperCase().replaceAll("-", " "))).toBe("entrou");
        expect(await login(codes[0])).toBe("two_factor_wrong");
        expect(await login(codes[1])).toBe("entrou");
        expect((await row())!.recoveryCodes).toHaveLength(RECOVERY_CODES - 2);
    });

    it("muitos códigos errados bloqueiam a conta, mesmo de lugares diferentes", async () => {
        const { next } = await turnOn();
        for (let i = 0; i < 10; i++) expect(await login("000000", PASSWORD, `2.2.2.${i}`)).toBe("two_factor_wrong");
        expect(await login(next(), PASSWORD, "3.3.3.3")).toBe("two_factor_blocked");
        await prisma.loginAttempt.updateMany({ data: { expiresAt: new Date(0) } });
        expect(await login(next())).toBe("entrou");
    });

    it("ligar pede a senha e o código certo; ligado, não dá para trocar o segredo por cima", async () => {
        expect((await start("Errada123")).status).toBe(422);
        expect(await row()).toBeNull();
        await start();
        expect((await confirm("000000")).status).toBe(422);
        expect((await row())!.confirmedAt).toBeNull();
        await turnOn();
        const before = await row();
        expect((await start()).status).toBe(409);
        expect(await row()).toEqual(before);
    });

    it("no banco, nem o segredo nem os códigos ficam legíveis, e o segredo não serve em outra conta", async () => {
        const { secret, codes, next } = await turnOn();
        const saved = (await row())!;
        for (const plain of [secret, ...codes]) expect(JSON.stringify(saved)).not.toContain(plain);

        vi.spyOn(console, "error").mockImplementation(() => {});
        const bia = (await makeUser("Bia")).user;
        await prisma.twoFactor.create({ data: { ...saved, userId: bia.id, lastStep: 0, recoveryCodes: [] } });
        expect((await checkLogin({ email: bia.email, password: PASSWORD, code: next() }, "1.1.1.1", now())).problem).toBe("two_factor_wrong");

        // AUTH_SECRET trocado: o aplicativo para de servir, e a recuperação continua.
        vi.stubEnv("AUTH_SECRET", "outro");
        expect(await login(next())).toBe("two_factor_wrong");
        expect(await login(codes[0])).toBe("entrou");
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("desligar pede senha e código, e as duas mudanças avisam por e-mail", async () => {
        const { codes } = await turnOn();
        expect((await turnOff(codes[0], "Errada123")).status).toBe(422);
        expect((await turnOff("000000")).status).toBe(422);
        expect(await login()).toBe("two_factor_required");
        expect((await turnOff(codes[0])).status).toBe(200);
        expect(await login()).toBe("entrou");
        await flushAfter();
        expect(mails().map((m) => m.subject)).toEqual(["Login em duas etapas ligado", "Login em duas etapas desligado"]);
    });

    it("gerar códigos novos anula os anteriores", async () => {
        const { codes } = await turnOn();
        const renew = (code: string) => call(recovery.POST, { body: { password: PASSWORD, code } });
        expect((await renew("000000")).status).toBe(422);
        const { json } = await renew(codes[0]);
        expect(json.recoveryCodes).toHaveLength(RECOVERY_CODES);
        expect(await login(codes[1])).toBe("two_factor_wrong");
        expect(await login(json.recoveryCodes[0])).toBe("entrou");
    });

    it("redefinir a senha por e-mail não desliga as duas etapas", async () => {
        await turnOn();
        await call(reset.POST, { body: { email: ana.email } });
        await flushAfter();
        const token = new URL(mails().at(-1)!.text.match(/https:\/\/\S+/)![0]).searchParams.get("token");
        expect((await call(reset.PUT, { method: "PUT", body: { token, password: "NovaSenha99" } })).status).toBe(200);
        expect(await login(undefined, "NovaSenha99")).toBe("two_factor_required");
    });

    it("sem entrar, nenhuma das rotas funciona", async () => {
        loginAs(null);
        expect((await start()).status).toBe(401);
        expect((await confirm("1")).status).toBe(401);
        expect((await turnOff("1")).status).toBe(401);
        expect((await call(recovery.POST, { body: { password: PASSWORD, code: "1" } })).status).toBe(401);
    });
});
