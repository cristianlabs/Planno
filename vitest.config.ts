import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./tests/test-db";

export default defineConfig({
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    test: {
        environment: "node",
        include: ["tests/**/*.test.ts"],
        globalSetup: ["tests/global-setup.ts"],
        setupFiles: ["tests/setup.ts"],
        // Todos os arquivos usam o mesmo banco de teste, então rodam um de cada vez.
        fileParallelism: false,
        testTimeout: 20_000,
        // Os testes de corrida provocam de propósito o erro de e-mail repetido, que o Prisma registra.
        onConsoleLog: (log) => (log.includes("Unique constraint failed") ? false : undefined),
        env: {
            DATABASE_URL: TEST_DATABASE_URL,
            DATABASE_URL_UNPOOLED: TEST_DATABASE_URL,
            APP_URL: "https://planno.test",
            SMTP_URL: "",
            AUTH_SECRET: "so-para-os-testes",
            S3_BUCKET: "",
            ATTACHMENTS_DIR: "",
        },
    },
});
