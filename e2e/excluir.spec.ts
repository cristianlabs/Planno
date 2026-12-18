import { prisma } from "@/lib/prisma";
import { addMember, makeUser, PASSWORD } from "../tests/helpers";
import { expect, login, test } from "./apoio";

test("marca o workspace para exclusão, desiste, transfere e exclui a conta", async ({ page }) => {
    const ana = await makeUser("Ana Souza");
    const bia = await makeUser("Bia Lima");
    await addMember(ana.workspace.id, bia.user);
    await login(page, ana.user.email);

    // Com outra pessoa no workspace, a conta não pode ser excluída.
    await page.goto("/perfil");
    await page.getByRole("button", { name: "Segurança" }).click();
    await page.getByRole("button", { name: "Excluir minha conta" }).click();
    await expect(page.getByText("Você é proprietário de workspaces com outras pessoas")).toBeVisible();
    await page.getByRole("link", { name: "Configurações", exact: true }).last().click();

    await page.getByRole("button", { name: "Excluir workspace" }).click();
    await page.getByLabel("Sua senha").fill(PASSWORD);
    await page.getByRole("button", { name: "Excluir em 7 dias" }).click();
    const notice = page.getByText(/O workspace .* será apagado em/);
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "Desistir da exclusão" }).click();
    await expect(notice).toBeHidden();

    await page.getByRole("button", { name: "Transferir" }).click();
    await page.getByLabel("Novo proprietário").selectOption({ label: `Bia Lima (${bia.user.email})` });
    await page.getByLabel("Sua senha").fill(PASSWORD);
    await page.getByRole("button", { name: "Transferir" }).click();
    await expect(page.getByRole("heading", { name: "Excluir o workspace" })).toBeHidden();

    await page.goto("/perfil");
    await page.getByRole("button", { name: "Segurança" }).click();
    await page.getByRole("button", { name: "Excluir minha conta" }).click();
    await page.getByLabel("Sua senha").fill(PASSWORD);
    await page.getByRole("button", { name: "Excluir para sempre" }).click();
    await expect(page.getByText("Sua conta foi excluída.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.workspace.count({ where: { id: ana.workspace.id } })).toBe(1);
});
