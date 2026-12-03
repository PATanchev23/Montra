-- AlterEnum
ALTER TYPE "ReviewKind" ADD VALUE 'RECEIPT_MISMATCH';

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "readAmountCents" INTEGER,
ADD COLUMN     "readDate" DATE;
