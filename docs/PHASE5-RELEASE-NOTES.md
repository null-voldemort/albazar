# Al Bazar — Phase 5 release notes

## Scope delivered

Phase 5 adds verified-purchase customer reviews, seller responses, review moderation, private support cases, order disputes, and a review-only risk signal queue. It is an additive schema and API change; it does not replace the existing storefront, checkout, seller portal, order lifecycle, or accounting journal.

### Customer reviews

- Customers can review an item only after the order is delivered and the order item belongs to their account.
- The database validates that the review's product, shop, and seller match the purchased order item.
- New reviews enter pending moderation. The owner can enable automatic publication where appropriate.
- Published reviews are displayed on product pages with masked customer names and aggregate product rating information.
- Sellers can add one public response to a published review.
- Purchase evidence and review content are immutable; moderation uses status transitions instead of deleting records.

### Support cases

- Customers can open support cases linked to their own orders and exchange messages with the support team.
- Administrators and authorized trust staff can assign cases, change priority/status, reply publicly, and add private internal notes.
- Customer message endpoints only return public messages; internal notes remain private.
- Ticket messages and status events are append-only.
- The primary administrator controls support availability and the maximum number of open tickets per customer. SQLite enforces both new-ticket and reopen limits to protect against concurrent requests.

### Order disputes

- Customers can open disputes for their own delivered orders within the configured window, optionally scoped to one order item.
- The database verifies order ownership, delivery status/date, and exact item/shop/seller association.
- A partial unique index prevents duplicate active disputes for the same order/customer/item under concurrent requests.
- Sellers can submit one response where their shop is involved. Administrators can review and resolve/reject cases.
- Dispute evidence and seller replies are immutable; customer responses do not expose private administrator resolution notes.

### Risk review

- Configurable signals identify repeated orders per phone/hour, unusually high order totals, and repeated refund requests.
- Risk evidence is deduplicated and immutable. Phone identifiers are stored as keyed HMAC tokens with a last-four-digit hint rather than plaintext phone numbers. Authorized trust staff can review/clear/confirm signals or add a manual review record.
- Risk signals are review-only: they do not automatically block accounts, cancel orders, reject refunds, or withhold seller balances.
- Risk thresholds and enablement are controlled by the primary administrator.

### Authorization and auditing

- Trust routes require the `trust` permission and sensitive write routes use the admin sensitive-action rate limiter.
- Policy-setting keys are allowlisted, validated on the server, and restricted to the primary administrator.
- Support assignment lookup returns only active staff IDs and display names.
- Administrative review, support, dispute, and risk mutations write their audit record inside the same immediate SQLite transaction as the state change. If the audit insert fails, the underlying mutation rolls back.

## Migrations and API

- Migration 10: `reviews_support_disputes_and_risk_controls`.
- API reference: `docs/API.md`.
- Machine-readable contract: `docs/openapi.json`.
- Database and workflow regression tests: `tests/trust-safety.test.ts`.
- API contract coverage: `tests/api-contract.test.ts`.

## Explicitly not included in this phase

Aggregate seller rating pages, product Q&A, abuse-report/appeal workflows, wishlists, saved carts, alert subscriptions, evidence-file uploads, malware scanning, and customer notification preferences are still outstanding. These are not represented as implemented features.

Automated risk signals are deliberately not a fraud decision engine. They create review records only.
