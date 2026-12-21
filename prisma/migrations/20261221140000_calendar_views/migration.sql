-- AlterTable
ALTER TABLE "CalendarEvent" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "color" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "exdates" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
ADD COLUMN     "repeat" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "repeatCount" INTEGER,
ADD COLUMN     "repeatDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "repeatInterval" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "repeatUntil" TIMESTAMP(3),
ADD COLUMN     "seriesId" TEXT;

-- CreateIndex
CREATE INDEX "CalendarEvent_start_idx" ON "CalendarEvent"("start");

-- CreateIndex
CREATE INDEX "CalendarEvent_assignedToId_idx" ON "CalendarEvent"("assignedToId");

