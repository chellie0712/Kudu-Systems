-- Each user's own dashboard layout: which blocks show, their order, and which are minimised.
ALTER TABLE "User" ADD COLUMN "dashboardPrefs" JSONB;
