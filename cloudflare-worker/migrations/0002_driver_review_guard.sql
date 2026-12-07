-- Apply once to an existing nakla-db database before deploying the Worker revision.
-- This migration is additive: it does not drop, rename, or rewrite existing records.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS driver_review_guard (
  uid TEXT PRIMARY KEY REFERENCES driver_applications(uid),
  review_token TEXT NOT NULL
);
