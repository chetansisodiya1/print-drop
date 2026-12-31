# PrintDrop aur Cloudflare R2

Normal `./scripts/dev.sh` isi computer par SeaweedFS use karta hai. Sirf `--r2` ke saath documents Cloudflare par jayenge. Local test ke liye Cloudflare Pages, kisi ka password ya VPS access nahi chahiye.

## 1. Account owner se kya lena hai

1. Cloudflare Dashboard mein **R2 Object Storage → Create bucket** kholo. Ek **nayi, khaali, private** bucket `printdrop-files` banao. Storage class **Standard** rakho. Infrequent Access par ye free allowance apply nahi hota.
2. Bucket settings mein Public Development URL (`r2.dev`) band rakho. Public custom domain, bucket lock ya document retention rule enable mat karo. Is bucket mein doosre projects ki files mat rakho.
3. **Settings → CORS Policy** mein local test ke liye [ye rule](r2-local-cors.json) add karo. Baaki rules rehne do. Website ka origin exactly `http://127.0.0.1:5174` hai. Neeche owner approval se bhi local setup kar sakte ho. Live site ki separate bucket mein [production example](storage-cors.json) ka origin apne HTTPS domain se replace karo. Wildcard origin ki zaroorat nahi hai.
4. **R2 → Manage API tokens** mein token banao. **Object Read & Write** aur **Apply to specific buckets only** choose karke sirf `printdrop-files` select karo. Is permission se backend stale files delete bhi kar sakega.
5. Account owner S3 API endpoint, **Access Key ID** aur **Secret Access Key** secure private channel se share kare. Cloudflare login password, global API key, dashboard token aur Pages credentials use mat karo. Key expose ho toh revoke karke nayi banao.
6. Dost se uska current R2 usage, doosre projects ka expected usage aur billing period ki UTC start date confirm karo. PrintDrop ke liye remaining allowance mein se ek chhota budget decide karo. Agar bill bilkul acceptable nahi hai toh local mode use karo.

## 2. Private configuration

PrintDrop folder se `./scripts/init-local.sh` chalao. Ye [template](r2.env.example) se `.local/r2.env` banata hai aur existing values overwrite nahi karta. File ko local editor mein kholo. Plain values daalo, quotes aur spaces mat lagao.

