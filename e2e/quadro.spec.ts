import type { Locator, Page } from "@playwright/test";
import { prisma } from "@/lib/prisma";
import { addMember, makeUser } from "../tests/helpers";
import { expect, login, makeKanban, test } from "./apoio";

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const card = (where: Page | Locator, name: string) => where.getByRole("button", { name, exact: true });

/** Arrasta aos poucos, como uma mão: o quadro só entende o arraste depois de alguns movimentos. */
async function drag(page: Page, from: Locator, to: Locator, title: string) {
    // Espera o card parar, se ainda estiver na animação do arraste anterior.
    await from.hover();
    const end = (await to.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 15 });
    // O quadro mostra o card na coluna nova antes de soltar.
    await expect(to.getByText(title)).toBeVisible();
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

    await drag(page, card(todo, "Comprar café"), column(page, "Fazendo"), "Comprar café");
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

test("concluir um card que se repete cria o próximo, e reabrir desfaz", async ({ page }) => {
    const { user, workspace } = await makeUser("Ana Souza");
    const board = await makeKanban(workspace.id, user, 1);
    await prisma.databaseProperty.create({ data: { databaseId: board.db.id, name: "Prazo", type: "DATE", order: 2 } });
    await prisma.databaseValue.create({ data: { rowId: board.rows[0].id, propertyId: board.status.id, value: "todo" } });
    await login(page, user.email);
    await page.goto(`/paginas/${board.page.id}`);

    await card(page, "Card 0").click();
    const dialog = page.getByRole("dialog", { name: "Detalhes do card" });
    await dialog.getByLabel("Repetir").selectOption("Toda semana");
    await expect(dialog.getByText(/Ao concluir, o próximo card é criado com prazo em/)).toBeVisible();
    await dialog.getByRole("button", { name: "Fechar" }).click();

    await drag(page, page.getByRole("button", { name: /^Card 0/ }), column(page, "Feito"), "Card 0");
    await expect(page.getByText(/Este card se repete: o próximo já foi criado/)).toBeVisible();
    await expect(column(page, "A fazer").getByText("Card 0")).toBeVisible();

    await drag(page, column(page, "Feito").getByRole("button", { name: /^Card 0/ }), column(page, "Fazendo"), "Card 0");
    await expect(page.getByText("O próximo card foi desfeito, e este voltou a se repetir.")).toBeVisible();
    await expect(page.getByText("Card 0")).toHaveCount(1);
});
