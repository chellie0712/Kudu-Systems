-- AlterTable
ALTER TABLE "InvoiceItem" ADD COLUMN     "stockItemId" TEXT;

-- AlterTable
ALTER TABLE "QuotationItem" ADD COLUMN     "stockItemId" TEXT;

-- AlterTable
ALTER TABLE "StockItem" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'PRODUCT';

-- AddForeignKey
ALTER TABLE "QuotationItem" ADD CONSTRAINT "QuotationItem_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

