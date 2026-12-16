-- CreateTable
CREATE TABLE "card_activities" (
    "id" TEXT NOT NULL,
    "row_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "card_activities_row_id_created_at_idx" ON "card_activities"("row_id", "created_at");

-- CreateIndex
CREATE INDEX "card_activities_actor_id_idx" ON "card_activities"("actor_id");

-- AddForeignKey
ALTER TABLE "card_activities" ADD CONSTRAINT "card_activities_row_id_fkey" FOREIGN KEY ("row_id") REFERENCES "database_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_activities" ADD CONSTRAINT "card_activities_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
