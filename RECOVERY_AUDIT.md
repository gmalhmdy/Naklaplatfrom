# Nakla recovery audit (2026-12-05)

## Scope and safety
This is a read-only audit of the current `main` branch plus a recovery workspace. No production file was changed. This report is committed only to `recovery/cloudflare-free-audit`.

## Confirmed repository facts

1. The public app is a single-page `index.html` and currently initializes Firebase Authentication/Firestore/Functions.
2. `NAKLA_API_BASE` is an empty string in `index.html`. Therefore browser API calls do not target the Cloudflare Worker.
3. When `NAKLA_API_BASE` is empty, `call()` falls back to Firebase callable functions in region `europe-west1`.
4. The backend in `functions/src/index.ts` is Firebase Functions v2 using `firebase-admin` and Firestore. `functions/package.json` has a Firebase deploy script; it does not define a Cloudflare Worker build/deploy.
5. No `wrangler.toml`, `wrangler.json`, `wrangler.jsonc`, Worker entry point, or D1 schema was found at the repository root or the initially checked conventional paths. This does not prove no such files exist elsewhere or outside GitHub.
6. The Firebase backend's `acceptOrder` uses a Firestore transaction to validate driver approval, vehicle/refrigeration compatibility and wallet funds, then updates the order, deducts 10% commission and creates a ledger entry atomically. This is useful business logic to preserve during migration; it is not evidence of a deployed Cloudflare implementation.

## Confirmed application/backend contract mismatches

- The browser's `loadAdmin()` reads `r.pendingDrivers` as an array (and maps it to the admin list). The Firebase `adminDashboard` function returns `drivers` as the array and `pendingDrivers` as a numeric count. The admin driver list therefore cannot be rendered correctly with the current response contract.
- The browser displays a vehicle-dependent price increment of 10 EGP (or 50 EGP for heavy transport), but the Firebase `raiseOrderPrice` function always adds 20 EGP. The displayed promise and server behavior disagree.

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
- No Cloudflare Worker implementation or D1 binding configuration has been located in the inspected repository paths.
- GitHub access alone cannot read or change Cloudflare Worker secrets/bindings, deploy a Worker, or export a D1 database.

## Status
Code review has started. The frontend-to-Cloudflare connection is not configured in the inspected `main` source. Production migration and data recovery are not yet verified and must not be represented as complete.
