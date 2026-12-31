# PrintDrop ka admin panel

[Admin panel kholo](http://127.0.0.1:5174/admin). Shop banane ki zaroorat nahi hai. Agar shop mein sign in kar chuke ho toh upar apne naam par click karke **Admin panel** chuno.

Chetqn Auth aapki identity verify karta hai. PrintDrop admin permissions aur authenticator ki entry apne database mein rakhta hai. Chetqn Auth mein admin hone se PrintDrop ka admin role apne aap nahi milta. Usi authenticator app mein **PrintDrop** ki alag entry add karo.

## 1. Pehli baar admin kaise banein

1. **Continue with Chetqn Auth** se apne account mein sign in karo.
2. **Set up authenticator** dabao. Phone par authenticator app mein **Add account** se QR scan karo. Agar QR scan na ho toh **Can’t scan? Enter the setup key** kholo aur time-based key enter karo.
3. **PrintDrop** ka 6-digit code daalkar **Verify authenticator** dabao. Recovery key ko password manager mein save karo. Ye sirf ek baar dikhegi. Checkbox select karke **Continue** dabao.
4. **Your account ID** copy karo. Mac ke private terminal mein PrintDrop folder se apne setup wali command chalao. R2 mode ke liye ye command hai.

```sh
./scripts/admin.sh --r2
```

5. Terminal mein apna account ID paste karo. Script 10 minute ke liye ek one-time admin key degi. Isse chat, screenshot, logs ya kisi aur ke saath share mat karo.
6. Browser mein **Check access** dabao. **One-time admin key** mein terminal wali key aur **Authenticator code** mein phone ka naya code daalo. **Activate admin access** se panel khul jaayega.

Ek code sirf ek baar chalega. Abhi code use kiya hai toh agla 30-second code aane do. Phone mein automatic date aur time on rakho. Paanch galat attempts par 5 minute ke liye verification rukta hai. Agar activation se pehle terminal key expire ho jaaye, script dobara chalao. Purani key turant invalid ho jaayegi.

| App ka setup | Pehle admin ki command |
| --- | --- |
| Mac par `./scripts/dev.sh --r2` | `./scripts/admin.sh --r2` |
| Mac par `./scripts/dev.sh` aur local SeaweedFS | `./scripts/admin.sh --local` |
| Alag server ya managed MySQL | `./scripts/admin.sh --external-db` |

Local aur R2 mode mein alag PrintDrop MySQL databases hain. Pehla admin har database mein alag activate hota hai. R2 mode mein bhi script sirf PrintDrop MySQL se baat karti hai. Cloudflare ka token nahi chahiye. External DB ke liye operator ke paas MySQL client, secure DB connection aur server ke `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` aur `CHETQN_ISSUER` environment variables hone chahiye.

## 2. Doosra admin banana ya hatana

1. Doosra person apne account se `/admin` par sign in kare, authenticator verify kare aur recovery key save kare.
2. Woh aapko sirf apna account ID de. Aap **Admins → Add admin** mein ID daalkar **Check account** dabao.
3. Naam aur ID ko independently verify karo. **Apna** fresh authenticator code daal kar **Grant access** dabao. Doosra person **Check access** dabakar apne code se panel kholega.
4. Access hatane ke liye usi list se **Remove admin** chuno aur apne fresh code se confirm karo. Uske admin sessions turant invalid honge. Uski shop membership same rahegi.

Pehla admin activate hone ke baad script permanently band ho jaati hai. Sab admins ke paas barabar rights hain. Doosra admin aapka access bhi hata sakta hai. Aap khud ko ya aakhri admin ko nahi hata sakte.

## 3. Har page ka kaam

| Page | Kya kar sakte ho |
| --- | --- |
| **Overview** | Aaj ke prints, applications aur received payments dekho. 7 din ke chart mein koi din select karo. |
| **Shops** | Naam, slug ya address se search karo. Details se public shop page, members, report aur history khol sakte ho. Shop suspend ya restore karo, uploads pause karo ya storage limit MB mein set karo. Limit khaali rakhne par shared budget lagega. |
| **Members** | Shop ya account ID se owner aur staff dhoondho. Kisi ek membership ka access pause ya restore karo. Isse Chetqn Auth login ya alag admin role nahi badalta. |
| **Orders & payments** | India time ke hisaab se aaj, pichhle 7 ya 30 din ke totals aur statuses dekho. Payments mein shop ne received mark kiya hua cash aur UPI judta hai. |
| **Storage** | Shared bytes aur Class A/B reservations dekho. Sab shops ke uploads pause ya resume karo. Manual pause hatane par bhi configured budget aur safety checks lagu rahenge. Actual bill provider ke dashboard mein check karo. |
| **Form sources** | Vacancy aur scholarship feeds ki last check, retry aur stop reason dekho. Payment ya access restriction wale source ko panel se force-start nahi kar sakte. |
| **Admins** | Role grant aur revoke karo. Last unlock aur account ID dekho. |
| **Activity log** | Kis admin ne kab, kis shop ya account par kya change kiya, search karke dekho. Reason mein customer details ya secrets mat daalo. |
| **Settings** | Nayi shops ki registration on/off karo. Print order mein 1–5 files aur har upload ki 1–20 MB ki limit set karo. Maintenance mode mein registrations, new orders aur uploads pause hote hain. Login, admin, existing queue, tracking aur cleanup chalte hain. |

**Limits ka example** — Shop ne 5 files, har file 10 MB tak allow ki hai. Admin ne 2 files aur 15 MB set kiya hai. Customer ko 2 files, har file 10 MB tak ka option milega. Shop ki saved preference wahi rahegi. Size limit form PDFs, scans aur baaki stored uploads par bhi lagegi. Purani submitted requests ki files nahi hatengi. Jo abhi upload ho rahi hain, unka final submit nayi limits par check hoga.

**Shop report** sirf chuni hui shop ke totals dikhati hai. **Shop history** mein usi shop aur uske members par kiye gaye admin actions milte hain. Settings aur sabhi shops ki upload pause badalne ke liye apna fresh authenticator code aur reason do.

**Pause uploads** se purane kaam ko process karna possible hai. **Suspend shop** se shop owner aur staff ka dashboard bhi block hota hai. Kisi change se purane records ya files delete nahi hote. Pehle se issued signed file links expiry tak kaam kar sakte hain. Backend final submission ke waqt restrictions dobara check karta hai. Cleanup ke baad reserved space kam hota hai.

Admin panel customer PDFs, Aadhaar, form answers, phone number, payment references aur passwords nahi dikhata. Kisi shop ki payment confirm karna aur documents dekhna us shop ke authorized members ka kaam hai.

## 4. Lock, sign out aur recovery

- Admin panel 15 minute baad lock hota hai. Shared computer par kaam ke baad **Lock** ya account menu se **Sign out** karo. **Lock** sirf admin access ko lock karta hai.
- Phone kho jaaye toh apne Chetqn account se sign in karo aur **Lost your authenticator?** kholo. Saved recovery key se naya QR banao. Naye device ka code verify karne ke baad purani entry, recovery key aur purane admin sessions invalid ho jaayenge. Nayi recovery key save karo.
- Agar phone aur recovery key dono kho gaye hain toh doosra trusted admin affected account ka role hata kar aapke doosre verified account ko access de sakta hai. Akela admin dono kho de toh script se bypass nahi milega. Isliye recovery key aur ek trusted backup admin rakho.
- Server ka `PRINTDROP_TOKEN_KEY` secure backup mein rakho. Isse order links sign hote hain aur isi se alag encryption key derive karke PrintDrop authenticator secrets protect kiye jaate hain. Isko bina migration ke replace mat karo.
