-- Muda quando a senha muda, para encerrar as sessões abertas com a senha antiga.
ALTER TABLE "users" ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0;

-- O limite de tentativas passa a ser por conta e lugar; as contagens antigas são descartadas.
DELETE FROM "login_attempts";
ALTER TABLE "login_attempts" RENAME COLUMN "email" TO "key";
