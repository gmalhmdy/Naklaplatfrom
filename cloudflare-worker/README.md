# Nakla Cloudflare API

This Worker currently serves the Nakla API. Firebase Authentication remains the identity provider; a successful Firebase email/password sign-in is required before the browser calls this Worker. A successful deploy does not by itself prove production readiness.

## Files and database setup

1. `schema.sql` is the complete schema for a new D1 database.
2. For an existing D1 database, apply `migrations/0002_driver_review_guard.sql` to add the separate driver-review concurrency table. This migration is additive and does not delete or rewrite existing records.
3. Confirm the D1 binding in `wrangler.toml` points to the intended `nakla-db` database.
4. Configure Worker variables `FIREBASE_PROJECT_ID=nakla-46b65` and `ADMIN_EMAIL` (the administrator's exact verified email address). The current Worker code uses `ADMIN_EMAIL` (not the legacy `ADMIN_UID` setting). Do not commit private credentials.
5. Migrate existing user profiles, driver applications, wallets, wallet entries, funding records, and orders from Firestore into D1. No automatic Firestore-to-D1 migration exists in this repository.
6. Deploy only after the migration is backed up and reconciled. Then test every API operation with real authenticated accounts and verify balances and ownership.

## Current safeguards

- Firebase Authentication remains the identity provider; the Worker verifies Firebase ID tokens, issuer, audience, issue time, and authentication time.
- Administrative operations require the configured `ADMIN_EMAIL`, a Firebase-signed `email_verified=true` claim, a matching email in D1, and an `admin` role in D1.
- Order acceptance, commission debit, and commission ledger insertion are enforced by a D1 trigger in one transaction.
- The driver-review guard uses a separate table and does not overload legacy application timestamps.
- Customer cancellation/price changes and driver trip updates are constrained by record ownership.

## Release gate

Do not treat this Worker as production-ready until all of the following are true:

- GitHub Actions checks pass.
- The live D1 schema/migration has been applied and verified.
- The correct `ADMIN_EMAIL` value is configured in Cloudflare and the Firebase account has a verified email.
- Firestore data has been migrated and reconciled (including the initial admin record and wallet balances).
- End-to-end tests pass for signup/profile, customer order creation, driver application/approval, wallet funding, acceptance/commission, trip status, cancellation, and price increase.
- Production backup and rollback steps are confirmed.

Keep the existing Firebase Functions, Firestore rules, and current public site unchanged until the release gate is complete.
