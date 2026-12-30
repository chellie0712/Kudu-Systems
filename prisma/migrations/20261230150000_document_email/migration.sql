-- Emailing quotations, job cards and invoices from the company's own address, with templates.
CREATE TYPE "DocEmailKind" AS ENUM ('QUOTE', 'JOB_CARD', 'INVOICE');

CREATE TABLE "CompanyMailbox" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "provider" "MailProvider" NOT NULL,
    "email" TEXT NOT NULL,
    "fromName" TEXT NOT NULL DEFAULT '',
    "replyTo" TEXT NOT NULL DEFAULT '',
    "secret" TEXT NOT NULL,
    "smtpHost" TEXT NOT NULL DEFAULT '',
    "smtpPort" INTEGER NOT NULL DEFAULT 587,
    "smtpSecure" BOOLEAN NOT NULL DEFAULT false,
    "smtpUser" TEXT NOT NULL DEFAULT '',
    "connectedBy" TEXT NOT NULL DEFAULT '',
    "lastError" TEXT NOT NULL DEFAULT '',
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyMailbox_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocEmailTemplate" (
    "id" TEXT NOT NULL,
    "kind" "DocEmailKind" NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DocEmailTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DocEmailTemplate_kind_idx" ON "DocEmailTemplate"("kind");

CREATE TABLE "DocEmail" (
    "id" TEXT NOT NULL,
    "kind" "DocEmailKind" NOT NULL,
    "docId" TEXT NOT NULL,
    "docNumber" TEXT NOT NULL,
    "customerId" TEXT,
    "to" TEXT NOT NULL,
    "cc" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "attachedPdf" BOOLEAN NOT NULL DEFAULT true,
    "fromEmail" TEXT NOT NULL,
    "sentById" TEXT,
    "sentByName" TEXT NOT NULL DEFAULT '',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocEmail_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DocEmail_kind_docId_idx" ON "DocEmail"("kind", "docId");
CREATE INDEX "DocEmail_customerId_idx" ON "DocEmail"("customerId");
