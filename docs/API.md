# Al Bazar API Reference

**API version:** 1.8.0  
**Base path:** `/api`  
**Transport:** HTTPS in production  
**Content type:** `application/json` unless an endpoint explicitly accepts multipart data or returns a file.

This reference describes the routes registered by the current server. The authoritative field-level validators are the Zod schemas in the named controller files. The machine-readable route contract is `docs/openapi.json`. If a field is not listed in a request example below, do not assume it is accepted: check the handler schema before integrating.

**Contract coverage note:** every registered Express route is present in the OpenAPI route inventory. The Phase 8 audit found 118 older operations whose success responses still use a generic envelope description rather than a full field-level response schema; Phase 8 adds exact schemas for its new routes and the public shop directory, while completing those legacy response schemas remains Phase 9 work. See `docs/PHASE8-VERIFICATION.md`.

## Authentication and request safety

Authentication uses three independent HttpOnly cookies:

| Cookie | Principal | Issued by |
| --- | --- | --- |
| `albazar_token` | Customer | `/auth/signup`, `/auth/login` |
| `albazar_admin_token` | Administrator or staff | `/admin/auth/setup-initial`, `/admin/auth/login` |
| `albazar_seller_token` | Seller | `/seller/auth/register`, `/seller/auth/login` |

Cookies are signed JWT sessions. Account `token_version` is checked on each authenticated request; changing a password, blocking an account, or revoking sessions invalidates prior sessions. Production requires `JWT_SECRET` with at least 32 characters. Cookies become `Secure` when HTTPS is detected or `COOKIE_SECURE=true` is configured.

All unsafe `/api` methods (`POST`, `PUT`, `PATCH`, `DELETE`) pass CSRF verification. Browser clients must send a same-origin `Origin` or `Referer`. A non-browser client without either header must send `X-Requested-With: XMLHttpRequest`. Requests marked `Sec-Fetch-Site: cross-site` are rejected. If cross-origin access is required, configure exact origins in `CORS_ORIGIN` and send credentials.

Admin and seller responses use `Cache-Control: no-store`. Do not persist session cookies in application logs or expose them to JavaScript.

## Standard response and error behavior

| Status | Meaning |
| --- | --- |
| `200` | Request completed. |
| `201` | Resource created. |
| `400` | Invalid input or business-rule rejection. Zod errors include `error` and `details[]` with `field` and `message`. |
| `401` | Missing, invalid, expired, or revoked authentication. |
| `403` | Authenticated principal lacks access, is blocked, or fails CSRF verification. |
| `404` | Resource or API route not found. |
| `409` | Unique-value conflict or concurrent stock conflict. |
| `429` | Rate limit or account lockout. |
| `500` | Unexpected server error; internal exception details are not returned. |
| `503` | Ordering is disabled by store configuration. |

Typical success envelopes are endpoint-specific: examples include `{ "ok": true }`, `{ "items": [...] }`, `{ "user": {...} }`, `{ "order": {...} }`, and `{ "pagination": {...} }`. See each controller for the complete response object. Never treat a successful order response as proof of payment settlement. Cash on Delivery remains the default; the owner may enable manual Bank Transfer for signed-in customers.

## Public storefront API

| Method | Path | Access | Handler |
| --- | --- | --- | --- |
| GET | `/health` | Public | `server/src/index.ts` |
| GET | `/openapi.json` | Public machine-readable API contract | `server/src/index.ts` |
| GET | `/store/bootstrap` | Public; optional customer session | `getBootstrap` |
| GET | `/store/shops` | Public | `listShops` |
| GET | `/store/shops/:slug` | Public | `getShopBySlug` |
| GET | `/store/shop-locations` | Public | `getShopLocationsForCart` |
| GET | `/store/products` | Public | `listProducts` |
| GET | `/store/products/suggest` | Public | `searchSuggestions` |
| GET | `/store/products/:slug` | Public | `getProductDetail` |
| POST | `/store/coupons/validate` | Public | `validateCoupon` |

### Store listing query parameters

`GET /store/shops` accepts `search` (max 120 characters), `country` (max 80), and `official` (`true` or `false`).

`GET /store/products` accepts:

| Parameter | Type / accepted values | Default |
| --- | --- | --- |
| `category` | string | — |
| `shop` | string | — |
| `shopId` | positive integer | — |
| `search` | string, max 120 | — |
| `minPrice`, `maxPrice` | number, minimum 0 | — |
| `inStock`, `featured`, `offers` | `true` or `false` | — |
| `sort` | `newest`, `price_asc`, `price_desc`, `popular` | — |
| `page` | integer, minimum 1 | `1` |
| `limit` | integer, 1–48 | `12` |

`POST /store/coupons/validate` body:

```json
{ "code": "WELCOME", "subtotal": 500 }
```

## Customer authentication API

| Method | Path | Access | Handler |
| --- | --- | --- | --- |
| POST | `/auth/signup` | Public; strict rate limit | `signup` |
| POST | `/auth/login` | Public; strict rate limit | `login` |
| POST | `/auth/logout` | Public; clears customer cookie | `logout` |
| GET | `/auth/me` | Public; optional customer session | `me` |
| POST | `/auth/forgot-password` | Public; strict rate limit | `forgotPassword` |
| POST | `/auth/reset-password` | Public; strict rate limit | `resetPassword` |

`POST /auth/signup` body: `name` (2–100 characters), optional `email`, optional Bangladeshi `phone`, and `password` (8–128 characters, at least one letter and one digit). At least one of email or phone is required.

`POST /auth/login` body: `identifier` (email or phone) and `password`.

Authentication cookies are backed by persisted server-side sessions (migration 19). The JWT contains a server-generated `sid`; authenticated routes verify the matching session record, identity type, account ID, token version, revocation state and expiry. Logout revokes the current server-side session. Password changes/reset revoke prior sessions. Existing cookies issued before migration 19 do not contain `sid`, so all customers, sellers and administrators must sign in once again after deploying this migration. Session lifetime is currently seven days.

`POST /auth/forgot-password` body: `{ "identifier": "phone-or-email" }`.

`POST /auth/reset-password` body: `{ "token": "single-use-token", "newPassword": "AtLeast8Chars1" }`. Reset tokens are hashed at rest, expire after 60 minutes, and can be claimed only once.

## Customer account API

All routes require a valid customer session.

| Method | Path | Handler |
| --- | --- | --- |
| GET | `/account/profile` | `getProfile` |
| PUT | `/account/profile` | `updateProfile` |
| PUT | `/account/password` | `changePassword` |
| POST | `/account/addresses` | `createAddress` |
| PUT | `/account/addresses/:id` | `updateAddress` |
| DELETE | `/account/addresses/:id` | `deleteAddress` |
| GET | `/account/orders` | `listOrders` |
| GET | `/account/orders/:orderNumber` | `getOrderDetail` |
| POST | `/account/orders/:orderNumber/cancel` | `cancelOrder` |
| POST | `/account/orders/:orderNumber/reorder` | `reorderItems` |

Profile body: `name` (2–100), optional `email`, optional Bangladeshi `phone`; at least one contact method must remain. Password body: `currentPassword`, `newPassword` (8–128, letter and digit required). Address body: `label` (default `Home`), `recipient_name`, `phone`, positive `zone_id`, `full_address` (5–500), and optional `is_default`.

## Cart API

All routes require a valid customer session.

| Method | Path | Handler |
| --- | --- | --- |
| GET | `/cart` | `getCart` |
| POST | `/cart/sync` | `syncCart` |
| PUT | `/cart/items` | `setCartItem` |
| DELETE | `/cart/items/:productId` | `removeCartItem` |
| DELETE | `/cart` | `clearCart` |

`POST /cart/sync` body: `{ "items": [{ "productId": 1, "quantity": 2 }] }` (up to 100 entries; each quantity 1–999). `PUT /cart/items` body: `{ "productId": 1, "quantity": 2 }` (quantity 0 removes the item; maximum 999).

## Order API

| Method | Path | Access | Handler |
| --- | --- | --- | --- |
| POST | `/orders/preview` | Public; optional customer session | `previewOrder` |
| POST | `/orders` | Public; optional customer session; write rate limit | `placeOrder` |
| GET | `/orders/track` | Public; tracking rate limit | `trackOrder` |

Preview body: `items` (non-empty array of `{productId, quantity}`), optional `zoneId`, optional `shopLocations` object mapping shop IDs to positive location IDs, optional `couponCode`.

