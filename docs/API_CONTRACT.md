# Logistics Ops — API & Route Contract (`NFR-10`)

## 1. General Conventions

- **Runtime & Transport**: Express 4 server-rendered HTML (`text/html; charset=utf-8`) + JSON endpoints (`/health`, API clients sending `Accept: application/json`).
- **Correlation ID (`NFR-08`)**: Every request receives `req.id` (honors valid incoming `X-Request-Id` matching `^[a-zA-Z0-9._-]{8,64}$`, else generates a UUIDv4) and returns header `X-Request-Id`.
- **Error Envelope (`NFR-08`, `NFR-10`)**:
  - When `Accept: application/json` (and not HTML):
    ```json
    {
      "ok": false,
      "error": {
        "code": "VALIDATION | UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | CONFLICT | INVALID_STATE | RATE_LIMIT | BR-* | INTERNAL",
        "message": "Human-readable Vietnamese message (no stack traces or secrets)",
        "field": "offending_field_or_null",
        "details": null,
        "ref": "ERR-<request-id>",
        "request_id": "<request-id>"
      }
    }
    ```
  - On HTML error pages (`4xx` / `5xx`): renders `views/error.ejs` containing `[ERR-<request-id>]` (never emitted on `200 OK` pages).
  - On HTML form `POST` `4xx`: sets error flash and redirects to `Referer` (or `/app`) with preserved form inputs.
- **CSRF (`NFR-12`)**: All state-changing `POST` requests require `_csrf` matching session token (`verifyCsrf`, or `verifyCsrfAfterParse` after `multer` for multipart evidence routes).
- **Optimistic Concurrency Control (`VAL-01(5)`)**: Editable records carry `version INTEGER NOT NULL DEFAULT 1`. Submitting a stale `version` returns `HTTP 409` (`code: "CONFLICT"`, `details: { occ: true }`).
- **Time & Currency (`BR-03`)**: All timestamps stored as ISO-8601 UTC and displayed/parsed in `Asia/Ho_Chi_Minh` (`UTC+7`); malformed calendar dates return `HTTP 400` (`VALIDATION`), never `500`. All VND amounts are stored as exact integers (`INTEGER`).

---

## 2. Infrastructure & Authentication

