# PrintDrop setup

Local testing ke liye pehle **sirf Chetqn Auth mein ek application register karo**. MySQL ka password, private local storage ki keys aur PrintDrop ki signing key setup script khud banati hai. Agar app pehle se registered hai toh wahi credentials use karo.

Private Cloudflare R2 use karne ke liye [R2 setup aur budget guide](R2-HINGLISH.md) follow karo. Bina `--r2` ke sab local rahega.

## 1. Chetqn Auth start karo

Mac par Docker Desktop chalu rakho. Java 25, Node.js 24 LTS ya compatible version, npm, OpenSSL, curl aur unzip chahiye. Chetqn Auth alag project hai. Agar uska checkout `projects/My-Oauth` mein hai toh `projects` folder se chalao.

```sh
cd My-Oauth
./scripts/dev.sh
```

[Local Chetqn Auth](http://localhost:5173) kholkar admin account se sign in karo. Pehli baar admin banana ho toh Auth project ki `docs/LOCAL.md` mein **First admin on an empty installation** ke steps follow karo. Auth ka terminal chalta rehne do.

## 2. PrintDrop register karo

[Admin panel → Applications → Register application](http://localhost:5173/admin/applications/new) kholo.

| Field | Local value |
| --- | --- |
| Name | `PrintDrop` |
| Website | `http://127.0.0.1:5174` |
| Callback URL | `http://127.0.0.1:5174/auth/callback` |
| Scopes | `openid` aur `profile` |
| Logo | Optional |

Authenticator se confirm karo. **Client ID** aur **Client Secret** private jagah save karo. Secret sirf ek baar dikhega. Auth ka issuer `http://localhost:5173` hai. PrintDrop ke liye `127.0.0.1` use karo, taaki dono apps ki cookies alag rahein. Callback mein extra slash mat lagana.

## 3. PrintDrop chalao

Doosre terminal mein [PrintDrop ka root folder](../README.md#run-printdrop) kholo aur ye command chalao.

```sh
./scripts/init-local.sh
```

Script se bani `.local/chetqn.env` file ko editor mein kholo. Sirf quotes ke andar apni values bharo. Ye private file Git se bahar rehti hai.

```sh
CHETQN_ISSUER=http://localhost:5173
CHETQN_CLIENT_ID='your-client-id'
CHETQN_CLIENT_SECRET='your-client-secret'
```

```sh
./scripts/dev.sh
```

PrintDrop pehle se chal raha ho toh `./scripts/dev.sh` dobara chalane par sign-in link milega. Client ID, secret ya storage settings badalne ke baad PrintDrop folder se restart karo. Chetqn Auth chalu rakho.

```sh
./scripts/dev.sh --stop && ./scripts/dev.sh
```

Launcher `localhost` ke liye IPv4 ya IPv6 khud chun leta hai. Issuer URL badalne ki zaroorat nahi hai.

1. [PrintDrop sign-in](http://127.0.0.1:5174/sign-in) kholo aur **Continue with Chetqn Auth** dabao. Registered callback ke liye PrintDrop ka host `127.0.0.1` hi rakho.
2. Pehli baar shop ka naam, address aur supported print options bharo. **Create shop** ke baad settings mein shop link milega. Agli baar seedha dashboard khulega.
3. [Orders](http://127.0.0.1:5174/dashboard) se **View shop page** ka link copy karke private window mein kholo. Koi non-sensitive PDF ya photo bhejo. Customer ko login nahi karna padega. Tracking link save karo. Ye order tumhari shop mein save hoga.
4. Orders aur [History](http://127.0.0.1:5174/dashboard/history) mein Mac par **⌘ K** aur Windows ya Linux par **Ctrl K** dabao. Seedha order code type karo. Dobara shortcut dabane par purana code select ho jayega. Agar filter laga hai toh search usi filter mein hogi.
5. **Review & print** se file select karo. **Accept & print** se sirf woh file prepare hogi. Print dialog mein **All pages** aur **1 copy** rakho. Paper, colour aur duplex printer par confirm karo. Testing mein print nahi chahiye toh dialog cancel kar do.
6. Shop aur customer dono ko **Submitted → Accepted → Printing → Ready for pickup → Collected** dikhega. Pehli baar **Print** se dialog khulne par Printing lagti hai. Dialog cancel karne par bhi readiness alag confirm karni hoti hai. Saari files print ho jaayen toh **Mark ready** dabao. Yahin se pickup ke 2 ghante shuru hote hain. Code aur payment check karke prints de do, phir **Mark collected** confirm karo. Order History mein chala jayega. Agar Submitted, Accepted, Printing ya Ready for pickup mein 2 ghante tak status nahi badla toh order expire ho jayega. Refresh aur reprint timer nahi badalte.

**Office to PDF** ke liye launcher alag private Docker container start karta hai. Pehli baar LibreOffice image download hone mein waqt lag sakta hai. Mac par Office install karne ya paid API key dene ki zaroorat nahi hai. Terminal mein `Office to PDF is ready on this computer.` aane par [shopkeeper ka conversion flow](BUILD-STATUS-HINGLISH.md#office-to-pdf) try karo. Agar converter start na ho, Docker ki available memory aur disk space check karke launcher dobara chalao. Tab tak local text tool chalega.

Rates, staff, UPI QR, form bundle aur OCR ke liye [naye features ki guide](BUILD-STATUS-HINGLISH.md) dekho. Usi shop link se **Print Documents** aur **Online Form Filling** dono milte hain.

Pehle terminal mein `Ctrl+C` dabao ya doosre terminal mein PrintDrop folder se `./scripts/dev.sh --stop` chalao. Isse PrintDrop ke Java aur Vite rukenge aur Office converter ka temporary container hat jayega. MySQL aur SeaweedFS chalte rahenge. Inhe bhi rokna ho toh PrintDrop folder se chalao.

```sh
docker compose --env-file .local/dev.env -f compose.local.yaml stop
```

[Backend health](http://127.0.0.1:8081/actuator/health) par `UP` aana chahiye. Agar login configure nahi kiya hai, toh server start ho jayega aur shop login disabled rahega. Dobara `init-local.sh` chalane par purani keys replace nahi hoti.

Platform manage karne ke liye [PrintDrop admin setup](ADMIN-HINGLISH.md) follow karo. Ye PrintDrop ke apne database par chalta hai. Iske liye Chetqn Auth mein pehle se registered application hi kaafi hai.

## 4. Local storage

**Is setup par cloud storage ka bill ₹0 hai.** PrintDrop isi Mac ki disk use karta hai. Koi cloud account, payment card ya bahar ki storage key nahi chahiye.

Maan lo customer ne `notes.pdf` bheji aur do copies maangi.

- **MySQL** mein order code, file ki pehchaan, copies, print settings aur order status save hote hain.
- **SeaweedFS** mein PDF ki ek copy private bucket `printdrop-files` mein save hoti hai. File Docker ke `documents` volume mein rehti hai. Browser upload aur download ke liye thodi der tak valid link use karta hai.
- **Spring Boot** order ko file se jodta hai. Collection ke 1 ghante baad, cancellation ya rejection ke 30 minute baad aur expiry ke time hi file deletion due hoti hai. Backend har minute check karta hai. Agar backend ya storage band ho toh deletion mein deri ho sakti hai. History mein order ki entry rehti hai.

`S3` yahan file upload aur download ka API hai. `./scripts/init-local.sh` isi Mac ke liye keys banata hai. `./scripts/dev.sh` aur `./scripts/check-storage.sh` dono [local SeaweedFS](../scripts/local-storage.sh) use karte hain. Sirf [R2 mode](R2-HINGLISH.md) mein `--r2` dene par cloud credentials load honge.

Storage check karna ho toh PrintDrop chalu rakh kar doosre terminal mein project root se chalao.

```sh
./scripts/check-storage.sh
```

Ye ek chhoti test PNG upload karke download, overwrite protection, browser permissions aur deletion check karta hai. Disk space ka dhyan rakho. Docker volumes delete karne par local files aur database kho sakte hain.

## 5. Real customers se pehle

- Local app mein **This computer only** dikhega. **Open local shop** ya **Copy local link** se isi computer par customer page khol sakte ho. Portfolio ke liye non-sensitive file ke saath poora flow record kar sakte ho. Phone ke liye QR live HTTPS website par milega.
- Live site ke liye alag Chetqn Auth registration banao. Website aur callback mein apna live HTTPS domain use karo. Live database, storage aur credentials development se alag rakho.
- [Production settings aur security](../backend/README.md#production) follow karo. Live profile mein HTTPS, private MySQL, private S3-compatible storage aur updated ClamAV scanner chahiye. Cloudflare ka allowance account par shared hai. PrintDrop ke automatic pause ke baad bhi cloud billing ki guarantee nahi hai.
- Secrets ko `.local/` ya server ke secret manager mein rakho. Chat, Git, frontend aur `VITE_` variables mein passwords, client secret, storage secret aur signing key mat daalna. Local settings ka private backup sambhal kar rakho.

## 6. QR checklist

**Final deployment ke waqt** ye steps follow karo. Neeche `print.example.com` sirf example hai.

1. Backend mein `PRINTDROP_ORIGIN=https://print.example.com` ko apne final HTTPS domain se set karo. URL ke end par slash ya `/shop` mat jodo. Frontend QR ke liye alag domain set karne ki zaroorat nahi hai.
2. Chetqn Auth mein live website aur usi website ka `/auth/callback` register karo. Storage CORS mein bhi wahi exact website origin allow karo. Frontend aur backend ka updated version saath deploy karo.
3. Live dashboard mein shop ka naam aur address dekho. **Settings → Shop QR code** par dikhne wala link `https://print.example.com/shop/<shop-slug>` hona chahiye. Ismein login, order ya tracking token nahi hoga. Agar live site par **This computer only** dikhe, backend ka origin aur deployed version check karo.
4. Phone ka Wi-Fi band karke mobile data par dashboard wala QR scan karo. Sahi shop ka naam, address aur order status dikhna chahiye. Page refresh karne par bhi customer bina login ke shop khol sake.
5. Ek non-sensitive PDF ya photo bhejo. Phone ka order code shopkeeper ki queue se match karo. Status update karke phone ke tracking link par verify karo.
6. **Download QR** ki PNG aur **Print QR → Print poster** ke ek proof ko bhi scan karo. Dono se wahi shop khulni chahiye. Uske baad hi counter ke liye copies print karo.

Naam ya print options badalne par QR wahi rahega. Agar domain badlega, purane domain ke shop links ko naye address par redirect karna hoga ya purane posters replace karne honge.