Place-order body adds `customerName` (2–100), `customerPhone`, optional `customerEmail`, `deliveryAddress` (5–500), optional `deliveryTimeSlot`, and optional `orderNote` (max 500). Prices, fees, discounts, tax, stock, and commission are recalculated on the server. Client-supplied totals are not authoritative. Stock deductions and order creation are performed in an immediate database transaction. Send an optional `Idempotency-Key` request header (16–128 characters from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:`, `-`) and reuse the same key for retries of the same logical order. Keys are scoped to the customer session or normalized guest phone, retained for 30 days, and replay the original response; reusing a key with a different request body returns `409`. Current checkout methods are Cash on Delivery and owner-enabled manual Bank Transfer. bKash and Nagad are not yet checkout methods.

`GET /orders/track` requires query parameters `orderNumber` (minimum 3 characters) and `phone` (minimum 6 characters). Both must match the same order record after phone normalization. The response exposes the matched order and its item/status history projection; it does not expose other customers' orders.

## Seller API

Seller registration and login are public but rate-limited. Shop operations require an authenticated seller whose application is approved and whose shop is not suspended.

| Method | Path | Access | Handler |
| --- | --- | --- | --- |
| POST | `/seller/auth/register` | Public; rate-limited | `registerSeller` |
| POST | `/seller/auth/login` | Public; rate-limited | `sellerLogin` |
| POST | `/seller/auth/logout` | Public; clears seller cookie | `sellerLogout` |
| GET | `/seller/auth/me` | Authenticated seller | `sellerMe` |
| PUT | `/seller/auth/password` | Authenticated seller; sensitive rate limit | `changeSellerPassword` |
| GET | `/seller/dashboard` | Approved seller | `getSellerDashboard` |
| POST | `/seller/upload` | Approved seller; multipart images | `uploadSellerImages` |
| GET / PUT | `/seller/shop` | Approved seller | `getSellerShop`, `updateSellerShop` |
| GET / POST / PUT / DELETE | `/seller/categories[/:id]` | Approved seller | Category handlers |
| GET / POST / PUT / DELETE | `/seller/products[/:id]` | Approved seller | Product handlers |
| GET / POST / PUT / DELETE | `/seller/locations[/:id]` | Approved seller | Location handlers |
| GET / POST / PUT / DELETE | `/seller/fees[/:id]` | Approved seller | Fee handlers |
| GET | `/seller/orders` | Approved seller | `listSellerOrders` |
| GET | `/seller/orders/:id` | Approved seller | `getSellerOrderDetail` |
| PATCH | `/seller/orders/:id/status` | Approved seller | `updateSellerOrderStatus` |

Seller registration body fields: `fullName`, `email`, `phone`, `country`, `city`, `businessType`, `shopName`, optional `shopTagline`, optional `notes`, and `password` (8–128 characters, at least one letter and one digit). New applications begin pending and require administrative approval.

Image upload uses `multipart/form-data`, field name `images`, maximum 6 files, maximum 5 MiB per file. Only JPEG, PNG, and WebP are accepted; images are decoded, resized, and re-encoded as WebP before storage.

## Administrative API

All protected routes require the administrator cookie. Staff accounts additionally require the named permission. The primary administrator alone can manage staff accounts and database backups.

### Authentication and dashboard

| Method | Path | Access |
| --- | --- | --- |
| GET | `/admin/auth/setup-status` | Public |
| POST | `/admin/auth/setup-initial` | Public; strict rate limit; only before an administrator exists |
| POST | `/admin/auth/login` | Public; strict rate limit |
| POST | `/admin/auth/logout` | Clears administrator cookie |
| GET | `/admin/auth/me` | Administrator/staff |
| PUT | `/admin/auth/password` | Administrator/staff; sensitive rate limit |
| GET | `/admin/dashboard` | Any of `dashboard`, `orders`, `products`, `customers`, `sellers` |
| GET | `/admin/orders/alerts` | `orders` |

### Catalogue and content

| Method | Path | Required permission |
| --- | --- | --- |
| POST | `/admin/upload` | Any of `products`, `categories`, `banners`, `settings` |
| GET / POST / PUT / DELETE | `/admin/products[/:id]` | `products` |
| POST | `/admin/products/bulk` | `products` |
| GET | `/admin/products/export/csv` | `products` |
| POST | `/admin/products/import/csv` | `products` |
| GET / POST / PUT / DELETE | `/admin/categories[/:id]` | `categories` |
| GET / POST / PUT / DELETE | `/admin/banners[/:id]` | `banners` |
| GET / POST | `/admin/broadcasts` | `banners` |
| GET | `/admin/broadcasts/targets?type=shop\|product\|category&q=` | `banners` |
| PUT / DELETE | `/admin/broadcasts/:id` | `banners` |
| PATCH | `/admin/broadcasts/:id/active` | `banners` |
| GET / POST / PUT / DELETE | `/admin/coupons[/:id]` | `coupons` |

### Orders and customers

| Method | Path | Required permission |
| --- | --- | --- |
| GET | `/admin/orders` | `orders` |
| GET | `/admin/orders/:id` | `orders` |
| PATCH | `/admin/orders/:id/status` | `orders` |
| PATCH | `/admin/orders/:id/cash` | `orders` |
| PUT | `/admin/orders/:id` | `orders` |
| GET | `/admin/customers` | `customers` |
| GET | `/admin/customers/:id/orders` | `customers` |
| PATCH | `/admin/customers/:id/block` | `customers` |
| POST | `/admin/customers/:id/reset-token` | `customers`; sensitive rate limit |
| POST | `/admin/customers/:id/temp-password` | `customers`; sensitive rate limit |

Order status body: `{ "status": "pending|confirmed|packed|out_for_delivery|delivered|cancelled|returned", "note": "optional note" }`. The fulfillment sequence is strict: `pending → confirmed → packed → out_for_delivery → delivered → returned`. Orders may be cancelled while pending, confirmed, or packed. Dispatched orders cannot be cancelled. Only a delivered order can be marked returned, and a returned order is terminal. A cancelled Cash on Delivery order can only be reopened as pending or confirmed, and stock is revalidated before reopening. A cancelled bank-transfer order cannot be reopened because its payment intent is terminal; place a new order instead. Returned items are not automatically restored to sellable stock; a separate inspection/restock workflow is required. Cash collection body: `{ "cash_collected": true }`; marking cash collected is allowed only for Cash on Delivery orders after delivery. Customer block body: `{ "is_blocked": true }`. Order edit body supports optional `admin_notes`, `order_note`, and `items` (each item has positive `productId` and `quantity` 1–999). Item edits are restricted to pending or confirmed orders and are rejected once a bank-transfer payment intent or any order financial journal exists; cancel an unpaid bank-transfer order and place a new order when its items must change. Order note fields remain editable.

### Delivery, settings, sellers, and staff

| Method | Path | Required permission |
| --- | --- | --- |
| GET / POST / PUT / DELETE | `/admin/delivery-zones[/:id]` | `delivery` |
| GET / POST / PUT / DELETE | `/admin/delivery-slots[/:id]` | `delivery` |
| GET / PUT | `/admin/settings` | `settings` |
| GET | `/admin/sellers` | `sellers` |
| PATCH | `/admin/sellers/:id/review` | `sellers`; sensitive rate limit |
| GET | `/admin/shops` | Any of `sellers`, `products`, `categories`, `orders` |
| POST / PUT | `/admin/shops[/:id]` | `sellers`; sensitive rate limit |
| GET / POST / DELETE | `/admin/shops/:id/locations[/:locId]` | Any of `sellers`, `delivery` |
| GET | `/admin/logs` | `logs` |
| GET / POST | `/admin/backups` | Primary administrator only; create is rate-limited |
| GET | `/admin/backups/:filename` | Primary administrator only; rate-limited |
| POST | `/admin/backups/:filename/verify` | Primary administrator only; sensitive rate limit; read-only integrity verification |
| GET | `/admin/database/health` | Primary administrator only; read-only live SQLite diagnostics |
| GET / POST / PUT / DELETE | `/admin/staff[/:id]` | Primary administrator only; mutations are rate-limited |
| POST | `/admin/staff/:id/revoke` | Primary administrator only; rate-limited |

`PUT /admin/settings` accepts a partial JSON object with 1–100 properties. Every value must be a string. Unknown keys are rejected; the server enforces a strict allowlist and validates each field. Boolean settings are the strings `true` or `false`. `currency_code` is three uppercase letters; `currency_position` is `before` or `after`; `order_prefix` is 1–8 uppercase letters/numbers. Numeric controls include `tax_rate` (0–100), `free_delivery_global_min` (0–10,000,000), `low_stock_threshold` (integer 0–1,000,000), `default_seller_commission_rate` (0–100), `default_seller_handling_fee` (0–500,000), `default_seller_min_order_amount` (0–5,000,000), `order_minimum_subtotal` (0–5,000,000), `order_maximum_total` (1–10,000,000), `max_distinct_items_per_order` (integer 1–100), and `max_quantity_per_item` (integer 1–999). Backup controls include `automatic_backups_enabled` (`true`/`false`), `backup_interval_hours` (integer 1–168), and `backup_retention_count` (integer 1–90). Owner-only refund controls include `refunds_enabled` (`true`/`false`), `refund_window_days` (integer 1–365, measured from order creation), and `refund_max_requests_per_order` (integer 1–20; rejected requests count toward the limit). `refunds_enabled=false` stops new customer requests but does not delete, cancel or hide existing requests or approved liabilities. Owner-only `shipment_tracking_enabled` (`true`/`false`) controls manual shipment creation and status updates; existing shipment records and history remain readable. These owner-only controls are enforced server-side, not just hidden in the admin interface. Additional controls include `cod_enabled`, `guest_checkout_enabled`, and `stock_tracking_enabled`; these are enforced by the order/cart APIs, not only by the UI. A minimum subtotal greater than the maximum order total is rejected when both are submitted together. Seller defaults apply only to new applications; existing shops are unchanged. Only explicitly public settings are exposed by the storefront bootstrap endpoint.

### Administrator catalogue request bodies

`POST` and `PUT /admin/products[/:id]` accept: `shop_id` (optional positive integer or null), `category_id` (positive integer or null), `name` (2–160), `sku` (2–60), `description` (max 4,000; default empty), `price` (number, minimum 0), optional `discount_price` (number or null), `extra_fee` (minimum 0; default 0), `unit` (1–40; default `piece`), `stock_quantity` (integer, minimum 0), `low_stock_threshold` (integer, minimum 0; default 10), `is_featured` and `is_active` (booleans), and `images` (array of non-empty image URL strings). The server creates the slug and normalizes the SKU to uppercase.

`POST` and `PUT /admin/categories[/:id]` accept optional `shop_id`, `parent_id` (positive integer or null), `name` (2–100), `description` (max 500), `image_url` (max 500), `sort_order` (non-negative integer), and `is_active` (boolean).

`POST` and `PUT /admin/delivery-zones[/:id]` accept `name` (2–120), `area_code` (max 30), `delivery_charge` (non-negative), `min_order_amount` (non-negative), optional `free_delivery_min` (non-negative or null), `is_active`, and `sort_order` (non-negative integer).

`POST` and `PUT /admin/delivery-slots[/:id]` accept `label` (2–120), `start_time` and `end_time` (max 20), `is_active`, and `sort_order` (non-negative integer).

`POST` and `PUT /admin/banners[/:id]` accept `title` (2–160), `subtitle` (max 400), `cta_text` (max 60), `cta_link` (max 200), `image_url` (max 500), `section` (`hero`, `featured`, or `announcement`), `sort_order` (non-negative integer), and `is_active`.

`POST` and `PUT /admin/coupons[/:id]` accept `code` (2–40), `discount_type` (`percentage` or `fixed`), positive `discount_value`, `min_order_amount` (non-negative), optional `max_discount` (non-negative or null), optional `usage_limit` (positive integer or null), optional `expires_at`, and `is_active`.

`POST /admin/products/bulk` accepts `ids` (non-empty array of positive integers) and `action` (`activate`, `deactivate`, `delete`, `feature`, or `unfeature`). `POST /admin/products/import/csv` accepts `{ "csvText": "..." }` with a maximum of 500,000 characters. CSV import matches existing products by uppercase SKU and applies rows in one transaction.

`PATCH /admin/sellers/:id/review` accepts `action` (`approve`, `reject`, `suspend`, or `unsuspend`), optional `reason` (max 500), optional `commission_rate` (0–100), and optional `is_verified` (boolean).

### Seller-managed resource request bodies

Seller category bodies use `parent_id` (positive integer or null), `name` (2–100), `description` (max 500), `image_url` (safe image URL), `sort_order` (non-negative integer), and `is_active`.

Seller product bodies use `category_id` (positive integer or null), `name` (2–160), `sku` (2–60), `description` (max 4,000), `price` (non-negative), optional `discount_price`, `extra_fee` (0–10,000), `unit` (1–40), `stock_quantity` and `low_stock_threshold` (non-negative integers), `is_active`, and `images` (array of safe image URLs).

Seller location bodies use `country` (2–80), `region_city` (2–120), `area_code` (max 30), `shipping_fee` (non-negative), `min_order_amount` (non-negative), optional `free_shipping_min`, `estimated_delivery` (2–80), `is_active`, and `sort_order` (non-negative integer). `PATCH /seller/orders/:id/status` accepts `status` (`pending`, `confirmed`, `packed`, `out_for_delivery`, `delivered`, `cancelled`, or `returned`) and optional `note` (max 300). The same strict fulfillment sequence applies: `pending → confirmed → packed → out_for_delivery → delivered → returned`. Orders may be cancelled while pending, confirmed, or packed; dispatched orders cannot be cancelled; delivered orders can only become returned; returned orders are terminal; and cancelled Cash on Delivery orders can only be reopened as pending or confirmed after stock is revalidated; cancelled bank-transfer orders cannot be reopened because their payment intent is terminal. Returned inventory is never automatically restocked.

Seller fee bodies use `name` (2–100), `fee_type` (`fixed` or `percentage`), `amount` (0–50,000; percentage fees cannot exceed 100), and `is_active`.

## Rate limits

The current in-process defaults are:

| Limiter | Window | Maximum |
| --- | --- | --- |
| General API | 60 seconds | 300 requests |
| Customer authentication | 15 minutes | 20 requests |
| Administrator/seller authentication | 15 minutes | 8 failed requests (successful requests skipped) |
| Sensitive administrator/seller actions | 15 minutes | 40 requests |
| Order writes | 10 minutes | 40 requests |
| Order tracking | 15 minutes | 10 requests |

These counters are process-local. For multi-instance deployments, use a shared rate-limit store before scaling horizontally.

## Database and operational endpoints

`GET /health` returns `{ "status": "ok", "service": "Al Bazar" }`. It is a process liveness response, not a full database-readiness or dependency health report.

Backup endpoints are primary-administrator-only. Automatic backups can be enabled or disabled by the primary administrator, scheduled from 1 to 168 hours, and configured to retain 1–90 snapshots. Settings are read dynamically by the running process at five-minute intervals; schedule changes do not require a restart. Backups use the SQLite online backup API and are checked with both `PRAGMA integrity_check` and `PRAGMA foreign_key_check` before being exposed for download. Each database snapshot is paired with its trust-evidence manifest and content-addressed evidence blobs; all evidence objects are SHA-256 verified when the backup is created. `POST /admin/backups/:filename/verify` repeats the SQLite checks and verifies the selected snapshot's sidecar manifest and every referenced evidence blob read-only. `GET /admin/database/health` reports live integrity, foreign-key violations, database size, page counts, and journal mode. These diagnostic endpoints do not repair records or modify the database. A backup file is not a substitute for a tested restore procedure; restoration remains a controlled maintenance operation requiring the application to be stopped before replacing a SQLite database. The OpenAPI contract is served at `GET /api/openapi.json`.

## Contract source map

| Domain | Source of request validation and response behavior |
| --- | --- |
| Customer auth | `server/src/controllers/authController.ts` |
| Account and addresses | `server/src/controllers/accountController.ts` |
| Cart | `server/src/controllers/cartController.ts` |
| Orders and tracking | `server/src/controllers/orderController.ts` |
| Storefront | `server/src/controllers/storeController.ts` |
| Administrator auth and staff | `server/src/controllers/adminAuthController.ts` |
| Administrator catalogue, settings, backups | `server/src/controllers/adminCatalogController.ts` |
| Administrator orders and customers | `server/src/controllers/adminOrdersController.ts` |
| Administrator sellers and shops | `server/src/controllers/adminMarketplaceController.ts` |
| Financial ledger and seller settlements | `server/src/controllers/financeController.ts`, `server/src/services/finance.ts` |
| Seller auth | `server/src/controllers/sellerAuthController.ts` |
| Seller portal | `server/src/controllers/sellerPortalController.ts` |

The OpenAPI document lists every registered route and its authentication class. Field-level schemas remain grounded in the controller validators; update both the controller and this reference/OpenAPI contract in the same change whenever an endpoint changes.

## Financial ledger and seller settlements (Phase 3)

The financial subsystem uses append-only double-entry journals. Every posted journal must contain at least two entries, balance debits and credits for its currency, and is immutable at the SQLite trigger layer. Corrections are represented by new offsetting journals; posted journals and entries cannot be edited or deleted. The chart of accounts currently includes cash on hand (`1000`), COD receivable (`1010`), payout clearing (`1020`), seller payable (`2000`), customer refund payable (`2010`), marketplace commission revenue (`4000`), official-shop sales revenue (`4010`), and opening-balance equity (`3000`).

The migration adds integer minor-unit mirrors to product prices, order totals and order-item money fields. Historical floating-point columns are retained for compatibility with existing API responses and calculations; SQLite triggers keep the integer mirrors synchronized on new writes and updates. The current accounting display conversion assumes a two-decimal currency scale (100 minor units per major unit). Currency-exponent configuration for currencies with zero or three decimal places is not yet implemented; do not enable such currencies for settlement. Migration 16 freezes an order’s monetary totals, payment identity and line items at the database layer once a payment intent is created or an order financial journal exists. Bank-transfer payment intents are created after initial order lines are stored. Admin item edits on bank-transfer orders are rejected; cancel an unpaid order and place a new one when its items must change. Journal idempotency accepts an exact replay only and rejects a retry that reuses a source key with different financial entries.

### Automatic ledger events

- When an order becomes `delivered`, the system records a delivery journal: debit COD receivable for the order total; credit seller payable for the seller net amount; credit marketplace commission revenue for the platform commission. Official-shop sales are credited to official-shop sales revenue rather than seller payable. The delivery journal is written in the same SQLite transaction as the status change.
- When an administrator confirms COD cash collection, the system records debit cash on hand and credit COD receivable, atomically with the collection flag. A confirmed cash collection cannot be unset.
- When a delivered order becomes `returned`, the original delivery journal is offset. If COD has not been collected, the receivable is reversed; if cash was collected, a customer refund payable is recorded. This is an accounting liability, not proof that the customer has been refunded. Phase 4 adds an evidence-backed refund request, approval and manual payment-recording workflow; it does not initiate an external transfer.
- Seller payout approvals reserve existing seller payable. When the primary administrator selects `mark_paid`, the server requires an external transfer reference and posts a journal debiting seller payable and crediting payout clearing. This action records a manual payment already made outside the application; it does not initiate a bank or mobile-financial-service transfer.

### Seller endpoints

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| GET | `/seller/finance` | Approved seller | Returns the current shop's posted payable balance, active payout reservations, available request amount, last 50 payout requests and last 50 seller ledger entries. |
| POST | `/seller/finance/payout-requests` | Approved seller; sensitive rate limit | Creates a request that reserves funds if available. |

`POST /seller/finance/payout-requests` body:

```json
{
  "amount": 1250.50,
  "payout_method": "mobile_financial_service",
  "seller_note": "Optional note for the administrator"
}
```

`Idempotency-Key` is required (16–128 safe characters) and scoped to the authenticated seller. A replay with the same payload returns the original request; reuse with a changed payload returns `409`. `amount` is a positive major-currency decimal (two decimal places supported; maximum 100,000,000). `payout_method` is `bank_transfer`, `mobile_financial_service`, or `cash`. The response is `201` with `{ "id": 123, "status": "requested", "amountMinor": 125050, "currencyCode": "BDT" }`. No bank account or wallet credential is collected by this endpoint.

The seller finance response returns `currencyCode`, `payableMinor`, `reservedPayoutMinor`, `availableForRequestMinor`, `payoutRequests[]`, and `ledgerEntries[]`. Minor-unit fields are integer values; 100 minor units equal one major unit for the supported two-decimal accounting scale.

### Administrator endpoints

| Method | Path | Permission | Behavior |
|---|---|---|---|
| GET | `/admin/finance/overview` | `finance` | Chart of accounts balances, reconciliation counters, payout totals and latest journals. |
| GET | `/admin/finance/payout-requests?status=all&page=1&limit=25` | `finance` | Paginated payout queue; status filter is `all`, `requested`, `approved`, `rejected`, or `paid`; limit is 1–100. |
| GET | `/admin/finance/opening-balances/shops` | `finance` | Lists seller shops whose historical delivered/returned orders have not been reconciled into opening balances. |
| POST | `/admin/finance/opening-balances` | Primary administrator only; sensitive rate limit | Records one permanent, evidence-backed opening balance per seller shop. |
| PATCH | `/admin/finance/payout-requests/:id` | Primary administrator only; sensitive rate limit | Approves, rejects or records a manually completed payout. |

Opening-balance reconciliation is required for historical delivered and returned seller orders. `GET /admin/finance/opening-balances/shops` returns `shop_id`, seller/shop names, `legacy_order_count`, delivered and returned order counts, historical delivered gross minor units, historical delivered seller-net minor units, and historical returned seller-net minor units. The administrator must reconcile all pre-ledger deliveries, returns and off-platform payments against statements before recording the net amount actually still owed. `POST /admin/finance/opening-balances` accepts `shop_id`, `amount`, `direction` (`payable_to_seller`, `receivable_from_seller`, or `fully_settled`), `evidence_reference` (3–120 characters), and optional `admin_note` (max 500). `fully_settled` requires amount zero. A positive payable creates debit opening-balance equity / credit seller payable; a seller receivable creates debit seller payable / credit opening-balance equity. A zero fully-settled record creates no money journal but still permanently marks the historical period as reconciled. Each shop can be reconciled once. Records are immutable and the action is added to the administrator audit log. The server derives seller identity from the selected shop; the client cannot supply a seller ID.

PATCH body examples:

```json
{ "action": "approve", "admin_note": "Verified seller balance" }
```

```json
{ "action": "reject", "admin_note": "Payout details require correction" }
```

```json
{ "action": "mark_paid", "external_reference": "BANK-TRANSFER-REFERENCE", "admin_note": "Transferred outside the application" }
```

Allowed transitions are `requested -> approved|rejected` and `approved -> rejected|paid`. Paid and rejected requests are terminal. `mark_paid` requires a non-empty external reference and posts the payout journal in the same database transaction as the status change. Financial fields on payout requests are immutable, and payout requests cannot be deleted.

### Important legacy-data boundary

Migration 7 backfills integer minor-unit mirrors but deliberately does not post historical delivered/returned orders into seller payable. Older deliveries may already have been settled outside the application, so automatically creating new seller liabilities would risk double-paying sellers. The financial overview exposes `legacyDeliveredOrdersNotPosted` (includes legacy returns), payment-intent amount/currency mismatches, payment receipt status/journal mismatches, payout journal mismatches, refund disbursement mismatches, and payout reservations above seller payable. Seller payout approval and payment are server-locked until every reconciliation counter is zero; rejection remains available to release a reservation. Review historical settlements and establish documented opening balances before treating old orders as payable. Current delivery journals begin from events processed after the migration. The ledger is not a substitute for reconciling prior cash and seller settlements.

### Financial API error behavior

- `400`: invalid amount, payout method, field, or missing manual transfer reference.
- `401`: missing/invalid seller or administrator session.
- `403`: seller/shop ownership mismatch or insufficient administrator authority.
- `409`: insufficient available seller payable, invalid payout transition, missing delivery journal for a legacy return, or ledger posting failure.
- `429`: sensitive-action rate limit.

Posted journals are never returned for client modification; financial endpoints are `no-store` and require authenticated sessions. Only primary administrators can approve/reject/mark paid, while approved sellers can inspect their own shop statement and request payouts. The server derives seller and shop identifiers from the authenticated session; clients cannot submit another seller's identity.

## Customer refunds and shipment tracking (Phase 4)

Phase 4 adds customer-owned refund requests and an auditable administrative review path. It also adds manual shipment records and an append-only tracking timeline. These workflows do not claim a live payment gateway or courier-provider connection: an administrator records a refund already paid outside the application, and shipment events are currently entered by authorized staff.

### Customer refund endpoints

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| GET | `/account/orders/:orderNumber/refund-requests` | Customer session; order ownership | Lists refund requests for the specified order. |
| POST | `/account/orders/:orderNumber/refund-requests` | Customer session; order ownership; idempotency key | Requests a partial or full refund. |
| GET | `/account/orders/:orderNumber/shipment` | Customer session; order ownership | Returns customer-visible shipment information and event history, or `shipment: null`. |

`POST /account/orders/:orderNumber/refund-requests` requires an `Idempotency-Key` header with 16–128 safe characters and a JSON body:

```json
{
  "amount": 250.00,
  "reason_code": "damaged_item",
  "customer_note": "The item arrived damaged."
}
```

`amount` is a positive major-currency value, maximum 100,000,000, with no more than two decimal places. `reason_code` is one of `damaged_item`, `missing_item`, `wrong_item`, `quality_issue`, `delivery_issue`, or `other`; `customer_note` is optional and limited to 1,000 characters. The server converts the amount into integer minor units. Requests are accepted only for a delivered or returned order with a verified cash collection and the corresponding posted financial journal. A request does not mean the refund is approved or paid. The server rejects requests that would reserve more than the order's remaining refundable total. New requests also obey the owner-configured refund policy: refunds must be enabled, the order must be within `refund_window_days`, and the order must remain below `refund_max_requests_per_order` (all submitted requests, including rejected requests, count). An identical idempotent retry of an already-created request still returns its original request even if the policy was changed after the first submission.

The response is `201` with `{ "refund": { "id", "refund_number", "amount_minor", "currency_code", "status", "requested_at" } }`. Replaying an identical payload with the same idempotency key returns the existing request identifier; reusing the key with a changed payload returns `409`. The list response is `{ "items": [...] }`; each customer item contains only the request identifier/number, amount in minor units, currency, reason, customer-submitted note, status and request/review/payment timestamps. Internal administrator notes, staff identifiers and manual transfer references are not exposed to customers.

### Administrative refund queue

| Method | Path | Permission | Behavior |
|---|---|---|---|
| GET | `/admin/finance/refund-requests?status=all&page=1&limit=25` | `finance` | Lists refund requests in a paginated queue. |
| PATCH | `/admin/finance/refund-requests/:id` | Primary administrator only; sensitive rate limit | Approves, rejects or records a completed manual refund payment. |

The status filter is `all`, `requested`, `approved`, `rejected`, or `paid`; page starts at 1 and limit is 1–100. The PATCH body accepts one of:

```json
{ "action": "approve", "admin_note": "Evidence reviewed." }
```

```json
{ "action": "reject", "admin_note": "The order does not meet the refund policy." }
```

```json
{
  "action": "mark_paid",
  "refund_method": "bank_transfer",
  "external_reference": "TRANSFER-REFERENCE-001",
  "admin_note": "Manually transferred and verified."
}
```

`refund_method` is `cash`, `bank_transfer`, or `mobile_financial_service`. `external_reference` is required for `mark_paid` and must be 3–120 characters. Allowed status transitions are `requested -> approved|rejected` and `approved -> paid`; paid and rejected records are terminal. Approval records the refund payable in the accounting journal. For a returned order, the return journal already established the outstanding refund liability, so approval does not duplicate that liability. `mark_paid` requires evidence of a completed external transfer and posts the journal that settles the customer refund payable. It does not call a bank, wallet, or payment network.

Refund approvals check the seller payable allocation against outstanding seller payout reservations. If approving a refund or posting an order return would consume money already reserved for a seller payout, the accounting action is rejected until that payout request is released or otherwise resolved. An order return must not post negative seller payable or silently invalidate an outstanding payout reservation. The check and journal posting execute under an immediate write transaction to serialize concurrent finance operations. A partial refund followed by a full order return reverses only the remaining amount; it does not double-credit refund payable.

### Shipment administration endpoints

| Method | Path | Permission | Behavior |
|---|---|---|---|
| GET | `/admin/shipments?page=1&limit=25&status=all` | `delivery` | Paginated shipment queue. |
| GET | `/admin/orders/:id/shipment` | `delivery` | Full administrative shipment record and event history. |
| PUT | `/admin/orders/:id/shipment` | `delivery`; sensitive rate limit | Creates or updates manual shipment details. |
| POST | `/admin/orders/:id/shipment/events` | `delivery`; sensitive rate limit | Appends an idempotent tracking event and updates shipment status. |

Shipment list page must be an integer from 1 to 100,000; limit must be an integer from 1 to 100. `status` is `all`, `label_created`, `picked_up`, `in_transit`, `out_for_delivery`, `delivered`, `delivery_failed`, `returned_to_sender`, or `cancelled`.

`PUT /admin/orders/:id/shipment` accepts:

```json
{
  "carrier_name": "Local Delivery Service",
  "service_name": "Standard",
  "tracking_number": "TRACK-REFERENCE-001",
  "tracking_url": "https://tracking.example.test/001",
  "estimated_delivery_at": "2026-12-18T18:00:00+06:00",
  "shipping_cost_minor": 8500,
  "admin_note": "Internal dispatch note."
}
```

`carrier_name` is required (2–100 characters); service name is optional (max 100), tracking number optional (max 120), URL optional (max 500 and HTTPS only; Tracking URLs must use HTTPS), ETA optional (max 40 characters), shipping cost is an integer minor-unit amount from zero through the safe integer maximum, and admin note is optional (max 500). Cancelled or returned orders cannot receive new shipments. Carrier and tracking identifiers cannot be changed after pickup; corrections require an owner-level operational process rather than silently rewriting an active shipment.

`POST /admin/orders/:id/shipment/events` body:

```json
{
  "status": "in_transit",
  "note": "Parcel is moving to the destination hub.",
  "occurred_at": "2026-12-15T10:30:00+06:00",
  "event_key": "carrier-event-reference-001"
}
```

`status` must follow the shipment transition graph. `event_key` is 16–128 characters and unique per shipment; replaying the same key and status returns the existing event identifier, while using it for another status returns `409`. `note` is visible in the customer's tracking timeline, so staff must not put private customer, payment or security information in it. `occurred_at` is optional ISO-8601 with timezone offset. A shipment cannot be marked `delivered` until the marketplace order itself is delivered and the financial delivery journal exists. Shipment transitions, initial state, HTTPS tracking URLs, delivery-journal prerequisite and post-pickup carrier/tracking locks are also enforced by SQLite triggers. Shipment events cannot be edited or deleted; a later correction is another event where a valid transition exists.

The initial lifecycle is `label_created -> picked_up -> in_transit -> out_for_delivery -> delivered`. Exceptions may enter `delivery_failed` and retry to `out_for_delivery` or `in_transit`, or end at `returned_to_sender`. `cancelled`, `delivered`, and `returned_to_sender` are terminal shipment statuses. Order delivery and shipment delivery are intentionally separate state transitions: order financial recognition is performed first, then delivery tracking is confirmed.

### Refund and shipment error responses

- `400`: malformed order ID/number, invalid decimal, refund reason, status, URL, timestamp, idempotency key, page or limit.
- `401`: customer or administrator session missing, expired or revoked.
- `403`: insufficient admin permission; customer order ownership failures are returned as `404` to avoid disclosing order existence.
- `404`: order or refund request not found.
- `409`: refund amount exceeds remaining refundable value; refunds are disabled or the order is outside the configured request window/limit; order lacks confirmed collection/ledger entries; payout reservation prevents approval; shipment tracking is disabled; invalid refund/shipment transition; or idempotency key reused with a different payload.
- `429`: sensitive-operation rate limit.

Customer endpoints always verify ownership from the authenticated user session and order number; a customer-supplied user ID is never accepted. Administrative refund actions require the primary administrator even when staff have `finance` read access. Shipment write actions require `delivery` permission and are audited. Tracking responses intentionally exclude internal shipment admin notes and shipping-cost values.


## Customer reviews, support and disputes

All endpoints in this section require the authenticated customer cookie `albazar_token`. The authenticated user ID is always taken from the session; the client must not send a customer/user ID. Customer support messages are append-only. Customer conversation reads exclude internal staff notes. New-review and dispute creation are subject to the owner-controlled settings described below.

| Method | Path | Request | Success response |
|---|---|---|---|
| GET | `/account/reviews/eligible` | No body | `{ "items": [EligibleReviewItem] }` |
| GET | `/account/reviews` | No body | `{ "items": [CustomerReviewItem] }` |
| POST | `/account/orders/:orderNumber/items/:itemId/reviews` | `CustomerReviewCreateRequest` | `201 { "review": CustomerReviewCreated }` |
| GET | `/account/support/tickets` | No body | `{ "items": [CustomerSupportTicketItem] }` |
| POST | `/account/support/tickets` | `CustomerSupportTicketCreateRequest` | `201 { "ticket": { "id", "ticket_number", "status" } }` |
| GET | `/account/support/tickets/:id/messages` | No body | `{ "messages": [CustomerSupportMessageItem] }` |
| POST | `/account/support/tickets/:id/messages` | `{ "body": string }` | `201 { "ok": true }` |
| GET | `/account/disputes` | No body | `{ "items": [CustomerDisputeItem] }` |
| POST | `/account/disputes` | `CustomerDisputeCreateRequest` | `201 { "dispute": { "id", "dispute_number", "status" } }` |

### Verified-purchase reviews

`GET /account/reviews/eligible` returns up to 100 order-item candidates from the customer's delivered orders, excluding any order item already reviewed by that customer. Each item includes `order_id`, `order_number`, `delivered_at`, `order_item_id`, `product_id`, `product_name`, `product_sku`, nullable `shop_id`, nullable `shop_name`, and nullable `product_slug`.

`POST /account/orders/:orderNumber/items/:itemId/reviews` accepts:

```json
{
  "rating": 5,
  "title": "Good quality",
  "review_text": "The product matched the listing and arrived in good condition."
}
```

`rating` is an integer from 1 to 5; `title` is optional and at most 120 characters; `review_text` is required and 10–2,000 characters. The order number and item ID must identify an item in the authenticated customer's delivered order. One review per order item/customer is enforced by a unique constraint. New reviews are `pending`; only the owner-controlled `review_auto_publish=true` setting makes a new review immediately `published`. The response includes the created `review` with `id`, `product_id`, `rating`, `title`, `review_text`, `status` and `created_at`.

Customer `GET /account/reviews` items contain `id`, `rating`, `title`, `review_text`, `status`, `created_at`, `product_name`, `product_slug`, `shop_name`, `seller_response` and `seller_responded_at`. Product pages expose only published reviews, with a masked customer display name and a verified-purchase label. Sellers can respond once to a published review; a seller response cannot be overwritten or removed. Review content and purchase proof cannot be edited after submission. Moderation transitions are `pending -> published|rejected`, `published -> hidden`, and `hidden -> published`; rejected reviews are terminal.

### Customer support tickets

`POST /account/support/tickets` accepts:

```json
{
  "order_number": "ORDER-REFERENCE-001",
  "category": "order",
  "subject": "Question about my delivery",
  "message": "Please help me understand the latest delivery status for this order."
}
```

`order_number` is optional, max 64 characters, and when supplied must belong to the authenticated customer. `category` is `general`, `order`, `payment`, `delivery`, `product`, `seller`, `account`, or `other`; subject is 4–140 characters; message is 10–5,000 characters. Ticket creation and its first message are one database transaction. The owner can disable new tickets and set the maximum number of simultaneous open tickets per customer (1–30; default 5).

Ticket list items contain `id`, `ticket_number`, `category`, `subject`, `priority`, `status`, nullable `order_id`, nullable `order_number`, `last_message_at`, `created_at` and a customer-visible `message_count`. Customer messages are `{ "body": string }` with 1–5,000 characters. A customer cannot add messages to a closed ticket; replying to a resolved ticket reopens it. Allowed ticket transitions are `open -> in_progress|waiting_customer|resolved|closed`, `in_progress -> open|waiting_customer|resolved|closed`, `waiting_customer -> open|in_progress|resolved|closed`, and `resolved -> open|closed`. Tickets, messages and status events are not deleted; staff close tickets instead of erasing case history.

Customer message-list items contain only `id`, `sender_type`, `body` and `created_at`; `is_internal`, staff IDs, internal notes, assignments and internal event details are not exposed. Staff-only messages can be created only by an administrator endpoint with `internal_only=true` and are filtered from customer support reads.

### Order disputes

`POST /account/disputes` accepts:

```json
{
  "order_number": "ORDER-REFERENCE-001",
  "order_item_id": 123,
  "reason_code": "damaged_item",
  "description": "The item arrived damaged. Please review the attached delivery evidence.",
  "amount": 250.00
}
```

`order_number` is required (3–64 characters); optional `order_item_id` must belong to that order; `reason_code` is `not_received`, `damaged_item`, `missing_item`, `wrong_item`, `quality_issue`, `seller_conduct`, or `other`; description is 10–3,000 characters; optional amount is a positive major-currency number no greater than 100,000,000 and is converted to integer minor units. The order must belong to the customer and be delivered. The owner-configured dispute window is 1–180 days, default 14, measured from the latest `delivered` status-history event, falling back to the order's `updated_at` only when no delivered history row exists. There can be only one active dispute for the same order/item. The customer list does not expose the administrator's private `resolution_note`.

Dispute statuses are `open`, `under_review`, `awaiting_customer`, `awaiting_seller`, `resolved_customer`, `resolved_seller`, `rejected` and `withdrawn`. The customer may read dispute details and seller replies but cannot alter submitted evidence or status. Sellers can read disputes associated with their own shop and may submit one 10–2,000 character reply while the dispute is `open`, `under_review` or `awaiting_seller`. Seller replies are immutable. Administrator status changes require the `trust` permission and are audited.

## Seller feedback and dispute endpoints

All endpoints below require an authenticated, approved seller and are scoped to that seller's active shop. A seller cannot access another shop's feedback or dispute rows.

| Method | Path | Request | Success response |
|---|---|---|---|
| GET | `/seller/reviews` | No body | `{ "items": [SellerReviewItem] }` |
| POST | `/seller/reviews/:id/response` | `{ "seller_response": string }` | `201 { "ok": true }` |
| GET | `/seller/disputes` | No body | `{ "items": [SellerDisputeItem] }` |
| POST | `/seller/disputes/:id/reply` | `{ "seller_reply": string }` | `201 { "ok": true }` |

A review response must be 10–1,500 characters; a dispute reply must be 10–2,000 characters. Each can be submitted only once. Sellers cannot edit review content, moderate reviews, change dispute resolution status or see private administrator resolution notes.

## Administrative trust and safety endpoints

The following routes require an administrator session and the `trust` permission. Mutating operations are audited and require normal CSRF protection. Review, support, dispute and risk policy settings are additionally owner-only; having the `trust` permission does not grant the ability to change those global policies.

| Method | Path | Request/query | Success response |
|---|---|---|---|
| GET | `/admin/trust/overview` | None | Aggregate counters for reviews, support, disputes and risk |
| GET | `/admin/trust/reviews?status=pending&page=1&limit=25` | `status`: all/pending/published/rejected/hidden; page >= 1; limit 1–100 | `{ "items": [...], "pagination": {...} }` |
| PATCH | `/admin/trust/reviews/:id` | `{ "status": "published|rejected|hidden", "admin_note": "optional" }` | `{ "ok": true, "id": number, "status": string }` |
| GET | `/admin/trust/assignees` | None | `{ "items": [{ "id", "name" }] }` |
| GET | `/admin/trust/tickets?status=all&page=1&limit=25` | `status`: all/open/in_progress/waiting_customer/resolved/closed | `{ "items": [...], "pagination": {...} }` |
| GET | `/admin/trust/tickets/:id/messages` | None | `{ "ticket": {...}, "messages": [...], "events": [...] }` |
| PATCH | `/admin/trust/tickets/:id` | One or more ticket fields below | `{ "ok": true }` |
| POST | `/admin/trust/tickets/:id/messages` | `{ "body": string, "internal_only": boolean }` | `201 { "ok": true }` |
| GET | `/admin/trust/disputes?status=all&page=1&limit=25` | `status`: all plus dispute statuses | `{ "items": [...], "pagination": {...} }` |
| PATCH | `/admin/trust/disputes/:id` | `{ "status": string, "resolution_note": string }` | `{ "ok": true, "id": number, "status": string }` |
| GET | `/admin/trust/risk-flags?status=open&page=1&limit=25` | `status`: all/open/reviewing/cleared/confirmed | `{ "items": [...], "pagination": {...} }` |
| POST | `/admin/trust/risk-flags` | `AdminManualRiskFlagCreateRequest` | `201 { "id": number }` |
| PATCH | `/admin/trust/risk-flags/:id` | `{ "status": string, "review_note": string }` | `{ "ok": true, "id": number, "status": string }` |

`GET /admin/trust/assignees` returns only active administrator/staff IDs and display names, so the support queue can assign a case without exposing staff email addresses or other profile data. Ticket updates accept optional `status` (`open`, `in_progress`, `waiting_customer`, `resolved`, `closed`), `priority` (`normal`, `high`, `urgent`), nullable `assigned_admin_id` (must be an active admin/staff user when non-null), and `note` (0–500 characters). At least one of status, priority or assignment must be present. A status change also writes an immutable event with the note. Admin support message bodies are 1–5,000 characters; when `internal_only=true`, the message is never returned by customer APIs. Admin dispute updates accept statuses `under_review`, `awaiting_customer`, `awaiting_seller`, `resolved_customer`, `resolved_seller` or `rejected`; resolution note is at most 2,000 characters. Database triggers enforce valid status transitions and immutable dispute evidence.

Manual risk records accept `severity` (`low`, `medium`, `high`, `critical`), `entity_type` (`user`, `order`, `seller`, `phone`), `entity_id` (1–120 characters), optional nullable positive `user_id` and `order_id` (both must exist when supplied), `signal_code` (3–80 characters), and `details` (5–1,000 characters). When `entity_type=phone`, provide at least seven digits; the server stores a keyed HMAC token and a last-four-digit hint instead of the raw phone number. Automated same-phone order signals use the same keyed token strategy. Risk review updates accept status `reviewing`, `cleared`, `confirmed` or `open` and an optional note up to 1,000 characters. Signal evidence is immutable; only review state/note and reviewer metadata can change. Risk rows cannot be deleted.

### Owner-configurable trust and safety controls

The owner-only `PUT /admin/settings` endpoint accepts these values as strings. Booleans must be exactly `true` or `false`; numeric values are decimal integer strings in the ranges below. Staff cannot read or update these owner-only settings, even if assigned the `trust` permission.

| Setting key | Allowed values | Default | Effect |
|---|---:|---:|---|
| `reviews_enabled` | `true` / `false` | `true` | Controls whether customers may submit new reviews. Existing reviews remain visible subject to moderation. |
| `review_auto_publish` | `true` / `false` | `false` | Publishes new eligible reviews immediately; otherwise they await moderation. |
| `support_enabled` | `true` / `false` | `true` | Controls creation of new customer tickets. Existing conversations remain accessible. |
| `support_max_open_tickets` | 1–30 | 5 | Maximum simultaneous open/in-progress/waiting-customer tickets per customer. |
| `disputes_enabled` | `true` / `false` | `true` | Controls creation of new order disputes. |
| `dispute_window_days` | 1–180 | 14 | Maximum age, in days from the latest delivered status-history event (or `orders.updated_at` fallback), for a customer dispute. |
| `risk_monitoring_enabled` | `true` / `false` | `true` | Enables or disables automated review-only risk signals. |
| `risk_orders_per_hour_threshold` | 2–100 | 5 | Orders with the same stored phone value in a rolling hour at or above this count create a review signal. |
| `risk_order_total_threshold_minor` | 1–9,007,199,254,740,991 | 5,000,000 | Per-order total at or above this integer minor-unit threshold creates a review signal. For BDT, 5,000,000 minor units equals ৳50,000.00. |
| `risk_refund_requests_24h_threshold` | 2–100 | 5 | Refund requests by one customer within the preceding 24 hours at or above this count create a review signal. |

Automated risk checks run after a committed checkout/refund request. They create deduplicated records only: they do not reject checkout, block a customer, suspend a seller, approve/reject a refund, or reserve/withhold seller money. A human administrator must inspect and record the risk review outcome. All risk evidence is append-only; review status and note changes are audited.

## Private trust and safety evidence files

Evidence attachments are available for support tickets and order disputes through the customer, seller, and authorized trust-staff APIs. Uploads are **disabled by default**. The server does not accept unscanned evidence, and it does not expose filesystem paths or public object URLs.

| Method | Path | Access | Success response |
|---|---|---|---|
| GET | `/api/account/trust/evidence-policy` | Customer | `{ enabled, maxFileBytes, maxFilesPerCase, allowedTypes, retentionDays, malwareScanning }` |
| GET | `/api/account/support/tickets/:id/evidence` | Owning customer | `{ items: [...] }` |
| POST | `/api/account/support/tickets/:id/evidence` | Owning customer; open ticket | `201 { file: {...} }` |
| GET/POST | `/api/account/disputes/:id/evidence` | Owning customer; upload while dispute is active | `{ items: [...] }` / `201 { file: {...} }` |
| GET | `/api/seller/trust/evidence-policy` | Approved seller | Policy object |
| GET/POST | `/api/seller/disputes/:id/evidence` | Seller attached to the dispute; upload only while awaiting seller/action | `{ items: [...] }` / `201 { file: {...} }` |
| GET | `/api/admin/trust/evidence-policy` | Staff/admin with `trust` permission | Policy object |
| GET/POST | `/api/admin/trust/tickets/:id/evidence` | Staff/admin with `trust` permission | `{ items: [...] }` / `201 { file: {...} }` |
| GET/POST | `/api/admin/trust/disputes/:id/evidence` | Staff/admin with `trust` permission | `{ items: [...] }` / `201 { file: {...} }` |
| GET | `/api/{account,seller,admin}/trust/evidence/:id` | Case participant or authorized trust staff | Private file attachment (`application/octet-stream`) |

Uploads use `multipart/form-data` with one `file` field. The allowed formats are PDF, JPEG, PNG and WebP; the maximum file size is 10 MiB and each case may have at most eight active attachments. MIME headers are only an early filter: the server independently checks file signatures, scans the bytes through ClamAV's `clamd` INSTREAM protocol, then writes the object into a private local directory with restrictive filesystem permissions. Scanner errors, timeouts, invalid responses and detected malware fail closed. Downloads are authorized against current case ownership and return attachment-only, `no-store`, `nosniff` responses.

Customer uploads are accepted only for their own non-closed support ticket or active dispute. Sellers may attach evidence only to a dispute belonging to their seller ID and only while its status is `open`, `under_review` or `awaiting_seller`; sellers cannot access support-ticket evidence. Admin/staff uploads and downloads require the `trust` permission and are audited. Database triggers independently enforce uploader identity, seller scope, case state, the eight-file cap, immutable file metadata and no hard deletion of evidence records.

`EVIDENCE_UPLOADS_ENABLED` defaults to `false`. To enable uploads, configure a reachable ClamAV daemon and set `EVIDENCE_CLAMAV_HOST` (DNS hostname or IPv4 address), `EVIDENCE_CLAMAV_PORT` (default `3310`), `EVIDENCE_CLAMAV_TIMEOUT_MS` (default `15000`), `EVIDENCE_PRIVATE_DIR` (default `private-data/evidence`) and `EVIDENCE_RETENTION_DAYS` (30–3650, default 365), then set `EVIDENCE_UPLOADS_ENABLED=true`. The daemon's configured `StreamMaxLength` must be at least 10 MiB plus protocol overhead. Keep the scanner on a private network; do not expose its TCP port publicly. Keep ClamAV signatures current with the daemon's approved `freshclam` update process and monitor signature age; do not enable uploads against a stale or unmaintained scanner. A failed scanner connection means uploads return `503`, not an unscanned attachment.

A durable maintenance job expires files after their retention deadline and removes aged, unreferenced object files left by interrupted uploads. Database backups now have a paired private `.evidence` sidecar directory with a manifest; the manifest references SHA-256-verified, content-addressed blob copies stored in the private `evidence-objects/` directory under `BACKUPS_DIR`. Blobs are deduplicated across snapshots and pruned only after no retained manifest references them. Restore the `.db`, matching `.evidence` sidecar, and the full `evidence-objects/` directory together; restoring only the database can leave evidence metadata pointing to absent files. Keep the entire backup directory and evidence store outside web-served folders, restrict filesystem access, and copy the complete backup directory off-host under the deployment's backup policy. The administrator backup-verification endpoint checks both SQLite integrity/foreign keys and the matching evidence manifest/blob SHA-256 set; the verification result includes `evidenceSnapshotValid`, `evidenceFiles` and `evidenceProblems`. The local storage adapter is not shared storage for multi-host deployments.

## Trust and safety error responses

- `400`: invalid ID, invalid enum, malformed request, missing required field, out-of-range threshold or invalid query value.
- `401`: required customer, seller or administrator session is missing, invalid, expired or revoked.
- `403`: authenticated administrator lacks `trust`, owner-only settings are changed by staff, or a CSRF/security check fails.
- `404`: resource does not exist or is not owned by/assigned to the authenticated customer or seller; ownership is not disclosed across accounts.
- `409`: an upload targets a closed case or the case already has eight active evidence files.
- `413`: an evidence upload exceeds 10 MiB.
- `415`: the uploaded file signature is not PDF, JPEG, PNG or WebP.
- `422`: ClamAV reports malware in the uploaded file.
- `429`: the caller reached the durable evidence upload rate limit.
- `503`: evidence uploads are disabled or ClamAV/private storage is unavailable; uploads never bypass scanning.
- `409`: duplicate review, duplicate active dispute, an invalid lifecycle transition, an immutable record update, an already-used seller response, closed support ticket reply, or ticket/refund/dispute policy cap.
- `429`: sensitive-operation rate limit exceeded.
- `503`: a customer-facing capability such as reviews, support or disputes is disabled by the owner.

The authoritative endpoint list, method, authentication mode, required permission, request schemas, response schemas and error response codes are in `docs/openapi.json`. This API reference and the machine-readable specification are checked by `tests/api-contract.test.ts` and must be updated together when a route or contract changes.


## Phase 6 — Operations, rate limits and readiness

### Public operational probes

| Method | Path | Authentication | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Liveness only; confirms the HTTP process responds. |
| GET | `/api/ready` | Public | Lightweight readiness check using `SELECT 1` and the current SQLite schema version. Returns HTTP 503 when the database is unavailable. It does not run a full integrity scan. |
| GET | `/api/openapi.json` | Public | Machine-readable OpenAPI 3.1 contract. |

### Primary-administrator operations view

| Method | Path | Authentication | Purpose |
| --- | --- | --- | --- |
| GET | `/api/admin/operations/overview` | Primary administrator only; sensitive-operation rate limit | Process-local request counts, 5xx count, in-flight requests, recent latency percentiles, process memory, local SQLite page/file metrics, queue counts, and the latest 20 background-job summaries. Job payloads are never returned. |

The operations response intentionally distinguishes its measurement scope. HTTP request, latency and memory metrics are process-local and reset when a process restarts. They are not a multi-process or multi-host aggregate. SQLite database/WAL file sizes and page counters describe the local database file. `GET /api/admin/database/health` remains the explicit full integrity and foreign-key check; do not run it as a frequent liveness probe on a large database.

### Rate limiting

Authentication, order-write, order-tracking and sensitive-administration limiters persist counters in `api_rate_limits` in the application SQLite database. Client addresses are HMAC-hashed before persistence; raw IP addresses are not stored in the rate-limit table. Those sensitive counters are atomic across processes that use the **same local SQLite file**, survive a process restart until their rate-limit window expires, and are pruned automatically. The high-volume general API limiter is deliberately process-local to avoid adding a SQLite write to every public catalogue/read request; it resets on process restart and is not shared across hosts. `RateLimit-*` and `Retry-After` response headers describe the active limit. Successful administrator sign-ins are removed from the failed-attempt counter after the response succeeds.

This store is suitable for a single-host deployment sharing one local database file. It is not a distributed rate-limit service: do not put a SQLite database on a network filesystem or share it across regions/hosts. If deployment expands to independent hosts, move rate-limit state to a supported shared store before scaling out.

### Durable background jobs

`background_jobs` stores immutable job identity/payload, queue, priority, availability time, attempt count, retry state, lease owner and lease expiry. `background_job_attempts` records each attempt. Workers claim jobs inside an IMMEDIATE SQLite transaction, use expiring leases, heartbeat long-running tasks, and retry with bounded exponential backoff (maximum 12 attempts). Duplicate jobs with the same idempotency key return the existing job. Completed/failed job history is retained for 90 days. Scheduled database backups are enqueued through this worker instead of being run by the schedule timer directly.

The queue registers `maintenance.database_backup` and `notifications.deliver` handlers. Notification delivery uses an immutable outbox record, bounded HTTP timeout, and a stable gateway idempotency key. Payment verification remains synchronous and transactional; shipment events use the signed webhook inbox. This is a durable local worker, not a general external task broker; each application process runs at most one queue job at a time. New external handlers must implement provider idempotency and safe retry behavior.

### SQLite capacity and index review

Migration 11 adds composite indexes for active product timelines, shop-scoped catalogues, popular/featured products and customer/order timelines. The migration is additive and retains earlier indexes. Use `npm run query:plans` against a copy of the target database to check representative `EXPLAIN QUERY PLAN` output after each data-size increase. Indexes consume disk and write work; do not add further indexes without query-plan evidence.

`TRUST_PROXY_HOPS` controls how many reverse-proxy hops Express trusts (default `1`; valid `0`–`5`). Set it to the actual hosting topology. Incorrect proxy configuration can make client-IP rate limiting unreliable. `DB_PATH`, `BACKUPS_DIR`, and `UPLOADS_DIR` can be set to persistent writable locations outside the release directory. Image uploads use an `ObjectStorageAdapter` contract; the included adapter is hardened local storage. `ASSET_PUBLIC_BASE_URL` optionally prefixes the `/uploads` URL with an HTTPS CDN base that fronts that path. `STORAGE_DRIVER` currently accepts `local`; selecting an uninstalled remote driver fails at startup instead of silently falling back. A cloud object-store adapter is not included in this phase.


## Phase 7 — payment, shipment events and notification delivery

### Customer bank-transfer workflow

The checkout request accepts the optional field `paymentMethod`:

| Value | Meaning | Conditions |
| --- | --- | --- |
| `cash_on_delivery` | Pay when the delivery arrives; default | `cod_enabled=true` |
| `bank_transfer` | Customer transfers funds using the public instructions and submits a reference | `bank_transfer_enabled=true`, authenticated customer, and a valid customer account |

**bKash and Nagad are integration slots only in this release.** They are not accepted `paymentMethod` values and are not shown at checkout. The server-side provider contract, environment-variable placeholders and readiness display are present, but provider-native token/authentication, create-payment, execute/verify, refund and callback-signature adapters are not implemented. Credentials alone will not activate checkout or mark an order paid.

The payment amount and ISO currency are derived by the server from the inserted order after its currency trigger has run. They are not accepted from the browser. A single payment intent is created for each seller-split order. The payment intent snapshots the exact integer minor-unit amount and currency; this identity cannot be changed later.

The storefront bootstrap exposes only `bank_transfer_enabled` and the public `bank_transfer_instructions`. Never put secrets, passwords, or private keys into the public instructions field.

| Method | Path | Authentication | Request | Success |
| --- | --- | --- | --- | --- |
| GET | `/account/orders/:orderNumber/payment` | Customer cookie; order owner | None | `200 { "payment": CustomerPaymentIntent }` |
| POST | `/account/orders/:orderNumber/payment-reference` | Customer cookie; order owner | `{ "reference": "4–100 safe reference characters", "note": "optional, max 300" }` | `202 { "ok": true, "paymentIntentId": number, "status": "review_required" }` |
| GET | `/admin/payments/intents?status=review_required&page=1&limit=20` | Admin cookie; `finance` permission | Query values: status `all`, `awaiting_reference`, `review_required`, `paid`, `rejected`, `cancelled`; page >= 1; limit 1–100 | `200 { "items": [...], "pagination": {...} }` |
| PATCH | `/admin/payments/intents/:id` | Primary administrator only | `{ "action": "verify" or "reject", "note": "max 500" }` | `200 { "ok": true, "status": "paid" or "rejected" }` |

A customer reference can be submitted when the intent is `awaiting_reference` or `rejected`. The current submitted reference is unique across payment intents (case-insensitive); a reference already attached to another order is rejected with `409`. Submission changes it to `review_required`; it does not settle funds. Rejection requires an explanatory note of at least three characters. Verification must be performed against an actual account statement or other reliable evidence. The verification action writes a unique payment receipt journal and changes the intent to `paid` inside one immediate SQLite transaction. A verified transfer before delivery is recorded as a customer advance; the delivery journal consumes the advance. A verified transfer after delivery clears the order receivable. If that order is later returned, the corresponding customer refund liability is recognized without reversing unrelated accounts.

An order with a verified transfer cannot be cancelled through the ordinary customer/admin cancellation route. Use the refund workflow instead. Unpaid pending bank-transfer intents are cancelled atomically with their order and receive an immutable intent event. A Bank Transfer order cannot be marked delivered before the payment intent is `paid`.

Customer payment reads do not return internal admin notes, manual provider references, account credentials or staff identity fields. The primary administrator integration screen can inspect the queue and review records. Payment journals remain append-only.

### Signed normalized webhook contract

Webhook receivers are normalized integration boundaries, not direct connections to a bank, payment processor or courier. An integration adapter must translate the external event into the exact payload below and sign the exact serialized request bytes. Both endpoints require their owner-controlled setting and a non-empty server secret:

| Channel | Endpoint | Owner setting | Server secret |
| --- | --- | --- | --- |
| Payment | `POST /webhooks/payments` | `payment_webhooks_enabled=true` | `PAYMENT_WEBHOOK_SECRET` |
| Shipment | `POST /webhooks/shipments` | `shipment_webhooks_enabled=true` | `SHIPMENT_WEBHOOK_SECRET` |

Required headers:

| Header | Format | Meaning |
| --- | --- | --- |
| `x-ab-timestamp` | Unix epoch seconds, decimal | Request signing timestamp |
| `x-ab-signature` | 64 hex characters, optionally prefixed `sha256=` | HMAC-SHA256 signature |
| `x-ab-provider` | Required stable provider code matching `^[a-z][a-z0-9_-]{1,39}$` | Namespaces event IDs and is included in the signed bytes |

Signature calculation:

```text
signed_payload = UTF8(timestamp + "." + provider_code + ".") || exact_raw_HTTP_request_body
signature_hex = lowercase_hex(HMAC_SHA256(channel_secret, signed_payload))
x-ab-signature = "sha256=" + signature_hex
```

The `x-ab-provider` value is part of the signed payload; changing the provider header invalidates the signature. The timestamp must be within `WEBHOOK_MAX_SKEW_SECONDS` (default 300; configured range 60–900). The server compares the HMAC using a timing-safe comparison. JSON must be sent as UTF-8 `application/json`; signing a reserialized JSON object instead of the exact transmitted bytes will not validate. Invalid/expired signatures return `401`; disabled or unconfigured receivers return `503`; normalized payload validation errors return `400`. An accepted new event returns `202`; an identical retry for an already-seen `(channel, provider_code, event_id)` returns `200` with `result=duplicate`. Reusing an event ID with a different signed payload returns `409` rather than being treated as a duplicate. A correctly signed but unmatched/invalid business event is recorded as rejected in the inbox and acknowledged with `202`; inspect event outcomes and do not blindly replay such events under a new ID.

Payment event body:

```json
{
  "event_id": "unique-event-id-0001",
  "order_number": "ALB-260101-AB12CD34",
  "reference": "TRANSFER-REFERENCE-1234",
  "amount_minor": 125000,
  "currency_code": "BDT",
  "event_type": "payment.confirmed"
}
```

The reference must already have been submitted by the customer and be under review. `amount_minor` is an integer in the currency's minor unit (for BDT, paisa); it must exactly match the payment intent amount and currency. A webhook does not create a payment intent, does not accept a customer reference submitted by the provider in place of the customer's reference, and does not automatically trust an unmatched order number.

Shipment event body:

```json
{
  "event_id": "unique-carrier-event-0001",
  "tracking_number": "TRACK-123456",
  "status": "in_transit",
  "note": "Shipment moving through the network",
  "occurred_at": "2026-12-15T10:30:00+06:00"
}
```

`status` must be one of `label_created`, `picked_up`, `in_transit`, `out_for_delivery`, `delivered`, `delivery_failed`, `returned_to_sender`, `cancelled`. The exact tracking number must match exactly one existing shipment. Unknown or ambiguous tracking values are rejected and recorded. The carrier cannot change the marketplace order lifecycle or create a financial delivery journal. In particular, a carrier `delivered` event is accepted only after an authorized operator has already marked the marketplace order delivered and posted the order's delivery journal. The carrier event only updates the shipment timeline.

`integration_webhook_events` is a durable deduplication/audit inbox. Event identity and signature digest are recorded, and the rows cannot be deleted. The normalized payload itself is not stored as raw JSON; sensitive card/bank credentials should never be sent to these endpoints.

### Notification outbox

Email and SMS are delivered through an owner-configured generic HTTPS JSON gateway. The server never returns the gateway URL or API key through public bootstrap or the admin readiness endpoint. Enable global `notifications_enabled` and the corresponding `email_notifications_enabled` or `sms_notifications_enabled` setting, then configure both the endpoint and key environment variables:

| Channel | Environment variables | Outbound JSON |
| --- | --- | --- |
| Email | `EMAIL_API_URL`, `EMAIL_API_KEY` | `{ "to": "recipient", "subject": "subject", "text": "message" }` |
| SMS | `SMS_API_URL`, `SMS_API_KEY`, optional `SMS_SENDER_ID` | `{ "to": "recipient", "message": "message", "sender_id": "sender" }` |

The server sends `Authorization: Bearer <key>`, `Content-Type: application/json`, and a stable `Idempotency-Key: albazar-notification-<outbox-id>` to the configured gateway, with a 12-second timeout. Any 2xx response is treated as accepted. If a response is JSON and includes string/number `message_id`, `id`, or `reference`, that value is retained as the provider reference; response bodies are not stored. Gateways should honor the idempotency header to avoid duplicate delivery after a network timeout.

New notification records are queued only when both the global and relevant channel switches are enabled and endpoint/key are present. For customer-owned messages, the user ID and preference category are snapshotted in the immutable outbox row. The worker rechecks the current preference immediately before attempting delivery; an opt-out or blocked/deleted account moves the row to terminal `suppressed` state and prevents the outbound HTTP request. Guests have no stored preference record. Migration 15 conservatively suppresses any pre-existing queued/sending/failed outbox row that predates preference snapshots, while retaining sent and already-terminal history; a fresh event must be enqueued after the release to send a new message. The durable worker retries delivery failures with the queue retry policy; the admin outbox exposes `queued`, `sending`, `sent`, `failed`, `not_configured`, and `suppressed` states. Only `queued` and `failed` records may be manually retried. A successful outbox response confirms the gateway returned 2xx; it is not proof that the recipient read the message.

Primary-administrator endpoints:

| Method | Path | Response | Notes |
| --- | --- | --- | --- |
| GET | `/admin/integrations/overview` | `200 IntegrationReadinessResponse` | Returns enable/configured booleans and queue count; never returns secrets |
| GET | `/admin/notifications/outbox?status=all&page=1&limit=20` | `200 { "items": [...], "pagination": {...} }` | Owner only; recipient/contact data is private |
| POST | `/admin/notifications/outbox/:id/retry` | `200 { "ok": true }` | Queues a retry only for `queued` or `failed` records |

### Owner-controlled integration settings

The seven store switches below are stored as strings. Only the primary administrator can read or update them through `/admin/settings`; update requests must use exact lowercase boolean strings. Gateway credentials and requested-enable flags are separate server environment variables, are never configurable through the browser, and are never returned by readiness APIs.

| Setting | Default | Allowed values / behavior |
| --- | --- | --- |
| `bank_transfer_enabled` | `false` | `true` or `false`; exposes Bank Transfer at checkout for authenticated customers |
| `bank_transfer_instructions` | empty | Up to 2,000 characters of public customer instructions; never store credentials/secrets here |
| `payment_webhooks_enabled` | `false` | `true` or `false`; receiver also requires `PAYMENT_WEBHOOK_SECRET` |
| `shipment_webhooks_enabled` | `false` | `true` or `false`; receiver also requires `SHIPMENT_WEBHOOK_SECRET` |
| `notifications_enabled` | `false` | Global notification outbox switch |
| `email_notifications_enabled` | `false` | Email channel switch; endpoint and key also required |
| `sms_notifications_enabled` | `false` | SMS channel switch; endpoint and key also required |

The admin route `/admin/integrations` is primary-administrator only. It shows readiness, bKash/Nagad integration-slot status, transfer review items and outbox status. It does not expose environment variables or create a provider connection automatically. Each wallet slot reports only whether its enable switch was requested, whether the required credential fields are present, whether a provider-native adapter has been registered, whether the checkout flow is integrated, and whether checkout is truly available.

### bKash / Nagad integration slots

The `.env.example` file contains the blank server-side slots below. Keep both enable flags `false` until a real adapter is implemented and tested. `PAYMENT_BKASH_ENABLED=true` or `PAYMENT_NAGAD_ENABLED=true` only records an enable request; `checkoutAvailable` remains false unless all required fields are present, an actual adapter has replaced the fail-closed `NotConfiguredProvider`, and the provider's checkout/payment-intent/callback/ledger flow has been integrated and verified. The current `checkoutFlowIntegrated` flag is deliberately hardcoded to `false` because the current payment-intent schema and checkout path support Bank Transfer only. No credential value is exposed through `/admin/integrations/overview`.

| Gateway | Required environment fields |
| --- | --- |
| bKash | `PAYMENT_BKASH_BASE_URL`, `PAYMENT_BKASH_APP_KEY`, `PAYMENT_BKASH_APP_SECRET`, `PAYMENT_BKASH_USERNAME`, `PAYMENT_BKASH_PASSWORD`, `PAYMENT_BKASH_CALLBACK_URL` |
| Nagad | `PAYMENT_NAGAD_BASE_URL`, `PAYMENT_NAGAD_MERCHANT_ID`, `PAYMENT_NAGAD_MERCHANT_PRIVATE_KEY`, `PAYMENT_NAGAD_PG_PUBLIC_KEY`, `PAYMENT_NAGAD_CALLBACK_URL` |

The adapter contract in `server/src/services/paymentProviders.ts` is the integration seam. The provider implementation must handle the merchant's official sandbox and live API versions, authentication/token renewal, payment creation, execute/verify status, signed callback validation, amount/currency/order binding, idempotent refunds, timeout handling and reconciliation. The future release must also extend and connect order checkout, payment-intent persistence/status transitions, authenticated callback processing and financial ledger settlement. Registering a provider adapter alone is not enough. Only after the complete flow is wired and its tests pass should it be made available to checkout. Do not paste credentials into public store settings or source control.

### Phase 7 limitations and deployment requirements

- No payment processor, bank API, courier account or notification gateway credentials are included. A provider-specific adapter and its own test environment still need to be configured.
- The normalized payment event is not a substitute for a provider's verified settlement/transaction lookup. Do not enable payment webhooks until the upstream adapter independently authenticates the external provider and maps its result correctly.
- The generic notification gateway must accept the documented JSON body and idempotency header. A vendor-specific API that uses another schema needs an adapter.
- Webhook secrets must be unique, random, at least 32 characters, stored only in the host environment, and rotated by updating the adapter and server configuration together.
- Before production use, test customer checkout, multi-shop split orders, manual approval, webhook duplication, cancellation, delivery-before-payment rejection, refund after transfer, return after advance, and seller settlement on a restored copy of the production database.


## Phase 8 — customer marketplace engagement

### Verified-purchase shop rating aggregates

`GET /api/store/shops` returns `200 { "items": StoreShopDirectoryItem[] }`. Each directory item includes `review_count` and `average_rating` alongside shop profile and active catalogue/location counts. `review_count` and `average_rating` are calculated only from `product_reviews` whose status is `published`; the database requires every review to be linked to a delivered order item purchased by the same customer from that product/shop. The average is rounded to two decimal places and is `null` when no published verified-purchase reviews exist. The individual shop endpoint (`GET /api/store/shops/{slug}`) includes the same two fields inside its `shop` object, and product detail includes shop-level review summary fields for the product's shop.

All `/api/account/*` endpoints in this section require a valid customer session cookie. All state-changing browser requests are subject to the global `/api` CSRF origin/token middleware. Customers can access only records belonging to their own account. Seller endpoints require an authenticated, approved seller session. Admin moderation endpoints require an authenticated administrator with the `trust` permission; policy settings below are primary-administrator-only.

### Product questions and seller answers

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| GET | `/api/store/products/{slug}/questions` | Path `slug` (string) | `200 { "items": ProductQuestionItem[] }` | Public; published questions only |
| POST | `/api/account/products/{productId}/questions` | `{ "question": string }`, 10–1,500 trimmed characters | `201 { "id": integer, "status": "pending" }` | Customer |
| GET | `/api/account/questions` | None | `200 { "items": CustomerQuestionItem[] }` | Customer; own questions |
| GET | `/api/seller/questions` | None | `200 { "items": SellerProductQuestionItem[] }` | Approved seller; assigned shop only |
| POST | `/api/seller/questions/{id}/answer` | `{ "answer": string }`, 10–2,000 trimmed characters | `200 { "ok": true, "id": integer }` | Approved seller; original product seller only |
| GET | `/api/admin/trust/questions?status=pending&page=1&limit=25` | Optional status `all`, `pending`, `published`, `rejected`, `hidden`; page 1–100000; limit 1–100 | `200 { "items": AdminProductQuestionItem[], "pagination": TrustPagination }` | Admin `trust` |
| PATCH | `/api/admin/trust/questions/{id}` | `{ "status": "published" | "rejected" | "hidden", "admin_note"?: string }`; note max 1,000 | `200 { "ok": true, "id": integer, "status": string }` | Admin `trust` |

New questions start in `pending` status. Public product pages expose only `published` records, and the public questions endpoint returns an empty list while `questions_enabled=false`. Valid moderation transitions are `pending → published/rejected`, `published → hidden`, and `hidden → published`; rejected records are terminal. Only the approved, non-blocked seller who owned the product when the question was created may answer, and each question may receive one seller answer. Customer display names are masked. The question content, product/customer ownership and creation evidence cannot be edited or deleted.

### Wishlist

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| GET | `/api/account/wishlist` | None | `200 { "items": WishlistItem[] }` | Customer |
| POST | `/api/account/wishlist/{productId}` | No body; positive integer path ID | `201 { "ok": true, "product_id": integer }` | Customer |
| DELETE | `/api/account/wishlist/{productId}` | No body; positive integer path ID | `200 { "ok": true }` | Customer |

The list is limited to active products and returns `image_url` (nullable), not a `primary_image` field. The same product can appear only once per customer. The primary administrator can disable wishlists or set `wishlist_items_per_customer` from 1 to 1,000. The limit is checked in an immediate database transaction and by a SQLite insert trigger.

### Saved cart snapshots

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| GET | `/api/account/saved-carts` | None | `200 { "items": SavedCartRecord[] }` | Customer |
| POST | `/api/account/saved-carts` | Optional `{ "title": string }`; if present, 2–100 trimmed characters | `201 { "id": integer, "title": string, "item_count": integer }` | Customer |
| POST | `/api/account/saved-carts/{id}/restore` | No body | `200 { "addedCount": integer, "skipped": string[] }` | Customer; own saved cart only |
| DELETE | `/api/account/saved-carts/{id}` | No body | `200 { "ok": true }` | Customer; own saved cart only |

A snapshot is created from the authenticated customer's persisted cart; an empty cart returns `409`. Snapshot item names, SKU, image URL, unit price and quantity are copied at save time. Unit price is stored as integer minor units (`unit_price_minor`). Restoring merges quantities into the current cart, respects the current maximum item quantity and stock policy, and skips products that are deleted, inactive or unavailable. Checkout always revalidates current prices, stock and policies; a saved snapshot is not a price guarantee. The primary administrator controls `saved_carts_enabled` and `saved_carts_per_customer` (1–50). Deleting a saved-cart record deletes its child snapshots; deleting a catalogue product sets the snapshot product reference to null but retains the textual snapshot.

### Price and stock alerts

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| GET | `/api/account/product-alerts` | None | `200 { "items": ProductAlertItem[] }` | Customer |
| POST | `/api/account/products/{productId}/alerts` | Back in stock: `{ "alert_type": "back_in_stock" }`; price: `{ "alert_type": "price_below", "target_price": number }` | `201 { "id": integer, "status": "active" }` | Customer |
| DELETE | `/api/account/product-alerts/{id}` | No body | `200 { "ok": true }` | Customer; own active alert only |

A `back_in_stock` alert is accepted only when stock tracking is enabled and the product is currently out of stock; omit `target_price`. A `price_below` alert requires a positive price in storefront currency strictly below the current effective price; the value is converted to integer minor units on receipt. Duplicate active alerts for the same customer/product/type/threshold return `409`. States are `active`, `triggered`, and `cancelled`; an alert can transition only from active to triggered or cancelled. Product price, discount-price, stock or active-state changes enqueue an idempotent background evaluation job. Notifications are queued only when the global/channel gateways are enabled and the customer has the corresponding product-alert preference enabled. If no channel is configured or opted in, the alert remains active until a later catalogue change or preference-triggered rescan. The primary administrator controls `product_alerts_enabled` and `product_alerts_per_customer` (1–200 active alerts).

### Per-customer notification preferences

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| GET | `/api/account/notification-preferences` | None | `200 { "preferences": NotificationPreferences }` | Customer |
| PUT | `/api/account/notification-preferences` | Partial object containing at least one of the eight documented boolean fields | `200 { "preferences": NotificationPreferences }` | Customer |

Allowed update fields are `order_updates_email`, `order_updates_sms`, `product_alerts_email`, `product_alerts_sms`, `support_updates_email`, `support_updates_sms`, `promotional_email`, and `promotional_sms`. Unknown properties are rejected. Request values are JSON booleans. Responses store booleans as SQLite integers `0` or `1`; `0` means opted out and `1` means opted in. Defaults for a newly created preference row are: order updates email/SMS on, product-alert email on/SMS off, support updates email on/SMS off, and promotional email/SMS off. Order receipts and carrier delivery updates consult the order-update preference; non-internal staff replies consult the support-update preference; product-alert evaluation consults product-alert preferences. Promotional switches are stored for future campaign capability; this phase does not include a campaign sender. Preferences are checked when a notification is enqueued; a notification already in the outbox before an opt-out change is not retroactively recalled in this phase. Required account/security/legal notices may still be sent when necessary to complete a requested service or protect an account.

### Marketplace abuse reports

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| POST | `/api/account/reports` | `{ "target_type": "product" | "shop" | "review" | "question", "target_id": positive integer, "reason_code": "misleading" | "counterfeit" | "spam" | "harassment" | "unsafe" | "privacy" | "other", "details"?: string }`; details max 2,000 | `201 { "id": integer, "status": "open" }` | Customer |
| GET | `/api/admin/trust/reports?status=open&page=1&limit=25` | Optional status `all`, `open`, `reviewing`, `resolved`, `rejected`; page 1–100000; limit 1–100 | `200 { "items": AdminMarketplaceReportItem[], "pagination": TrustPagination }` | Admin `trust` |
| PATCH | `/api/admin/trust/reports/{id}` | `{ "status": "reviewing" | "resolved" | "rejected" | "open", "admin_note"?: string }`; note max 2,000 | `200 { "ok": true, "id": integer, "status": string }` | Admin `trust` |

Reports are accepted only for a currently public target: active product, active shop, published review or published question. A customer may report a given target once. The primary administrator controls `abuse_reports_enabled` and `abuse_reports_per_customer_daily` (1–100 reports per UTC day). The status lifecycle is `open → reviewing/resolved/rejected` and `reviewing → open/resolved/rejected`; `resolved` and `rejected` are terminal. Invalid transitions return `409`. Reporter identity, target, reason and report details are immutable. Internal administrator notes are not returned to customers.

### Primary-administrator marketplace engagement settings

All settings are strings in `PUT /api/admin/settings`; booleans must be exact lowercase `true` or `false`, and numeric values must be base-10 integer strings. Only the primary administrator may read or update these keys. The server validates every value and persists the setting changes and audit event in one transaction. Matching SQLite triggers provide a second enforcement layer for inserts and per-customer limits.

| Setting | Default | Accepted values | Effect |
| --- | --- | --- | --- |
| `questions_enabled` | `true` | `true` / `false` | Enables new product questions |
| `product_alerts_enabled` | `true` | `true` / `false` | Enables new price/stock alerts |
| `wishlists_enabled` | `true` | `true` / `false` | Enables wishlist insertions |
| `saved_carts_enabled` | `true` | `true` / `false` | Enables new saved-cart snapshots |
| `abuse_reports_enabled` | `true` | `true` / `false` | Enables new marketplace abuse reports |
| `saved_carts_per_customer` | `10` | 1–50 | Maximum saved-cart snapshots per customer |
| `wishlist_items_per_customer` | `200` | 1–1,000 | Maximum wishlist entries per customer |
| `product_alerts_per_customer` | `30` | 1–200 | Maximum active alerts per customer |
| `questions_per_customer_daily` | `5` | 1–50 | Maximum submitted product questions per customer per UTC day |
| `abuse_reports_per_customer_daily` | `10` | 1–100 | Maximum abuse reports per customer per UTC day |

### Phase 8 error behavior and operational notes

- `400`: invalid ID, enum, type, text length, target price, pagination or unknown notification-preference property.
- `401`: customer/seller/admin authentication missing or expired.
- `403`: principal lacks required admin trust permission, approved-seller state, ownership or CSRF validation.
- `404`: product/target/saved-cart/question/report is missing or not visible to the requesting principal.
- `409`: duplicate wishlist/alert/report, saved cart empty/limit reached, invalid state transition, product unavailable, price target not below current price, or stock-policy conflict.
- `429`: per-customer daily product-question or report limit reached.
- `503`: the primary administrator disabled the relevant customer feature.

The storefront bootstrap exposes only the five public feature enablement booleans; numeric caps and owner controls are never exposed to unauthenticated customers. Customer preferences are account-scoped. API reads are limited to the authenticated owner, and seller/admin views require their respective role/permission.

Migration 13 creates the engagement tables and SQLite policy triggers. Apply it only through the migration runner after taking a verified database backup; do not edit or delete the existing migration history. Phase 8 uses the existing SQLite database, durable job queue and notification outbox; it does not introduce a new external vendor account or silently send marketing campaigns.


## Offer broadcasts (homepage poster popups)

Admin-created full-screen posters shown on the storefront homepage. They are free to publish today; `shop_id`, `impressions` and `clicks` are stored so a fee/billing layer can be added later.

- `POST` and `PUT /admin/broadcasts[/:id]` accept `title` (2–120), `image_url` (an uploaded `/uploads/...` image or an `https://` URL), `target_type` (`shop`, `product`, `category`, `offers`, `custom`), the matching `shop_id` / `product_id` / `category_id`, `custom_url` (a same-site path beginning with `/` or an absolute `https://` URL; `//`, `javascript:` and `http:` are rejected), optional ISO `start_at` / `end_at` (`end_at` must be later), `frequency` (`every_load`, `once_per_session`, `once_per_day`), `priority` (0–100) and `is_active`.
- `GET /admin/broadcasts` returns each row with a computed `status` (`live`, `scheduled`, `expired`, `paused`), the resolved `link` (`null` when the target store/product was removed or is not active) and `ctr`.
- `GET /store/broadcasts` (public, `Cache-Control: no-store`) returns up to five live broadcasts, highest priority first: `{items: [{id, title, image_url, frequency, link, external}]}`. Broadcasts whose destination is unavailable are omitted.
- `POST /store/broadcasts/:id/view` and `/click` increment counters for active broadcasts and return `204`.


## Identity administration and account activity (Phase 20)

Customer, seller and staff directory reads use the asynchronous identity repository boundary. SQLite remains the active adapter; this does not enable PostgreSQL runtime support.

| Method | Path | Access | Handler |
| --- | --- | --- | --- |
| GET | `/admin/customers` | Customer permission; paginated directory and aggregate userbase metrics | `listCustomers` → `IdentityRepository.listAdminCustomers` |
| GET | `/admin/sellers` | Seller permission; application/status directory | `listAdminSellers` → `IdentityRepository.listAdminSellers` |
| GET | `/admin/staff` | Primary administrator only | `listStaff` → `IdentityRepository.listAdminStaff` |
| GET | `/admin/identity/:accountType/:accountId/timeline` | Primary administrator only | `getAdminIdentityTimeline` |

`GET /admin/identity/:accountType/:accountId/timeline` accepts `accountType` of `customer`, `seller`, or `staff`, a positive `accountId`, and optional `limit` (1–100, default 50). The timeline combines account creation, security events, administrator audit actions and, for customers, order and order-status history. It intentionally omits session IDs, raw IP addresses and authentication secrets. The endpoint is owner-only because it aggregates sensitive account and security history.

The shared Account Activity drawer is available from the customer, seller and staff administration lists to the primary administrator. Existing account operations (customer blocking/password assistance, seller application review/suspension, and staff role/permission management) remain on their existing permission-controlled workflows.

Migration 21 adds indexes for account audit history, customer order timelines and order status history. It does not alter customer, seller, staff, order or financial records.

## Primary administrator Security Centre (Phase 19)

All `/api/admin/security/*` endpoints require an authenticated primary administrator. Moderator accounts cannot access them. Mutating endpoints are protected by the administrator-sensitive rate limiter and CSRF middleware.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/admin/security/overview` | Active sessions, admin sessions, failed sign-in attempts over 24 hours (each attempt counted once), current lockouts and recent event totals. |
| GET | `/api/admin/security/sessions` | Paginated session inventory. Supports `status=active|revoked|expired|all`, `accountType=customer|admin|seller`, `q`, `limit` and `offset`. |
| GET | `/api/admin/security/events` | Paginated security event history. Supports `eventType`, `accountType`, `limit` and `offset`. |
| GET | `/api/admin/security/locked-accounts` | Current active sign-in lockouts across customers, sellers and administrators. |
| POST | `/api/admin/security/sessions/:sessionId/revoke` | Revoke one session. The current owner session cannot be revoked through this endpoint. |
| POST | `/api/admin/security/accounts/:accountType/:accountId/revoke-sessions` | Revoke active sessions for an identity. The current owner session is preserved when the owner targets their own account. |
| POST | `/api/admin/security/accounts/:accountType/:accountId/unlock` | Clear failed-login count and lockout timestamp. Does not lift an account block or seller suspension. |

New authentication sessions retain the request IP address and user-agent string. Failed sign-ins retain only a masked identifier. Security events are automatically purged after 90 days; session metadata is owner-only. Existing sessions created before migration 20 have empty connection metadata and will populate their last-seen time on subsequent authenticated requests. A revoked session is rejected on its next authenticated request; it cannot retract content already cached by a browser.


## Transactional identity administration (Phase 21)

These routes preserve their existing authorization rules. Staff and session-management routes require the primary administrator; customer blocking and password recovery use the `customers` permission; seller application review uses the `sellers` permission. Sensitive mutation routes remain subject to the administrator-sensitive rate limiter and CSRF protection.

| Method | Path | Request | Success response | Authorization |
| --- | --- | --- | --- | --- |
| POST | `/api/admin/staff` | `{ name, email, password, role?, permissions? }` | `201 { id }` | Primary administrator |
| PUT | `/api/admin/staff/:id` | `{ name, role, permissions, is_blocked, password? }` | `200 { ok, revokedSessions }` | Primary administrator |
| POST | `/api/admin/staff/:id/revoke` | Empty body | `200 { ok, revokedSessions }` | Primary administrator |
| DELETE | `/api/admin/staff/:id` | Empty body | `200 { ok, revokedSessions }` | Primary administrator |
| PATCH | `/api/admin/customers/:id/block` | `{ is_blocked: boolean }` | `200 { ok, revokedSessions }` | Admin `customers` |
| POST | `/api/admin/customers/:id/reset-token` | Empty body | `200 { resetToken, resetPath, expiresAt }` | Admin `customers` |
| POST | `/api/admin/customers/:id/temp-password` | `{ tempPassword }` | `200 { ok, revokedSessions }` | Admin `customers` |
| PATCH | `/api/admin/sellers/:id/review` | `{ action, reason?, commission_rate?, is_verified? }` | `200 { ok, revokedSessions }` | Admin `sellers` |

Identity writes are handled by the asynchronous `IdentityRepository` contract. In the SQLite adapter, each operation uses an immediate transaction to commit the data mutation, session revocation, security event (where applicable), and administrator audit row together. If audit storage fails, the identity mutation is rolled back. The repository enforces duplicate email protection, last-active-administrator protection, and self-disable/self-downgrade/self-delete protection for staff. Customer password reset issuance invalidates all prior unused reset tokens before storing the new token hash; the raw token is returned once in a `Cache-Control: no-store, private`, `Pragma: no-cache`, and `Referrer-Policy: no-referrer` response. The reset page removes the token query parameter from browser history immediately after reading it; the raw token is never written to audit logs. Changing a staff role or permissions, blocking an account, reviewing a seller, resetting a customer password, or deleting an account invalidates active sessions as appropriate.

Expected errors include `400` for invalid/self-targeting actions, `404` for missing accounts, and `409` for duplicate email or attempts to remove/disable the last active administrator. PostgreSQL remains a future adapter target, not a supported runtime database in this phase.

Checkout idempotency details: when an `Idempotency-Key` is supplied, the server checks the scoped key and request hash before recalculating prices or checking current order-intake/payment availability. An identical retry returns the original committed response and does not re-deduct stock, re-consume a coupon, recreate a payment intent or clear the cart again. A key reused with a different request hash returns `409`. Keys are scoped to `customer:<userId>` for authenticated customers or `guest:<normalizedPhone>` for guest checkout and expire after 30 days. New keys are always subject to current maintenance, order-intake, guest-checkout and payment-method settings.
