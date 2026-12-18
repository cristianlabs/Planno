import { test as base, expect, type Browser, type Page } from "@playwright/test";
import { prisma } from "@/lib/prisma";
import { makeBoard, PASSWORD } from "../tests/helpers";
import { resetDatabase } from "../tests/reset-db";

/** Anota os erros de JavaScript da tela: ela pode parecer inteira e ter parado de funcionar. */
function watchErrors(page: Page, errors: string[]) {
    page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
    // Algo que a política de segurança barrou, como um script sem o código do pedido.
    page.on("console", (m) => {
        if (m.type() === "error" && /Content Security Policy|Refused to/.test(m.text())) errors.push(`${page.url()}: ${m.text()}`);
    });
}

interface Fixtures {
    errors: string[];
    /** Abre o app em outro navegador, já com outra pessoa. */
    openAs: (email: string) => Promise<Page>;
}

/** Cada teste começa com o banco vazio e falha se alguma tela der erro de JavaScript ou tiver algo barrado pela política de segurança. */
export const test = base.extend<Fixtures>({
    errors: [async ({}, run) => {
        await resetDatabase();
        const errors: string[] = [];
        await run(errors);
        expect(errors, "erros de JavaScript nas telas").toEqual([]);
    }, { auto: true }],

    page: async ({ page, errors }, run) => {
        watchErrors(page, errors);
        await run(page);
    },

    openAs: async ({ browser, errors }: { browser: Browser; errors: string[] }, run) => {
        const opened: Page[] = [];
        await run(async (email) => {
            const page = await browser.newPage();
            opened.push(page);
            watchErrors(page, errors);
            await login(page, email);
            return page;
        });
        for (const page of opened) await page.close();
    },
});

export { expect };

export async function fillLogin(page: Page, email: string, password = PASSWORD) {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
}

export async function login(page: Page, email: string) {
    await page.goto("/login");
    await fillLogin(page, email);
    await expect(page).toHaveURL("/inicio");
}

/** Quadro que abre em colunas. Sem nenhuma visão, ele abriria como tabela. */
export async function makeKanban(...args: Parameters<typeof makeBoard>) {
    const board = await makeBoard(...args);
    await prisma.databaseView.create({ data: { databaseId: board.db.id, name: "Quadro", type: "KANBAN" } });
    return board;
}
