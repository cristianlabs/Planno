import { defineConfig } from "prisma/config";
import { config } from "dotenv";

config({ path: ".env.local" });

export default defineConfig({
    schema: "prisma/schema.prisma",
    datasource: {
        // No Neon, as migrations precisam da conexão direta, sem o pooler.
        url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL!,
    },
});
