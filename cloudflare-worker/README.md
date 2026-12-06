# Nakla Cloudflare API (staging)

This is an isolated backend replacement prototype. It does not replace Firebase Functions until migration and verification are complete.

## Required setup
1. Create a Cloudflare D1 database named `nakla-db`.
2. Replace `database_id` in `wrangler.toml` with the generated ID.
3. Apply `schema.sql` to a new D1 database. For an existing database created from the earlier schema, apply `migrations/0001_add_driver_review_token.sql` once instead.
4. Set Worker variables `FIREBASE_PROJECT_ID=nakla-46b65` and `ADMIN_UID` to the existing administrator UID.
5. Migrate existing user profiles, driver applications, wallets, and orders from Firestore before switching traffic.
6. Deploy with Wrangler, then test every endpoint using a Firebase ID token.

## Important
- Never put service-account keys or private secrets in this repository.
- Firebase Authentication remains the identity provider. The Worker validates Firebase ID tokens.
- D1 is a separate database. Existing Firestore records are NOT copied automatically.
- Keep the current Firebase Functions and Firestore rules unchanged until migration is complete.
- This remains staging until the D1 migration, administrator configuration, Firestore data migration, and endpoint/integration tests are completed.
