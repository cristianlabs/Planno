import type { Locator, Page } from "@playwright/test";
import { addMember, makeUser } from "../tests/helpers";
import { expect, login, makeKanban, test } from "./apoio";

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const card = (where: Page | Locator, name: string) => where.getByRole("button", { name, exact: true });

/** Arrasta aos poucos, como uma mão: o quadro só entende o arraste depois de alguns movimentos. */
async function drag(page: Page, from: Locator, to: Locator) {
    const start = (await from.boundingBox())!;
    const end = (await to.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 15 });
    // O quadro mostra o card na coluna nova antes de soltar.
    await expect(to.getByText("Comprar café")).toBeVisible();
    const saved = page.waitForResponse((r) => r.url().includes("/api/databases/") && r.request().method() !== "GET");
    await page.mouse.up();
    expect((await saved).ok()).toBe(true);
}

test("cria um quadro, adiciona um card, arrasta e edita", async ({ page }) => {
    const { user } = await makeUser("Ana Souza");
    await login(page, user.email);

    await page.getByRole("link", { name: "Páginas", exact: true }).click();
    await page.getByRole("button", { name: "Novo quadro" }).click();

    const todo = column(page, "A fazer");
    await todo.getByRole("button", { name: "Adicionar card" }).click();
    await todo.getByPlaceholder("Adicionar card").fill("Comprar café");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(card(todo, "Comprar café")).toBeVisible();

    await drag(page, card(todo, "Comprar café"), column(page, "Fazendo"));
    await page.reload();
    await expect(card(column(page, "Fazendo"), "Comprar café")).toBeVisible();
    await expect(card(column(page, "A fazer"), "Comprar café")).toHaveCount(0);

    await card(page, "Comprar café").click();
    const dialog = page.getByRole("dialog", { name: "Detalhes do card" });
    await dialog.getByLabel("Novo comentário").fill("Da marca de sempre");
    await dialog.getByRole("button", { name: "Comentar" }).click();
    await expect(dialog.getByRole("listitem").filter({ hasText: "Da marca de sempre" })).toBeVisible();
    await dialog.getByRole("button", { name: "Fechar" }).click();
    await expect(dialog).toHaveCount(0);
});

test("mostra ao vivo o card criado por outra pessoa", async ({ page, openAs }) => {
    const ana = await makeUser("Ana Souza");
    const bia = await makeUser("Bia Lima");
    await addMember(ana.workspace.id, bia.user);
    const board = await makeKanban(ana.workspace.id, ana.user, 1);

    await login(page, ana.user.email);
    await page.goto(`/paginas/${board.page.id}`);
    const other = await openAs(bia.user.email);
    await other.goto(`/paginas/${board.page.id}`);
    await expect(card(other, "Card 0")).toBeVisible();

    const done = column(page, "Feito");
    await done.getByRole("button", { name: "Adicionar card" }).click();
    await done.getByPlaceholder("Adicionar card").fill("Ligar para o cliente");
    await page.keyboard.press("Enter");

    // Sem recarregar.
    await expect(card(column(other, "Feito"), "Ligar para o cliente")).toBeVisible();
});
