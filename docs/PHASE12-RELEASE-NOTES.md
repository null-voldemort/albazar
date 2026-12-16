# Al Bazar Phase 12 — Financial identity and reconciliation hardening

## Implemented

- Freeze order totals, currency/payment identity, and line items at the database layer after a payment intent exists or an order financial journal has been posted.
- Create bank-transfer payment intents only after initial order line items are inserted, so checkout can complete before the order becomes immutable.
- Reject admin item edits for bank-transfer orders and for orders with an existing financial journal; administrative notes remain editable.
- Make journal idempotency content-aware: an exact replay returns the existing posted journal, while a retry with a different currency or financial allocation fails with a conflict instead of silently reusing old accounting.
- Expand finance reconciliation with payment-intent amount/currency mismatches, payment receipt/journal status mismatches, seller payout journal mismatches, refund disbursement mismatches, and payout reservations above posted seller payable.
- Block seller payout approval and payment while any reconciliation discrepancy remains. Rejections remain available so administrators can release an outstanding reservation.
- Add the `financial_identity_guards` database migration (migration 16).
- Add `scripts/verify-phase16-migration.py` so the new SQLite guards and payout reservation query can be checked without Node native modules.

## Compatibility and behavior

- No customer-facing API route or payment gateway is activated.
- Bank-transfer orders can still have notes edited, but their commercial amount and items are immutable after the payment intent is created.
- If an unpaid bank-transfer order must change, cancel it and create a new order. A verified payment must be refunded through the existing refund workflow rather than cancelled or edited.
- Existing records are not rewritten by migration 16. The reconciliation dashboard reports detected historical mismatches; investigate them against provider/bank evidence before correcting records.

## Verification limits

The migration SQL was executed from the actual migration source using `python scripts/verify-phase16-migration.py`, including five blocked financial/item mutations and a permitted note update. The payout reservation SQL was also exercised against both covered and over-reserved examples. Global TypeScript syntax transpilation passed for 156 files, and the OpenAPI JSON/schema check passed. The new TypeScript runtime tests are included in `tests/phase12-financial-integrity.test.ts`; they require the project's installed runtime dependencies and have not been marked as passed in an environment without `better-sqlite3` and `tsx`.
