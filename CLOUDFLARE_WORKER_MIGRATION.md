# Nakla backend migration — Cloudflare Workers

## Scope and safety
- This branch is isolated from the published GitHub Pages site.
- Firebase Authentication remains the identity provider.
- Firestore remains the database in project nakla-46b65, region europe-west1.
- Cloudflare Worker is the only application backend entry point.
- Never place service-account credentials in this repository or browser code.
- Do not deploy Firebase Cloud Functions or enable Firebase billing as part of this migration.

## Existing callable API to preserve
1. getMyProfile
2. saveMyProfile
3. createOrder
4. submitDriverApplication
5. listAvailableOrders
6. acceptOrder
7. listMyOrders
8. getMyWallet
9. adminDashboard
10. adminApproveDriver
11. adminRejectDriver
12. updateOrderStatus
13. cancelOrder
14. raiseOrderPrice

The current browser calls the first 12 only. cancelOrder and raiseOrderPrice exist in the old Functions source but are not currently called by index.html.

## Existing data collections
- users/{uid}
- orders/{orderId}
- driverApplications/{uid}
- wallets/{uid}
- wallets/{uid}/entries/{entryId}

## Security requirements before production
- Verify Firebase ID tokens server-side; never trust a uid or role supplied in request JSON.
- Verify disabled, role, driverStatus and driver application status on every protected operation.
- Use a server-only Google service-account credential stored as a Cloudflare secret; never commit it.
- Use OAuth access tokens and Firestore REST API from the Worker.
- Use Firestore transactions for order acceptance, wallet balance change and ledger entry creation as one atomic operation.
- Enforce idempotency for financial acceptance to prevent duplicate commission debits.
- Validate request body size, fields, numeric ranges and allowed state transitions.
- Restrict CORS to the published Nakla origin; handle OPTIONS explicitly.
- Add rate limiting for authentication-backed write operations.
- Keep public Pages and production data untouched until all tests pass.

## Commercial rule currently implemented in the legacy backend
- Driver commission is 10% of order price.
- Current legacy acceptOrder debits the commission immediately on acceptance if wallet funds suffice.
- Do not silently change this to deferred commission: that is a business-rule change and must be explicitly reconciled before release.

## Known integration gaps
- index.html currently loads firebase-functions-compat.js and calls firebase.functions('europe-west1').httpsCallable.
- The browser call adapter must be replaced with an authenticated fetch to the Worker endpoint only after the Worker contract is implemented and tested.
- The browser does not currently expose cancelOrder or raiseOrderPrice.
- Firestore rules currently deny direct writes to orders, wallets and driverApplications; this is intentional and must remain so.
- The existing rules allow users to create their own users/{uid} document only when role is customer, and allow limited owner profile updates. Review profile creation flow against these rules before production.
- firebase.json still declares the legacy Functions deployment target; it must not be used for this Worker deployment.

## Release gate
No production deployment or claim of readiness until:
1. Worker source and configuration are complete.
2. Automated build and unit tests pass.
3. Integration tests cover every callable operation and authorization boundary.
4. Service-account secret is installed securely in Cloudflare.
5. Worker is deployed and smoke-tested against the intended Firebase project.
6. Browser adapter is switched and end-to-end tests pass.