| Method & Path | Auth / RBAC Gate | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /health` | Public (no session created) | — | `200` `{ ok: true, db: "up", version, timestamp, request_id }` | `503` `{ ok: false, db: "down" }` |
| `GET /auth/login` | Public | `?next` | `200` login form (or `302 /app` / `/auth/change-password`) | — |
| `POST /auth/login` | Public + CSRF | `username`, `password`, `next` | `302` `safeNext(next)` or `/app` (`302 /auth/change-password` if `must_change_password=1`) | `400` invalid creds, `429` 5 fails/15m |
| `GET /auth/change-password` | Session (`req.user`) | `?next` | `200` password change form | `302 /auth/login` |
| `POST /auth/change-password` | Session + CSRF | `current_password`, `new_password`, `confirm_password`, `next` | Clears `must_change_password`, bumps `session_version`, invalidates other sessions, `302 /app` | `400` validation, `401` |
| `POST /auth/logout` | Session + CSRF | — | Destroys session, clears `perch.sid`, `302 /` | `403` CSRF |
| `GET /app` | `requireAuth` | `?from`, `?to` | `200` role-scoped dashboard | `302 /auth/login`, `302 /auth/change-password` |

**Session Enforcement (`NFR-02`)**:
- `SESSION_SECRET` required (`>= 16` chars) when `NODE_ENV=production` (process fails fast if missing).
- Sessions stored persistently in SQLite `sessions` table; `must_change_password = 1` blocks `/app/*` (`302 /auth/change-password` for HTML, `403 FORBIDDEN` for JSON).
- Locking a user, changing roles, or resetting password bumps `users.session_version` and purges `sessions` rows for immediate revocation.

---

## 3. Public Website (`/`, `PUB-01..05`, `NFR-03`)

| Method & Path | Auth / RBAC | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /` | Public | — | `200` home + published services + FAQs + contact config | — |
| `GET /gioi-thieu` | Public | — | `200` published `ABOUT` page | `404` |
| `GET /dich-vu` | Public | — | `200` published `SERVICE` pages | — |
| `GET /dich-vu/:service` | Public | `service`: `transport\|rental\|warehouse` | `200` service detail + fleet table | `404` |
| `GET /lien-he` | Public | — | `200` contact page & `site_settings` details | — |
| `POST /lien-he` | Public + CSRF + RateLimit | `name`, `phone`, `message` | `302 /lien-he` flash | `400`, `429` (>5/10m/IP) |
| `GET /yeu-cau` | Public | `?dich_vu` | `200` service request form | — |
| `POST /yeu-cau` | Public + CSRF + RateLimit | `service_type`, `customer_name`, `contact_name`, `phone`, `email`, `note`, `consent`, `submit_key`, service payload | `200` `request-success` (displays `code` + one-time `token`; `idempotency_keys` never stores plaintext token) | `400` validation (`err.field` + preserved inputs), `429` |
| `GET /tra-cuu` | Public | — | `200` lookup form | — |
| `POST /tra-cuu` | Public + CSRF + RateLimit | `code`, `token` | `200` `BR-18` public status/milestones only | `400`, `404` generic (bad/revoked/expired token), `429` (>10 fails/15m/IP) |

---

## 4. Orders & Sales (`/app`, `/app/sales`)

Mount gate: `requireAuth` + `requireAnyPermission(['request.read', 'customer.read', 'quote.read', 'order.read', 'surcharge.request'])`.

| Method & Path | Permission | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `POST /app/orders/:id/cancel` | `order.cancel` (`MGR`) | `reason`, `version` | `302 /app/sales/orders/:id` (cancels operational record incl. `warehouse_lots='CANCELLED'`, releases bookings) | `400`, `403`, `404`, `409` OCC, `422 BR-15` |
| `POST /app/orders/:id/surcharges/:surchargeId/decide` | `surcharge.decide` (`MGR`) | `decision` (`APPROVED\|REJECTED`), `note` | `302 /app/sales/orders/:id` | `400`, `403`, `404`, `409` |
| `GET /app/sales/customers` | `customer.read` (`SAL,FIN,MGR`) | `?q`, `?status`, `?page` | `200` paginated customer list | `403` |
| `GET /app/sales/customers/new` | `customer.write` (`SAL`) | — | `200` new customer form | `403` |
| `POST /app/sales/customers` | `customer.write` (`SAL`) | `type`, `name`, `contact_name`, `phone`, `email`, `address`, `duplicate_ack`, `duplicate_reason` | `302 /app/sales/customers/:id` | `400`, `403`, `409` |
| `GET /app/sales/customers/:id` | `customer.read` (`SAL,FIN,MGR`) | `:id` | `200` customer detail | `403`, `404` |
| `GET /app/sales/customers/:id/edit` | `customer.write` (`SAL`) | `:id` | `200` customer edit form | `403`, `404` |
| `POST /app/sales/customers/:id` | `customer.write` (`SAL`) | `type`, `name`, `contact_name`, `phone`, `email`, `address`, `version` | `302 /app/sales/customers/:id` | `400`, `403`, `404`, `409` OCC |
| `POST /app/sales/customers/:id/deactivate` | `customer.write` (`SAL`) | `:id`, `version` | `302 /app/sales/customers/:id` | `403`, `404`, `409` |
| `GET /app/sales/requests` | `request.read` (`SAL,MGR`) | `?q`, `?status`, `?service`, `?unassigned`, `?page` | `200` paginated requests | `403` |
| `GET /app/sales/requests/new` | `request.write` (`SAL`) | — | `200` internal request form | `403` |
| `POST /app/sales/requests` | `request.write` (`SAL`) | `service_type`, `customer_name`, `contact_name`, `phone`, `email`, `note`, `linked_request_id`, service payload | `302 /app/sales/requests/:id` | `400`, `403` |
| `GET /app/sales/requests/:id` | `request.read` (`SAL,MGR`) | `:id` | `200` request detail | `403`, `404` |
| `POST /app/sales/requests/:id/link-customer` | `request.write` (`SAL`) | `customer_id`, `version` | `302 /app/sales/requests/:id` | `403`, `404`, `409`, `422 BR-16` |
| `POST /app/sales/requests/:id/assign` | `request.assign` (`SAL`) | `assigned_to`, `version` | `302 /app/sales/requests/:id` | `400`, `403`, `404`, `409` |
| `POST /app/sales/requests/:id/events` | `request.write` (`SAL`) | `kind`, `note`, `occurred_at`, `follow_up_action` | `302 /app/sales/requests/:id` | `400`, `403`, `404` |
| `POST /app/sales/requests/:id/status` | `request.write` (`SAL`) | `status`, `reason`, `version` (`CONFIRMED` blocked manually) | `302 /app/sales/requests/:id` | `400`, `403`, `404`, `409`, `422` |
| `POST /app/sales/requests/:id/reissue-token` | `request.reissue_token` (`SAL`) | `verification`, `reason` | `200` `token-reissued` | `400`, `403`, `404` |
| `GET /app/sales/requests/:id/quotes/new` | `quote.write` (`SAL`) | `:id` | `200` quote form | `403`, `404` |
| `POST /app/sales/requests/:id/quotes` | `quote.write` (`SAL`) | `valid_until`, `terms`, `parent_quote_id`, `line_description[]`, `line_qty[]`, `line_unit_price[]` | `302 /app/sales/quotes/:id` | `400`, `403`, `404`, `409`, `422` |
| `GET /app/sales/quotes/:id` | `quote.read` (`SAL,FIN,MGR`) | `:id` | `200` quote detail | `403`, `404` |
| `GET /app/sales/quotes/:id/pdf` | `quote.read` (`SAL,FIN,MGR`) | `:id` | `200` `application/pdf` (`%PDF-1.4`) | `403`, `404` |
| `GET /app/sales/quotes/:id/print` | `quote.read` (`SAL,FIN,MGR`) | `:id` | `200` printable HTML quote | `403`, `404` |
| `GET /app/sales/quotes/:id/edit` | `quote.write` (`SAL`) | `:id` | `200` edit `DRAFT` | `403`, `404` |
| `POST /app/sales/quotes/:id` | `quote.write` (`SAL`) | `valid_until`, `terms`, lines, `version` | `302 /app/sales/quotes/:id` | `400`, `403`, `404`, `409` OCC |
| `POST /app/sales/quotes/:id/send` | `quote.send` (`SAL`) | `:id`, `version` | `302 /app/sales/quotes/:id` | `400`, `403`, `404`, `409`, `422` |
| `POST /app/sales/quotes/:id/reject` | `quote.write` (`SAL`) | `reason`, `response_channel`, `version` | `302 /app/sales/quotes/:id` | `400`, `403`, `404`, `409`, `422 BR-04` |
| `POST /app/sales/quotes/:id/accept` | `quote.accept` (`SAL`) | `evidence`, `response_channel`, `due_date`, `committed_start`, `committed_end`, `contact_note` | `302 /app/sales/orders/:orderId` | `400`, `403`, `404`, `409`, `422` |
| `GET /app/sales/orders` | `order.read` (`SAL,DSP*,FIN,MGR`) | `?q`, `?status`, `?service`, `?page` (`DSP` scoped to `TRANSPORT\|RENTAL`) | `200` order list | `403` |
| `GET /app/sales/orders/:id` | `order.read` + `canViewOrderDetail` | `:id` | `200` order detail | `403`, `404` |
| `POST /app/sales/orders/:id/surcharges` | `surcharge.request` + `canRequestSurchargeForService` | `amount`, `reason`, `evidence` | `302 /app/sales/orders/:id` | `400`, `403`, `404`, `409` |
| `POST /app/sales/orders/:id/cancel-request` | `order.cancel_request` (`SAL`) | `reason` | `302 /app/sales/orders/:id` | `400`, `403`, `404`, `422` |

---

## 5. Dispatch & Rental (`/app/dispatch`)

Mount gate (strict): `requireAuth` + `requireAnyPermission(['trip.read', 'rental.read', 'vehicle.read'])`.

| Method & Path | Permission | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /app/dispatch/vehicles` | `vehicle.read` (`DSP,SAL,MGR`) | `?page` | `200` vehicles & drivers | `403` |
| `POST /app/dispatch/vehicles` | `vehicle.write` (`DSP`) | `plate`, `type`, `capacity_kg`, `description` | `302 /app/dispatch/vehicles` | `400`, `403`, `409` |
| `POST /app/dispatch/vehicles/:id` | `vehicle.write` (`DSP`) | `type`, `capacity_kg`, `description`, `version` | `302 /app/dispatch/vehicles/:id` | `400`, `403`, `404`, `409` OCC |
| `POST /app/dispatch/vehicles/:id/status` | `vehicle.write` (`DSP`) | `status`, `reason`, `version` | `302 /app/dispatch/vehicles` | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/drivers` | `driver.write` (`DSP`) | `code`, `name`, `phone` | `302 /app/dispatch/vehicles` | `400`, `403`, `409` |
| `POST /app/dispatch/drivers/:id` | `driver.write` (`DSP`) | `name`, `phone`, `version` | `302 /app/dispatch/vehicles` | `400`, `403`, `404`, `409` OCC |
| `POST /app/dispatch/drivers/:id/status` | `driver.write` (`DSP`) | `status`, `reason`, `version` | `302 /app/dispatch/vehicles` | `400`, `403`, `404`, `409`, `422` |
| `GET /app/dispatch/schedule` | `vehicle.read` (`DSP,SAL,MGR`) | `?from`, `?to`, `?vehicle_id` | `200` schedule | `400`, `403` |
| `GET /app/dispatch/trips` | `trip.read` (`DSP,SAL,MGR`) | `?status`, `?q`, `?page` | `200` trip list | `403` |
| `GET /app/dispatch/trips/:id` | `trip.read` (`DSP,SAL,MGR`) | `:id` | `200` trip detail | `403`, `404` |
| `POST /app/dispatch/trips/:id/assign` | `trip.assign` (`DSP`) | `vehicle_id`, `driver_id`, `start_at`, `end_at`, `version` | `302` trip detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/trips/:id/reassign` | `trip.assign` (`DSP`) | `vehicle_id`, `driver_id`, `start_at`, `end_at`, `reason`, `version` | `302` trip detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/trips/:id/unassign` | `trip.assign` (`DSP`) | `reason`, `version` | `302` trip detail | `400`, `403`, `404`, `409` |
| `POST /app/dispatch/trips/:id/pickup` | `trip.progress` (`DSP`) | `occurred_at`, `sender_name`, `cargo_condition`, `weight_kg_actual`, `discrepancy_note`, `version` | `302` trip detail (`BR-09` cross-module check) | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/trips/:id/transit` | `trip.progress` (`DSP`) | `occurred_at`, `version` | `302` trip detail | `400`, `403`, `404`, `409` |
| `POST /app/dispatch/trips/:id/deliver` | `trip.progress` (`DSP`) | `occurred_at`, `receiver_name`, `result` (`SUCCESS\|FAILED`), `version` | `302` trip detail (`FAILED` logs `trip_incidents`) | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/trips/:id/complete` | `trip.complete` (`DSP`) | `released_at`, `version` | `302` trip detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/trips/:id/incidents` | `trip.incident` (`DSP`) | `type`, `occurred_at`, `description`, `handler`, `eta_fix` | `302` trip detail | `400`, `403`, `404`, `409` |
| `POST /app/dispatch/incidents/:id/resolve` | `trip.incident` (`DSP`) | `resolution` | `302` trip detail | `400`, `403`, `404`, `409` |
| `POST /app/dispatch/trips/:id/extend` | `trip.assign` (`DSP`) | `planned_end`, `reason`, `version` | `302` trip detail (displays `conflicts` on `409`) | `400`, `403`, `404`, `409`, `422` |
| `GET /app/dispatch/rentals` | `rental.read` (`DSP,SAL,MGR`) | `?status`, `?q`, `?page` | `200` rental list | `403` |
| `GET /app/dispatch/rentals/:id` | `rental.read` (`DSP,SAL,MGR`) | `:id` | `200` rental detail | `403`, `404` |
| `POST /app/dispatch/rentals/:id/reserve` | `rental.reserve` (`DSP`) | `vehicle_id`, `start_at`, `end_at`, `version` | `302` rental detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/rentals/:id/change` | `rental.reserve` (`DSP`) | `vehicle_id`, `start_at`, `end_at`, `reason`, `customer_note`, `version` | `302` rental detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/rentals/:id/release` | `rental.reserve` (`DSP`) | `reason`, `version` | `302` rental detail | `400`, `403`, `404`, `409` |
| `POST /app/dispatch/rentals/:id/handover` | `rental.handover` (`DSP`) | `occurred_at`, `person`, `km`, `condition`, `fuel`, `accessories`, `version` | `302` rental detail (`BR-09` cross-module check) | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/rentals/:id/return` | `rental.return` (`DSP`) | `occurred_at`, `person`, `km`, `condition`, `fuel`, `accessories`, `version` | `302` rental detail | `400`, `403`, `404`, `409`, `422` |
| `POST /app/dispatch/rentals/:id/complete` | `rental.complete` (`DSP`) | `:id`, `version` | `302` rental detail | `403`, `404`, `409`, `422` |

---

## 6. Warehouse (`/app/warehouse`)

Mount gate: `requireAuth` + `requireAnyPermission(['lot.read', 'whdoc.read'])`.

| Method & Path | Permission | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /app/warehouse/lots` | `lot.read` (`WHS,SAL,DSP,MGR`) | `?status`, `?q`, `?in_from`, `?in_to`, `?page` | `200` lots list (per-unit stock, no cross-unit sum `BR-10`) | `400`, `403` |
| `GET /app/warehouse/lots/:id` | `lot.read` (`WHS,SAL,DSP,MGR`) | `:id` | `200` lot detail + docLines ledger | `403`, `404` |
| `GET /app/warehouse/linked-transport/:orderId` | `whdoc.read` (`WHS`) | `:orderId` (must be linked by `warehouse_documents.transport_order_id`) | `200` delivery-only subset (no pricing/financials) | `403`, `404` |
| `POST /app/warehouse/lots/:id/inbound` | `whdoc.write` (`WHS`) | `lot_line_id[]`, `qty[]`, `line_note[]`, `occurred_at`, `counterparty`, `discrepancy_note` | `302 /app/warehouse/docs/:docId` | `400`, `403`, `404`, `409` |
| `POST /app/warehouse/lots/:id/outbound` | `whdoc.write` (`WHS`) | `lot_line_id[]`, `qty[]`, `line_note[]`, `occurred_at`, `counterparty`, `transport_order_id` | `302 /app/warehouse/docs/:docId` | `400`, `403`, `404`, `409`, `422` |
| `GET /app/warehouse/docs/:id` | `whdoc.read` (`WHS,SAL,DSP,MGR`) | `:id` | `200` doc detail | `403`, `404` |
| `POST /app/warehouse/docs/:id/update` | `whdoc.write` (`WHS`) | `lot_line_id[]`, `qty[]`, `line_note[]`, `counterparty`, `occurred_at`, `version` | `302 /app/warehouse/docs/:id` | `400`, `403`, `404`, `409` OCC |
| `POST /app/warehouse/docs/:id/cancel` | `whdoc.write` (`WHS`) | `reason`, `version` | `302 /app/warehouse/docs/:id` | `400`, `403`, `404`, `409` |
| `POST /app/warehouse/docs/:id/post` | `whdoc.post` (`WHS`) | `occurred_at`, `version` | `302 /app/warehouse/docs/:id` | `400`, `403`, `404`, `409`, `422 BR-11` |
| `POST /app/warehouse/docs/:id/adjust` | `whdoc.adjust_request` (`WHS`) | `source_line_id[]`, `qty[]`, `reason` | `302 /app/warehouse/docs/:adjId` | `400`, `403`, `404`, `409`, `422 BR-12` |
| `POST /app/warehouse/docs/:id/adjust-decision` | `whdoc.adjust_approve` (`MGR`) | `decision` (`APPROVED\|REJECTED`), `note`, `version` | `302 /app/warehouse/docs/:id` | `400`, `403`, `404`, `409`, `422 BR-12` |
| `POST /app/warehouse/lots/:id/complete` | `lot.complete` (`WHS`) | `confirm_no_more_inbound` (`"1"`) | `302 /app/warehouse/lots/:id` | `400`, `403`, `404`, `409`, `422 WHS-06` |

---

## 7. Finance & Evidence (`/app/finance`, `/app` evidence)

| Method & Path | Permission | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /app/finance` | `receivable.read` (`FIN,SAL,MGR`) | `?customer_id`, `?service`, `?payment_status`, `?overdue`, `?code`, `?page` | `200` receivables | `403` |
| `GET /app/finance/orders/:id` | `payment.read` (`FIN,SAL,MGR`) | `:id` | `200` order payments + locked quote lines + surcharges | `403`, `404` |
| `POST /app/finance/orders/:id/payments` | `payment.write` (`FIN`) | `amount`, `occurred_at`, `method`, `reference`, `note`, `idempotency_key` | `302 /app/finance/orders/:id` (idempotent via `guards.once`) | `400`, `403`, `404`, `409`, `422 BR-13` |
| `POST /app/finance/payments/:id/reverse` | `payment.reverse` (`FIN`) | `reason` | `302 /app/finance/orders/:orderId` | `400`, `403`, `404`, `422 BR-14` |
| `POST /app/finance/orders/:id/due-date` | `due_date.update` (`FIN,SAL`) | `due_date`, `reason`, `version` | `302 /app/finance/orders/:id` | `400`, `403`, `404`, `409` OCC |
| `POST /app/trips/:id/evidence` | `trip.progress` (`DSP`) + `verifyCsrfAfterParse` | multipart `file` (PDF/JPG/PNG `<=5MB`), `phase`, `_csrf` | `302 /app/dispatch/trips/:id` | `400`, `403`, `404` |
| `POST /app/rentals/:id/evidence` | `rental.handover\|rental.return` (`DSP`) + `verifyCsrfAfterParse` | multipart `file`, `phase`, `_csrf` | `302 /app/dispatch/rentals/:id` | `400`, `403`, `404` |
| `GET /app/evidence/:id/download` | `requireAuth` + entity permission | `:id` | `200` binary (`X-Content-Type-Options: nosniff`, `CSP: default-src 'none'`) | `401`, `403`, `404` |

---

## 8. Admin, Master Catalog, Audit, Dashboard & Export (`/app/admin`)

Mount gate: `requireAuth` + `requireAnyPermission(['user.manage', 'catalog.manage', 'audit.read', 'content.manage', 'dashboard.read', 'report.export'])`.

| Method & Path | Permission | Params / Body | Response / Redirect | Error Codes |
|---|---|---|---|---|
| `GET /app/admin/users` | `user.manage` (`ADM`) | `?page` | `200` user list | `403` |
| `POST /app/admin/users` | `user.manage` (`ADM`) | `username`, `display_name`, `password`, `roles[]` | `302 /app/admin/users` | `400`, `403`, `409` |
| `POST /app/admin/users/:id/roles` | `user.manage` (`ADM`) | `roles[]` (invalidates target user sessions) | `302 /app/admin/users` | `403`, `404`, `409` last `ADM` |
| `POST /app/admin/users/:id/status` | `user.manage` (`ADM`) | `status` (`ACTIVE\|LOCKED`, invalidates on `LOCKED`) | `302 /app/admin/users` | `403`, `404`, `409` last `ADM` |
| `POST /app/admin/users/:id/reset-password` | `user.manage` (`ADM`) | `password` (sets `must_change_password=1`, invalidates sessions) | `302 /app/admin/users` | `400`, `403`, `404` |
| `GET /app/admin/catalog` | `catalog.manage` (`ADM`) | — | `200` catalog management (`service_catalog`, `vehicle_types`, `cargo_units`, `site_settings`) | `403` |
| `POST /app/admin/catalog/services/:code` | `catalog.manage` (`ADM`) | `name`, `description`, `version` (cannot disable) | `302 /app/admin/catalog` | `400`, `403`, `404`, `409` |
| `POST /app/admin/catalog/vehicle-types` | `catalog.manage` (`ADM`) | `code`, `name`, `default_capacity_kg`, `description` | `302 /app/admin/catalog` | `400`, `403`, `409` |
| `POST /app/admin/catalog/vehicle-types/:id` | `catalog.manage` (`ADM`) | `name`, `default_capacity_kg`, `description`, `version` | `302 /app/admin/catalog` | `400`, `403`, `404`, `409` OCC |
| `POST /app/admin/catalog/vehicle-types/:id/status` | `catalog.manage` (`ADM`) | `status`, `version` | `302 /app/admin/catalog` | `400`, `403`, `404`, `409` |
| `POST /app/admin/catalog/units` | `catalog.manage` (`ADM`) | `code`, `name`, `description` | `302 /app/admin/catalog` | `400`, `403`, `409` |
| `POST /app/admin/catalog/units/:id` | `catalog.manage` (`ADM`) | `code`, `name`, `description`, `version` (blocked if `unit_locked=1`) | `302 /app/admin/catalog` | `400`, `403`, `404`, `409` |
| `POST /app/admin/catalog/units/:id/status` | `catalog.manage` (`ADM`) | `status`, `version` | `302 /app/admin/catalog` | `400`, `403`, `404`, `409` |
| `POST /app/admin/catalog/settings` | `catalog.manage` (`ADM`) | setting keys + `version` | `302 /app/admin/catalog` | `400`, `403`, `409` |
| `GET /app/admin/audit` | `audit.read` (`MGR,ADM`) | `?entity_type`, `?entity_id`, `?code`, `?action`, `?actor_id`, `?from`, `?to`, `?page` | `200` audit table with entity links | `400` bad date, `403` |
| `GET /app/admin/content` | `content.manage` (`ADM`) | `?page` | `200` CMS pages | `403` |
| `POST /app/admin/content/:id` | `content.manage` (`ADM`) | `title`, `body`, `status`, `version` (blocks hiding sole `SERVICE` or `CONTACT`) | `302 /app/admin/content` | `403`, `404`, `409` |
| `GET /app/admin/dashboard-detail` | `dashboard.read` + `canAccessDashboardMetric` | `?metric`, `?from`, `?to`, `?page` | `200` scoped drill-down | `400` bad date, `403` |
| `GET /app/admin/export` | `report.export` + `canExportReportKind` | `?kind` (`orders\|receivables\|schedule\|stock`) + active filters | `200` `text/csv; charset=utf-8` (BOM + metadata header) | `400` bad kind, `403` |


## React read-only order pilot

The optional React page at `/ops-ui` uses the existing Express session, not demo roles.
`GET /api/ops/session` returns the current user and CSRF token. `POST /auth/login`
with JSON-only Accept uses the same authentication and cookie as the EJS form.
`GET /api/ops/orders?page=1` and `GET /api/ops/orders/:id` require `order.read`
and return only the order summary fields; no full customer or quote snapshot is exposed.
