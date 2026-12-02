-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailLanguage" VARCHAR(2) NOT NULL DEFAULT 'en',
ADD COLUMN     "weeklySummary" BOOLEAN NOT NULL DEFAULT false;
