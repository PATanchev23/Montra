-- CreateEnum
CREATE TYPE "ForecastMethod" AS ENUM ('LAST_YEAR', 'REVENUE_SHARE', 'FIXED');

-- CreateTable
CREATE TABLE "CategoryForecast" (
    "businessId" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL,
    "categoryKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "method" "ForecastMethod" NOT NULL,
    "value" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CategoryForecast_pkey" PRIMARY KEY ("businessId","type","categoryKey")
);

-- AddForeignKey
ALTER TABLE "CategoryForecast" ADD CONSTRAINT "CategoryForecast_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Invariants Prisma cannot express (kept in sync with comments in schema.prisma) ──

ALTER TABLE "CategoryForecast" ADD CONSTRAINT "CategoryForecast_category_not_blank_check"
  CHECK (btrim("category") <> '' AND "categoryKey" <> '');
-- A fixed amount is always given; a share of income is for expenses only.
ALTER TABLE "CategoryForecast" ADD CONSTRAINT "CategoryForecast_value_check"
  CHECK (
    ("method" <> 'FIXED' OR ("value" IS NOT NULL AND "value" >= 0))
    AND ("method" <> 'REVENUE_SHARE' OR ("type" = 'EXPENSE' AND ("value" IS NULL OR "value" BETWEEN 0 AND 10000)))
    AND ("method" <> 'LAST_YEAR' OR "value" IS NULL OR "value" BETWEEN -90 AND 500)
  );
