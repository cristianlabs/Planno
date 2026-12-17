import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as errors from "@/app/api/errors/route";
import { MAX_ALERTS_PER_HOUR, reportError } from "@/lib/error-alerts";
import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { call, flushAfter, loginAs, mails, makeUser } from "./helpers";

const NOW = new Date("2026-12-17T15:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const place = { where: "/paginas/[pageId]", method: "GET", path: "/paginas/abc?x=1" };

beforeEach(() => {
    vi.stubEnv("ERROR_EMAIL", "dono@planno.test");
    delete (globalThis as { lastAlertWithoutDb?: number }).lastAlertWithoutDb;
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

it("o e-mail diz o que quebrou, onde, quando e o código da tela", async () => {
    await reportError(Object.assign(new TypeError("x não existe"), { digest: "12345" }), place, NOW);
    expect(mails()).toHaveLength(1);
    const [mail] = mails();
    expect(mail).toMatchObject({ to: "dono@planno.test", subject: "[Planno] Erro: x não existe" });
    for (const text of ["TypeError: x não existe", "GET /paginas/[pageId]", "Endereço: /paginas/abc\n", "12345", "17/12/2026, 12:00:00"]) expect(mail.text).toContain(text);
});

it("num erro do banco, o assunto traz o motivo, e não a consulta", async () => {
    await reportError(new Error("\nInvalid `prisma.user.count()` invocation:\n\n\nCan't reach database server"), place, NOW);
    expect(mails()[0].subject).toBe("[Planno] Erro: Can't reach database server");
});

it("sem ERROR_EMAIL, ou com um pedido cancelado, não manda nada", async () => {
    await reportError(Object.assign(new Error("cancelado"), { name: "AbortError" }), place);
    vi.stubEnv("ERROR_EMAIL", "");
    await reportError(new Error("x"), place);
    expect(mails()).toEqual([]);
});

it("o mesmo erro avisa uma vez por hora e depois conta as repetições", async () => {
    await reportError(new Error("Card 123 falhou"), place, NOW);
    await reportError(new Error("Card 456 falhou"), place, later(10));
    await reportError(new Error("Card 789 falhou"), place, later(59));
    expect(mails()).toHaveLength(1);
    await reportError(new Error("Card 999 falhou"), { ...place, where: "/inicio" }, later(59));
    expect(mails()).toHaveLength(2);
    await reportError(new Error("Card 1 falhou"), place, later(61));
    expect(mails()[2].text).toContain("mais 2 vezes");
});

it("muitos acessos ao mesmo tempo com o mesmo erro mandam um e-mail só", async () => {
    await Promise.all(Array.from({ length: 8 }, () => reportError(new Error("x"), place, NOW)));
    expect(mails()).toHaveLength(1);
    expect(await prisma.errorAlert.findMany()).toMatchObject([{ missed: 7 }]);
});

it("erros diferentes param no limite por hora, e avisam quando ele abre de novo", async () => {
    for (let i = 0; i <= MAX_ALERTS_PER_HOUR; i++) await reportError(new Error("x"), { where: `rota ${i}` }, NOW);
    expect(mails()).toHaveLength(MAX_ALERTS_PER_HOUR);
    await reportError(new Error("x"), { where: `rota ${MAX_ALERTS_PER_HOUR}` }, later(61));
    expect(mails().at(-1)!.text).toContain("mais 1 vez.");
});

it("não mostra senhas nem endereços que dão acesso", async () => {
    for (const path of ["/p/segredo", "/convite/segredo", "/redefinir-senha?token=segredo", "/api/public/segredo/attachments/1", "/paginas/a?token=segredo"])
        await reportError(new Error("falha em postgres://usuario:segredo@servidor/db"), { where: path.split(/[/?]/)[1], path }, NOW);
    expect(mails()).toHaveLength(5);
    for (const mail of mails()) expect(mail.subject + mail.text).not.toContain("segredo");
});

it("com o banco fora do ar, avisa uma vez por hora mesmo assim", async () => {
    vi.spyOn(prisma, "$transaction").mockRejectedValue(new Error("sem banco"));
    await reportError(new Error("a"), place, NOW);
    await reportError(new Error("b"), place, later(5));
    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).toContain("banco de dados também não respondeu");
    await reportError(new Error("c"), place, later(61));
    expect(mails()).toHaveLength(2);
});

it("uma falha no envio do e-mail não vira outro erro", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sendMail).mockRejectedValueOnce(new Error("SMTP fora"));
    await expect(reportError(new Error("x"), place, NOW)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
});

it("erro de tela: só quem entrou avisa, e o id da página não separa o mesmo erro", async () => {
    const send = (path: string) => call(errors.POST, { body: { name: "TypeError", message: "tela quebrou", stack: "em Kanban", path } });
    expect((await send("/paginas/a1")).status).toBe(401);
    loginAs((await makeUser("Ana")).user);
    expect((await send("/paginas/a1")).status).toBe(200);
    await flushAfter();
    expect((await send("/paginas/b2")).status).toBe(200);
    await flushAfter();
    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).toContain("navegador de alguém");
    expect(mails()[0].text).toContain("em Kanban");
    expect((await call(errors.POST, { body: { path: 1 } })).status).toBe(422);
});
