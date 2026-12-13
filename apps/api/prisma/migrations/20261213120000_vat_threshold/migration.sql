-- AlterTable
ALTER TABLE "Business" ADD COLUMN "vatRegistered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "vatOpeningYear" INTEGER,
ADD COLUMN "vatOpeningCents" INTEGER;

-- CreateTable
CREATE TABLE "VatCategory" (
    "businessId" TEXT NOT NULL,
    "categoryKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "counted" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VatCategory_pkey" PRIMARY KEY ("businessId","categoryKey")
);

-- AddForeignKey
ALTER TABLE "VatCategory" ADD CONSTRAINT "VatCategory_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Invariants Prisma cannot express (kept in sync with comments in schema.prisma) ──

-- Sales before Montra: a year and an amount together, or neither.
ALTER TABLE "Business" ADD CONSTRAINT "Business_vat_opening_check"
  CHECK (
    ("vatOpeningYear" IS NULL AND "vatOpeningCents" IS NULL)
    OR ("vatOpeningYear" IS NOT NULL AND "vatOpeningCents" IS NOT NULL AND "vatOpeningCents" >= 0)
  );
ALTER TABLE "VatCategory" ADD CONSTRAINT "VatCategory_category_not_blank_check"
  CHECK (btrim("category") <> '' AND "categoryKey" <> '');
