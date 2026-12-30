-- The Sage-style "statement" layout is now the standard quote and invoice layout.
-- New companies start on it, and companies still on the old default ("classic") move to it.
-- (The database cannot tell a deliberate choice of Classic from the old default, so both move;
-- Classic can be chosen again under Settings -> Quote & invoice layout. Other layouts are kept.)
ALTER TABLE "Settings" ALTER COLUMN "quoteLayout" SET DEFAULT 'statement';
ALTER TABLE "Settings" ALTER COLUMN "invoiceLayout" SET DEFAULT 'statement';
UPDATE "Settings" SET "quoteLayout" = 'statement' WHERE "quoteLayout" = 'classic';
UPDATE "Settings" SET "invoiceLayout" = 'statement' WHERE "invoiceLayout" = 'classic';
