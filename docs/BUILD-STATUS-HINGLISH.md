# PrintDrop local build · 29 December 2026

[Shopkeeper sign-in](http://127.0.0.1:5174/sign-in) se Chetqn Auth login karo. Local mode mein files private SeaweedFS par aur records MySQL mein hain. Public HTTPS deployment ke baad isi shop link ka phone QR aur poster test karna hai.

## Platform admin

[Admin panel](http://127.0.0.1:5174/admin) mein sabhi shops, members, print aur form reports, storage, vacancy sources, admin access aur activity log milenge. Shop banana optional hai. Pehla admin activate karne ke liye [2FA aur one-time script ke steps](ADMIN-HINGLISH.md) follow karo. Sirf PrintDrop ka role badalta hai.

## Shop ki pehli setup

1. **Settings → Print rates** mein har enabled paper, colour aur side ka rate bharo. Pehla rate 1 copy se shuru hota hai. Khali rate ke saath prices publish nahi honge. Free printing ke liye 0 likho aur **Publish free rates** par options confirm karo. Naye paper enable karne se pehle unke rates bhi set karo.
2. **Add tier** se bulk rate set karo. Double-sided rate page ya sheet par rakh sakte ho. Binding, stapling, lamination ke liye per copy, document ya order chuno. Urgent fee order mein ek baar lagegi.
3. **Payments & team** mein shop ka UPI ID aur payment QR save karo. QR ki payee details khud check karo. Customer UPI se ya counter par cash de sakta hai. Shopkeeper paise milne ki pushti karega, tabhi status **Paid** hoga. Adjustment note refund transfer nahi karta.
4. Staff ko unke Chetqn account UUID se add karo. Access remove karne ke baad naye requests par permission check hoga. **Today** mein India time ke aaj ke receipts aur current pending balance alag hain.

**Print rates** aur **Payments & team** ka draft shared hai. Bahar jaane se pehle **Save services** dabao. Prices chhupane ke liye **Publish prices and estimates** off karke save aur **Pause prices** confirm karo. Customer price counter par poochhega. Pehle se saved rates, tiers aur extras dobara publish karne par wapas milenge. Form fee chalu rahegi. Pause karne se pehle jo print edits rakhne hain unhe save kar lo.

## Do windows mein testing

- Shop dashboard ke **View shop** link ko private window mein kholo. Usi shop link se dono services milengi.
- **Print Documents** mein do ₹20 prints aur ₹30 binding ka estimate ₹70 hai. Shop par **Review items & price** kholo, binding uncheck karo aur reason do. Customer ₹40 approve ya cancel kar sakta hai. Counter par customer ki haan lene ke baad hi **Record counter approval** use karo.
- Desktop par order list ke saath print settings dikhti hain. Phone par order tap karo. **Accept & preview** se order accept hota hai aur file khulti hai. Print ke liye alag se **Print file** chuno.
- Pehli print action ke baad Printing lagti hai. Print dialog cancel ho sakta hai. Kaam dekhkar **Mark ready** aur handover par **Mark collected** karo. WhatsApp optional hai. Link draft kholta hai aur operator send karta hai.
- **Online Form Filling** mein **Vacancies** ya **Scholarships** chuno. **⌘ K** ya **Ctrl K** se search mein jao. Naam, post, department, notice number ya state likho. `MPPSC`, `उत्तराखंड पुलिस`, `१२वीं पास` aur `असम छात्रवृत्ति` jaise shabd customer aur shopkeeper dono search kar sakte hain.
- Filter se area, qualification, availability aur last date chuno. **Closing in the next 7 days** se sabse nazdeek deadline pehle dikhegi. Closed entries dekhne ke liye naam search karo ya **Closed** select karo. List mein wapas aane par search aur filters wahi rehte hain.
- **Bring to shop** se shop ka address milta hai. Documents tick karke **Print or save checklist** kar sakte ho. Tick isi page par rehte hain. Koi file upload ya request create nahi hoti.
- **Send documents** se ek ready PDF chuno ya PDF, JPG aur PNG milakar ek PDF banao. File order set karo, **Review PDF** mein har page check karo aur zarurat ho toh **Save PDF** karo. Permission dene ke baad **Send PDF to shop** se sirf final PDF jaati hai. Signed PDF ko akela bhejna behtar hai. File jodne se signature ya editable fields badal sakte hain. Tracking link private rakho.
- **Form requests** mein request kholo. Upar **Official notice** aur **Application portal** hain. **Open PDF** se bheje hue documents check karo. **Manage request** mein fees aur status update kar sakte ho. Koi page dhundhla ho toh reason likhkar **Request replacement PDF** chuno. Customer poori PDF dobara bhejega. Nayi PDF purani ki jagah leti hai.
- Customer review aur approval ke baad official site par kaam karke real reference aur acknowledgement record karo. Portal par pehle di hui fee dobara payable amount mein nahi judti. Shop ko PDF bhejne se official form submit nahi hota. Password, OTP aur CAPTCHA applicant khud enter karega.
- **Orders** aur **Form requests** mein ek search box hai. Mac par **⌘ K** aur Windows par **Ctrl K** dabao. Active print orders ko code ya kisi bhi file ke naam se aur applications ko code, form, post ya status se dhoondh sakte ho. Orders ke search ke paas filter icon se service aur sorting badal sakte ho.
- **Document Tools** mein scan, photo aur signature crop, size, PDF compression aur consent-based English/Hindi OCR hain. Text galat aa sakta hai. Conflicts resolve karke hi supported applicant fields bharo. Portal par copy aur manual review use karo. PDF compression image copy banati hai. Digital signature aur searchable text preserve nahi hote. Agle customer se pehle workspace clear karo.

## Vacancy ka update kaise dekhein

- **Catalogue → Automatic vacancy updates & scholarships** mein har source ka last check, retry ya band hone ka reason milega. MPOnline, MPESB, MPPSC, UPSC exams, UPSC advertisements aur DRDO se official notices milte hain. Student Job Find aur FreeJobAlert ke articles par source link dikhega. IndGovtJobs aur SarkariMap sirf owner ko **Discover vacancies** mein milte hain.
- Scholarships ke liye [ScholarKhoj ka public API](https://scholarkhoj.com/developers/) use hota hai. Detail kholne par documents, eligibility, amount aur official links mil sakte hain. **Keep handy at the counter** mein mobile number aur college code jaisi cheezein alag dikhti hain. Official website par eligibility, dates aur fresh ya renewal ki conditions confirm karo. OTP aur password apne paas rakho.
- **Review notices** se owner official notice dekhkar post, dates, fees aur checklist confirm kare. **Find document names in a notice PDF** se apni device par rakhi PDF ke suggestions aur unke page numbers milte hain. Scan ke liye page chuno aur **Read scanned page** dabao. Suggestions khud select karo. Required, Optional aur Verify later sahi set karke **Accept PDF requests** chalu karo. Har shop apne liye approval deti hai.
- MPOnline par notice 293 ki general last date badalne par uski paanch posts ki dates ek saath badalti hain. Alag checklists aur shop ka pehle ka cutoff bache rehte hain. MPPSC ki advertisement date ko opening ya deadline nahi maana jaata. Jahan sahi checklist confirm nahi hui hai, wahan customer ko documents bhejne nahi diye jaate.
- List RAM mein hai. Naya backend start hone par public feeds phir se load hongi. Normally 30 minute aur FreeJobAlert ke liye 60 minute ka refresh hai. Khuli hui list har 5 minute, reconnect aur startup par changes check karti hai. Search, applicant ki details aur customer PDF public feeds ko nahi bheje jaate.
- API key, trial aur payment setup ki zarurat nahi hai. Payment, login, badli hui permission ya redirect milne par woh source band rahega. Baaki sources chalte rahenge. Temporary timeout ya rate limit par thodi der baad retry hoga. [Source band hone par kya karein](../backend/README.md#when-a-publisher-stops).
- 25 December 2026 ke live test mein 87 vacancy listings aur 188 scholarships search mein thi. Inmein 10 closed vacancies bhi shamil hain. Ye count badalta rahega. Saare states aur UT ke filters hain. Har department ki har vacancy milne ki guarantee nahi hai. [Sources aur rules](FORM-SOURCES.md)

### Purana backend update karna

Pehle PrintDrop ke purane backend ko roko. Naya backend start hote hi Flyway V6 purana public feed cache hatayega aur V7 shop ki saved MP Medhavi listing ko Scholarships mein le aayega. Hidden listing hidden rahegi. Shop ki checklist, deadline aur pehle submit hui applications bachi rahengi.

V8 mein har shop ke liye alag controls bante hain. Purani files ki reserved space bhi us shop ke total mein judti hai. Pehli baar sabhi shops ka access pehle jaisa rehta hai. Koi owner apne aap platform admin nahi banta. Pehla role [admin setup](ADMIN-HINGLISH.md) se activate karo.

Live refresh default se chalu hai. Sirf local listings chahiye toh backend mein `VACANCY_SYNC_ENABLED=false` set karo. Default interval `VACANCY_SYNC_INTERVAL=30m` hai. ScholarKhoj 30 minute aur FreeJobAlert 60 minute par hi check honge. [Backend settings](../backend/.env.example)

## Purane links

Pehle share hue domicile, income, caste aur doosre service links khulenge. Nayi search mein government vacancies aur scholarships milengi. Purani applications ki tracking chalti rahegi.

## Document Tools kaise use karein

[Dashboard → Document Tools](http://127.0.0.1:5174/dashboard/tools) par 8 common tools pehle dikhenge. Search mein “jpg to pdf”, “passport”, “OCR” ya “booklet” likho. Star se favourite banta hai. Recent mein pichhle 12 tools milte hain. Ye dono lists isi browser mein sirf tool IDs rakhti hain.

| Category | Tools | Kya kar sakte hain |
| --- | ---: | --- |
| PDF | 30 | Merge, split, pages ka order, crop, rotate, forms, stamp, page numbers, text aur image export |
| Photos | 24 | Photo aur signature resize, convert, compress, background cleanup, collage aur tiles |
| Print | 7 | Scan, booklet, multiple pages per sheet, photos se PDF, passport, ID aur contact sheet |
| Files | 9 | Office to PDF, local text printout, OCR se auto-fill, mismatch check, ZIP, compare aur file details |
| Counter | 9 | QR banana aur image se padhna, barcode, DPI, GST, age, dates, word count aur case |

### Private scan

**Document Scanner** mein har page ke liye **Add scan page** dabao. **Make scan PDF** se PDF isi device par banegi. Customer ki permission lekar **Share privately for 1 hour** dabao. Ab file upload hogi aur **Copy private scan link** ke saath expiry ka time dikhega. Link jiske paas hai woh **Open scan** se pages dekh aur **Download** se copy save kar sakta hai. Local link sirf isi computer par chalega. Agle customer se pehle **Clear workspace** dabao.

### Office to PDF

1. Shopkeeper ya staff **Document Tools → Office to PDF** kholo. Ye **Popular** aur **Files** dono mein hai. Word, Excel, PowerPoint, DOCX, XLSX ya PPTX bhi search kar sakte ho.
2. **Choose file** dabao ya ek document drop karo. File abhi isi device par hai. Ek baar mein ek unlocked DOCX, XLSX ya PPTX chuno. Purane DOC, XLS, PPT ya macro wali file ko pehle modern format mein bina macros ke save karo.
3. Excel mein pehle workbook ki apni print settings lagti hain. Agar columns alag pages par ja rahe hain, toh **Fit columns to one page wide** chuno. Lambi sheet ki rows agle pages par aayengi. Bahut saare columns hon toh text chhota ho sakta hai. Setting badalne par purani preview hat jaayegi.
4. Customer ki permission lekar **Convert to PDF** dabao. PrintDrop ka private server temporary copy par LibreOffice chalata hai. Conversion ke baad server ki temporary files hat jaati hain. **Cancel** se browser result lena band kar deta hai. Agar server ka kaam shuru ho gaya tha, toh woh finish hokar cleanup kar sakta hai.
5. **PDF preview** mein pages, Hindi text, photos, tables aur breaks check karo. **Zoom in** se chhota text padh sakte ho. Kuch fonts aur layouts badal sakte hain. **Download** se PDF save karo ya **Print PDF** se print dialog kholo. Printer aur paper size khud check karo. Agar browser mein PDF viewer nahi hai, toh PrintDrop pages ko A4 par fit karta hai. Agle customer se pehle **Clear workspace** dabao.

[Desktop preview dekho](office-preview.png) · [Word sample](../backend/src/test/resources/documents/Report.docx) · [Excel sample](../backend/src/test/resources/documents/Sales.xlsx) · [PowerPoint sample](../backend/src/test/resources/documents/Slides.pptx)

- **Sample se check karo.** Upar wali Excel file mein 12 columns hain. Test mein pehle 16 pages bane. Width fit karne par 4 pages bane aur pehle page par **Receipt** se **Total amount** tak saare columns dikhe. PowerPoint sample mein 2 slides print hoti hain. Hidden slide aur notes print mein nahi aate.
- Original file nahi badalti. Koi order, payment ya tracking link nahi banta. R2 aur SeaweedFS par file nahi jaati. Download ki hui PDF device par rahegi.
- Office file aur result PDF dono 20 MB tak ho sakte hain. PDF ke liye 500 pages ki limit hai. Bahut badi ya complex file ho toh chhoti copies mein baant lo.
- Server offline ho toh **Try again** ya **Open Office to Printable Text** chuno. Chuni hui file text tool mein khul jayegi. Ye tool device par hi chalta hai. Ismein original photos aur layout nahi milte. Hidden sheets, hidden rows aur columns, hidden slides aur speaker notes chhod diye jaate hain. Excel ke formula ka sirf pehle se saved result milta hai. Woh purana ya khaali ho sakta hai, isliye totals check karo.

### Baaki tools

- **Fill PDF Form** mein regular text fields mein Hindi aur English naam edit kar sakte ho. Hindi font app ke saath aata hai. **Preview PDF** mein matra aur spelling check karo. Doosre viewer mein edit karne ke baad font badal sakta hai. Alag-alag akshar waale boxes aur password fields ke liye Hindi support nahi hai.
- Baaki tools browser mein files process karte hain. Download se copy device par save hoti hai. Scan share karna aur order ya application submit karna alag actions hain.
- Naye file tools mein har input 20 MB tak, ek saath 40 files aur total 60 MB tak. Kuch image aur PDF conversions ke liye page aur pixel limits bhi hain. Bade documents ko pehle split karo.
- PDF output ko **Preview PDF** se check karo. Booklet print karte waqt A4 landscape, actual size aur short-edge duplex chuno. Passport photo centre se crop hoti hai. Final size ruler se verify karo.
- Sign PDF sirf signature ki image lagata hai. Crop PDF se hidden content delete nahi hota. Sensitive details chhupane ke liye crop par bharosa mat karo. PDF comparison sirf selectable text dekhta hai.
- Animated images se still output milta hai. AVIF aur WebP support browser par depend karta hai.

## Privacy aur time limits

| Data | Deletion kab due hai |
| --- | --- |
| Office to PDF | Conversion ke baad temporary server copy hat jaati hai. Browser ki preview hatane ke liye **Clear** dabao. |
| Active print | Last status se 2 ghante, Ready se naya 2-hour window |
| Collected print | 1 ghanta |
| Cancelled ya rejected print | 30 minute |
| Active application | Last successful progress update se 7 din |
| Completed, cancelled ya rejected form | 24 ghante |
| Shared scan | 1 ghanta |
| Unattached uploads | 30 minute |

Deadline ke baad API access band hota hai. Physical deletion ke liye scheduled worker chalna chahiye. Download ki gayi copies aur backups alag manage karne honge. Order history aur payment record rehte hain.

## Abhi baaki

- Nayi bucket ya production domain par [CORS aur direct browser test](R2-HINGLISH.md#direct-upload-aur-download-ka-test) dobara verify karo. Dost ke R2 se apne account par jaane ke liye [bucket badalne ke steps](R2-HINGLISH.md#6-r2-keys-ya-bucket-badalna) follow karo.
- Public QR, real phone, printer, actual UPI aur cash pilot pending hain.
- Har listing ke liye current notification aur PDF mein diye gaye badlav official website se check karo. API Setu par kisi specific service ki zarurat pade toh uske publisher ki access conditions check karni hongi.
- Public launch se pehle HTTPS, private storage, scanner, database backups, log redaction, deletion monitoring aur staff access review karo.
- Razorpay, automated messages, multi-branch switching aur native printer agent future scope mein hain.
