import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { makeUser, PASSWORD } from "../tests/helpers";
import { expect, fillLogin, test } from "./apoio";

test("cria a primeira conta, sai e entra de novo", async ({ page }) => {
    await page.goto("/cadastro");
    await page.getByLabel("Nome").fill("Ana Souza");
    await page.getByLabel("Email").fill("ana@litto.test");
    await page.getByLabel("Senha").fill(PASSWORD);
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page).toHaveURL("/inicio");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ana");

    await page.getByRole("button", { name: "Ana Souza" }).click();
    await page.getByRole("button", { name: "Sair" }).click();
    await expect(page).toHaveURL("/login");

    // Sem sessão, as telas internas levam ao login.
    await page.goto("/paginas-workspace");
    await expect(page).toHaveURL("/login");

    await fillLogin(page, "ana@litto.test", "SenhaErrada1");
    await expect(page.getByText("Email ou senha incorretos")).toBeVisible();
    await fillLogin(page, "ana@litto.test");
    await expect(page).toHaveURL("/inicio");
});

test("cria a conta pelo link do convite e entra no workspace", async ({ page }) => {
    const { workspace } = await makeUser("Ana Souza");
    await prisma.invite.create({
        data: {
            email: "bia@litto.test",
            role: "MEMBER",
            workspaceId: workspace.id,
            tokenHash: hashToken("codigo-do-convite"),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
    });

    await page.goto("/convite/codigo-do-convite");
    await page.getByRole("link", { name: "Criar conta" }).click();
    await page.getByLabel("Nome").fill("Bia Lima");
    await expect(page.getByLabel("Email")).toHaveValue("bia@litto.test");
    await page.getByLabel("Senha").fill(PASSWORD);
    await page.getByRole("button", { name: "Criar conta" }).click();

    await expect(page).toHaveURL("/inicio");
    await expect(page.getByRole("button", { name: "Trocar de workspace" })).toContainText(workspace.name);
});
