# Nakla recovery audit (2026-12-05)

## Scope and safety
This is a read-only audit of the current `main` branch plus a recovery workspace. No production file was changed. This report is committed only to `recovery/cloudflare-free-audit`.

## Confirmed repository facts

1. The public app is a single-page `index.html` and currently initializes Firebase Authentication/Firestore/Functions.
2. `NAKLA_API_BASE` is an empty string in `index.html`. Therefore browser API calls do not target the Cloudflare Worker.
3. When `NAKLA_API_BASE` is empty, `call()` falls back to Firebase callable functions in region `europe-west1`.
4. The backend in `functions/src/index.ts` is Firebase Functions v2 using `firebase-admin` and Firestore. `functions/package.json` has a Firebase deploy script; it does not define a Cloudflare Worker build/deploy.
5. A separate `cloudflare-worker/` implementation DOES exist on `main`: it includes `src/index.ts`, `schema.sql`, `wrangler.toml`, and a Wrangler package. Its D1 config names `nakla-db` and contains a database ID. This is repository configuration only; it does not prove that the Cloudflare database exists, that the Worker was deployed with this binding, or that the database contains migrated production data.
6. The Firebase backend's `acceptOrder` uses a Firestore transaction to validate driver approval, vehicle/refrigeration compatibility and wallet funds, then updates the order, deducts 10% commission and creates a ledger entry atomically. The Cloudflare D1 schema also defines an `AFTER UPDATE` trigger intended to debit the wallet and write the ledger entry atomically on acceptance. These are source-code mechanisms, not proof of a deployed or data-populated production service.

## Confirmed application/backend contract mismatches

- The browser's `loadAdmin()` reads `r.pendingDrivers` as an array (and maps it to the admin list). The Firebase `adminDashboard` function returns `drivers` as the array and `pendingDrivers` as a numeric count. The admin driver list therefore cannot be rendered correctly with the current response contract.
- The browser displays a vehicle-dependent price increment of 10 EGP (or 50 EGP for heavy transport). The Cloudflare Worker source implements that rule; the Firebase `raiseOrderPrice` function on `main` still adds 20 EGP. The branch `recovery/cloudflare-free-audit` now corrects the Firebase function to match the UI.

## Recovery sequence

1. Preserve `main` unchanged while auditing and preparing changes on this recovery branch.
2. Inventory all repository paths and inspect the remaining UI/backend functions and deployment metadata.
3. Identify whether a Cloudflare Worker source and D1 export/schema exist in another branch, commit, repository, local backup, or account export.
4. Define and test a Cloudflare API contract that preserves authentication, profile, order, driver approval, wallet and atomic commission behavior.
5. Only after the real Worker endpoint, D1 binding and data source are verified, update the frontend API base and remove the silent Firebase fallback. Do not point production at an unverified or empty database.
6. Migrate data only from a verified backup/source, then run end-to-end tests before switching production traffic.

## Current blockers

- Cloudflare account access is unavailable to the owner at present.
- No D1 export or verified backup is present in the repository evidence inspected so far.
- The Cloudflare Worker source and D1 binding configuration are present under `cloudflare-worker/` on `main`, but the frontend on `main` has `NAKLA_API_BASE` empty and silently falls back to Firebase Functions. The Worker URL is therefore not configured in the checked frontend source.
- GitHub access alone cannot read or change Cloudflare Worker secrets/bindings, deploy a Worker, or export a D1 database.

## Changes made on this recovery branch
- Corrected Firebase `adminDashboard` to return the pending driver rows in `pendingDrivers` and the count in `pendingDriversCount`, matching the current browser UI contract.
- Corrected Firebase `raiseOrderPrice` to add 10 EGP for all vehicles except heavy transport, which adds 50 EGP, matching the UI and Cloudflare Worker implementation.
- Hardened Cloudflare `acceptOrder`: the final conditional update rechecks that the order is still open at the exact price read, that the driver remains enabled and approved with a matching vehicle/refrigeration application, and that the wallet still covers the 10% commission. The D1 trigger debits the wallet and writes the ledger entry in the same statement transaction.
- Ran a local SQLite regression check against the committed D1 schema/trigger: a 500 EGP order accepted with a 50 EGP commission reduced a 100 EGP wallet to 50 EGP and wrote one ledger row; an order whose commission exceeded the remaining balance stayed open and did not change the wallet.
- The original `main` branch and production files were not modified.

## Status
The repository now has an isolated recovery branch with the audit and two backend contract corrections. The frontend-to-Cloudflare connection is not configured in the checked `main` source. Production migration, D1 binding at runtime, data migration and end-to-end service operation remain unverified and must not be represented as complete. In particular, the known deployed Worker URL could not be reached from the available network checker, and there is no Cloudflare account connector in this session to inspect live bindings/secrets or deploy.


## Second-pass integration review

7. The Worker validates Firebase ID tokens with Google's Secure Token JWK set, checks the project issuer/audience, and expects the Firebase project ID in the FIREBASE_PROJECT_ID environment variable. It also requires ADMIN_UID for administrator operations. Neither value is declared in the checked-in wrangler.toml; they must be configured in the Cloudflare Worker environment before those routes can work.
8. The checked-in Wrangler project is named nakla-api, while the previously identified Worker URL is nakla-egypt-api.gmalhmedy201077.workers.dev. A separate nakla-api Worker was also previously seen. The repository configuration alone does not establish which live Worker (if any) contains this source. Do not point the site at either hostname until the deployed source/version and D1 binding are confirmed.
9. The Worker route names used by the current UI are present in its dispatcher for profile, order creation/listing, driver application, acceptance, order progression/cancellation/price raise, wallet read, and basic driver approval/dashboard. This is source-level route coverage, not a successful integration test.
10. The Worker has no wallet-credit/top-up endpoint, and the current UI has no way for an administrator to credit a driver's wallet. New driver wallets are initialized at zero. Without a controlled funding/credit process or verified migration of existing wallet balances, drivers cannot accept paid-commission orders. No payment gateway is assumed or added.
11. The checked-in README explicitly labels the Worker as a staging/prototype and requires applying the schema, setting the two environment variables, migrating Firestore data, and testing every endpoint before switching traffic.
12. The checked frontend still has an empty API base and still silently falls back to Firebase callable functions. The UI home page also labels the service تجريبية. No safe production switch was made.
13. A direct live health check of the two previously known Worker hostnames could not be completed by the available network checker. This is inconclusive; it is not evidence that either Worker is down.

## Remaining release gates (not safely solvable from GitHub alone)

- Confirm which Cloudflare Worker is the intended production service and that its deployed version matches this reviewed source.
- Confirm runtime D1 binding points to the intended existing database; inspect row counts and take an export/backup before any schema or migration operation.
- Confirm the required Worker variables/secrets are configured without exposing their values.
- Establish a safe wallet-credit process and migrate verified users, applications, orders, balances and ledger records from Firestore (or a verified backup) without losing history.
- Only then set the frontend API base to the confirmed Worker URL, resolve the Firebase fallback intentionally, deploy the frontend, and run an authenticated end-to-end order/commission test.
