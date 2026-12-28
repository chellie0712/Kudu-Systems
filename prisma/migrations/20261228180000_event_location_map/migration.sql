-- Calendar event location picked from the map search: coordinates and Google place id for directions
ALTER TABLE "CalendarEvent" ADD COLUMN "locationLat" DOUBLE PRECISION,
ADD COLUMN "locationLng" DOUBLE PRECISION,
ADD COLUMN "locationPlaceId" TEXT NOT NULL DEFAULT '';
