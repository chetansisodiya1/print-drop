# Form catalogue and source notes

Customer search covers **government vacancies** and **government scholarships**. Area options include central opportunities, all 28 states and all eight union territories. Results depend on source coverage. A filter does not guarantee a current listing for each area or an exact checklist for every post.

The [bundled catalogue](../backend/src/main/resources/forms/catalogue.json) starts with 24 vacancies and the MP Medhavi scholarship. Its 24 older service checklists remain available to previously shared links. The job matches [reviewed posts](../backend/src/main/resources/forms/reviewed-vacancies.json) to official notices, then adds filtered leads and scholarship guides. Shops can publish their own verified editions.

An isolated live check on 25 December 2026 returned 275 searchable records. The 87 vacancy listings included 18 accepting PDFs, five upcoming, 54 informational and ten closed. The other 188 records were scholarships. The count changes with time, source availability and local checks. Closed records are hidden on the initial list. The compressed search response used 22,383 bytes. Revalidating the unchanged list transferred no response body.

## What updates automatically

| Public source | Accepted information | Limits |
| --- | --- | --- |
| [MPOnline iForms](https://iforms.mponline.gov.in/) | Application Form row with matching rulebook ID, start and end date | Receipt, payment and choice filling windows are ignored. A change to notice 293 updates five MPRDC posts with separate checklists. |
| [MPESB](https://esb.mp.gov.in/student_dashboard.htm) | Recruitment rows with a rulebook and general application dates, including labelled revisions | Rectification and court-specific dates do not extend general intake. |
| [MPPSC](https://mppsc.mp.gov.in/) | Dated recruitment advertisements with notice number and official PDF | The index gives the publication date only. Application dates and any extensions must be checked in the PDF. Recent unmatched notices show a link without a guessed deadline. |
| [UPSC active examinations](https://www.upsc.gov.in/active-examinations/) | Exam detail link and exact application deadline in India time | The exam date does not indicate when applications start. This page covers only the active examinations listed there. |
| [DRDO vacancies](https://www.drdo.gov.in/drdo/offerings/vacancies) | Invitations to apply with an advertisement number, official link and due date | The index start date may describe publication. Use the advertisement for opening dates. Results, shortlists and walk-ins are excluded. |
| [UPSC recruitment RSS](https://www.upsc.gov.in/rss-feed/) | Official advertisement number and PDF link | Dates in the PDF need confirmation. Empty rows and invalid links are ignored. |
| [Student Job Find JSON](https://studentjobfind.com/feeds/latest-jobs.json) | Employer, headline, available post count, qualification and reported deadline | [Feed information](https://studentjobfind.com/widgets). The category alone does not establish eligibility. Scores, results, private hiring, admissions and unrelated items are filtered. |
| [FreeJobAlert RSS](https://www.freejobalert.com/feed/) | Short recruiting headlines with linked publisher credit | [Publisher policy](https://www.freejobalert.com/policy/). The article is a lead. It cannot be used as an official portal or as approval to receive documents. |
| [ScholarKhoj public API](https://scholarkhoj.com/developers/) | [Current scholarship pages](https://scholarkhoj.com/api/v1/scholarships?status=current&limit=50) and a selected scholarship's eligibility, amount, document hints, links and renewal flag | Government-domain references only. Detail verification requires a central or state provider with the same identity and deadline. The official page is linked alongside each result. Recheck dates and instructions there. |
| [IndGovtJobs JSON](https://www.indgovtjobs.in/feeds/posts/default?alt=json&max-results=25) and [SarkariMap RSS](https://sarkarimap.org/rss.xml) | Article leads for the shop owner | These feeds do not publish to customer search. No paid REST API or trial is configured. |

The job recognises specific page layouts. It does not cover every government department or interpret every PDF or amendment. A new official listing can appear in search as **Notice only**. PDF intake requires a confirmed checklist and an open application window.

- A timeout or incomplete response keeps the last good data. A payment or restricted-access signal stops that publisher and removes its live feed. An explicit withdrawal on a recognised row pauses new requests immediately. Two successful checks missing an existing official notice also pause its requests. If a different advertisement replaces it on the same page, the old notice pauses on the first check.
- Recent job feeds can roll off the front page while applications are still open. PrintDrop keeps up to 400 alerts per feed in memory, retaining older dated entries for up to 45 days from publication or until closing. A source that replaces the article with a result or withdrawal loses the old alert at the next refresh. A changed headline, scholarship title or provider gets a separate reference so an earlier shop approval cannot enable uploads for it.
- Ordinary dated notices age out of the feed 30 days after closing. For MPPSC, a new unreviewed announcement must be seen within 30 days of publication. Its index record expires after 90 days. The base catalogue and saved shop editions are separate.
- If the checklist or fees change while a customer prepares a PDF, the old version cannot be submitted. Save the PDF locally, check the new requirements and start again.

### Reviewed advertisements added on 25 December

- The DRDO index matched 15 notices and 21 distinct post checklists. Ten support sending one PDF for shop assistance. The others provide guidance for physical delivery, a dedicated portal or a date that needs confirmation. The resource includes the applicable blank forms and page numbers.
- [MPPSC 15/2026](https://mppsc.mp.gov.in/uploads/advertisement/Advt_State_Service_Exam_2027_Dated_24_12_2026.pdf) covers the State Service preliminary application. [MPPSC 16/2026](https://mppsc.mp.gov.in/uploads/advertisement/Advt_State_Forest_Service_Examination_2027_Dated_24_12_2026.pdf) covers Assistant Conservator of Forest and Forest Ranger. The regular application window is 26 December 2026 through 8 January 2027. The separate ₹3,000 late-fee window on 9–12 January and corrections through 13 January do not extend the shop cutoff. Forest Ranger is guidance only because the categories in the table and note 4 on page 5 need clarification from MPPSC.

## How requirements reach customers

1. Search uses `GET /api/public/shops/{slug}/forms/search`. This small index contains names, area, qualification, dates and attribution. Customer and owner searches run locally and recognise common English and Hindi terms. The customer can choose **Closing in the next 7 days** to see known deadlines in order. The browser retains filters and the focused result when customers return from a checklist. A working shared checklist link skips the search download.
2. `GET /api/public/shops/{slug}/forms/listing/{id}` loads the selected listing. A scholarship can trigger a cached [detail lookup](https://scholarkhoj.com/api/v1/scholarships/gaon-ki-beti-yojana-madhya-pradesh) using the provider's existing identifier. An unknown ID cannot initiate a fetch. During an outage the official link remains available where possible. No applicant details, documents or search terms are sent to a feed.
3. **Catalogue → Review notices** lets an owner check official dates, post, eligibility, fees and the checklist. **Find document names in a notice PDF** reads a local PDF with PDF.js. For a scanned page, the owner can run Hindi and English OCR with the bundled Tesseract worker. The first 100 pages and up to 60,000 characters per page are checked for common names. No file is uploaded by this tool. Suggestions are unchecked by default. Confirm the text in context and classify any selected item as required, optional or verification only. A mention does not prove a requirement.
4. A reviewed post can be enabled for **Accept PDF requests**. Incoming candidates cannot send files to unverified alerts or guides. A saved shop edition applies to that shop alone. A missing, paused or conflicting live source can pause requests. **Bring to shop** and checklist printing happen locally. **Send documents** checks the version, price, window, consent, shop and PDF again at `POST /api/public/shops/{slug}/applications/pdf`. The official application is completed separately on the department portal.

See the [backend guide](../backend/README.md#vacancy-refresh) for scheduling, retry behaviour and tests.

## Initial listings and older direct links

The status column is a snapshot for 24 December 2026. The application calculates availability at request time. The published checklists cover preparation for a shop. Individual requirements can vary.

Udyam guidance was checked on 25 December 2026. Registration is free and based on self-declaration. Applicants register directly on the official portal without uploading documentary proof. PrintDrop lists Udyam for guidance only. [Official Udyam instructions](https://udyamregistration.gov.in/Important.aspx)

| Area | Form or post | Status | Source |
| --- | --- | --- | --- |
| MP | National old-age pension | Open | [MP Social Justice Department](https://cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?Schemeid=356&pointvalue=x&status=JanSeva) |
| MP | National disability pension | Open | [MP Social Justice Department](https://cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?Schemeid=358&pointvalue=x&status=JanSeva) |
| MP | Assistance for multiple or intellectual disabilities | Open | [MP Social Justice Department](https://cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?Schemeid=365&pointvalue=x&status=JanSeva) |
| MP | Construction worker registration | Open | [MP Labour Department](https://cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?Schemeid=327&pointvalue=x&status=JanSeva) |
| MP | Mukhyamantri Medhavi Vidyarthi Yojana | Open | [MP Technical Education Department](https://cmhelpline.mp.gov.in/KnowYourEntitleDetail.aspx?Schemeid=878&pointvalue=0&status=BySchemeFor) |
| MP | Domicile certificate | Open | [MP e-District 6.1](https://mpedistrict.gov.in/MPL/ShowServiceDetail.aspx?param=3Dsf31RQXOO1Oysa3kAYN2WvYTFQlGKrXjsw/BnC7ooxpF+N6vZOzz4xcQtXWuzdbKCaLWJ50ik=) · [Declaration](https://mpedistrict.gov.in/static/docs/Domicile_Declaration_From.pdf) |
| MP | Income certificate | Open | [MP e-District 6.2](https://mpedistrict.gov.in/MPL/ShowServiceDetail.aspx?param=RPHRgd+Li7SZ0odQdPFH65e+iRG20XlCxnPxcTXgMZSXESXt4CA3COaZ38kSVzt45+v656Nzl6w=) · [Declaration](https://mpedistrict.gov.in/static/docs/Income_Declaration_From.pdf) |
| MP | Caste certificate · SC / ST | Open | [MP e-District 6.3-A](https://mpedistrict.gov.in/MPL/ShowServiceDetail.aspx?param=2U5Q1Bm0F0LoQqmhK/+yXzWcO9/N8E88SYggG3Pw4St4azWB8HIdR7tyaJrtt1DLcO3gjAXUm8s=) · [Declaration](https://mpedistrict.gov.in/static/docs/SCST_DeclarationForm.pdf) |
| MP | Caste certificate · OBC | Open | [MP e-District 6.3-B](https://mpedistrict.gov.in/MPL/ShowServiceDetail.aspx?param=iCoFEcVNnpk1iYzmNZ1haAeeyrqCKMoBMpJYxI6S+WMEm2WDPLy5xaKpf2vzl0WFzj6HDSEc1Fc=) · [Declaration](https://mpedistrict.gov.in/static/docs/OBC_DeclarationForm.pdf) |
| MP | Caste certificate · denotified, nomadic and semi-nomadic communities | Open | [MP e-District 6.3-C](https://mpedistrict.gov.in/MPL/ShowServiceDetail.aspx?param=0F9LlJXcr6TCW4+ocqKik4gLQI5ZvzSmB6UajatNtF88gcBrLel1AJfD6H4aa/ijqVo4Yxb9in0=) · [Declaration](https://mpedistrict.gov.in/static/docs/Vimukt_DeclarationForm.pdf) |
| MP | Ladli Behna Yojana | Guidance | [MP Women and Child Development](https://cmladlibahna.mp.gov.in/FAQ.aspx) |
| MP | MPESB Group 5 recruitment 2026 · Staff Nurse | Closed | [MP Employees Selection Board](https://esb.mp.gov.in/Rulebooks/RB_2026/Group5_RuleBook_2026_12_03_2026.pdf) |
| CENTRAL | New voter registration | Open | [Election Commission of India](https://voters.eci.gov.in/formspdf/Form_6_English.pdf) |
| CENTRAL | Voter address change | Open | [Election Commission of India](https://voters.eci.gov.in/formspdf/Form_8_English.pdf) |
| CENTRAL | Voter record correction | Open | [Election Commission of India](https://voters.eci.gov.in/formspdf/Form_8_English.pdf) |
| CENTRAL | Voter ID replacement | Open | [Election Commission of India](https://voters.eci.gov.in/formspdf/Form_8_English.pdf) |
| CENTRAL | Instant e-PAN | Open | [Income Tax Department](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/Instant%20e-PAN-faq) |
| CENTRAL | PAN allotment · Indian resident | Open | [Income Tax Department](https://tinpan.proteantech.in/downloads/pan/download/Form%2093.pdf) |
| CENTRAL | Fresh passport · adult | Open | [Ministry of External Affairs](https://passportindia.gov.in/pdf/ApplicationformInstructionBooklet-V3.0.pdf) |
| CENTRAL | Passport reissue · expiry | Open | [Ministry of External Affairs](https://passportindia.gov.in/pdf/ApplicationformInstructionBooklet-V3.0.pdf) |
| CENTRAL | Learner’s licence | Open | [Ministry of Road Transport and Highways](https://mparivahan.parivahan.gov.in/docs/Form-2.pdf) |
| CENTRAL | Driving licence renewal | Open | [Ministry of Road Transport and Highways](https://mparivahan.parivahan.gov.in/mstatic/english/dl-info-renewal-dl.html) |
| CENTRAL | Vehicle no-objection certificate | Open | [Ministry of Road Transport and Highways](https://mparivahan.parivahan.gov.in/mstatic/english/rc-info-no-objection.html) |
| CENTRAL | Duplicate RC · lost certificate | Open | [Ministry of Road Transport and Highways](https://mparivahan.parivahan.gov.in/mstatic/english/rc-info-duplicate-rc.html) |
| CENTRAL | PM-Kisan registration | Guidance | [Ministry of Agriculture and Farmers Welfare](https://pmkisan.gov.in/RegistrationFormupdated.aspx) |
| CENTRAL | Udyam registration | Guidance | [Ministry of MSME](https://udyamregistration.gov.in/Important.aspx) |
| CENTRAL | CBI departmental examination 2027 · Deputy Superintendent of Police | Open | [Union Public Service Commission](https://www.upsc.gov.in/uploads/2026/11/Notif-CBI-DSP-LDCE-2027-Engl-161226.pdf) |
| CENTRAL | Combined Defence Services I 2027 · Indian Military Academy | Closed | [Union Public Service Commission](https://www.upsc.gov.in/active-examinations/combined-defence-services-examination-i-2027/) |
| CENTRAL | Combined Defence Services I 2027 · Indian Naval Academy | Closed | [Union Public Service Commission](https://www.upsc.gov.in/active-examinations/combined-defence-services-examination-i-2027/) |
| CENTRAL | Combined Defence Services I 2027 · Air Force Academy | Closed | [UPSC 04/2027](https://www.upsc.gov.in/active-examinations/combined-defence-services-examination-i-2027/) |
| CENTRAL | Combined Defence Services I 2027 · Officers’ Training Academy, SSC Men | Closed | [UPSC 04/2027](https://www.upsc.gov.in/active-examinations/combined-defence-services-examination-i-2027/) |
| CENTRAL | Combined Defence Services I 2027 · Officers’ Training Academy, SSC Women | Closed | [UPSC 04/2027](https://www.upsc.gov.in/active-examinations/combined-defence-services-examination-i-2027/) |
| CENTRAL | NDA I 2027 · Army Wing | Closed | [UPSC 03/2027](https://www.upsc.gov.in/active-examinations/national-defence-academy-and-naval-academy-examination-i-2027/) |
| CENTRAL | NDA I 2027 · Navy Wing | Closed | [UPSC 03/2027](https://www.upsc.gov.in/active-examinations/national-defence-academy-and-naval-academy-examination-i-2027/) |
| CENTRAL | NDA I 2027 · Air Force Wing | Closed | [UPSC 03/2027](https://www.upsc.gov.in/active-examinations/national-defence-academy-and-naval-academy-examination-i-2027/) |
| CENTRAL | Naval Academy I 2027 · 10+2 Cadet Entry | Closed | [UPSC 03/2027](https://www.upsc.gov.in/active-examinations/national-defence-academy-and-naval-academy-examination-i-2027/) |
| MP | MPRDC · Management Assistant (HR) | Open | [MPOnline 285, sections 1, 2, 5 and 8](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/285) |
| MP | MPRDC · Assistant General Manager (Technical) | Open | [MPOnline 293, pages 1–5](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/293) |
| MP | MPRDC · Assistant General Manager (Electrical) | Open | [MPOnline 293, pages 1–5](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/293) |
| MP | MPRDC · Computer Technician | Open | [MPOnline 293, pages 1–5](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/293) |
| MP | MPRDC · Manager (Technical) | Open | [MPOnline 293, pages 6–10](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/293) |
| MP | MPRDC · Manager (Electrical) | Open | [MPOnline 293, pages 6–10](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/293) |
| MP | MPBDC · Advisor (Technical) | Office delivery | [MPOnline 294, notice 9437](https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/294) |
| MP | MPIDC special recruitment · Junior Engineer | Paper application | [MPIDC notice 193, sections 3–7](https://sws.invest.mp.gov.in/strapi/uploads/applications_Invited_for_Junior_Engineer_Assistant_Grade_I_and_Assistant_Grade_II_Divyangjan_473ed22f30.pdf) |
| MP | MPIDC special recruitment · Assistant Grade I | Paper application | [MPIDC notice 193, sections 3–7](https://sws.invest.mp.gov.in/strapi/uploads/applications_Invited_for_Junior_Engineer_Assistant_Grade_I_and_Assistant_Grade_II_Divyangjan_473ed22f30.pdf) |
| MP | MPIDC special recruitment · Assistant Grade II | Paper application | [MPIDC notice 193, sections 3–7](https://sws.invest.mp.gov.in/strapi/uploads/applications_Invited_for_Junior_Engineer_Assistant_Grade_I_and_Assistant_Grade_II_Divyangjan_473ed22f30.pdf) |
| CENTRAL | Assistant Legislative Counsel, Grade IV | Open | [UPSC 15/2026](https://www.upsc.gov.in/uploads/2026/12/AdvtNo-15-2026-Engl-111226.pdf) |
| CENTRAL | Junior Scientific Officer (Psychology) | Upcoming | [UPSC 16/2026](https://www.upsc.gov.in/uploads/2026/12/AdvtNo-16-2026-Engl-241226.pdf) |
| CENTRAL | Veterinary Officer | Upcoming | [UPSC 16/2026](https://www.upsc.gov.in/uploads/2026/12/AdvtNo-16-2026-Engl-241226.pdf) |

MPOnline shows the closing day for MPRDC without a specific time. PrintDrop displays the date and closes shop intake at the end of that day in India. Check the portal for the actual cutoff. For the two Manager posts, the printed acknowledgement and GATE documents have a separate delivery deadline. The MPBDC Advisor notice requires delivery to the Bhopal office. The MPIDC checklists link to Annexure One for delivery in person or by registered post. [MPOnline running exams](https://iforms.mponline.gov.in/)

UPSC extended CDS I and NDA I to 24 December 2026 at 6 PM IST. The checklists remain available for reference. For open applications, a single PDF helps the shop prepare the request. The operator attaches the required proofs individually. The applicant handles the live photo and credentials. [UPSC exam calendar](https://www.upsc.gov.in/active-examinations/) · [CDS notice](https://www.upsc.gov.in/uploads/2026/09/Notif-CDSE-I-27-Engl-02122027.pdf) · [NDA notice](https://www.upsc.gov.in/uploads/2026/09/Notif-NDANA-I-27-Engl-02122027.pdf) · [Application portal](https://upsconline.nic.in/)
