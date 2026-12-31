# PrintDrop backend

PrintDrop is a Java 25 Spring Boot service for one shop per Chetqn identity. MySQL holds memberships, print instructions, status events and server sessions. Order documents stay in a private S3-compatible bucket. Local development uses SeaweedFS on the same computer. The existing [React HTTP client](../frontend/src/api/http.ts) uses the [shared order and shop shapes](../frontend/src/model.ts).

## Local run

Follow the [Hinglish setup guide](../docs/SETUP-HINGLISH.md) for Chetqn Auth and local storage. From the PrintDrop root run the commands below with Java 25, Docker Compose, OpenSSL, curl, unzip and Node.js installed.

```sh
./scripts/init-local.sh
# Start Chetqn Auth and put the registered app credentials in .local/chetqn.env.
./scripts/dev.sh
```

| Component | Local address |
| --- | --- |
| Browser and registered website | [http://127.0.0.1:5174](http://127.0.0.1:5174) |
| Chetqn Auth issuer | [http://localhost:5173](http://localhost:5173) |
| PrintDrop callback registered in Chetqn Auth | `http://127.0.0.1:5174/auth/callback` |
| API health | [http://127.0.0.1:8081/actuator/health](http://127.0.0.1:8081/actuator/health) |
| Local S3 endpoint | `http://127.0.0.1:8333` |
| Local MySQL | `127.0.0.1:3308` |

For [R2 development](../docs/R2-HINGLISH.md), create a private Standard bucket and scoped Object Read & Write credentials. Apply [local CORS](../docs/r2-local-cors.json) and fill in `.local/r2.env`. Run `./scripts/check-storage.sh --r2` before `./scripts/dev.sh --r2`. This starts an isolated MySQL service on port 3309 with its own volume. For [key rotation or a bucket move](../README.md#change-r2-keys-or-move-to-your-own-bucket), check the stored endpoint and bucket before restarting.

Use `./scripts/dev.sh --backend-only` to omit Vite. The launcher uses `shlock` on macOS or `flock` on Linux to prevent duplicate builds and servers. Press `Ctrl+C` in its terminal or run `./scripts/dev.sh --stop` from another terminal in the PrintDrop root. The command waits for shutdown and removes the private Office converter. MySQL and storage stay running.

The [Flyway migrations](src/main/resources/db/migration/) create both application and Spring Session tables automatically. The local stack follows Chetqn Auth and uses MySQL 9.7. Flyway reports that it has verified through 9.4. The integration suite runs the migrations against 9.7. Keep the generated development secrets across restarts. Sign-in stays disabled when both client credentials are blank in local mode.

## Identity and permissions

Spring Security uses OpenID Connect discovery, authorization code with S256 PKCE, state, nonce, client secret basic and ES256 ID tokens. Scopes are `openid profile`. The short-lived authorization request expires after ten minutes. The callback rotates the session ID, stores only the verified identity in the security context and discards provider tokens. PrintDrop uses a JDBC-backed HttpOnly SameSite=Lax cookie with an eight-hour idle timeout. A PrintDrop logout ends the local session. The separate Chetqn session can still provide single sign-on.

The key for membership is the exact issuer plus subject. Shop requests check the current assignment, shop suspension and membership restrictions. An unassigned identity can create a shop when registration is open. In **Settings → Payments & team**, owners can add staff by Chetqn account UUID or remove an existing membership. The API uses the supplied ID without querying a directory or sending an invitation. Removing a staff record revokes future access, including from open dashboards.

Use the same origin for the UI, API and callback. Send the session’s `X-CSRF-Token` header on protected mutations, including logout. Customer endpoints rely on upload and tracking secrets and never take shop permissions from a cookie.

| Method and path | Request or response |
| --- | --- |
| `GET /auth/login` | Start sign-in. The callback redirects to `/dashboard` or `/sign-in?error=1`. Use `?admin=1` to return to `/admin`. |
| `GET /api/session` | Returns `{ member, csrfToken }`. Both are null when signed out. Signed-in members have a name, role, shop, `shopOrigin`, optional `restriction` and an `intake` object with registration availability and upload limits. A new owner has a null shop. Local sessions have a null `shopOrigin`. |
| `POST /api/logout` | Invalidate the session and return 204. |
| `POST /api/shop` | Create a shop from a `Shop` body and assign its owner atomically. |
| `PUT /api/shop` | Owner updates settings. The QR slug remains fixed. |
| `GET /api/public/shops/{slug}` | Public details, shop setting `open` and independent platform flag `uploadsPaused`. |
| `GET /api/shop/availability` | Members receive the `uploadsPaused` and `readsPaused` flags only. |
| `GET /api/shop/storage` | Owners receive shared meter percentages, budget sizes, reset time, their own account ID and availability. The legacy operator can also see exact counters until first admin activation. |
| `PUT /api/shop/storage/pause` | Legacy operator only, until the first admin activates. Use `PUT /api/admin/storage` after activation. Automatic and environment restrictions still apply. |
| `GET /api/shop/staff` | Owner lists staff membership IDs and account IDs. |
| `POST /api/shop/staff` | Owner sends `{ "accountId": "<Chetqn account UUID>" }` and receives `{ id, accountId }`. |
| `DELETE /api/shop/staff/{id}` | Owner removes a staff membership by its membership ID. |

## Platform administration

Follow the [operator guide](../docs/ADMIN-HINGLISH.md) to set up the first administrator at `/admin`. A shop is optional. PrintDrop keeps its own roles and authenticator enrollment. Existing Chetqn Auth accounts work without any changes to the identity provider.

Flyway V8 creates `platform_settings`, `admin_accounts`, `admin_setup`, `admin_activity` and `shop_controls`, and adds `shop_members.blocked`. It initializes per-shop storage reservations from retained jobs and attachments. The default upload ceilings are 5 files per print order and 20 MB per file. A lower shop limit wins. Maintenance pauses registration and intake while existing queues, tracking and cleanup remain available.

All paths below are relative to `/api/admin`. Access endpoints require a Chetqn session. The other endpoints also check the current admin role, access version and 15-minute unlock window. Use the session CSRF header on every mutation. Admin reports contain aggregates and operational metadata. Access to customer files and payment confirmation stays with the relevant shop.

| Method and path | Purpose |
| --- | --- |
| `GET /access`, `POST /access/start`, `POST /access/confirm` | Check access, enroll an authenticator or replace one using the saved recovery key. Confirmation displays a new recovery key once. |
| `POST /access/unlock`, `POST /access/lock` | Unlock with a fresh six-digit code or lock the panel. The first activation also requires an account-bound, 10-minute key from `scripts/admin.sh`. The script closes permanently after activation. |
| `GET /overview`, `GET /activity`, `GET /events`, `GET /sources` | Summary, totals over 1, 7 or 30 days in India time, audit history and feed health. Activity and events accept an optional `shop` ID. |
| `GET /shops`, `GET /shops/{id}`, `GET /members` | Search shops and members, or inspect one shop. List endpoints use one-based pagination. |
| `PUT /shops/{id}`, `PUT /members/{id}` | Set shop suspension, upload pause or quota, or block or restore one membership. A reason is required. |
| `GET /admins`, `POST /admins/check`, `PUT /admins` | Verify an enrolled account and grant or revoke access with the acting admin's fresh code. Revocation invalidates existing admin sessions. |
| `GET /settings`, `PUT /settings`, `GET /storage`, `PUT /storage` | Inspect global settings and counters. Changes require a reason and a fresh code. |

Keep a secure backup of `PRINTDROP_TOKEN_KEY`. PrintDrop derives a separate authenticator encryption key from it. Plan a data migration before changing that secret. To test the operator flow on a disposable MySQL instance, run `npm --prefix frontend test -- --first-admin` from the project root with a MySQL client installed.

## Office to PDF

Only assigned owners and staff can use this tool. The two routes operate independently of orders, applications, payment, R2 and local object storage.

| Route | Contract |
| --- | --- |
| `GET /api/shop/tools/office-pdf/availability` | JSON boolean. Checks the local converter without sending file contents. |
| `POST /api/shop/tools/office-pdf?format=xlsx&fitColumns=true` | Send the session CSRF header and one raw `application/octet-stream` body. Use `docx`, `xlsx` or `pptx`. Only Excel accepts `fitColumns=true`. Success returns a printable `application/pdf` with `Cache-Control: no-store`. Errors use the normal JSON envelope. |

The browser sends the file only after **Convert to PDF**. The original filename stays out of the request headers and URL. Contents can still include embedded metadata. The server checks membership, scans when ClamAV is configured, validates the Office package and checks the resulting PDF with PDFBox. It uses in-memory buffers and a fixed loopback endpoint. Only the renderer receives the conversion copy, named `document.<format>`. The renderer uses temporary memory-backed files and cleans up each request. Cancel stops the browser request. A conversion already running can finish and clean up on the server.

- Input and PDF each have a 20 MiB limit. Office packages can expand to 100 MiB across 4,096 entries. Output is limited to 500 pages. The service admits two conversions at once and 20 requests per IP per minute. Other JSON request bodies retain their 32 KiB limit.
- Use modern unlocked Office formats without macros. Layout can change if a font is unavailable or an Office feature renders differently. Excel fit changes the print settings on a copy, preserving the print area and allowing multiple pages down. It does not use LibreOffice's whole-sheet export, which would include hidden sheets.
- The local launcher uses [the Office Compose file](../compose.office.yaml) and [renderer settings](../office.properties) in either storage mode. It generates a new password and selects a loopback port at startup. If the renderer cannot start, the local text tool remains available. The customer upload and order APIs continue to accept PDF, JPG and PNG only.

### Private renderer deployment

For a standalone backend, set `PRINTDROP_OFFICE_PORT` and `PRINTDROP_OFFICE_PASSWORD` on the backend and the Office Compose process. Use a dedicated random password and an unused loopback port. With those two values already in the environment, run `docker compose -p printdrop-office -f compose.office.yaml up -d --wait` from the project root. Run the JAR on the same host. For a containerized backend, place the renderer in the same private network namespace and use its internal port 3000 for the backend. Keep the converter inaccessible to the public proxy. Leaving the backend port at 0 disables this tool.

Use the pinned LibreOffice-only image, its non-root user, memory and process limits, read-only root and tmpfs mounts. Keep the renderer isolated from other services and deny outbound network traffic in the deployment. The supplied settings disable macros, webhooks, URL downloads, PDF stages and requests from LibreOffice to public and private IPs. Do not expose its password to Vite, browser code or logs. The renderer timeout is 45 seconds. At the HTTPS proxy allow a 20 MiB binary body for this exact POST route, allow enough time for scanning and conversion, and disable request and response disk buffering, caching and body logging.

## Customer uploads and tracking

1. `POST /api/public/shops/{slug}/jobs` with `{ files: OrderFile[], options: { version, extras, urgent, contact } }` and a fresh random `Idempotency-Key`. Keys accept 16–128 URL-safe letters, digits, underscores and hyphens. The UI generates 24 random bytes. Use the same key and unchanged instructions for retries.
2. The response contains `{ jobId, uploadToken, uploads }`. Each target has a file ID, URL and headers. The browser sends the original Blob directly to storage by PUT. Send exactly the returned headers. The browser sets the host and content length. Each signature binds length, MIME type and `If-None-Match: *` so an uploaded object cannot be overwritten. A plan retry returns fresh targets only for missing files.
3. `POST /api/public/jobs/{jobId}/complete-upload` with `{ uploadToken }` and a second stable key. The service reads one private object at a time, checks size, content type and actual PDF or image data, runs configured security scanning and rechecks the shop’s current options. The order and submission event become visible together. A retried completion returns the original `{ trackingToken }`.
4. `GET /api/public/track/{trackingToken}` returns shop name, address, slug, pickup code, status, times, rejection reason, active status deadline and confirmed deletion time as applicable. The customer never receives file names, object keys or download links in the receipt. A pickup code alone grants no access.
5. `POST /api/public/track/{trackingToken}/cancel` cancels a submitted order. A concurrent acceptance or rejection competes for the same row lock. The stale action receives 409.

The service permits five files at most, up to 20 MiB each or the lower limits set by the shop. Copies range from 1 to 99. PDF page ranges preserve selection order, disallow overlaps and use an empty string for all pages. Images must be a single page with no range, at most 64 megapixels and 32,768 pixels along either axis. Encrypted or unprintable PDFs are rejected. Document verification is limited to two simultaneous orders per process. The application does not store document bytes in MySQL.

## Queue and printing

| Method and path | Request or response |
| --- | --- |
| `GET /api/shop/queue-counts` | Active print and form request counts for the signed-in member’s shop. No order or file details. |
| `GET /api/shop/jobs` | Newest first, excluding drafts. Optional `?view=ACTIVE` or `?view=HISTORY` filters in SQL. Omitting it returns both. Active jobs include ordered `fileNames` for search. Closed orders have an empty list. For submitted orders `flags.total` can be an estimate in paise. Use the payment record for the confirmed amount and payment method. |
| `GET /api/shop/jobs/{id}` | Files in their original order with print instructions and status events. |
| `PATCH /api/shop/jobs/{id}/status` | Send `{ status, reason? }`. A rejection requires a reason of up to 160 characters. |
| `POST /api/shop/jobs/{id}/files/{fileId}/download-link` | Returns `{ url }` only for an authorized shop member while the job is `ACCEPTED` or `PRINTING`. |

The order follows `SUBMITTED → ACCEPTED → PRINTING → READY_FOR_PICKUP → COLLECTED`. The shop can accept an order for later, accept and preview a file, or accept and print one selected file immediately. Preview requires the same download authorization as printing and keeps the order in its current accepted or printing state. Mark the order ready when all files are printed. Confirm collection after checking the code, payment and handover. Only submitted orders can become `CANCELLED` or `REJECTED`. Only the system can set `EXPIRED`.

The signed GET returns the original document. The [browser prepares the print](../frontend/src/shop/preparePrint.ts), including ranges, copies, greyscale, paper size and duplex separators. Keep **All pages** and **1 copy** in the print dialog. The first successful print action requests the transition from ACCEPTED to PRINTING. Closing a dialog never confirms readiness or collection.

## Services, payments and forms

Amounts use integer paise. Flyway V4 adds shop services, quotes, attachments, catalogue overrides, applications, payments and scan handoffs. Existing shops start without a rate card. A shop with published rates must cover all enabled combinations from one copy. A print draft snapshots the rate calculation.

Every rate requires an explicit `price`. To publish a new zero-price tier, the owner must confirm the affected options and send `confirmFreeRates: true` on the services request. Set `settings.card.paused` to `true` to keep the last saved print tiers, extras and urgent fee private. Sending empty rates for an existing card also pauses it. The form fee remains independent. Resume by sending the current revision, the complete card and `paused: false`. Previously stored cards without a pause flag remain active.

| API route under `/api` | Purpose |
| --- | --- |
| `GET/PUT /shop/services` | Owner edits versioned rates, add-ons, form fee, UPI ID and optional QR claim. |
| `POST /shop/jobs/{id}/review` | Accept unchanged work or propose line changes with reasons. A revised order stays submitted. |
| `POST /public/track/{token}/approve` and `POST /shop/jobs/{id}/counter-approval` | Accept the exact revision ID once. Unavailable files remain ineligible for download. |
| `POST /shop/jobs/{id}/eta` | Set or clear an expected ready time before expiry. |
| `GET /shop/day` | Daily counts and receipts in India time, current ready and unpaid balances. |
| `POST /public/track/{token}/payment-qr` and `/public/applications/{token}/payment-qr` | Customers can view the shop’s QR for a pending payment, copy the UPI ID when configured or pay cash at the counter. Only the shop confirms receipt. |
| `POST /shop/payments/{id}/confirm` and `/adjust` | Staff confirms the exact amount and method. Owners may annotate a paid receipt once. No money moves through the API. |
| `GET /public/shops/{slug}/forms` | Published MP and central listings, conditions and versioned fees. |
| `GET/PUT /shop/catalogue`, `DELETE /shop/catalogue/{id}`, `POST /shop/catalogue/discover` | Owner reviews, publishes, resets or discovers leads. |
| `POST /public/shops/{slug}/applications/pdf` | Submit one verified FORM PDF for an eligible listing. Send an Idempotency-Key and a body with formId, version, pricingVersion, pdf (id and token), consent and portalPaid. No applicant identity or answers are needed. Replacements use the single slot `bundle`. |
| `POST /public/shops/{slug}/applications` | Compatibility for earlier clients with applicant answers and individual verified document claims. |
| `GET /shop/applications`, `GET/POST /shop/applications/{id}` | Authorized queue, detail and state transitions. Supply the exact previous changedAt as expectedAt. |
| `GET /public/applications/{token}` | Private tracking. POST to replace, correct, approve or cancel. Only the application acknowledgement has customer download access. |
| `POST /shop/assets` or `/public/assets/shops/{slug}` | Customers can stage form documents only. Shops can stage a QR, scan or acknowledgement. PUT the file, then POST its claim to `/public/assets/verify`. Bind the verified claim in the corresponding operation. |
| `POST /shop/scans`, `POST /public/scans/{token}/download-link` | One-hour private scan handoff. |

Application transitions renew the seven-day inactivity deadline. Closing starts a 24-hour cleanup window. The workers erase applicant details, document metadata, uploaded objects and the request fingerprint while preserving the status and payment history. Unbound drafts expire in 30 minutes. The current shop QR remains until removed or replaced. Keep the database, storage, scanner and cleanup workers operational.

## Vacancy refresh

Flyway V6 replaces the shared public feed snapshots from V5 with source IDs and safety stops in `vacancy_sources`. It drops the disposable public cache columns. It keeps shop editions and submitted applications. Stop old application instances before starting the new build because they still depend on those columns. The new backend reloads its live directory on startup.

Flyway V7 moves older shop editions of MP Medhavi (`mp-mmvy`) from Service to Scholarship. Each shop keeps its existing visibility, deadline and checklist. Submitted applications keep the category and fees recorded at submission.

### Fetching and limits

- The first check starts about one second after startup. The scheduler checks due times once a minute. Up to four workers process independent publishers. Each publisher has one in-process lease. `VACANCY_SYNC_ENABLED=false` disables the network job. The bundled catalogue still works.
- Default refresh is 30 minutes. `VACANCY_SYNC_INTERVAL` accepts `5m` through `24h`. The ScholarKhoj list uses 30 minutes and FreeJobAlert uses 60 minutes. Each instance maintains its own limits. The intended deployment uses a single backend process. Multiple replicas would multiply upstream calls and need shared rate limiting.
- The HTTP client uses anonymous GET requests on [fixed publishers](../docs/FORM-SOURCES.md), HTTPS, a three-second connect timeout per address, and a 15-second overall deadline per request. Individual scholarship details have six seconds. It accepts at most 1 MiB per page before and after decompression. Credentials, cookies, automatic redirects, HTTP retries and paid trials are disabled.
- The client checks the terms pages for three public feeds before refreshing. The local ScholarKhoj limit is 48 requests per rolling minute, including the terms check. Detail lookups stop at 36 to leave room for pagination. A lookup needs a recent free-use check and an ID from the live index. Successful details stay in Caffeine for 30 minutes. A transient error has a 45-second cooldown per listing.
- DRDO and ScholarKhoj refreshes require complete pagination, with limits of four and twelve pages respectively. Single-page sources use HTTP validators when available. A timeout, 429 or temporary server error keeps the last good snapshot. Retry delays start at five minutes and double up to the normal interval. The client also honours `Retry-After` on 429 and 503 responses. After 24 hours, stale alerts and scholarship guides disappear and stale indexed official notices pause intake.
- Snapshots, HTTP validators, indexes and searches are never saved as database rows. A restart loses older entries that have already rolled off a publisher's feed. A shop's deliberate edits and the edition selected for a submitted application remain in MySQL. The search index is invalidated by edited definitions, source changes and opening or closing times. Fees are always read from current shop settings.

### When a publisher stops

Open **Catalogue → Automatic vacancy updates & scholarships** as an owner. The stop reason also appears in the backend log. Payment signals including 402, blocked public access including 401 and 403, changed free-use conditions and unexpected redirects disable only the affected source. A stop clears its in-memory snapshot. A stopped source stays off after restart. No provider key, payment method, automatic upgrade or replacement subscription is configured. A publisher can change its policy without a machine-readable signal. Review terms before deployment and periodically thereafter.

After independently checking that the endpoint and permitted use are still public and free, correct the connector if necessary. To restart a specific source, stop the backend, clear only its reviewed stop and restart the backend. For example, for ScholarKhoj use the following SQL on the PrintDrop database.

```sql
SELECT source, stop_reason, stopped_at FROM vacancy_sources WHERE stop_reason IS NOT NULL;
UPDATE vacancy_sources SET stop_reason = NULL, stopped_at = NULL WHERE source = 'SCHOLAR_KHOJ';
```

### Read paths and checks

- `GET /api/public/shops/{slug}/forms/search` returns the compact directory. Filtering and ranking run on the device. The browser revalidates every five minutes, on reconnect and while a new backend warms up. Search uses a precomputed validator for the visible cards and feed status, with separate gzip and identity variants. Checklist-only edits change the detail response and keep the directory validator. The search and detail endpoints support ETags and HTTP 304.
- `GET /api/public/shops/{slug}/forms/listing/{id}` returns a published checklist, shop pricing and source details. Only a recognised scholarship may trigger a new detail fetch. `GET /api/shop/catalogue/{id}` is the owner review path. The existing full catalogue endpoint and previously shared links remain compatible.
- A submission rechecks the effective edition, price version, dates and permission to accept documents. A job headline or unreviewed guide cannot accept PDFs. Each completed submission keeps its original definition and agreed fees.
- Run `./mvnw -Dtest=FreeSourceHttpTest,PublicFeedsTest,VacancyParserTest,VacancyFlowIT,OpportunityMigrationIT test` in the backend directory for local checks with disposable services. The migration test starts with a V5 feed snapshot, a shop edition and a submitted application. Run `./scripts/check.sh --frontend` from the project root for the full suite. Only the opt-in `./mvnw -Dtest=LiveVacancyCheck,LiveVacancyFlowCheck test` checks the public publishers. The latter exercises the scheduled job and advances an isolated test clock to check a second refresh.

## Storage budgets

The MySQL row in `storage_usage` covers all shops on one database. A row lock serializes reservations. The first backend start binds that row to the configured storage origin and bucket. Subsequent starts reject a different store. Keep the same deployment settings on all replicas. Signing a fresh upload reserves the declared bytes and one Class A operation per file in the draft transaction. A resumed plan uses Class B for its HEADs and reserves Class A only for the new links. Verification reserves a Class B request per file before reading. A signed print link reserves one Class B request. Retrieving an existing submission receipt is free. Storage I/O runs outside database locks.

- Default budgets are 10,000,000,000 bytes, 1,000,000 Class A and 10,000,000 Class B operations. Reduce `PRINTDROP_STORAGE_BYTES`, `PRINTDROP_CLASS_A` and `PRINTDROP_CLASS_B` for a shared account. Each budget must be between 10 and its default. Set `PRINTDROP_BILLING_DAY` to the UTC start day from 1 to 31, default 1. Shorter months use their last day. Request counters roll over on access. Bytes carry over until deletion succeeds.
- The dashboard and logs warn at 60% and 80%. New uploads pause at 80% of any budget. A batch that would exceed the cutoff is refused atomically with HTTP 429. Verification of admitted drafts and printing have headroom up to 90% of Class B. Cleanup, login, tracking and history continue. Capacity returning or request rollover can remove the automatic pause.
- Use **Admin → Storage** for a manual pause across all shops. Before first activation, an owner identified by the legacy `PRINTDROP_STORAGE_ADMIN` subject can still use the shop endpoint. First activation permanently disables that legacy access. An emergency pause also blocks unfinished submissions. `PRINTDROP_UPLOADS_PAUSED=true` takes precedence on restart.
- These are application estimates. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) uses account-wide requests and average daily storage peaks. Unused signed links and failed verification can overcount. Retries outside PrintDrop, reused links, existing bucket contents, diagnostics and other account activity can undercount. R2 SDK retries are disabled in the backend. Operators should verify actual Cloudflare usage and set billing alerts. No application setting guarantees a zero bill.

## Privacy and cleanup

| Item | Lifetime or behaviour |
| --- | --- |
| Signed upload | Up to 10 minutes, bounded by the draft deadline. |
| Upload draft | 30 minutes. An additional 15-minute grace period lets in-flight uploads finish before deletion. |
| Signed print read | At most 60 seconds, bounded by the active status deadline. An existing signed link can still work after a status change until the link expires. |
| Submitted, accepted, printing and ready for pickup | 2 hours from the last status change. The deadline applies to queue reads, tracking, cancellation, download links and shop actions even between cleanup runs. |
| Expired order | Deletion is due at the deadline. A late worker records the original time of expiry. |
| Collected order | Deletion is due 1 hour after collection. |
| Rejected or cancelled order | Deletion is due after 30 minutes. |
| Cleanup worker | Runs every minute by default. Claims work with a five-minute database lease. Failed or interrupted deletion is retried. |
| History and receipt | Order metadata, including filenames and print settings, remains after document deletion. Receipts show only the customer-safe fields. |

Migration V3 uses the last status event of existing orders. Expired jobs may already be due when the upgraded server starts. Review outstanding orders before deployment. Previously deleted files stay deleted. Counters include unfinished drafts. Existing provider request history cannot be imported from order data.

The cleanup worker runs inside the server. Downtime delays deletion. It catches up after restart, using the original expiry time. Monitor pending deletions and keep workers running. Use a private bucket without retention locks or versioning that would preserve deleted content. Review provider backups and history retention before handling real documents. Only change an existing database's [storage mapping](../docs/R2-HINGLISH.md#mysql-mapping) after stopping all workers, backing up MySQL and verifying the copied objects. Cleanup then applies only to the new bucket.

## Checks

From the PrintDrop root run the commands below.

```sh
(cd backend && ./mvnw -B -ntp test)
./scripts/check.sh
./scripts/check-storage.sh
```

- Unit tests exercise range and content validation, configuration and the ClamAV protocol. The full Maven verify command uses disposable MySQL, SeaweedFS and LibreOffice containers, a test-only ES256 issuer, real HTTP requests and documents from [test resources](src/test/resources/documents/). It requires Docker. No real credentials are used.
- Start the local services with `./scripts/dev.sh` before running `./scripts/check-storage.sh`. Both scripts use the [local SeaweedFS endpoint](../scripts/local-storage.sh) unless you explicitly pass `--r2`. The check creates one small PNG, checks browser CORS, conditional PUT, private read, unsigned access denial and deletion. If the command is interrupted, remove any leftover probe object.
- With the frontend stopped, `./scripts/check-storage.sh --r2 --browser` also runs the production upload and download helpers in Chromium and WebKit against the configured private bucket. Each browser uses a fresh signed target, checks the downloaded bytes, and lets the backend verify and remove its test PNG. No application server or database is required. [Owner setup](../docs/R2-HINGLISH.md#owner-ka-approval-kab-chahiye) is separate from application credentials.
- `./scripts/check.sh --frontend` also builds the frontend and runs Chromium and WebKit against a fresh Spring Boot instance with disposable services. Install frontend dependencies and Playwright Chromium and WebKit first as described in the [project README](../README.md#check-the-printing-flow).

## Customer links

Set `PRINTDROP_ORIGIN` once per deployment to the canonical HTTPS origin, for example `https://print.example.com`. Use the lowercase host without a trailing slash, path, query or default port. The server shares that address with signed-in members as `member.shopOrigin`. Only the public shop path and the fixed shop slug appear in the QR. The browser renders it locally, so no QR service or extra credentials are needed.

Production rejects loopback and local-only settings for this origin. Configuration checks do not contact DNS or check the public network. Serve direct visits to `/shop/{slug}`, `/shop/{slug}/order`, `/shop/{slug}/forms`, `/application/{token}`, `/scan/{token}`, `/dashboard/*` and `/track/{token}` through the SPA fallback. Retain the domain and slug for as long as a poster is in use. If the public domain changes, keep the old HTTPS shop links working or replace those posters.

## Production

1. Build an image with `docker build -t printdrop-backend backend` from the project root, or use `cd backend && ./mvnw -B -ntp verify` to produce `target/printdrop.jar`. The image runs as a non-root user with the `prod` profile. Set `SPRING_PROFILES_ACTIVE=prod` explicitly when running the JAR.
2. Use the [environment template](.env.example) and inject secrets through the server environment or files in `/run/secrets/`. Generate `PRINTDROP_TOKEN_KEY` once with `openssl rand -base64 32`. Keep it private, backed up and identical across replicas. Changing it affects upload verification and retry receipts. Use a dedicated MySQL database, credentials with Flyway migration permissions and trusted TLS with hostname verification.
3. Register the production HTTPS origin and exact `/auth/callback` at Chetqn Auth. Start the issuer before PrintDrop so discovery works. Configure a separate private S3-compatible bucket with bucket-scoped read, write and delete credentials. Use a browser-reachable HTTPS endpoint without a path and the storage server's region. Apply the [CORS example](../docs/storage-cors.json) in the format your server accepts, using only the exact live origin. Verify signed PUT with `If-None-Match: *`, signed GET and anonymous access denial before accepting documents.
4. Run a private ClamAV daemon with fresh signatures, a stream limit above 20 MiB and suitable archive and scan size limits. Set `CLAMAV_HOST` and `CLAMAV_PORT`. Do not publish port 3310. The production profile requires scanner configuration. An unavailable scanner blocks new submissions. Local scans are off unless a host is supplied.
5. For Office conversion, configure the [private renderer](#private-renderer-deployment). Build the frontend with `npm run build` in `frontend`. Serve `dist` and the API on a single HTTPS origin. Route `/api/*` and `/auth/*` to Spring on port 8081 before the SPA fallback. Allow up to three minutes for upload completion. Send correct MIME types for JS modules, WASM and fonts. Restrict backend access to the trusted proxy, strip any client-supplied forwarding headers and set the correct client address, scheme and host. Keep Actuator private.
6. Send `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on sensitive pages. Disable access logging of callback queries, tracking paths, signed URLs, session headers and request bodies at every proxy or analytics layer. The service applies per-IP rate limits per instance. Add shared limits at the edge when scaling horizontally. Monitor database connectivity, storage access, scanner health and cleanup failures. `/actuator/health` does not perform a document round trip.

The API returns ISO 8601 UTC timestamps and safe JSON errors with a `message` field. Typical failures are 400 for invalid input, 401 for missing login, 403 for insufficient permissions or CSRF, 404 for missing or inaccessible resources, 409 for conflicts, 410 for expired drafts or unavailable printing, 413 for oversized inputs, 429 for limits and 503 for service outages.
