import { devices } from "@playwright/test";
import { makeUser } from "../tests/helpers";
import { expect, login, makeKanban, test } from "./apoio";

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

test("no celular, abre o menu, vai até o quadro e abre um card", async ({ page }) => {
    const { user, workspace } = await makeUser("Ana Souza");
    await makeKanban(workspace.id, user, 2);
    await login(page, user.email);

    const menu = page.getByRole("complementary");
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: "Abrir menu" }).tap();
    await menu.getByRole("link", { name: "Quadro", exact: true }).tap();
    await expect(menu).toBeHidden();

    await page.getByRole("button", { name: "Card 1", exact: true }).tap();
    await expect(page.getByRole("dialog", { name: "Detalhes do card" })).toBeVisible();

    // Nada pode empurrar a tela para os lados.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
