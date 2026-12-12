-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "transferPairId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_businessId_transferPairId_idx" ON "Transaction"("businessId", "transferPairId");
