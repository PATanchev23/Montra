-- The low-balance warning may sit below zero, for a business with an overdraft.
ALTER TABLE "Business" DROP CONSTRAINT "Business_low_balance_threshold_check";