| Field | Value |
| --- | --- |
| `S3_ENDPOINT` | Dashboard ka S3 origin, jaise `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. Bucket name, path aur trailing slash hatao. |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | `printdrop-files` ya dedicated bucket ka exact naam |
| `S3_ACCESS_KEY` | Usi bucket ka Access Key ID |
| `S3_SECRET_KEY` | Usi token ki poori 64-character hex **Secret Access Key**. **Token Value** yahan paste mat karo. |
| `PRINTDROP_STORAGE_BYTES` | Default `10000000000` bytes. 1 GB ke budget ke liye `1000000000`. |
| `PRINTDROP_CLASS_A` | Default `1000000` requests per period |
| `PRINTDROP_CLASS_B` | Default `10000000` requests per period |
| `PRINTDROP_BILLING_DAY` | Period shuru hone ka UTC day, 1–31. Default 1. Chhote month mein last available date lagegi. Pehli upload se pehle set karo. |
| `PRINTDROP_STORAGE_ADMIN` | Purane setup ke liye optional owner ID. Naye setup mein khaali rakho. Pehla PrintDrop admin activate hone ke baad ye shortcut band ho jaata hai. |
| `PRINTDROP_UPLOADS_PAUSED` | Default `false`. Emergency mein `true` karke backend restart karo. |

**Shared account ka example** — agar dost ne specifically 1 GB, 50,000 writes aur 5,00,000 reads ka budget diya ho, toh `PRINTDROP_STORAGE_BYTES=1000000000`, `PRINTDROP_CLASS_A=50000`, `PRINTDROP_CLASS_B=500000` set karo. New uploads 800 MB, 40,000 writes ya 4,00,000 reads mein se pehli limit par ruk jayenge. In numbers ko dost ke actual spare quota ke hisaab se adjust karo.

Secret file ko Git, chat, screenshots, frontend ya `VITE_` variables mein share mat karo. Production ke liye [backend template](../backend/.env.example) se secure environment ya secret manager configure karo.

## 3. Verify karo aur chalao

### Owner ka approval kab chahiye

R2 ka endpoint account ka address batata hai. **Object Read & Write** se PrintDrop file save, read aur delete kar sakta hai. Browser ko seedha upload aur download karne dene ke liye bucket par CORS rule bhi chahiye. Cloudflare ka **Workers R2 Storage → Edit** access sirf rule set karte waqt chahiye.

Agar CORS par 403 aa raha hai, owner ke ready hone par PrintDrop folder mein ye ek command chalao. Pehle frontend band rakho taaki port 5174 free ho. Pehli baar browser tests ke liye `(cd frontend && npm ci && npx playwright install chromium webkit)` chalao.

```sh
./scripts/setup-r2-cors.sh
```

1. Pehle bina file bheje PUT aur GET ki browser permission check hoti hai. Dono pass hon toh sign-in skip hota hai.
2. Zarurat padne par command temporary folder mein Cloudflare ki official CLI install karti hai. Screen par bucket aur account ke last 4 characters dekho. Owner Cloudflare par khud sign in karke sahi account ke liye **Allow** dabaye. Sirf apni abhi shuru ki hui request approve karo. Link expire ho toh command dobara chalao.
3. CLI **R2 Edit** aur session renew karne ke liye **offline access** maangti hai. R2 Edit se account ki doosri buckets bhi manage ho sakti hain. Script sirf configured bucket ka CORS padhti hai, pehle se saved rules bachati hai aur local rule add ya refresh karti hai. Policy padhne ki permission na mile toh write nahi hoti. Ek saath dashboard mein changes mat karo, kyunki Cloudflare poori policy ek saath save karta hai.
4. Script saved rules aur preflight dobara check karti hai. Phir CLI logout karke temporary folder hataati hai aur neeche wala browser test chalati hai. Admin token app mein save nahi hota. Agar logout fail ho toh Cloudflare mein CLI access revoke karo.

Owner apne dashboard se bhi rule add kar sakta hai. Us case mein seedhe neeche wala test chalao. Login, OTP, CLI code ya API keys chat mein share mat karo. Agar koi key expose ho gayi ho toh owner se naya bucket-scoped pair banwao, secure settings mein update karo aur exposed token revoke karo.

### Direct upload aur download ka test

Pehle non-sensitive test PNG se actual bucket check karo. Ye command internet par real R2 operations karegi. App chalana zaroori nahi hai.

```sh
./scripts/check-storage.sh --r2 --browser
```

`--browser` se Chromium aur WebKit mein PrintDrop ka actual upload aur download code chalta hai. Har test ka apna random object hai. Dono browsers ke liye port 5174 free rakho. Test bina Docker, database aur shop login ke chalta hai. Sirf HTTP check ke liye `./scripts/check-storage.sh --r2` use karo.

`BUILD SUCCESS` ka matlab signed upload, CORS, overwrite protection, private GET, unsigned S3 access denial aur deletion pass hue. Public Development URL aur public domains ko dashboard mein bhi check karo. Diagnostic app counters se bahar hai. Interrupted check ke baad sirf test object ko lekar account owner se verify karo.

Agar check ruk jaaye, error ke hisaab se ye dekho.

- **Secret Access Key** ki length galat ho toh original value dobara copy karo. Missing character guess mat karo. Key kho gayi ho toh account owner se nayi bucket-scoped key pair banwao aur dono fields saath update karo.
- **Browser preflight and signed read were both denied** aaye toh account owner se exact bucket name, usi account ka endpoint aur token ka **Object Read & Write** scope confirm karo. Sirf CORS badalne se backend ka access fix nahi hoga.
- **The signed read reached the bucket** ke saath **R2 reports no CORS policy** aaye toh upar wala owner setup use karo. Saved rules sahi hone ke baad bhi 403 mile toh Cloudflare support ko test ka UTC time, origin aur Ray ID do. Signed links ya credentials share mat karo.

### App chalao

Docker Desktop aur Chetqn Auth chalu rakho. Agar PrintDrop pehle se chal raha hai toh pehle `./scripts/dev.sh --stop` chalao. Phir PrintDrop folder se chalao.

```sh
./scripts/dev.sh --r2
```

- [Sign in](http://127.0.0.1:5174/sign-in) karo. R2 mode ka MySQL alag Docker volume `printdrop-r2_mysql-data` mein port 3309 par hai. Pehli baar shop setup dobara dikhega. Local orders aur SeaweedFS files purane store mein hi rahenge.
- **Settings → Storage usage** par Cloudflare R2 dikhna chahiye. [PrintDrop Admin](ADMIN-HINGLISH.md) activate karne ke baad **Storage** mein exact counters aur **Pause all uploads** milenge. Owners ko shared percentages aur staff ko availability milegi. Admin panel mein global pause badalne ke liye fresh authenticator code chahiye.
- Shop link private window mein kholkar non-sensitive PDF bhejo, print preview check karo aur collect mark karo. Settings mein counts aur History mein deletion dekho. Phone QR ka test public HTTPS deployment par karna hai.
- Backend-only mode ke liye `./scripts/dev.sh --r2 --backend-only` use karo. PrintDrop stop karne ke liye `./scripts/dev.sh --stop`. R2 wale MySQL container ko bina data hataye rokne ke liye `DB_PORT=3309 docker compose -p printdrop-r2 --env-file .local/dev.env -f compose.local.yaml stop mysql`.
- Local mode par lautne se pehle cloud orders finish karo aur reserved storage zero hone do. Phir launcher stop karke `./scripts/dev.sh` chalao. R2 backend band hone par cloud cleanup bhi rukta hai.

## 4. Warnings aur automatic cleanup

| Usage | PrintDrop ka action |
| --- | --- |
| 60% | Owner dashboard par early warning aur backend log |
| 80% | Warning aur sabhi shops ke naye uploads pause. Default limits 8 GB, 8 lakh Class A, 80 lakh Class B. |
| 90% Class B | Verification reads aur naye print links bhi pause. Class A aur storage ke naye reservations pehle hi 80% par band ho chuke hain. |
| Limit ke neeche | Automatic pause hat jaata hai. Manual pause, server override aur individual shop ka switch alag rehte hain. |

- Draft banate waqt file ka poora declared size reserve hota hai. Jo batch 80% cross karega usko pehle hi rok diya jayega. Har signed PUT link ek Class A maana jata hai. Retry ke HEAD, verification GET aur signed print GET Class B mein count hote hain. Kuch unused links ya failed requests bhi count ho sakte hain.
- 80% tak admit hua draft verify ho sakta hai jab tak Class B mein 90% tak jagah hai. Emergency pause naye plans, retries aur draft submission rokta hai. Pehle se mile signed links expiry tak chal sakte hain. Login, status updates, tracking, History aur cleanup chalte hain.
- Submitted, Accepted, Printing aur Ready for pickup mein har asli status change par 2 ghante ka naya timer lagta hai. Refresh, download ya reprint isko extend nahi karte. Deadline par order Expired ho jata hai aur file deletion due hoti hai. Ready hone ke baad customer ke paas pickup ke liye bhi 2 ghante hain.
- Collected par file 1 ghante baad due hai. Cancelled aur Rejected par 30 minute. Adhoori upload 30 minute baad close hoti hai aur in-flight transfer ke liye 15 minute extra milte hain.
- Backend har minute due files check karta hai. Failure par 5 minute ki lease ke baad retry hota hai. Successful deletion ke baad hi storage reservation release hota hai. Order metadata History mein rehta hai. Backend band ho toh deletion late ho sakti hai. Server ko running rakho.
- **Upgrade** mein purane active orders ka timer unke last status event se lagega. Jo pehle se overdue hain woh pehli cleanup run mein delete hone ke liye eligible hain. Pehle se deleted file wapas nahi aayegi.

## 5. Billing aur account switch

**₹0 ki guarantee nahi hai.** App ek database se chalne wali PrintDrop shops ka estimate dikhata hai. Cloudflare poore account ke projects, doosre tools, signed URL ke repeat uses aur billing period ke daily storage peaks ka average dekhta hai. Pehle ka usage, diagnostic requests aur doosri databases ke counters is panel mein nahi judte. Files delete karne se monthly requests ya aaj ka peak reset nahi hoga. R2 Standard mein `DeleteObject` free hai. Account owner Cloudflare mein actual usage aur billing alerts bhi check kare.

Account badalte waqt naye account ka billing day aur available budget check karo. Zaroorat ho toh section 2 ki limits adjust karo. File copy aur storage test ka usage PrintDrop ke counters mein nahi judta.

[Official pricing](https://developers.cloudflare.com/r2/pricing/) · [Billing policy](https://developers.cloudflare.com/billing/billing-policy/) · [R2 access keys](https://developers.cloudflare.com/r2/api/tokens/) · [CORS](https://developers.cloudflare.com/r2/buckets/cors/) · [Metrics](https://developers.cloudflare.com/r2/platform/metrics-analytics/)

## 6. R2 keys ya bucket badalna

Local R2 mode mein `.local/r2.env` edit karo. Production mein backend ke environment variables ya secret manager update karo. `S3_REGION=auto` rehne do. Frontend aur backend ka code same rahega.

### Sirf keys badalni hain

Agar endpoint aur bucket dono wahi hain, files aur MySQL mein koi change nahi chahiye.

1. Usi bucket ke liye **Object Read & Write** wali nayi key pair banao. Local PrintDrop chal raha ho toh `./scripts/dev.sh --stop` chalao.
2. `S3_ACCESS_KEY` aur `S3_SECRET_KEY` saath badlo. Secret ke liye **Secret Access Key** use karo. **Token Value** alag hoti hai.
3. Local mein [storage test](#direct-upload-aur-download-ka-test) chalao. Pass hone par `./scripts/dev.sh --r2` chalao. Production mein backend ko nayi settings ke saath restart karke verify karo.
4. Nayi keys verify hone par purani keys revoke karo. Agar koi key leak hui hai toh use turant revoke karo.

### Dost ki bucket se apni bucket par jaana hai

**Shops, orders, admin aur history rakhni hain toh wahi PrintDrop database use karo.** MySQL purane endpoint aur bucket ka naam yaad rakhta hai. [Backend ka startup check](../backend/src/main/java/me/chetqn/printdrop/repository/StorageRepository.java) galat bucket ke saath app ko rok deta hai. Account badalne par bucket ka naam same ho tab bhi endpoint badalta hai.

1. **Nayi bucket banao.** Private Standard bucket par sirf usi bucket ki **Object Read & Write** keys banao. Local ke liye [CORS JSON](r2-local-cors.json) aur live site ke liye [production JSON](storage-cors.json) mein apna exact HTTPS origin lagao.
2. **Uploads roko.** Chal rahe uploads submit hone do. **Admin → Storage → Pause all uploads** chuno. PrintDrop ke sabhi backend instances roko, taaki copy ke dauraan cleanup na chale. Local command `./scripts/dev.sh --stop` hai. Aakhri signed upload link ko expire hone ke liye 10 minute tak lag sakte hain. Transfer poore hone do.
3. **Backup lo.** MySQL aur purani settings ka private backup rakho. Local R2 ka MySQL port `3309` hai. Purana endpoint aur bucket naam note karo. `PRINTDROP_TOKEN_KEY` same rakho, taaki tracking links aur admin authenticator kaam karte rahein.
4. **Files copy karo.** Dono buckets ka authorized access lekar S3-compatible tool se sirf PrintDrop ki files copy karo. `documents/` mein print files hain. `attachments/` mein form PDFs, scans, acknowledgements aur shops ke payment QR hain. Har file ka poora path, naam, content aur `Content-Type` same rakho. Dono taraf file paths, sizes aur checksums milao. Koi file missing ho toh pehle usko resolve karo.
5. **Chaar settings badlo.** Naye account ka `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY` aur `S3_SECRET_KEY` set karo. Local setup mein port 5174 khaali rakhkar `./scripts/check-storage.sh --r2 --browser` chalao. Ye temporary PNG se upload, read aur delete check karta hai. Production par live website ke origin se CORS bhi verify karo. Test fail ho toh purani database mapping rehne do.

### MySQL mapping

Ye step **existing database aur nayi bucket** ke liye hai. Pehle copy aur storage test verify karo. PrintDrop band rakho. Apne PrintDrop MySQL connection mein ye query chalao.

```sql
SELECT DATABASE(), store_origin, bucket, reserved_bytes, uploads_paused
FROM storage_usage WHERE id = 1;
```

Purani settings se endpoint aur bucket match karo. Neeche chaar placeholders ko purane aur naye endpoint aur bucket ke naam se replace karo. Endpoint mein bucket name ya end mein slash mat lagao. SQL mein access key ya secret key kabhi mat daalo.

```sql
START TRANSACTION;
UPDATE storage_usage
SET store_origin = 'NEW_ENDPOINT', bucket = 'NEW_BUCKET'
WHERE id = 1 AND store_origin = 'OLD_ENDPOINT' AND bucket = 'OLD_BUCKET';
SELECT ROW_COUNT() AS changed_rows;
SELECT store_origin, bucket, reserved_bytes, uploads_paused
FROM storage_usage WHERE id = 1;
```

Isi MySQL session mein `changed_rows` **1** ho, naya endpoint aur bucket settings se match karein aur reserved bytes aur pause ki value pehle jaisi ho, tabhi `COMMIT;` chalao. Warna `ROLLBACK;` chalao aur values dobara check karo. Storage counters reset mat karo.

### Restart aur final check

1. Local mein `./scripts/dev.sh --r2` chalao. Production mein updated settings ke saath backend start karo. Purani shop, history, payment QR aur koi abhi valid document kholkar dekho.
2. Customers ka access band rakhkar uploads resume karo. Ek non-sensitive test PDF bhejkar preview aur tracking verify karo. Sab sahi ho toh customers ko wapas access do.
3. Switch ke baad cleanup sirf nayi bucket par chalega. Dost ke saath milkar purani bucket se sirf migrated PrintDrop copies ko unki deletion deadline ke andar hatao aur purani PrintDrop keys retire karo.

**Agar switch fail ho** toh uploads band rakho. Commit se pehle khuli transaction mein `ROLLBACK;` chalao aur purani settings restore karo. Commit ke baad backend roko. Pehle dekho ki nayi bucket par kaun si files aayi ya delete hui hain. Purani bucket mein bhi wahi badlav karo, taaki nayi files kho na jaayein aur expired files wapas na aayein. Phir isi transaction mein old aur new values ulatkar mapping wapas karo, purani bucket ki working settings restore karo aur dobara verify karo.

**Fresh start** ke liye sirf tab naya, khaali database use karo jab purani shops, admin aur history ki zaroorat na ho. Pehli baar backend apne aap nayi bucket register karega. File copy aur SQL update skip kar sakte ho. Sirf restart karne par existing MySQL volume hi khulta hai.
