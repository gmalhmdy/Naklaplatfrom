-- Apply once to an existing nakla-db created before review_token was added.
-- SQLite/D1 supports ADD COLUMN without rebuilding the table.
ALTER TABLE driver_applications ADD COLUMN review_token TEXT;
