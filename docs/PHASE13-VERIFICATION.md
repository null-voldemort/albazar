# Phase 13 verification checklist

Run from the exact release archive on a clean Node.js 26.15.0 or supported patched LTS environment with network access:

```bash
npm ci
npm run lint
npm test
npm run build
npm audit --audit-level=high
```

## Workflow tests added

- Seller application is pending by default and operational endpoints are blocked until administrator approval.
- Approved seller can create a service location, category and product.
- Seller category and product endpoints reject cross-shop resource access.
- Authenticated customer can add/read cart items, place an order, and see the order in their own account.
- Successful checkout clears the authenticated cart.
- Customer cannot read another customer's or guest's order detail.
- Customer can cancel their own pending order and inventory is restored through the existing transactional handler.
- Seller can see and update its own shop's order, but cannot read a different shop's order.
- Seller and administrator cannot skip fulfillment stages. The valid fulfillment sequence works.
- Administrator can record COD cash collection only after delivery.
- Guest order tracking returns the saved delivery slot when delivery slots are enabled.

## Manual staging checklist

1. Create a customer account, add items to the cart, refresh the page, and confirm the cart persists.
2. Place a COD order and confirm stock decreases once, order totals match the preview, and the selected delivery slot appears in order detail and tracking.
3. Retry the same checkout idempotency key and confirm the original order is returned without another stock deduction.
4. Cancel an eligible pending order and confirm stock is restored exactly once. Confirm cancelled bank-transfer orders cannot be reopened with a terminal payment intent.
5. Register a seller, verify pending access is blocked, approve it as the primary administrator, then create a location/category/product.
6. Place an order for that seller's product and verify seller order lists/details are tenant-isolated.
7. Advance the order through each fulfillment stage, mark it delivered, and reconcile the resulting journal.
8. Attempt invalid status skips and cross-tenant reads/writes; expect `409` or `404`/`403` as appropriate.
9. Test multi-shop checkout separately with products from two shops and verify one order per shop shares the same batch number and that retries do not duplicate either order.

The API contract suite and isolated migration simulations were executed in this build environment. The expanded HTTP integration suite, full typecheck, production client/server builds, dependency audit and staging checklist have not been executed here. Do not deploy this phase as production-certified until the automated commands and staging checklist have completed successfully.
