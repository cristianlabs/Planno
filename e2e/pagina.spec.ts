import { addMember, makePage, makeUser } from "../tests/helpers";
import { expect, login, test } from "./apoio";

test("escreve numa página e o texto continua lá depois de recarregar", async ({ page }) => {
    const { user } = await makeUser("Ana Souza");
    await login(page, user.email);

    await page.getByRole("link", { name: "Páginas", exact: true }).click();
    await page.getByRole("button", { name: "Nova página" }).click();
    await expect(page).toHaveURL(/\/paginas\/.+/);

    const title = page.locator('[data-placeholder="Sem título"]').first();
    const editor = page.locator(".planno-editor [contenteditable=true]");
    await title.click();
    await page.keyboard.type("Reunião de segunda");

    await editor.click();
    const saved = page.waitForResponse((r) => r.url().endsWith("/content") && r.request().method() !== "GET" && r.ok());
    await page.keyboard.type("# Pauta");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Definir as metas do mês");
    await saved;
    // A barra lateral acompanha o título.
    await expect(page.getByRole("complementary").getByRole("link", { name: "Reunião de segunda" })).toBeVisible();
    await expect(page.getByText(/Não salvo|Salvando…/)).toHaveCount(0);

    await page.reload();
    await expect(title).toHaveText("Reunião de segunda");
    await expect(editor.getByRole("heading", { name: "Pauta" })).toBeVisible();
    await expect(editor.getByText("Definir as metas do mês")).toBeVisible();
});

test("comenta mencionando alguém, que vê o comentário ao vivo", async ({ page, openAs }) => {
    const ana = await makeUser("Ana Souza");
    const bia = await makeUser("Bia Lima");
    await addMember(ana.workspace.id, bia.user);
    const { id } = await makePage(ana.workspace.id, ana.user, "Metas");

    const other = await openAs(bia.user.email);
    await other.goto(`/paginas/${id}`);
    await expect(other.getByText("Nenhum comentário ainda.")).toBeVisible();

    await login(page, ana.user.email);
    await page.goto(`/paginas/${id}`);
    await page.getByLabel("Novo comentário").click();
    await page.keyboard.type("Oi @Bi");
    await page.getByRole("button", { name: "Bia Lima" }).click();
    await page.keyboard.type("pode revisar?");
    await page.getByRole("button", { name: "Comentar" }).click();

    const comments = other.getByRole("region", { name: "Comentários" });
    await expect(comments.getByRole("listitem")).toContainText("Oi @Bia Lima pode revisar?");
});
