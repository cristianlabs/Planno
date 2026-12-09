-- O resumo passa a ser por workspace: o dia fica no workspace e o controle de envio, em cada membro.
ALTER TABLE "users" DROP COLUMN "last_digest_at";

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "digest_day" INTEGER DEFAULT 1;

-- AlterTable
ALTER TABLE "workspace_members" ADD COLUMN     "last_digest_at" TIMESTAMP(3),
ADD COLUMN     "receives_digest" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "database_rows" ADD COLUMN     "hidden_from_digest" BOOLEAN NOT NULL DEFAULT false;
