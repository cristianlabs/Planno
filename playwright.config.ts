import { defineConfig, devices } from "@playwright/test";
import { TEST_DATABASE_URL, assertTestDatabase } from "./tests/test-db";

assertTestDatabase(TEST_DATABASE_URL);

// Outra porta, para o `npm run dev` poder continuar aberto.
const PORT = 3100;
const URL = `http://localhost:${PORT}`;

// Os testes criam contas direto no banco, então este processo também precisa do endereço dele.
process.env.DATABASE_URL = TEST_DATABASE_URL;

const start = `npx next start -p ${PORT}`;

export default defineConfig({
    testDir: "e2e",
    // Cria e migra o banco, e impede de rodar junto com o `npm test`, que apaga as mesmas tabelas.
    globalSetup: "./tests/global-setup.ts",
    // Todos usam o mesmo banco, então rodam um de cada vez.
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    timeout: 60_000,
    // As telas ao vivo conferem mudanças a cada 3 a 10 segundos.
    expect: { timeout: 15_000 },
    reporter: process.env.CI ? [["list"], ["github"]] : "list",
    use: {
        ...devices["Desktop Chrome"],
        // O Chrome já instalado no computador e nos servidores do GitHub, sem baixar outro.
        channel: "chrome",
        baseURL: URL,
        locale: "pt-BR",
        timezoneId: "America/Sao_Paulo",
        screenshot: "only-on-failure",
        trace: "retain-on-failure",
    },
    webServer: {
        // No GitHub, o passo anterior já montou o app.
        command: process.env.CI ? start : `npm run build && ${start}`,
        url: `${URL}/login`,
        timeout: 180_000,
        // Um servidor que já estivesse nesta porta poderia usar outro banco.
        reuseExistingServer: false,
        // Os valores vazios impedem que os do .env.local entrem: nenhum e-mail sai daqui.
        env: {
            DATABASE_URL: TEST_DATABASE_URL,
            DATABASE_URL_UNPOOLED: TEST_DATABASE_URL,
            AUTH_SECRET: "so-para-os-testes",
            AUTH_URL: URL,
            APP_URL: URL,
            SMTP_URL: "",
            ERROR_EMAIL: "",
            CRON_SECRET: "",
            S3_BUCKET: "",
            ATTACHMENTS_DIR: "",
        },
    },
});
