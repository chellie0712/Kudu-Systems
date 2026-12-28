-- Notes on inventory items that pull through to document lines
ALTER TABLE "StockItem" ADD COLUMN "lineNotes" TEXT NOT NULL DEFAULT '';

-- Per-line discount and comment on quotation and invoice lines
ALTER TABLE "QuotationItem" ADD COLUMN "discountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InvoiceItem" ADD COLUMN "discountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';

-- Job card lines
CREATE TABLE "JobCardItem" (
    "id" TEXT NOT NULL,
    "jobCardId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT '',
    "unitPrice" INTEGER NOT NULL DEFAULT 0,
    "discountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "stockItemId" TEXT,

    CONSTRAINT "JobCardItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "JobCardItem_jobCardId_idx" ON "JobCardItem"("jobCardId");
ALTER TABLE "JobCardItem" ADD CONSTRAINT "JobCardItem_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "JobCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobCardItem" ADD CONSTRAINT "JobCardItem_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
