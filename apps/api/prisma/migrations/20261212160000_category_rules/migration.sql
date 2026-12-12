-- CreateEnum
CREATE TYPE "CategorySource" AS ENUM ('MANUAL', 'FILE', 'RULE', 'HISTORY');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "categorySource" "CategorySource" NOT NULL DEFAULT 'MANUAL';
-- What was imported before categories had a source came as the file had it.
UPDATE "Transaction" SET "categorySource" = 'FILE' WHERE "importSource" IS NOT NULL;

-- CreateTable
CREATE TABLE "CategoryRule" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "type" "TransactionType",
    "contains" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CategoryRule_businessId_createdAt_idx" ON "CategoryRule"("businessId", "createdAt");

-- AddForeignKey
ALTER TABLE "CategoryRule" ADD CONSTRAINT "CategoryRule_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Invariants Prisma cannot express (kept in sync with comments in schema.prisma) ──

ALTER TABLE "CategoryRule" ADD CONSTRAINT "CategoryRule_text_check"
  CHECK (btrim("contains") <> '' AND "contains" = btrim("contains") AND btrim("category") <> '');
