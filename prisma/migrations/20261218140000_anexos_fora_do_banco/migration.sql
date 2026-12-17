-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "file_key" TEXT,
ALTER COLUMN "data" DROP NOT NULL;

-- CreateTable
CREATE TABLE "stored_files" (
    "key" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "unused_since" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "attachments_file_key_idx" ON "attachments"("file_key");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_file_key_fkey" FOREIGN KEY ("file_key") REFERENCES "stored_files"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
