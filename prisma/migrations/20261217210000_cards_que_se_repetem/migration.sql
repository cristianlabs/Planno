-- AlterTable
ALTER TABLE "database_rows" ADD COLUMN     "repeat" TEXT,
ADD COLUMN     "repeat_day" INTEGER,
ADD COLUMN     "repeat_of_id" TEXT;

-- CreateIndex
CREATE INDEX "database_rows_repeat_of_id_idx" ON "database_rows"("repeat_of_id");

-- AddForeignKey
ALTER TABLE "database_rows" ADD CONSTRAINT "database_rows_repeat_of_id_fkey" FOREIGN KEY ("repeat_of_id") REFERENCES "database_rows"("id") ON DELETE SET NULL ON UPDATE CASCADE;
