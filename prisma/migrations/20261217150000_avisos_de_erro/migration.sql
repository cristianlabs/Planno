-- CreateTable
CREATE TABLE "error_alerts" (
    "key" TEXT NOT NULL,
    "missed" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMP(3),
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_alerts_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "error_alerts_last_sent_at_idx" ON "error_alerts"("last_sent_at");
