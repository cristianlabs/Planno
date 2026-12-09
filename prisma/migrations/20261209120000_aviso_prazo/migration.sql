-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "notifications_key_key" ON "notifications"("key");
