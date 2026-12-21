-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "CustomerAsset" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "CustomerContact" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "StockItem" ADD COLUMN     "importBatchId" TEXT;

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL DEFAULT '',
    "mode" TEXT NOT NULL DEFAULT 'skip',
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "createdBy" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportBatch_createdAt_idx" ON "ImportBatch"("createdAt");

-- CreateIndex
CREATE INDEX "Customer_importBatchId_idx" ON "Customer"("importBatchId");

-- CreateIndex
CREATE INDEX "CustomerAsset_importBatchId_idx" ON "CustomerAsset"("importBatchId");

-- CreateIndex
CREATE INDEX "CustomerContact_importBatchId_idx" ON "CustomerContact"("importBatchId");

-- CreateIndex
CREATE INDEX "Product_importBatchId_idx" ON "Product"("importBatchId");

-- CreateIndex
CREATE INDEX "StockItem_importBatchId_idx" ON "StockItem"("importBatchId");

