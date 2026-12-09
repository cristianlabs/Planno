import { afterEach, describe, expect, it, vi } from "vitest";
import { appLink } from "@/lib/app-url";

afterEach(() => vi.unstubAllEnvs());

describe("endereço dos links enviados por e-mail", () => {
    it("usa o APP_URL, sem barra repetida", () => {
        vi.stubEnv("APP_URL", "https://planno.litto.com.br/");
        expect(appLink("/convite/abc")).toBe("https://planno.litto.com.br/convite/abc");
    });

    it("sem APP_URL, usa o domínio de produção da Vercel", () => {
        vi.stubEnv("APP_URL", "");
        vi.stubEnv("AUTH_URL", "");
        vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "planno.vercel.app");
        expect(appLink("/convite/abc")).toBe("https://planno.vercel.app/convite/abc");
    });

    it("sem nada configurado em produção, avisa no log", () => {
        vi.stubEnv("APP_URL", "");
        vi.stubEnv("AUTH_URL", "");
        vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
        vi.stubEnv("NODE_ENV", "production");
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(appLink("/x")).toBe("http://localhost:3000/x");
        expect(error).toHaveBeenCalled();
    });
});
