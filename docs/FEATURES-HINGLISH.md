# PrintDrop ki poori feature list

**24 December 2026 · Original planning draft**

Implementation aur pending integrations ki current list [build status](BUILD-STATUS-HINGLISH.md) mein hai. Document sources ke liye [catalogue notes](FORM-SOURCES.md) dekho.

Har shop ka **ek hi shop QR** hoga. QR scan karne ya ghar se wahi shop link kholne par customer ko do options milenge — **Print Documents** aur **Online Form Filling**. Shopkeeper ke paas **Print Orders**, **Form requests** aur **Document Tools** honge.

**Payment ka faisla** — har shop ka apna **UPI QR, UPI ID aur counter par cash**. Paise seedhe shop ko milenge. Shopkeeper paise milne par payment confirm karega. Razorpay future ke liye rakha hai.

| Hissa | Abhi ki position |
| --- | --- |
| [1. Shop, customer aur printing](#1-shop-customer-aur-printing) | Local frontend aur backend mein bana hua hai |
| [2. Rates aur extra services](#2-rates-aur-extra-services) | Agle build ka plan |
| [3. Approval aur order status](#3-approval-aur-order-status) | Existing flow ko aasaan banana hai |
| [4. Direct UPI aur cash](#4-direct-upi-aur-cash) | Payment QR aur record banana hai |
| [5. Online forms](#5-online-forms) | Naya customer aur shopkeeper flow |
| [6. Document tools aur auto-fill](#6-document-tools-aur-auto-fill) | Naye tools aur integrations |
| [7. Shop ke roz ke kaam](#7-shop-ke-roz-ke-kaam) | Discuss hue options, priority tay karni hai |
| [8. Privacy, storage aur pilot](#8-privacy-storage-aur-pilot) | Existing safeguards aur baaki checks |
| [9. Future options](#9-future-options) | Pehle release se bahar |
| [10. Khule faisle](#10-khule-faisle) | Build se pehle review |

## 1. Shop, customer aur printing

| Feature | Kaise chalega |
| --- | --- |
| Multiple shops | Har shop ka apna account, link, orders, files, settings aur history. Abhi ek owner ya staff login ek hi shop se judta hai. |
| Shop setup | Chetqn Auth se login, shop ka naam, address, unique link, supported paper sizes, colour, double-sided printing, file limits aur orders pause/resume. |
| Shop QR | Customer ko sahi shop ka page dikhata hai. Naam badalne par link wahi rahega. Public site par QR PNG aur counter poster print kar sakte hain. Local setup par computer ka link milta hai. |
| Owner aur staff | Owner settings sambhalta hai. Staff apni shop ke orders aur printing sambhalta hai. Abhi staff add/remove karne ki backend API hai. |
| Customer entry | QR ya link se bina account ke order. Shop ka naam, address, availability, supported options aur file limits pehle dikhti hain. |
| Files | PDF, JPG, PNG. Ek order mein 1–5 files, har file 20 MB tak ya shop ki lower limit. Preview, add/remove, invalid file aur locked PDF ke errors. |
| Har file ki settings | 1–99 copies, PDF ke sab ya selected pages, A4/A3/A5/Letter, B&W/colour, single/double-sided. Shop ke enabled options hi dikhenge. |
| Review aur upload | Instructions edit karna, total printed pages, progress, retry. Saari files verify hone par order queue mein dikhega. |
| Tracking | Private tracking link, pickup code, status timeline, expiry aur rejection reason. Acceptance se pehle cancel. Sirf pickup code se private files nahi khulengi. |
| Dashboard | New, In progress, Ready for pickup, History, counts, auto-refresh, active orders mein code ya file name se search aur Ctrl/Cmd + K shortcut. |
| Direct print | Accept & print, baad mein print aur eligible order par reprint. Alag se file download karke dhoondhne ki zarurat nahi. |
| Print preparation | Selected pages customer ke diye order mein, poori copies ke sets, paper layout, B&W conversion aur odd double-sided sets ke beech blank back. Preview mein pages aur sheets ki ginti. Preparation rokne aur retry ki suvidha. |

**Example** — Pages 2 aur 4 ki 5 copies ka preview 10 pages ka hai. Browser mein **All pages** aur **1 copy** rakhenge. Printer, loaded paper, colour mode aur sides operator check karega. Blank backs ka print charge nahi jodega.

## 2. Rates aur extra services

- **Shop rate card** — paper size, B&W/colour, single/double-sided aur copies ke hisaab se shop apna rate set karegi. Customer ko shop page par rates dikhenge.
- **Extra services** — photocopy/print ke saath spiral binding, stapling aur lamination. Shop apni services on/off karegi. Customer har document ke liye alag option chun sakega.
- **Estimate** — file, pages, copies aur add-ons ka alag kharcha. Order bhejne se pehle estimated total. Urgent service chuni ho toh uska charge alag.
- **Final amount** — shopkeeper kaam dekhkar final total confirm karega. Badlav par reason, purana estimate aur naya breakdown customer ko dikhega. Sirf manzoor hua kaam bill mein aayega.
- **Form ki fees** — government/portal fee, shop ki form-filling fee aur print/scan jaise extras alag dikhenge. Portal par pehle hi pay hui fee dobara shop ke payable total mein nahi judegi.

## 3. Approval aur order status

Shopkeeper **poora order accept**, **kuch kaam unavailable** ya **reason ke saath poora order reject** kar sakega. Har file aur uski extra service ka faisla alag ho sakega.

**Do documents aur ek binding ka example**

| Kaam | Estimate | Shop ka jawab | Final |
| --- | ---: | --- | ---: |
| Document 1 ki photocopy | ₹20 | Available | ₹20 |
| Document 2 ki photocopy | ₹20 | Available | ₹20 |
| Spiral binding | ₹30 | Machine band hai | ₹0 |
| **Total** | **₹70** | **Sirf photocopy** | **₹40** |

Customer ko tracking page par ek hi message milega — **Dono documents ki photocopy ho sakti hai. Binding abhi available nahi hai. Naya total ₹40 hai.**

- **Ghar se order** — customer ek baar **Approve ₹40** ya **Poora order cancel** karega. Jawab aane tak revised order intezaar mein rahega. Har file par alag approval nahi lena hoga.
- **Counter par** — customer bolkar haan kahe toh shopkeeper **Counter par haan mili** record karega. Customer ko phone dobara nikaalna nahi padega. Ghar se order bhejne wala customer beech mein shop aa jaye toh bhi yahi option chalega.
- **Koi badlav nahi** — seedha approve. Dobara confirmation ki zarurat nahi.
- **History** — original request, accepted aur unavailable kaam, wajah, badla hua amount, approval kis tarah mila aur payment record saath rahenge.

**Order ki timeline wahi rahegi**

Submitted → Accepted → Printing → Ready for pickup → Collected

Shopkeeper ke teen main actions **Approve**, **Ready for pickup** aur **Collected** honge. **Print** har file ke paas alag rahega. Pehli print action ke saath Printing ka step jodenge, taaki alag Start printing button na dabana pade. Preview khulna ya band hona print complete hone ka proof nahi hai. Saara kaam tayyar hone par hi shopkeeper Ready aur handover par Collected karega.

## 4. Direct UPI aur cash

| Kab | Customer aur shopkeeper kya karenge |
| --- | --- |
| Shop setup | Owner apna payment QR upload karega aur UPI ID save/update karega. Printing aur form filling ke liye ek hi shop QR rahega. Payment QR sirf paise lene ke liye hai. |
| Order final | Acceptance aur zaroori revision approval ke baad tracking page par usi shop ka naam, final amount, payment QR, **Copy UPI ID** aur **Cash at counter** dikhenge. |
| Payment | Customer apne phone par UPI ID copy karke ya doosri screen ka QR scan karke seedha shop ko pay karega. Wahi tracking link chalta rahega. |
| UPI confirmation | Shopkeeper apni UPI app mein sahi transaction aur amount check karke **UPI received** aur phir **Confirm UPI payment** dabayega. Tab dono taraf **Paid · UPI** dikhega. Ek hi amount ke do orders ko sirf amount se match nahi karenge. |
| Cash confirmation | Cash haath mein milne par **Cash received** se **Paid · Cash** hoga. |
| Record aur receipt | Shop, order code, final amount, method, pending/paid, confirmation ka time aur kisne confirm kiya. Simple receipt dekhne aur print karne ka option. |

**Print aur payment alag rahenge.** Final order accept hote hi Print milega. Door ke order par shopkeeper payment ka wait kar sakta hai. Counter par woh pehle print kar sakta hai. Sirf shopkeeper ke confirm karne par payment **Paid** dikhega.

**Multiple shops ka check** — Shop A aur Shop B ka ₹80 ka order ek hi waqt par aaye toh har customer ko sahi shop ka QR mile. Shop A par receipt confirm karne se sirf usi order ka payment badle.

## 5. Online forms

> **25 December ka current flow** — Customer [live catalogue ke steps](BUILD-STATUS-HINGLISH.md#vacancy-ka-update-kaise-dekhein) se government vacancies aur scholarships search karta hai. Admissions, private jobs aur baaki services nayi search ka hissa nahi hain. Checklist dekhne ke liye applicant ki details nahi bharni padti. Documents shop par le ja sakte hain ya eligible post ke liye ek PDF bhej sakte hain. Neeche original planning draft bhi rakha hai.

**Shop QR → Form Filling → vacancy ya form chuno → applicant ki details bharo → checklist ke documents lagao → ek bundle bhejo → usi shop ki Form requests queue.**

### Customer ko kya dikhega

1. **Ek scan, do options.** Shop ka QR scan karte hi **Print Documents** aur **Online Form Filling** ke buttons dikhenge. Print Documents se file aur print settings khulengi. Online Form Filling par tap karte hi usi shop ki vacancies aur forms ki list khulegi. Dobara scan karne ki zarurat nahi hogi.
2. **Latest Vacancies ya Other Forms.** Vacancy ke liye SSC, Railway, UPSC, police aur state recruitment jaise options. Doosre forms mein scholarship, college admission, PAN, passport, voter ID, income/caste/domicile certificates, driving/learning licence, PM Kisan, pension aur Ayushman jaise options rahenge.
3. **Sahi vacancy chuno.** Naam, department, state, qualification ya last date se search/filter kar sakega. Ek notification mein alag posts hon toh customer apni post chunega. Har listing par notification number, dates, eligibility, fees, official notice, apply link aur last verified date dikhegi. Nayi, abhi khuli aur band applications alag dikhengi.
4. **Kiska form bharna hai?** Customer applicant ka naam aur us form mein maangi gayi details khud dega. Jaise DOB, qualification, category, state, contact, exam centre preference ya fresh/renewal. Kisi aur ke liye form bhejne par applicant ki details uski permission se dega. Sirf relevant sawaal dikhenge.
5. **Isi post ki checklist.** Official instructions aur applicant ke jawab ke hisaab se zaroori, optional aur shart ke hisaab se lagne wale documents dikhenge. Har document ke saamne upload/scan, format, KB limit aur **Laga diya / Baaki** dikhega. Jo proof sirf baad mein verification par dikhana hai, use abhi upload karna zaroori nahi hoga.
6. **Review & Send Bundle.** Customer shop ka naam, applicant, selected post/form, details, labelled files, missing items aur fee breakdown ek saath check karega. **Shop ko bhejo** se ek private request banegi. Customer ko request code aur tracking link milega.

### Ek bundle mein kya jayega

**Ek applicant + ek selected vacancy/post ya form = ek request.** Uske saare answers, instructions aur documents ek hi jagah rahenge. Photo, signature aur marksheet apne labels aur alag files ke saath milengi, taaki shopkeeper portal par sahi file laga sake. Customer ko ZIP banane ya documents alag print orders mein bhejne ki zarurat nahi hogi.

**Example** — Riya ne ek recruitment notice se Clerk post chuni. Maan lo uski checklist mein photo, signature, marksheet aur category certificate chahiye. Pehli teen files jodne par **3/4 ready · Category certificate baaki** dikhega. Certificate jodne ke baad Riya poora bundle ek baar bhejegi. Usi notice ki doosri post ya doosre applicant ki request alag hogi.

### Shopkeeper ki alag Form requests queue

**Nayi request → Documents check → Form taiyar → Customer review → Portal par submit → Acknowledgement**

- Ek bundle ki ek entry hogi. Print Orders ki queue mein uske documents nahi aayenge. List mein request code, applicant, form/post, deadline, documents ki ginti aur status dikhega.
- **Open bundle** par usi shop ke authorized staff ko answers, har document ka label aur preview, missing items, fees, customer ke notes aur official portal ka link ek saath milenge. Yahin se section 6 ke tools use kar sakenge.
- Koi file galat ya dhundhli ho toh shopkeeper wahi item dobara maang sakega. Customer private tracking link se usi request mein file replace karega. Baaki details aur files dobara nahi bhejni padengi.
- **Shop ko request milna** aur **official portal par application submit hona** do alag stages hain. Shopkeeper form taiyar karega. Customer details check karega. Password, OTP, CAPTCHA aur final approval customer ke control mein rahenge. Ye credentials bundle mein nahi maangenge.
- Tracking par shop ki progress, missing document request aur deadline reminder dikhenge. Official submission ke baad application/reference number aur acknowledgement print ka option milega. Portal ka official result verified update milne par hi dikhega.

### Vacancies aur document list kahan se aayengi

- **Vacancy list** ke liye PrintDrop [official pages aur public feeds](FORM-SOURCES.md) check karta hai. Scholarship ki details aur documents ScholarKhoj ke public API se aate hain. Live listings RAM mein rehti hain. Applicant ki details, search aur files kisi feed par nahi jaati.
- **Document checklist** pehle se check ki gayi ho toh us post ki dates ke hisaab se requests khulti hain. Naye notice ki checklist confirm na hui ho toh sirf official link aur available details dikhti hain. Owner **Catalogue → Review notices** se dates, post aur documents check karke apni shop par PDF requests chalu kar sakta hai.
- **Dates** official page par application window milne par update hoti hain. MPPSC ke notice ki date se deadline ka andaza nahi lagaya jaata. Uski PDF check karni hoti hai. Deadline nikalne par nayi request band ho jaati hai. Pehle bheji gayi request ka record nahi badalta.
- **Catalogue → Automatic vacancy updates** mein har site ka last check dikhta hai. Website unavailable ho toh purani list bachi rehti hai aur PrintDrop dobara check karta hai. **Discover vacancies** mein SarkariMap aur IndGovtJobs ke suggestions sirf owner ko milte hain. Unhe publish karne se pehle department ka official notice check karna hota hai.

## 6. Document tools aur auto-fill

| Tool | Kaam |
| --- | --- |
| [Office to PDF](BUILD-STATUS-HINGLISH.md#office-to-pdf) | Shopkeeper aur staff ke liye DOCX, XLSX aur PPTX ki private conversion, Excel column fitting, preview, download aur print. |
| Office to Printable Text | Device par simple text copy banana. |
| Photo resizer | Form ke hisaab se photo crop, dimensions, format aur KB adjust karna. |
| Signature resizer | Signature ka crop, ratio, format aur file size set karna. |
| PDF compressor | Portal ki file limit tak size kam karna aur readability preview dikhana. |
| Document scanner | Mobile camera se document scan, edges crop, rotation aur PDF banana. |
| File checks | Galat file type, dimensions aur size par upload se pehle warning. |
| OCR | Customer ki permission se document se naam, DOB, address jaise fields padhna. Customer ko edit aur confirm karne dena. |
| Auto form fill | Supported forms mein confirmed details se fields bharna. Baaki portals ke liye field ke paas **Copy** action. |
| Mismatch warning | ID aur marksheet mein naam ya DOB alag ho toh dono values dikhana. Sahi value customer confirm karega. |

**Customer ke documents** customer khud shop par la sakta hai ya apni photos aur PDFs ko ek PDF mein jodkar bhej sakta hai.

**API Setu** par myScheme jaisi services ki API mil sakti hai. Pehle check karna hoga ki kaunsi API PrintDrop ke kaam ki information deti hai aur uske publisher ki access conditions kya hain. [API Setu overview](https://docs.apisetu.gov.in/document-central/explore-apisetu/Overview.html) · [myScheme](https://directory.apisetu.gov.in/api-collection/myscheme)

## 7. Shop ke roz ke kaam

Ye ideas discuss hue hain. Inki priority review mein tay hogi.

- **Normal / Urgent** — priority badge aur optional urgent charge.
- **Expected ready time** — shopkeeper time set karega. Customer apne tracking page par dekhega.
- **Queue aur batch tools** — kaam ko time, priority ya service se filter aur sort karna.
- **Pickup** — existing order code se search aur handover. Alag short PIN ki zarurat pilot mein dekh sakte hain.
- **WhatsApp shortcut** — customer chahe toh phone number de. Ready message pehle se likha ho aur shopkeeper khud send kare.
- **Daily summary** — orders, ready/collected, cash, UPI, total received aur payment baaki.
- **Staff management screen** — owner dashboard se staff add/remove aur access manage kar sake.
- **Scan service** — physical document counter par scan karke customer ko private tareeke se file lautana. Ye customer ke mobile scanner se alag service hogi.

## 8. Privacy, storage aur pilot

- **Abhi** — React + TypeScript frontend, Spring Boot backend, Chetqn Auth, MySQL records aur private SeaweedFS storage local setup mein hain. Temporary file links, upload checks, retry, shop-wise access, request limits aur scheduled cleanup ka base bana hai. Aage bhi existing Spring Boot structure mein chhote aur aasani se samajh aane wale changes rakhenge.
- **Existing print orders** — har active status mein 2 ghante tak update na aaye toh expiry aur file deletion due hoti hai. Ready par naya 2-hour pickup window milta hai. Collected ke 1 ghante baad, cancelled/rejected ke 30 minute baad deletion due hoti hai. Order history rehti hai.
- **Storage usage** — 60% par warning, 80% par naye uploads pause, Class B requests 90% par pahunchne par printing pause. Cloudflare R2 ka live access aur browser permissions verify karna baaki hai.
- **Naye data ke rules** — form documents aur OCR details ke liye access aur deletion time alag tay karenge. Tracking link se private originals public nahi karenge.
- **Pilot** — ek shop par asli phone se public QR, customer aur shopkeeper flow, printer, pickup aur manual payment check karenge. Do alag shops ke same-amount orders se shop-wise isolation test karenge. Public launch se pehle file scanning, backups aur cleanup ki monitoring bhi check karenge.

## 9. Future options

- **Razorpay** agar baad mein automatic payment confirmation chahiye. Har shop apna account authorize karegi. Developer ki test shop ke liye test mode alag rakhne ka pehle ka plan hai.
- Automatic WhatsApp/SMS alerts, paper aur toner stock reminders, multi-branch switching aur local printer app.

## 10. Khule faisle

| Faisla | Shuruaati sujhav |
| --- | --- |
| Double-sided ka price | Shop choose kare ki rate printed page ka hai ya physical sheet ka. |
| Binding, lamination aur stapling | Har service ke liye per copy, per document ya poore order ka rate choose karne dein. |
| Revised order ka reply, paid order aur form files ki expiry | Har case ka waiting time aur cleanup alag tay karein. Paid kaam reh jaaye toh refund ya adjustment ka record rakhein. |
| Form launch | Pehla state aur sabse zyada maange jaane wale forms chunein. Official source se checklist verify karke hi publish karein. |
| Queue tools | Urgent, ready time, WhatsApp aur daily summary mein se pehle kya chahiye, pilot shop se confirm karein. |

**Suggested build order** — rate card aur services → revised approval aur simple status buttons → QR/UPI, cash aur receipt → forms aur checklist → photo, signature, PDF aur scan tools → OCR, mismatch aur supported auto-fill → approved integrations.
