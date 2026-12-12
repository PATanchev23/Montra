-- Money moved between the business's own accounts: in the balance, not in income or expenses.
ALTER TABLE "Transaction" ADD COLUMN "isTransfer" BOOLEAN NOT NULL DEFAULT false;
