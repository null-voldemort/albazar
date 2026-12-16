# Platform control matrix

## Owner control surface

`/admin/control-center` is the primary-administrator-only control surface. It presents the runtime policies that are persisted in the `settings` table and saves each change through the existing allow-listed `PUT /api/admin/settings` endpoint.

Every setting mutation is validated on the server and the setting change plus its `UPDATE_SETTINGS` audit entry are committed in one SQLite immediate transaction. Secret API keys, merchant passwords, private keys, webhook HMAC secrets and provider bearer tokens are not editable or readable from this page; keep them in server environment configuration.

## Runtime controls

| Group | Control key | Effect / enforcement |
|---|---|---|
| Availability | `platform_maintenance_enabled` | Pauses all unsafe `/api` writes outside `/api/admin` and signed webhooks. Safe reads and logout remain available. |
| Availability | `customer_registration_enabled` | Rejects new customer signups; existing customer login is unaffected unless global maintenance is active. |
| Availability | `seller_registration_enabled` | Rejects new seller applications. |
| Availability | `accepting_orders` | Blocks new order placement on the server; existing orders remain available for fulfillment. |
| Checkout | `guest_checkout_enabled` | Requires customer authentication when disabled. |
| Checkout | `cod_enabled` | Disables Cash on Delivery checkout. |
| Checkout | `bank_transfer_enabled` | Controls manual bank-transfer checkout only. It does not enable bKash or Nagad. |
| Checkout | `stock_tracking_enabled` | Controls inventory enforcement and reservation behavior. |
| Checkout | `delivery_slots_enabled` | Controls customer delivery-time-slot selection. |
| Checkout | `shipment_tracking_enabled` | Controls manual shipment operations. |
| Marketplace | `reviews_enabled` | Controls verified-purchase review submission. |
| Marketplace | `review_auto_publish` | Controls automatic publication vs moderation. |
| Marketplace | `questions_enabled` | Controls product Q&A. |
| Marketplace | `wishlists_enabled` | Controls customer wishlists. |
| Marketplace | `saved_carts_enabled` | Controls saved cart snapshots. |
| Marketplace | `product_alerts_enabled` | Controls price and stock alerts. |
| Marketplace | `abuse_reports_enabled` | Controls customer marketplace reports. |
| Trust | `refunds_enabled` | Controls new customer refund requests; does not erase existing cases. |
| Trust | `support_enabled` | Controls new support tickets. |
| Trust | `disputes_enabled` | Controls new order disputes. |
| Trust | `risk_monitoring_enabled` | Controls automatic risk flags; flags do not directly seize funds or block customers. |
| Messaging | `notifications_enabled` | Controls notification outbox delivery. |
| Messaging | `email_notifications_enabled` | Enables email channel dispatch when a server-side gateway is configured. |
| Messaging | `sms_notifications_enabled` | Enables SMS channel dispatch when a server-side gateway is configured. |
| Events | `payment_webhooks_enabled` | Enables the signed normalized payment event receiver when configured. |
| Events | `shipment_webhooks_enabled` | Enables the signed normalized shipment event receiver when configured. |
| Data protection | `automatic_backups_enabled` | Controls scheduled snapshots; manual backup creation remains separately available. |

## Maintenance-mode behavior

Maintenance mode is deliberately read-only, not a full process shutdown:

- `GET`, `HEAD` and `OPTIONS` requests remain available for browsing and review.
- Requests that mutate customer or seller state return HTTP `503` with `code: PLATFORM_MAINTENANCE`.
- `/api/admin/*` remains available so the owner can disable maintenance mode.
- Signed `/api/webhooks/*` handlers are mounted before the maintenance middleware and continue to receive provider events.
- Customer and seller logout remain available.
- The storefront, customer authentication screen, and seller portal display a maintenance notice. Customer registration is visually hidden, and customer sign-in/password recovery controls are disabled during maintenance.

Do not enable maintenance mode until administrators are signed in and the owner knows how to reach `/admin/control-center`.

## Access model

- Primary administrators (`role=admin`) can access the Control Center.
- Staff accounts cannot access the Control Center, regardless of their `settings` permission.
- Existing staff permissions continue to scope individual work modules.
- Financial approvals, backup management, integration readiness, staff administration and other sensitive actions remain protected by their existing server-side permission/super-admin checks.
- Hiding a navigation link is not an authorization control; server middleware remains authoritative.

## Operational cautions

- Disabling order intake, payment methods, stock tracking, automated backups or notification delivery does not reverse already committed records.
- Disabling a feature stops eligible new actions; it does not delete customer data, order history, ledger journals, disputes or evidence.
- Wallet credentials and provider-specific API fields are not stored in the general-purpose `settings` table.
