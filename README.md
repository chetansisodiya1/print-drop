# PrintDrop

Customers open one shop link and choose **Print Documents** or **Online Form Filling**. Shopkeepers sign in with Chetqn Auth to manage separate queues, process documents and confirm direct UPI or cash payments. See the [feature guide](docs/BUILD-STATUS-HINGLISH.md) and [catalogue sources](docs/FORM-SOURCES.md).

The [React frontend](frontend/) always uses the [Spring Boot API](backend/README.md). MySQL stores shops, memberships, orders and sessions. The browser transfers order documents directly to private object storage using signed URLs. If the service is unavailable, the app shows an error and offers a retry.

**Local storage has no cloud bill.** The launcher and storage check default to [SeaweedFS](docs/SETUP-HINGLISH.md#4-local-storage) on this computer. Documents use local disk space in Docker's `documents` volume.

**Cloudflare R2 is opt-in.** For an existing setup, see [Change R2 keys or move to your own bucket](#change-r2-keys-or-move-to-your-own-bucket). For first-time setup, follow the [R2 setup guide in Hinglish](docs/R2-HINGLISH.md) to configure a private Standard bucket, restricted keys, browser CORS and a budget. After configuring `.local/r2.env`, run `./scripts/check-storage.sh --r2 --browser` with port 5174 free. If CORS needs repair, the bucket owner can use `./scripts/setup-r2-cors.sh` for a one-time Cloudflare approval and verification. Start PrintDrop with `./scripts/dev.sh --r2` after the check passes. This mode keeps an independent MySQL volume on port 3309. You will set up a separate shop on first login. The plain launcher uses the original local database and bucket.

**Settings → Storage usage** shows deployment-wide estimates. At 60% owners get an early warning. At 80% of any budget, new uploads pause automatically. The default cutoffs are 8 GB of reserved file space, 800,000 Class A operations or 8,000,000 Class B operations. Printing continues until 90% of Class B. Cleanup and tracking continue throughout. Lower the budgets for shared accounts. These controls cannot guarantee zero charges. See [account billing and limits](docs/R2-HINGLISH.md#5-billing-aur-account-switch).

## Run PrintDrop

Use Java 25, Docker Compose, OpenSSL, curl, unzip and a supported Node.js release such as Node 24. Start Chetqn Auth first. The [Hinglish setup guide](docs/SETUP-HINGLISH.md) covers first-time registration and private settings.

To get a new copy, run the following from your projects directory.

```sh
git clone https://github.com/chetansisodiya1/print-drop.git printdrop
cd printdrop
```

Run first-time setup from the PrintDrop root. The script generates private files in `.local/`. Chetqn Auth runs as a separate service. The [automated checks](#check-the-printing-flow) use a test identity provider and temporary storage.

```sh
./scripts/init-local.sh
# Register PrintDrop with Chetqn Auth and put the app credentials in .local/chetqn.env.
./scripts/dev.sh
```

For subsequent runs with SeaweedFS, use `./scripts/dev.sh`. It starts local MySQL, private SeaweedFS storage, Spring Boot on port 8081 and Vite on port 5174. For R2, keep using `./scripts/dev.sh --r2`. The launcher reports an existing instance if you run it twice. To reload credentials, run `./scripts/dev.sh --stop` and restart in the same storage mode. Stopping PrintDrop removes the private LibreOffice converter and leaves MySQL, storage and Chetqn Auth running.

Open [Shopkeeper sign-in](http://127.0.0.1:5174/sign-in). Old localhost bookmarks redirect to this host so the browser session matches the registered callback. An unconfigured login stays disabled. On first sign-in, supply the shop name, counter address and supported print options. Returning members go to their shop.

## Change R2 keys or move to your own bucket

Use [the Hinglish walkthrough with verification and rollback steps](docs/R2-HINGLISH.md#6-r2-keys-ya-bucket-badalna). Local R2 settings live in `.local/r2.env`. In production, update the backend environment or secret manager. Keep `S3_REGION=auto`.

**Same account and bucket, new keys.** Replace only `S3_ACCESS_KEY` and `S3_SECRET_KEY` together. Use a key pair with **Object Read & Write** access to that bucket. Restart the backend and test it. The database and files stay in place.

**Moving from a friend's bucket to your own with existing shops and orders.** PrintDrop checks the endpoint and bucket saved in MySQL at startup. Changing the four environment values alone will stop the backend from starting.

1. Create a private Standard bucket. Set [local CORS](docs/r2-local-cors.json) for development or use [the production rule](docs/storage-cors.json) with your actual HTTPS origin. Create keys scoped to the new bucket.
2. Finish active uploads, pause new ones, stop all PrintDrop instances and let outstanding upload links expire. Back up the R2-mode MySQL database and old settings securely.
3. Copy PrintDrop's `documents/` and `attachments/` to the new bucket, preserving paths, contents and metadata. Verify the copies, including saved payment QR images.
4. Update `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`. Test the new bucket first. Then follow the [MySQL steps](docs/R2-HINGLISH.md#mysql-mapping) to update only `storage_usage.store_origin` and `storage_usage.bucket` on row `id=1`.
5. Restart in R2 mode. Check an existing file and a fresh upload before reopening to customers. Arrange cleanup of the old copies with the bucket owner. PrintDrop now cleans only the new bucket.

**Fresh installation.** A new, empty PrintDrop database binds to its first bucket automatically. This option starts with empty shops and history. A restart keeps the existing MySQL volume.

For local verification, stop PrintDrop with `./scripts/dev.sh --stop` and leave port 5174 free. After editing the R2 settings, run `./scripts/check-storage.sh --r2 --browser`. Once the check passes and the database matches, run `./scripts/dev.sh --r2`.

## Platform admin

Open [PrintDrop Admin](http://127.0.0.1:5174/admin) and sign in with Chetqn Auth. You can manage shops without creating one. Enrol a separate PrintDrop authenticator and save the recovery key. From a private terminal in this folder run `./scripts/admin.sh --r2` for R2 development or `./scripts/admin.sh --local` for SeaweedFS. Enter the account ID shown on the page. Activate the first admin with the one-time key and a fresh authenticator code.

The script closes after the first activation in that database. Use **Admins** for subsequent grants and removals. All admins have the same powers. **Shops** opens each shop's controls, member list, history and reports. Admin access by itself does not grant document access or payment editing. See the [Hinglish operator guide](docs/ADMIN-HINGLISH.md) for recovery and access management.

## Shop QR codes

The backend supplies the website address through the signed-in session. Set `PRINTDROP_ORIGIN` to the permanent public HTTPS origin at deployment. Settings, the dashboard, the downloadable PNG and the printed poster use the same `/shop/{slug}` link. Renaming a shop or pausing orders preserves its link.

Local development shows **This computer only** with actions to open or copy the local link. A phone cannot open a shop on the computer's loopback address. PrintDrop offers QR export on the public site. The [deployment checklist](docs/SETUP-HINGLISH.md#6-qr-checklist) covers phone and poster checks before distributing counter signs.

## Try an order on one computer

The [desktop workspace](docs/print-order.png) keeps the queue next to the selected order. On a phone, tap a row in the [queue](docs/queue-mobile.png) to open [print settings and payment](docs/order-mobile.png). The [customer page](docs/customer-home.png) offers both services through the same shop link. These screenshots use a test shop.

1. On the [Orders page](http://127.0.0.1:5174/dashboard), copy the **View shop** link and open the link in a private window. The customer needs no account.
2. Select **Print Documents** and choose a non-sensitive PDF, JPG or PNG. Adjust the paper size, copies, colour and sides for each file. On a multi-page PDF choose **Custom** for a selection such as `1, 3`.
3. Review and submit. Use **Copy tracking link** and keep the receipt open. Only the private link opens tracking. The customer can cancel until the shop accepts.
4. In the shop window, press **⌘ K** on Mac or **Ctrl K** on Windows and Linux. Search by order code or by the name of any file in an active order. File searches stay in memory while switching between the queue and order details. Leaving the queue or reloading clears them. History supports order codes. The search ignores case, spaces and hyphens. Press the shortcut again to replace your search. The shortcut also works in [History](http://127.0.0.1:5174/dashboard/history) and preserves the selected queue filter.
5. Select an order and check its code and print settings. **Accept & preview** accepts the order and opens one document for review. **Accept & print** accepts it and prepares only the selected file for printing. Cancel the native print dialog to avoid printing during a check.
6. The first successful print action sets **Printing**. Choose **Mark ready** when all work is finished. At pickup, check the code and payment, hand over the prints and confirm **Mark collected**. The order moves to History. Use [Settings](http://127.0.0.1:5174/dashboard/settings) to pause new orders or edit shop options.

Shop and customer see **Submitted → Accepted → Printing → Ready for pickup → Collected**. The queue groups accepted and printing orders under **In progress**. Each active status has a **2-hour deadline**. Marking ready starts a fresh 2-hour pickup window. Without a status change, the order expires and its files are due for immediate deletion. Refreshing or reprinting never extends it. Collection schedules deletion after 1 hour. Cancellation or rejection schedules deletion after 30 minutes. History retains the order record. Keep the backend running for the cleanup worker.

**Existing installations** use each order’s last status event when upgrading. Files for orders already past the new deadline become due on the first cleanup run. Review outstanding orders before starting the upgraded server.

## Shop services

In **Settings → Print rates**, enter a price for every enabled paper, colour and side combination. Each base rate starts at one copy. Use **Add tier** for larger orders. A blank rate blocks publication. Entering ₹0 requires confirmation before a new free rate goes live.

To hide estimates, turn off **Publish prices and estimates**, save and confirm **Pause prices**. The last saved rates, tiers and extras stay private until you publish again. The form fee stays active. Save any print edits you want to keep before pausing. **Print rates** and **Payments & team** share a draft. Use **Save services** before leaving them.

Open **Payments & team** to configure UPI or manage staff access. Use **Review items & price** to propose changes. The customer can approve once from tracking, or the shop can record verbal approval at the counter. Check UPI in the merchant app before confirming payment. **Today** shows daily receipts and current outstanding totals.

**Online Form Filling** has one search box for government vacancies and scholarships. Use **⌘ K** or **Ctrl K**, then narrow the results by area, qualification, availability or deadline. Search runs on the device. No applicant questionnaire is required. **Bring to shop** offers a printable checklist. Where a shop has verified the checklist and intake is open, **Send documents** combines JPG, PNG and PDF files on the device into one customer-approved PDF.

**Catalogue → Automatic vacancy updates & scholarships** shows the last check and any access stops. The [source guide](docs/FORM-SOURCES.md) lists the official notices, free public feeds and separate owner leads. The backend keeps feed data in RAM. It needs no subscription or provider key. A request for payment or restricted access turns off the affected source until the operator reviews it. See [operator instructions](backend/README.md#vacancy-refresh).

Use **Review notices** to check dates, fees and documents. An owner can choose an official PDF and review document suggestions with page numbers, including text from a scanned page. PDF reading and OCR run locally. Confirm each item, set when it is needed and enable **Accept PDF requests** for the shop.

**Form requests** shows the official links and received documents. Choose **Open PDF → Keep on request** to view the file while you enter fees. Open **Manage request** for replacements, fees and progress. The search shortcut is **⌘ K** or **Ctrl K** in both queues. Use the filter icon beside print search to change service and sort options.

**Document Tools → Document Scanner** lets you arrange pages and make a PDF locally. Choose **Share privately for 1 hour** to upload the result and copy the link. The shop sees its expiry time. Anyone with the link can choose **Open scan**, review the pages and download a copy before expiry. Use **Clear workspace** before serving the next customer.

**Document Tools → Office to PDF** is available to signed-in shop owners and staff. Choose one DOCX, XLSX or PPTX up to 20 MB. For Excel, **Fit columns to one page wide** keeps long sheets on multiple pages. Choose **Convert to PDF** to send a temporary copy to the private PrintDrop server. Review the [preview](docs/office-preview.png), then download or print. Use **Clear workspace** before the next customer. Conversion never creates an order, a payment or a storage object. The [backend guide](backend/README.md#office-to-pdf) covers deployment and limits.

**Fill PDF Form** keeps standard Hindi and English text fields editable. PrintDrop loads the bundled Noto Sans Devanagari font on demand and renders the Hindi field appearance locally. Preview the saved PDF again after editing it in another viewer, which may choose a different font. Password fields and separate character boxes do not support Hindi input here.

**Office to Printable Text** stays on the device and makes a simple text copy. The other document tools also run locally until you explicitly share or submit a file. Serve the built `/ocr/` assets with the frontend, including the worker, WASM scripts and compressed language files. Serve trained data as binary files without an HTTP gzip content-encoding override.

## Printing

**Keep All pages and 1 copy in the print dialog.** PrintDrop prepares the requested copies and page ranges in the browser. Five copies of pages `2,4` produce [ten pages in the preview](docs/print-preview.png) in the order `2,4,2,4,2,4,2,4,2,4`. Entering five copies again would print 50 pages.

- The preview uses A4, A3, A5 or Letter, preserving content proportions. Photos have a 10 mm inset. Black-and-white output uses greyscale. The original upload stays unchanged.
- For odd-length double-sided copies, PrintDrop inserts a blank back between sets. Two five-page copies produce 11 preview pages, ten printed pages and six sheets.
- Check the destination, loaded paper, colour mode and sides in the printer dialog. The browser or printer can override the file’s preferences. Browsers without an inline PDF viewer get a printable page layout.
- The print dialog can be cancelled. It never marks work ready, collected or paid. You can print each file again while the order is **Accepted** or **Printing**.

## Build and serve

For a separate frontend process, run `./scripts/dev.sh --backend-only` and use `npm run dev` in [frontend](frontend/). To test the production build instead, run `npm run build` and `npm run preview` there. Both servers use the registered origin `http://127.0.0.1:5174`, so run only one at a time.

- Vite forwards `/api` and `/auth` to `PRINTDROP_BACKEND_ORIGIN`, defaulting to `http://127.0.0.1:8081`.
- Leave `VITE_DEFAULT_SHOP` empty for shopkeeper sign-in at `/`, or supply an existing shop slug to open its public page.
- The [example configuration](frontend/.env.example) lists public options. Keep credentials, signing keys and passwords on the server. All `VITE_` values are public.
- For production, serve `frontend/dist` over HTTPS, proxy `/api` and `/auth` before the SPA fallback and map other application routes to `index.html`. Serve the PDF worker, fonts and WASM with the correct MIME types. Review the [production checklist](backend/README.md#production) before public use.

## Check the printing flow

The automated checks use disposable MySQL, SeaweedFS and LibreOffice containers, a test-only identity provider and the real Spring Boot API. They do not need your account or app credentials. With Docker running, install frontend dependencies and Playwright browsers once, then run the suite from the project root.

```sh
(cd frontend && npm ci && npx playwright install chromium webkit)
./scripts/check.sh --frontend
```

- `./scripts/check.sh` runs the backend unit and integration suites.
- `cd frontend && npm test` runs browser checks alone on port 5179. Pass a filter with `npm test -- workspace.spec.ts`.
- To check Office conversion alone, run `(cd backend && ./mvnw -B -ntp -Dtest=OfficePackageTest,OfficeConverterTest,DocumentInspectorTest,OfficeConversionIT test)` followed by `(cd frontend && npm test -- office.spec.ts)`.
- Chromium and WebKit use separate customer and shop sessions to exercise sign-in, setup, upload, tracking, search, history and printing. Tests inspect the prepared output and intercept the native print call. No document is sent to a printer.
- The Office, PDF and image fixtures live in [test resources](backend/src/test/resources/documents/). They are excluded from the website and application jar.

## Source guide

| Area | Purpose |
| --- | --- |
| [App](frontend/src/App.tsx) | Customer and shop routes, page errors |
| [Customer](frontend/src/customer/) | File validation, thumbnails, print settings, upload and tracking |
| [Shop](frontend/src/shop/) | Sign-in, setup, order queue, printing, history and settings |
| [Document tools](frontend/src/tools/) | On-device editing and preview, private Office conversion and printing |
| [Model](frontend/src/model.ts) | Shared print settings, page ranges and order states |
| [API client](frontend/src/api/) | HTTP requests, tab updates and polling |
| [Styles](frontend/src/styles/) | Shared design, customer layouts and responsive shop workspace |
