-- The warranty number on a job card is now the job's invoice number (it used to default to the job number).
-- Job cards whose warranty number is blank or still the job number get the number of their first
-- invoice that is not cancelled, or blank if they have not been invoiced yet. Numbers typed in by hand are kept.
UPDATE "JobCard" j
SET "warrantyNo" = COALESCE((
  SELECT i."number" FROM "Invoice" i
  WHERE i."jobCardId" = j."id" AND i."status" <> 'CANCELLED'
  ORDER BY i."issueDate" ASC, i."createdAt" ASC
  LIMIT 1
), '')
WHERE j."warrantyNo" = '' OR j."warrantyNo" = j."number";
