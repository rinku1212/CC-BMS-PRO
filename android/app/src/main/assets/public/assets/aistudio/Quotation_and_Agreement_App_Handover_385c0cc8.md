# Quotation and Agreement App — Technical Project Handover Document

**Project:** Native Android app named **"Quotation and Agreement App"**
**Business owner:** COLOUR CAT (painting and waterproofing company, Chattogram, Bangladesh)
**Primary user known from the conversation:** Rinku Barua (রিংকু বড়ুয়া), Manager (Planning & Marketing)
**Document purpose:** Let another AI development assistant understand every requirement discovered so far, without guessing.
**Written in English** for AI consumption. Bengali strings are kept as data where documents use them.

---

## 0. How to read this document

### 0.1 Source tags (used on almost every statement)

| Tag | Meaning |
|---|---|
| **[C]** | Confirmed by the user in the chat |
| **[S]** | Observed in a sample or uploaded file (quotation PDFs, DOCX, the form output) |
| **[D]** | Assistant's own draft, derived rule, or proposal. **Not confirmed by the user** |
| **[?]** | Unknown or undecided. Needs the user's answer |

### 0.2 Honest limits of this document

1. The user mentioned "HTML input system, quotation samples, agreement samples, statement and blank template". What actually exists in the conversation:
   - **HTML input system:** yes, a bilingual form (Section 2).
   - **Quotation samples:** yes, 7 uploaded PDFs, 1 blank template, plus several user-edited DOCX files (Section 3).
   - **Agreement samples:** **no agreement sample was uploaded by the user.** The two agreements discussed (Nil Nirjon, Pitu Barua) were drafted by the assistant. The only agreement-specific input from the user is the stamp-paper page setup (Section 4.4). **[?]**
   - **"Statement":** **no file or text called "statement" was seen.** It is unclear what this refers to. **[?]**
2. There was **no discussion of the Android architecture** (language, UI toolkit, database, offline or online, how documents are generated on-device). All of Section 8 is therefore a **[D] proposal**.
3. The assistant is not a lawyer. All legal content (Section 4) needs review by a Bangladeshi lawyer before real use.

---

## 1. Business Requirements

### 1.1 Company facts [S]

| Item | Value |
|---|---|
| Company | COLOUR CAT |
| Tagline (English) | "Trusted Painting & Waterproofing Expert." (some samples: "Trusted Painting and Waterproofing Experts") |
| Tagline (Bengali) | "বিশ্বস্ত পেইন্টিং ও ওয়াটারপ্রুফিং সেবা" |
| Logo slogan | "PAINT YOUR DREAM" |
| Office address | Shop no- 202, 2nd Floor, CPDL RB Mid Town Shopping Mall, Muradpur, Chattogram. |
| Mobile (header/footer) | 01937-634684 (written in bodies as 01937634684) |
| Email | colourcat.helpline@gmail.com |
| Facebook (from one draft the user pasted) | facebook.com/colourcat.bd |
| Signatory in all samples | Rinku Barua, Manager (Planning & Marketing) |
| Brand colours seen in the template | Navy and orange (wave graphics); "CAT" is shown in yellow-gold in text blocks |

### 1.2 Services quoted so far [S]

- Interior painting (plastic emulsion, luxury finish)
- Exterior painting (sealer + exterior paint)
- Enamel painting of metal (windows, grills, balcony railings)
- 2K waterproofing (bathrooms, balconies, kitchens), cementitious (Nippon brand in one quotation)
- Salt wash, fungicidal and algae treatment, crack sealing, protective clear coating
- Tile installation (labour)
- Material price comparison quotations (Berger / Asian / Nippon)

### 1.3 What the app must produce

| Document | Status |
|---|---|
| Quotation (many formats) | **[C]** needed. Formats in Section 3 |
| Cover letter inside each quotation | **[S][C]** needed, organised and short |
| Agreement / contract (work order) | **[C]** needed, kept separate from the quotation |
| Stamp-paper agreement | **[C]** needed, special page setup (Section 4.4) |
| Annexure (floor-wise flat and payment schedule) | **[D]** drafted for Nil Nirjon; user did not comment |
| Output files | **[C]** Word (DOCX) and PDF (user chose "Word" in forms; "Both" was an option) |
| Languages | **[C]** English, Bangla, or both (form option; both languages were produced) |

### 1.4 Observed working flow [S][C]

1. Collect job details (the HTML form, or free chat).
2. Generate a quotation as DOCX (and PDF) on the company letterhead template.
3. User reviews, edits in Word, and sends feedback. Several rounds happened per project.
4. For accepted jobs, make a **separate agreement** ("চুক্তিপত্র") on stamp paper. **[C]** The user stated: "we make the agreement separately from the quotation".

### 1.5 Core business rules stated by the user [C]

1. **Quotations must be short.** Quote: long quotations are not read; "people only look at the rate". Targets set by the user: 6 pages (Obokash Tower), 4 pages (Nil Nirjon), 3 pages (Pitu Barua), 2 pages (Bakalia).
2. **Quotations must look organised and formal.** The cover letter should list what is being provided.
3. **Each work type is a separate part** when the job has several kinds of work (painting / waterproofing / tile), one page each, then common terms, then "Why COLOUR CAT" at the end.
4. **List only the works actually being done.** Do not copy long option lists from other contractors' quotations (user reacted to a photographed sample from another contractor).
5. A quotation is **not a contract**: no "Accepted By" signature block in the quotation. **[C]**
6. **Payment terms live in "Commercial Terms & Conditions" only**, not in a separate section, for the Obokash Tower quotation. **[C]**
7. Wording preference: avoid "prompt completion"; use "timely completion". **[C]**
8. The user (performance marketer) prefers **data-backed answers**. This is an assistant-behaviour preference, not an app feature. **[C]**

---

## 2. HTML Input System

### 2.1 What it is [S]

- A single self-contained HTML page, **bilingual (English + Bengali on every label)**, built by the assistant as a published web artifact: `https://claude.ai/artifact/WA3hA9UUuJPQwxLEaxfuY8` (file `COLOUR_CAT_Quotation_Info_Form.html`).
- Purpose: let the user answer all information needed for a new quotation in one place, then paste the result into the chat.
- **It has no calculation logic, no validation, no required fields and no data persistence.** It only collects answers and formats them as text. **[S]**

### 2.2 Field list (29 questions, in order) [S]

Types: `text`, `number`, `date`, `textarea`, `single` (single-choice chips), `multi` (multi-choice chips).

| # | id | Section | English label | Bengali label | Type | Options (EN / BN) |
|---|---|---|---|---|---|---|
| 1 | client | Client & project | Client name and designation | ক্লায়েন্টের নাম ও পদবি | text | |
| 2 | project | Client & project | Project name | প্রজেক্টের নাম | text | |
| 3 | address | Client & project | Full address | পূর্ণ ঠিকানা | text | |
| 4 | btype | Client & project | Property type | প্রপার্টির ধরন | single | Flat/ফ্ল্যাট, House/বাড়ি, Building/বিল্ডিং, Office/অফিস, Factory/ফ্যাক্টরি |
| 5 | floors | Client & project | Number of floors | কত তলা | number | |
| 6 | area | Client & project | Approx. total area (sq. ft.) | আনুমানিক মোট এলাকা (sq. ft.) | text | |
| 7 | works | Scope of work | Which works are needed? | কী কী কাজ লাগবে? | multi | Interior painting/ইন্টেরিয়র পেইন্ট, Exterior painting/এক্সটেরিয়র পেইন্ট, Waterproofing/ওয়াটারপ্রুফিং, Tile/টাইল, Enamel & metal/এনামেল ও মেটাল, Salt, fungus, algae treatment/সল্ট, ফাঙ্গাস, অ্যালগি, Other/অন্য |
| 8 | struct | Scope of work | Separate quotations or one package? | আলাদা কোটেশন, নাকি একটাই প্যাকেজ? | single | Separate (01, 02, 03)/আলাদা; One package/একটাই প্যাকেজ |
| 9 | opts | Scope of work | Options (A/B) and number of coats for each | বিকল্প (A/B) ও প্রতিটার কোট সংখ্যা | textarea | |
| 10 | excl | Scope of work | Anything to leave out (doors, ceiling, boundary wall…) | কী বাদ থাকবে (দরজা, সিলিং, বাউন্ডারি ওয়াল…) | textarea | |
| 11 | rates | Price | Rate for each work (BDT), per sq. ft. or lump sum | প্রতি কাজের রেট (টাকা), sq. ft. বা LS | textarea | |
| 12 | qty | Price | Measured quantities (sq. ft.), if known | মাপা পরিমাণ (sq. ft.), জানা থাকলে | textarea | |
| 13 | show | Price | What to show | কী দেখাবে | single | Rates only/শুধু রেট; Totals + amount in words/মোট ও কথায় |
| 14 | vat | Price | VAT / tax | ভ্যাট / ট্যাক্স | single | Included/ধরা আছে; Excluded/ধরা নেই; Not applicable/প্রযোজ্য নয় |
| 15 | mat | Materials & responsibility | Who supplies which material (paint, sealer, putty, waterproofing, tiles) | কোন ম্যাটেরিয়াল কে দেবে | textarea | |
| 16 | scaf | Materials & responsibility | Scaffolding / rope access | স্ক্যাফোল্ডিং / রোপ অ্যাক্সেস | single | Owner/মালিক; COLOUR CAT; Agree later/পরে ঠিক হবে |
| 17 | util | Materials & responsibility | Water, electricity, storage, waste removal | পানি, বিদ্যুৎ, স্টোরেজ, ময়লা সরানো | single | Owner/মালিক; COLOUR CAT; Shared/ভাগাভাগি |
| 18 | pay | Terms | Payment method | পেমেন্ট পদ্ধতি | single | Fixed % (e.g. 30/40/30)/নির্দিষ্ট শতাংশ; Running bills/রানিং বিল; Agree in contract/চুক্তিতে ঠিক হবে |
| 19 | paynote | Terms | Payment details (if any) | পেমেন্টের বিস্তারিত (থাকলে) | text | |
| 20 | valid | Terms | Quotation validity (days) | কোটেশনের মেয়াদ (দিন) | text | |
| 21 | dur | Terms | Start and duration | কাজ শুরু ও সময়সীমা | text | |
| 22 | warr | Terms | Warranty | ওয়ারেন্টি | single | Yes/হ্যাঁ; No/না; Separate in writing/আলাদা লিখিত |
| 23 | warrnote | Terms | Warranty period (if yes) | ওয়ারেন্টির সময় (হ্যাঁ হলে) | text | |
| 24 | size | The file | Length | দৈর্ঘ্য | single | Full (with Why COLOUR CAT + Workflow)/পূর্ণ; Short/ছোট |
| 25 | lang | The file | Language | ভাষা | single | English/ইংরেজি; Bangla/বাংলা; Both/দুটোই |
| 26 | fmt | The file | Format | ফরম্যাট | single | Word; PDF; Both/দুটোই |
| 27 | signer | The file | Signed by (default: Rinku Barua) | কে সই করবে (ডিফল্ট: Rinku Barua) | text | |
| 28 | code | The file | Area code for ref no. (e.g. bak, khu) | Ref নম্বরের এলাকা কোড | text | |
| 29 | qdate | The file | Quotation date | কোটেশনের তারিখ | date | |

Note: the assistant told the user earlier that the form had "27" questions. The real count is **29**.

### 2.3 Form behaviour [S]

- Buttons: **Make answer text / উত্তর তৈরি করো**, **Copy / কপি**, **Clear form / মুছে ফেলো**.
- Output text format (exact pattern):

```
COLOUR CAT – Quotation info

1. Client name and designation / ক্লায়েন্টের নাম ও পদবি
   <value or —>
2. Project name / প্রজেক্টের নাম
   —
...
```

- Empty answers print as `—`. Multi-choice values are joined with `, `. Chip option values print as `English / বাংলা`.
- Copy uses the Clipboard API with a `document.execCommand('copy')` fallback.
- Light and dark theme through CSS variables. No browser storage is used.

### 2.4 Calculation logic in the form

**None.** Anything computed in the project so far (totals, per-flat totals, floor payments, area × rate) was done by the assistant in the chat or in the documents, and is described in Section 5. **[S]**

### 2.5 Gaps between the form and what the documents needed [D]

These fields were needed by finished documents but are **not** in the form. They are suggestions only, none are confirmed by the user:

`attention person`, `number of flats`, `flats per floor`, `flat size (sq. ft.)`, `building name`, `advance / booking amount`, `payment due days`, `defect-fix days`, `warranty conditions`, `father's name and NID of client`, `witness details`, `contract date`, `start date`, `lump sum amount` (the form collects "LS" as text but not the amount in a typed field), `coats per system` (free text only today), `client NID`.

---

## 3. Quotation Formats

### 3.1 Common layout elements [S]

- **Letterhead template** (`1__Quotation_-Blank_doc.docx`), identical on every page:
  - Top: COLOUR CAT logo (left), "Office Address:" block (right).
  - Rounded box under the logo: `Ref: <code>` left, `Date: dd/mm/yyyy` right.
  - Faint cat-and-brush watermark in the body area.
  - Bottom: navy/orange wave, `চলমান পাতা | <page no>` at lower left (earlier samples QT-005/QT-006 show `Page no| N`), "CONTACT US", `Mobile : 01937-634684`, `Email: colourcat.helpline@gmail.com`.
- **Ref format:** `<3-letter area code>-<yy><mmdd><3-digit serial>`, e.g. `khu-261010001` → area "khu", year 26, 10 Oct, serial 001. **[S]**
- **Quotation No.:** `CC/QTN/<yy><mmdd><serial>`, e.g. `CC/QTN/261010001`. **[S]** (The Bangla sample QT-003 shows only the Ref, no "Quotation No." line.)
- **Serial rule:** looks like a **daily running counter across all projects**: 10 Oct had `khu…001` and `Kot…002`; 14 Oct had `kha…001` and `kha…002`. **[D inferred, not confirmed]**
- **Date format:** `dd/mm/yyyy`. **[S]**
- **Cover letter:** To / Subject / "Dear Sir," / body / "Yours faithfully," / signatory / COLOUR CAT / tagline. **[S]**
- **Sign-off block ("Prepared & Submitted By")** as confirmed by the user's feedback ("unprofessional" for the squeezed one-line version), stacked: **[C]**
  1. Prepared & Submitted By
  2. Rinku Barua (bold)
  3. Manager (Planning & Marketing)
  4. Contact: 01937634684
  5. Signature: ____________
  6. Date: ____________
  7. COLOUR CAT (text logo) + tagline
- **Numbers:** Bangladeshi digit grouping (`1,50,000`). English documents use Latin digits; Bangla documents use Bengali numerals (`১,৫০,০০০`). **[S]**
- **Amount in words:** English "Thirty thousand taka only"; Bangla "এক লক্ষ আশি হাজার টাকা মাত্র". **[S]**

### 3.2 Format catalog

#### F1 — Labour & Application contract quotation, English, LS items (sample QT-002, ref `khu-261010001`, 7 pages) [S]
Cover letter, then sections: 1 Project Overview · 2 Scope of Work & Price Schedule (columns: SL, Description, Unit, Qty, Unit Rate, Amount) · 3 Scope & Application Method · 4 Moisture Inspection & Quality Control · 5 Responsibilities (COLOUR CAT / Owner) · 6 Commercial Terms & Conditions (12 items) · 7 Exclusions · 8 Contract Price Summary (with amount in words) · 9 Payment Policy 30/40/30 + Payment Terms · 10 Quotation Submission.
Project: exterior sealer, damp-proof sealer, salt wash, crack repair, 12-storey building, owner supplies materials and scaffolding. Validity 60 days. Duration 15–20 working days.

#### F2 — Bangla quotation with base work + special treatments (sample QT-003, ref `Kot-261010002`, 7 pages) [S]
Cover letter (বরাবর / বিষয় / জনাব) then: ১ কাজের বিবরণ · ২ কাজের আওতা · ৩ ক্ষেত্রফল ও অন্তর্ভুক্ত অংশ · ৪ বিশেষ সারফেস ট্রিটমেন্ট (three priced extras) · ৫ দায়িত্ব বণ্টন · ৬ নিরাপত্তা নির্দেশনা (overhead electric lines) · ৭ মূল্য প্রস্তাব (base table, extra table, summary) · ৮ সময়সীমা · ৯ পেমেন্টের শর্তাবলি (table 20% / 40% / 40%) · ১০ সাধারণ শর্তাবলি · প্রস্তাব প্রস্তুতকারী.

#### F3 — Main package + optional services (sample QT-004, ref `khu-261011001`, 8 pages) [S]
Cover letter; quotation table; scope bullets (interior walls, ceilings, windows & balcony); material arrangement; **optional additional services** (bathroom waterproofing at ৳43/sq. ft. with a dimension table; salt treatment as a provisional allowance); **Price Summary table with combinations** (main only, + waterproofing, + salt, + both); Why COLOUR CAT; **comparison table "COLOUR CAT vs informal arrangement"**; workflow (7 stages); additional client facilities; commercial terms (validity 15 days); payment policy 30/40/30 (cash or cheque, receipt per instalment); **material supply facility note** (COLOUR CAT can supply materials under a separate quotation).

#### F4 — Two painting packages, "Plastic" vs "Luxury" (samples QT-005 `kha-261014001` and QT-006 `kha-261014002`, 9 pages) [S]
Proposal page, quotation: project details table, **two package options with per-area coat lists** (interior walls, ceiling, metal windows/grills/balcony railings), scope of work, moisture check, colour consultation, **optional 2K waterproofing** (rate per sq. ft., area to be measured), **optional salt treatment** (flat fee, waterproofing mandatory), 9-stage workflow, why choose, material responsibility (owner supplies all except waterproofing), commercial terms (validity 15 days, payment 30/40/30), closing statement, prepared-by block.
QT-005 and QT-006 differ in project name, package prices and coats (Section 5.4). `QT-005.pdf` and `QT-005_1.pdf` were identical.

#### F5 — Material price comparison, 1 page (sample QT-007, ref `Pri-261017001`, dated 18/10/2026) [S]
To / Address / Subject / "Dear Sir," / **table:** Sl, Product, Colour, Pack size, then for each of Berger, Asian, Nippon: MRP and Offer Price / 6 terms (validity 30 days; prices in BDT per pack; free choice of brand per product; genuine products; invoice on delivered quantity; payment 20% cash advance and balance cash on delivery) / "Authorized Signature | COLOUR CAT". Data in Appendix C.

#### F6 — Multi-work building quotation, Obokash Tower (ref `bak-261027001`, date 27/10/2026) [S][C]
This went through **three structures**:
1. **User's first English draft** (`Obokash_Tower_Quotation_English_Reordered_COLOUR_CAT.docx`): 17-storey, rates blank, many blank fields, Options A/B for interior and exterior, optional treatments, bathroom waterproofing (supply & apply), tile (labour, with lifting option).
2. **QT-008 single-document version** (6-page PDF uploaded by the user, with user edits such as 19-storey and exterior Option A = 15): cover letter, overview, scope methods, **one price schedule with three quotation groups**, responsibilities table, commercial terms (10), exclusions, why COLOUR CAT, workflow table, submission. **Rejected by the user** as the wrong structure. **[C]**
3. **Latest generated structure** (6 pages, requested by the user): cover page with an index table (Quotation 01/02/03 → page) · **Page 2 Quotation 01 painting** (scope + system + price in one table, responsibilities and exclusions) · **Page 3 Quotation 02 waterproofing** · **Page 4 Quotation 03 tile application** (how-we-apply steps, price, material-handling rules) · **Page 5 General Terms & Conditions** (11) · **Page 6 Why COLOUR CAT + additional facilities + closing + signature**. **Whether the user accepted this final version was not confirmed. [?]**

#### F7 — Single-service waterproofing quotation, Mohammad Monir's Building, Anwara (ref `anw-261103001`, 03/11/2026, 4 pages) [S][C]
Cover letter · quotation: overview, scope & application method, price schedule (one row), quality control & testing (optional ponding test after 48 hours), responsibilities, commercial terms (8), exclusions, why COLOUR CAT, submission. The user said this one was **OK** ("মিস্টার মনিরের সেটা ওকে"). **[C]**

#### F8 — Per-flat quotation, Nil Nirjon (ref `khu-261115001`, 15/11/2026, 4 pages) [S][C]
Cover letter (user-edited wording) · Page 2: project details, scope & painting system (steps 01–05), price table (Item 01, Item 02), indicative value for 48 flats · Page 3: project schedule (30 days, extension conditions), payment terms (floor-wise), responsibilities & exclusions · Page 4: terms & conditions, our commitment, quotation submission. Details in Section 5.

#### F9 — Bangla quotation, Pitu Barua, Janakhil, Fatikchhari (3 pages) [S][C]
Cover letter + 3 pages. Sections: ১ প্রকল্প পরিচিতি · ২ কাজের পরিধি ও পদ্ধতি (with a one-line "work sequence", workflow section removed on user instruction) · ৩ মূল্য তালিকা · ৪ আর্দ্রতা পরিদর্শন · ৫ দায়িত্ব বণ্টন · ৬ বাণিজ্যিক শর্তাবলী · ৭ বাদ থাকা কাজ · ৮ কেন COLOUR CAT? · ৯ কোটেশন দাখিল. Exterior sealer **2 coats** (user instruction). Versions in Section 5.

#### F10 — Short Bangla exterior quotation, Bakalia (ref `bak-261205001`, 05/12/2026, 2 pages) [S][C]
Cover letter + one quotation page: scope & responsibilities table, price table, exclusions, terms, signature line. Built from the form output in Appendix A.2. **Price, client name and coats were blank in the form.**

---

## 4. Agreement and Stamp-Paper Agreement

### 4.1 Status [S]

Two agreements were drafted by the assistant (not from user samples): `Nil_Nirjon_Work_Order_Contract_StampPaper.docx` (English) and `Pitu_Barua_Contract_BN_StampPaper.docx` (Bangla). The user has not commented on their content. **They are drafts. [?]**

### 4.2 Agreement structure — English draft (Nil Nirjon, 3 pages) [D]

Title: "Agreement for Luxury Interior and Enamel Painting Works (Work Order cum Contract)". Date and place line; **First Party (Owner)** and **Second Party (Contractor: COLOUR CAT, represented by Rinku Barua)**.

| # | Clause |
|---|---|
| 1 | Contract documents (Annexure A = the quotation; Annexure B = floor-wise schedule; the agreement prevails on conflict) |
| 2 | Scope of work (approx. 48 flats, 1,270 sq. ft. each; steps; salt wash and crack treatment only where required and approved) |
| 3 | Contract price (Item 01 per flat, Item 02 per flat where required, estimated total) |
| 4 | Materials, site and supervision |
| 5 | Time of completion (30 days from commencement; extension events) |
| 6 | Payment (floor-wise; joint inspection; advance blank; late payment suspension blank) |
| 7 | Inspection and defects (blank defect-fix days; no separate warranty) |
| 8 | Additional work and exclusions |
| 9 | Care, safety and workers |
| 10 | Termination (blank notice days) |
| 11 | Force majeure |
| 12 | Dispute resolution (blank days, courts of Chattogram) |
| 13 | General (entire agreement, written amendments, two original copies, governed by Bangladeshi law) |

Then: signature table (Owner / COLOUR CAT), **two witnesses (signature, name, address, NID)**, page numbers "Page X of Y".
**Annexure B** (on the letterhead): table of 12 blank rows with columns Floor · No. of flats · Item 01 amount · Item 02 flats · Item 02 amount · Total payable on floor completion · Floor completed on; plus a total row and two signature cells. **[D]**

### 4.3 Agreement structure — Bangla draft (Pitu Barua, 3 pages) [D]

14 clauses: চুক্তির দলিলসমূহ · কাজের পরিধি · চুক্তিমূল্য · উপকরণ, সরঞ্জাম ও সাইট · কাজ শুরু ও সময়সীমা (extension events) · পেমেন্ট (booking, balance, receipt, suspension) · পরিদর্শন ও হস্তান্তর · **ওয়ারেন্টি (2 years, with exclusions)** · অতিরিক্ত কাজ ও বাদ থাকা কাজ · যত্ন ও শ্রমিক · চুক্তি বাতিল · অনিবার্য কারণ · বিরোধ নিষ্পত্তি · সাধারণ. Then signatures and two witnesses. Quotation attached as "সংযুক্তি ক".

**Important:** the **warranty exclusions in this contract (moisture, leakage, salt, cracks, owner-supplied materials, third-party work, natural disasters, ordinary wear) were written by the assistant.** The user only said "2 years, conditions apply". **[?]**

### 4.4 Stamp-paper page setup (user specification) [C]

| | First page | Following pages |
|---|---|---|
| Size | Custom **210 × 337 mm** | **A4, 210 × 297 mm** |
| Orientation | Portrait | Portrait |
| Margins | "Adequate margin on all sides"; **the stamp area must stay visible** | **Left 1 inch, Right 0.75 inch, Top 0.75 inch, Bottom 0.75 inch** |

The user also wrote: "legally important: per **Stamp Act, 1899 Section 13**, the impressed stamp must remain visible on the front of the document". **[C as the user's statement; not independently verified]**

Assistant's implementation choices **[D]**: first page top margin **7 cm** (to leave the stamp area), left 1 inch, right 0.75 inch, bottom 1.9 cm; Word section break after the first clauses so page 1 and the rest have different page sizes; footer "পৃষ্ঠা X / Y". The real stamp-paper layout (where the stamp sits) was **not measured**. **[?]**

### 4.5 Legal and stamp notes [D]

- The assistant searched and found only general information: the Stamp Act 1899 applies; non-judicial stamps are commonly used for contracts; an insufficiently stamped document may not be admissible as evidence until duty and penalty are paid (general principle, **to be confirmed by a lawyer**). A news item (bdnews24, Nov 2026) reported that A-Challan payment for non-judicial stamp duty becomes mandatory from a future fiscal year (reported as 2027). **[?]**
- **The exact stamp value for this type of contract was not found.** **[?]**
- Contract text must be reviewed by a lawyer before use.

---

## 5. Pricing Rules and Calculation Examples

### 5.1 General pricing rules observed

| Rule | Source |
|---|---|
| Painting and tile are **labour and application**; owner supplies materials | [S][C] |
| 2K waterproofing in several quotations is **supply and apply** (rate includes materials) | [S] |
| Prices in BDT; per sq. ft., or **lump sum (LS)** | [S][C] |
| Rates are applied to **measured area** confirmed on site | [S] |
| One option per system is chosen (e.g. one interior and one exterior option) | [S] |
| Optional treatments (salt, fungicidal, algae) are charged **only on the actual treated area / where required** | [S][C] |
| VAT/tax: "not applicable" in the Pitu, Bakalia and Obokash drafts. Included/Excluded/N.A. is a form choice | [S] |

### 5.2 Formulas

| Formula | Example | Source |
|---|---|---|
| `Amount = Qty × Rate` | Used in F1 | [S] |
| `Waterproofing = area × rate` | 426 sq. ft. × 43 = **18,318** | [S] |
| `Bathroom treatment area = floor (L×W) + 3 walls × 7 ft` (observed numbers: 7×4 room → 154; 5×4 room → 118) | 154 + 154 + 118 = 426 | [S] numbers; formula derived **[D]** |
| `Salt treatment with waterproofing = area × 43 + 6,000` | | [S] |
| `Package + options total` | 35,000 + 18,318 = 53,318; 35,000 + 5,000 = 40,000; 35,000 + 18,318 + 5,000 = 58,318 | [S] |
| `Estimated total for N flats = N × price per flat` | 48 × 30,000 = **14,40,000**; 48 × 5,000 = **2,40,000** | [S][C] |
| `Floor payment = flats on floor × price per flat (+ Item 02 per flat where required)` | 4 flats × 30,000 = **1,20,000** | [C] |
| Per-flat total with Item 02 | 30,000 + 5,000 = **35,000** | [S] |

### 5.3 Rates and prices by project (as stated or edited by the user) [S][C]

| Project | Item | Price |
|---|---|---|
| Khulshi exterior (QT-002) | LS items: 1,60,000 + 30,000 + 20,000 | **2,10,000** (see data issue below) |
| Rezia building (QT-003) | Base: prep + 1 sealer + 2 exterior coats | LS 1,20,000 |
| | Crack sealing 15,000; salt/fungicidal/algae wash 10,000; clear gloss coating on architectural features 15,000 | extras 40,000; **total 1,60,000** |
| Khulshi interior (QT-004) | Interior + enamel main package (1,300 sq. ft.) | 35,000 |
| | Bathroom waterproofing (optional) | ৳43/sq. ft. |
| | Salt treatment (provisional) | 5,000 |
| Future Assets (QT-005, 1,600 sq. ft.) | Plastic package / Luxury package | 30,000 / 40,000 |
| Dreamland (QT-006, 1,600 sq. ft.) | Plastic package / Luxury package | 25,000 / 35,000 |
| QT-005/006 | 2K waterproofing / salt treatment | ৳43 per sq. ft. / 6,000 per flat (waterproofing mandatory) |
| Obokash Tower (QT-008) | Interior A / B | 9 / 12 per sq. ft. |
| | Exterior A (1 sealer coat) / B (2 sealer coats) | 15 / 12 per sq. ft. **(anomaly, see 9.3)** |
| | Salt / Fungicidal / Algae | 8 / 6 / 5 per sq. ft. |
| | Bathroom waterproofing | 43 per sq. ft. |
| | Tile interior wall & floor / stairs (user's later chat input; includes tile clips and cutting consumables supplied by COLOUR CAT; lifting/lowering not included) | 27 / 38 per sq. ft. |
| | Earlier tile rates before that input | 22 (with lifting) / 20 (without) |
| Mohammad Monir (Anwara) | 2K cementitious waterproofing (Nippon), supply & apply | 45 per sq. ft. (earlier quotations used 43; the user accepted the document) |
| Nil Nirjon | Luxury interior + enamel (windows, window grills, balcony), per flat (1,270 sq. ft.) | **30,000 per flat, lump sum** |
| | Salt wash and special crack treatment, where required | **5,000 per flat** |
| Pitu Barua | First version (whole building): lump sum **1,50,000**; the user's final copy: **only 2nd and 3rd floors, lump sum 1,05,000** | |
| Bakalia exterior (6-storey) | Lump sum | **amount not given [?]** |

### 5.4 Package coat definitions seen [S]

| Sample | Package | Interior walls | Ceiling | Metal (windows, grills, balcony) |
|---|---|---|---|---|
| QT-005 | Plastic (30,000) | prep, 1 sealer, 2 putty, 2 plastic paint | prep, 1 sealer, putty as required, 2 plastic paint | sanding, red oxide, 2 enamel |
| QT-005 | Luxury (40,000) | prep, 2 sealer, 3 putty, 2 luxury paint | prep, 1 sealer, 1 putty, 2 plastic paint | same |
| QT-006 | Plastic (25,000) | prep, 2 putty, 2 plastic paint | prep, putty as required, 2 plastic paint | same |
| QT-006 | Luxury (35,000) | prep, 3 putty, 1 sealer, 2 luxury paint | prep, 1 putty, 2 plastic paint | same |
| QT-004 | Main (35,000) | sealer 1, putty 3, sealer over putty 1, luxury 2 | sealer 1, putty 1 coat, sealer 1, plastic 2 | enamel 2 coats, 8 large windows |
| Obokash | Interior A | putty/levelling 2, sanding, sealer 1, plastic emulsion 2 | | |
| Obokash | Interior B | putty 3, sanding, sealer 1, luxury 2 | | |
| Pitu / Nil | Luxury | sealer 2, putty 3, luxury 2 (Pitu); putty 3, sealer 1, luxury 2 (Nil) | | enamel (Nil: 2 coats, red oxide as required) |
| Pitu exterior (user instruction) | | sealer **2** coats, exterior paint 2 coats | | |

### 5.5 Payment schemes seen

| Scheme | Where |
|---|---|
| 30% start / 40% after preparation / 30% completion | QT-002, QT-004, QT-005, QT-006 |
| 20% / 40% / 40% | QT-003 |
| 20% advance, 80% on completion | Monir (user's draft) |
| 20% cash advance, balance cash on delivery | QT-007 (material price comparison) |
| Floor-wise full payment of all flats on a completed floor | Nil Nirjon **[C]** |
| "Agree in contract"; advance/booking mandatory | Pitu, Bakalia **[C]** |
| Running bills with retention (ideas listed to the user; **user did not pick numbers**) | Obokash discussion **[?]** |

For Obokash, the user chose a **single sentence in Commercial Terms** ("payments linked to measured and approved progress, schedule agreed in work order/contract"). **[C]**

### 5.6 Validity seen

60 days (QT-002), 15 days (QT-004/005/006), 30 days (QT-007 and all later drafts). Default is **not decided**. **[?]**

### 5.7 Data-quality issues in the samples (app should prevent these)

- **QT-002:** Unit-rate and amount columns disagree (Item 01: rate 110,000 vs amount 1,60,000; Item 02: rate 20,000 vs amount 30,000) while the total is 2,10,000. The app should compute `Amount = Qty × Rate` and the total, never let them be typed independently. **[S]**
- QT-002: "Owner of the" heading truncated; "Chatrogram" typo. **[S]**
- Pitu final copy: cover shows `CC/QTN/261130001` but the inner heading shows `261129001`. **[S]**

---

## 6. Customization Requirements

### 6.1 Must be selectable per document [C][S]

1. **Language:** English, Bangla, or both.
2. **Length:** full (with Why COLOUR CAT and workflow) or short; page budget per client.
3. **Structure:** one package, or separate quotations per work type (Quotation 01/02/03 each on its own page).
4. **Systems and options:** Option A/B per work type; coat counts per system; optional treatments.
5. **Pricing mode:** per sq. ft., lump sum, per flat, with or without totals and amount in words ("rates only" vs "totals + words").
6. **Estimated totals:** flats × price (indicative) shown when the number of flats is known.
7. **Responsibilities matrix:** per item, who supplies it (COLOUR CAT / Owner / as agreed). Typical items: paint/sealer/putty/enamel/primer/thinner, sandpaper, brushes and rollers (this changed between samples), labour, supervision, scaffolding, water/electricity/storage, lifting/lowering, tiles, cement/sand, special cutting tools.
8. **Scaffolding and rope access:** Owner / COLOUR CAT / agree later.
9. **Material handling for multi-storey buildings:** owner delivers materials to the working floor; extra lifting/lowering priced separately by discussion. **[C]**
10. **Payment scheme** (Section 5.5) with free-text details; advance/booking amount and due days as fields.
11. **Schedule:** start date, duration (e.g. 30 days), extension clauses (owner's late materials, access, weather/natural disaster, payment delay, scope changes). **[C]**
12. **Warranty:** none / separate in writing / fixed period with conditions (Pitu: 2 years).
13. **Validity** in days.
14. **VAT/tax** mode.
15. **Exclusions list** (doors, windows, balcony, boundary wall, interior, extensive crack and plaster repair, leakage correction, plumbing, civil works, roof waterproofing, tile removal, etc.).
16. **Signatory** (default Rinku Barua) and **area code** for the Ref number.
17. **Client block:** name and designation, "Attention" person, building name, address, project location.

### 6.2 Content and tone rules [C]

- Cover letter: formal, organised, lists what is provided; no filler.
- Rates must be easy to find; avoid long paragraphs.
- Keep text consistent: "timely completion", not "prompt completion"; "Complimentary" (not "Free"); "Sq. ft." casing consistent.
- Do not repeat the same sentence across sections (the user asked for a duplicate check on Obokash; payment, measurement and material statements were consolidated).
- No "Accepted By" in quotations.
- Optional "Why COLOUR CAT" and "Additional Facilities" sections at the end for full-length quotations.

### 6.3 Client-supplied correction patterns [S]

Names and addresses are often corrected after generation (e.g. "Nil Nikunja → Nil Nirjon", "Pitu → পিটু বড়ুয়া", "জনাখিল → জানাখীল", "Bakolia → Bakalia"). The app should make client, project and address fields easy to edit and **propagate to every place they appear** (cover letter, quotation header, agreement, annexure).

---

## 7. Required DOCX / PDF Output Specifications

| Item | Specification |
|---|---|
| Formats | DOCX (editable) and PDF. User asked for Word mostly; "Both" is a form option |
| Base | Fill the letterhead template, do not recreate the artwork. Header Ref/Date and footer page number must be updated per document |
| Header fields | `Ref: <code>-<yy><mmdd><serial>`, `Date: dd/mm/yyyy` |
| Page size | A4 for quotations; contract first page 210 × 337 mm, rest A4 (Section 4.4) |
| Body width used by the generator | 10,466 twips (≈18.5 cm) of table width worked on the letterhead template; the template's own margin values were not recorded **[?]** |
| Fonts | English: Calibri. Bengali: **Nirmala UI** (chosen by the assistant for Word compatibility) **[D]**. Plain contract: Times New Roman (English), Nirmala UI (Bangla) **[D]** |
| Sizes | Body 10–10.5 pt in letterhead documents; tables 9.5 pt; section headings 11.5 pt navy bold; sub-headings orange bold **[D]** |
| Colours | Navy `#0F3557`, orange `#F26A10`, light panel `#EAF0F6`, grid `#BFC8D2`, "CAT" gold `#F5B800` **[D]** |
| Tables | Navy header with white bold text; light grid; rows must not split across pages; group header rows keep with next |
| Bullets | Orange bullet glyph |
| Numbering | Sections numbered 1., 2. (Bangla: ১., ২.); clauses 1.1, 1.2 in contracts |
| Page rules | Each Quotation part (01, 02, 03) starts on a new page and **fits on one page**; sign-off block kept together |
| Page budgets | Obokash 6 pages; Nil Nirjon 4; Pitu 3; Bakalia 2; contracts about 3 pages |
| Bengali rendering | Needs real Bengali shaping and a font that exists on the device. In the assistant's test environment the PDF used a fallback font, so **Word pagination with Nirmala UI may differ slightly** **[S]** |
| Fillable blanks | Underscore lines (`________`) are used deliberately for values not yet known (price, advance, dates, NID, witness lines) |
| File naming used so far | `Obokash_Tower_Quotation_COLOUR_CAT_QT-008`, `Nil_Nirjon_Quotation_COLOUR_CAT`, `Pitu_Barua_Quotation_BN_3page`, `Bakalia_Exterior_Quotation_BN_COLOUR_CAT`, `Monir_Waterproofing_Quotation_COLOUR_CAT`, `..._Work_Order_Contract_StampPaper`, `..._Annexure_B_Floor_Schedule` **[S]** |
| PDF method used in the assistant's workflow | DOCX converted with LibreOffice. How the Android app should produce PDF is **not decided [?]** |

---

## 8. Possible Database Structure  *(entire section is a [D] proposal)*

No database or storage design was discussed with the user. The model below is derived from the documents; confirm before building.

```sql
-- Company profile and defaults
company_profile(id, name, address, mobile, email, facebook, tagline_en, tagline_bn, logo_path)
signatories(id, name_en, name_bn, title_en, title_bn, contact, is_default)
area_codes(code PK, label)                       -- bak, khu, kha, ftc, anw, nas ...
doc_counters(date PK, last_serial)               -- daily serial (rule inferred, unconfirmed)

-- Parties and projects
clients(id, name_en, name_bn, designation, attention, phone, nid, father_name, notes)
projects(id, client_id, name, address_en, address_bn, building_type, floors, total_area_sqft,
         flat_count, flat_size_sqft, area_code)

-- Quotation
quotations(id, project_id, ref_code, quotation_no, quote_date, language, length_mode,
           structure ('package'|'separate'), pricing_mode, show_totals_in_words, vat_mode,
           validity_days, warranty_mode, warranty_note, start_note, duration_days,
           signatory_id, status, version, parent_id, created_at, updated_at)
quotation_parts(id, quotation_id, part_no, title_en, title_bn, arrangement ('labour'|'supply_apply'),
                page_break_before)
price_items(id, part_id, sl, group_label, description_en, description_bn, spec_en, spec_bn,
            unit ('sqft'|'LS'|'flat'|'pack'), qty, rate, amount_formula, is_optional, option_group)
coat_systems(id, quotation_id, area_type, system_name, steps_json)    -- e.g. interior A, exterior B
responsibilities(id, quotation_id, part_id, item_text, contractor_role, owner_role)
exclusions(id, quotation_id, part_id, text_en, text_bn)
terms_library(id, key, text_en, text_bn, default_on)                  -- reusable clauses
quotation_terms(quotation_id, term_id, order_no, override_text)
payment_terms(id, quotation_id, scheme ('percent'|'running'|'floor_wise'|'contract'|'advance_balance'),
              advance_amount, advance_required, stages_json, due_days, note)
extension_events(id, quotation_id, text)                              -- schedule delay causes
floors(id, project_id, floor_label, flats_on_floor)                   -- for floor-wise payment

-- Agreement
agreements(id, quotation_id, agreement_date, place, language, stamp_paper (bool),
           first_party_json, second_party_json, start_date, duration_days, advance_text,
           defect_fix_days, termination_notice_days, dispute_days, status, version)
agreement_clauses(id, agreement_id, clause_no, heading, text, order_no)
agreement_witnesses(id, agreement_id, slot, name, address, nid)
annexures(id, agreement_id, type ('quotation'|'floor_schedule'), file_ref)
floor_schedule(id, agreement_id, floor_label, flats, item01_amount, item02_flats, item02_amount,
               total_payable, completed_on)

-- Generated files and form input
generated_documents(id, owner_type, owner_id, format ('docx'|'pdf'), path, page_count, created_at)
form_submissions(id, project_id, raw_text, parsed_json, created_at)   -- the 29-field intake

-- Reference data
product_price_list(id, product, colour, pack_size, brand, mrp, offer_price, list_date, valid_days)
```

Calculation fields to compute and store: `amount = qty × rate`; total; per-flat estimate; floor payment; waterproofing area from dimensions; amount in words (English and Bangla); Bangladeshi digit grouping; Bengali numeral conversion for Bangla documents.

---

## 9. Missing Information and Unresolved Decisions

### 9.1 Technical (nothing decided) [?]
1. Language and UI toolkit (Kotlin/Java, Jetpack Compose or XML), minimum Android version.
2. Offline-only or with cloud sync; backup and restore.
3. How DOCX is generated on-device (library choice) and how PDF is produced; whether a Word-compatible DOCX must be editable on the phone.
4. Bengali shaping and fonts embedded or relied upon from the device.
5. Whether the existing HTML form is embedded (WebView) or re-implemented natively. Whether the app shows the 29 fields exactly or adds those in Section 2.5.
6. Users and permissions (single user or several); authentication; document history and versioning.
7. Whether e-signature or image signature insertion is wanted.
8. The sample **"statement"** the user mentioned was never seen. Ask the user what it is.
9. No agreement **samples** were provided. Ask for real signed agreements and the lawyer-approved text.

### 9.2 Business and content [?]
10. Master **rate card**: no standard rates exist; every project sets its own. Is a rate card needed? (Observed ranges: interior 9–12, exterior 12–15, waterproofing 43–45, tile 20–38 per sq. ft.)
11. Default validity (15, 30 or 60 days) and default payment scheme.
12. Does the serial number reset daily? Is it shared across area codes? (Only inferred.)
13. Standard clause library and which clauses are mandatory per document type.
14. Obokash: whether the latest 6-page structure was accepted; Exterior Option A (1 coat) = 15 vs Option B (2 coats) = 12 (more coats, lower rate); scaffolding/rope access responsibility still "to be agreed".
15. Nil Nirjon: advance or booking amount; payment due days after floor completion (the user's earlier "70" remark in a payment sentence was never explained); number of floors and flats per floor; who signs for the owner; whether the building name is **Nil Nirjon** (final in the user's edited copy).
16. Pitu Barua: client name and address spelling (the user wrote "জানাখীল" in chat but "জানারখীল" in the edited file); who supplies brushes and rollers (the edited quotation moves them to the owner); exact warranty conditions; start date; duration; booking amount; father's name; NID.
17. Bakalia exterior quotation: **lump sum amount, client name, coats, area**.
18. Monir: rate 45 vs earlier 43; the assistant pointed out a cash-flow risk in the 20/80 payment split; the user did not respond to that point.
19. Tile quotation: rates for stairs, parking, outside ceramic, marble/granite work (a competitor's photographed list had them). The user said not to copy that style; which tile items will COLOUR CAT quote is **not defined**.
20. "Rates only" vs "totals" display when quantities are unknown.
21. Whether quotations and agreements need Bangla and English side by side in one file ("Both").
22. Legal: stamp value, who may sign for building owners (chairman vs committee), witness requirements, dispute clause, warranty wording. Lawyer review pending.
23. Whether company details (phone, Facebook) in the letterhead may change per document.

### 9.3 Known anomalies in the inputs [S]
- QT-002 rate/amount mismatch (see 5.7).
- Obokash Exterior A/B rate order (see 9.2 item 14).
- Two phone number formats (`01937-634684` header vs `01937634684` body).
- Two tagline spellings in samples ("Expert." vs "Experts").
- Template footer shows `চলমান পাতা | N` in some PDFs and `Page no| N` in others.

---

## 10. Important Decisions Taken and Constraints

### 10.1 Decisions confirmed by the user [C]
1. Quotation and agreement are **separate documents**.
2. Separate quotation parts per work type for multi-work projects, with common terms and "Why COLOUR CAT" at the end.
3. **Short quotations**; rates must be prominent; extra pages are not read.
4. **No "Accepted By"** in quotations.
5. **Payment terms only in Commercial Terms** (Obokash).
6. Validity: 30 days for the 2026-Q4 quotations.
7. Obokash tile: interior wall and floor 27, stairs 38; COLOUR CAT supplies tile clips and cutting tools/consumables; owner delivers materials to the work floor; extra lifting/lowering by separate discussion.
8. Nil Nirjon: 30,000 per flat; 5,000 per flat for salt wash and special crack treatment where required; enamel on windows, **window grills** and balcony included; 30 days for about 48 flats with extension clauses; **floor-wise payment**; owner supplies all materials; COLOUR CAT does labour, application and supervision.
9. Pitu Barua: exterior sealer **2 coats**; final scope and price in the user's edited copy (2nd and 3rd floors; 1,05,000; 2-year warranty with conditions).
10. Bakalia: exterior only, one package, LS, owner materials, COLOUR CAT scaffolding, advance mandatory, 30 days, no warranty, short Bangla Word file, area code `bak`, date 2026-12-05.
11. Monir waterproofing quotation was approved as-is.
12. Contract stamp-paper page setup (Section 4.4).

### 10.2 Constraints and limitations
- The assistant cannot access the user's `E:\colour cat\Qutation` folder; all samples came as uploads. **[S]**
- The assistant is not a lawyer; stamp duty, clause validity and court jurisdiction are unverified.
- Generated pages were checked in LibreOffice with a fallback Bengali font. Word with Nirmala UI may paginate differently. Layouts with tight pages (Bangla quotations, contracts) should be re-checked on the real device and in Word.
- Several documents were produced under a tight page budget by dropping content (workflow tables, checklists, Why COLOUR CAT). The app should make these sections **switchable**, not removed permanently.
- Memory of the assistant shows other COLOUR CAT software projects (an estimation calculator, an invoice system, a project CRM, a daily tracker). **Their relation to this app is not established. [?]**

---

## Appendix A — Real form submissions (test fixtures) [S]

### A.1 Pitu Barua (form dated 2026-10-29)

| # | Value |
|---|---|
| 1 client | Pitu Barua, Sir |
| 2 project | — |
| 3 address | Janakhil, fatickchari |
| 4 btype | Building |
| 5 floors | 3 |
| 6 area | 1300 |
| 7 works | Interior painting, Exterior painting, Enamel & metal, Salt/fungus/algae treatment |
| 8 struct | One package |
| 9 opts | sealer 2 coats; putty 3 coats; top coat/paint 2 coats |
| 10 excl | door, boundary wall |
| 11 rates | LS 180000 |
| 12 qty | — |
| 13 show | Rates only |
| 14 vat | Not applicable |
| 15 mat | owner |
| 16 scaf | COLOUR CAT |
| 17 util | Owner |
| 18 pay | Agree in contract |
| 19 paynote | booking |
| 20 valid | 30 |
| 21 dur | — |
| 22 warr | No |
| 23 warrnote | — |
| 24 size | Full |
| 25 lang | Bangla |
| 26 fmt | Word |
| 27 signer | Rinku Barua |
| 28 code | Ftc |
| 29 qdate | 2026-10-29 |

Later changes by the user (not in the form): price became 1,50,000, then in the edited copy 1,05,000 for 2nd and 3rd floors only; warranty became 2 years.

### A.2 Bakalia exterior (form dated 2026-12-05)

| # | Value |
|---|---|
| 1 client | — |
| 2 project | — |
| 3 address | bakoliya access road, Bakolia, chattogram |
| 4 btype | Building |
| 5 floors | 6 |
| 6 area | — |
| 7 works | Exterior painting |
| 8 struct | One package |
| 9 opts | — |
| 10 excl | window, door, belcony, boundary wall, interior area |
| 11 rates | LS (amount missing) |
| 12 qty | — |
| 13 show | Totals + amount in words |
| 14 vat | Not applicable |
| 15 mat | owner |
| 16 scaf | COLOUR CAT |
| 17 util | Owner |
| 18 pay | Agree in contract |
| 19 paynote | advance mandatory |
| 20 valid | 30 |
| 21 dur | start time after discussion, complete in 30 day |
| 22 warr | No |
| 23 warrnote | — |
| 24 size | Short |
| 25 lang | Bangla |
| 26 fmt | Word |
| 27 signer | — |
| 28 code | Bak |
| 29 qdate | 2026-12-05 |

## Appendix B — Reusable text blocks (English, as used in drafts) [D]

**Terms library (Obokash common terms):**
1. *Separate quotations:* Quotations 01, 02 and 03 may be accepted individually. These terms apply to each accepted quotation.
2. *Rates and measurement:* All rates are in BDT per sq. ft. of measured area. Final quantities and contract price are confirmed after site inspection and measurement, before commencement.
3. *Additional work:* Any work outside the approved scope requires written approval of its price and extent before execution.
4. *Material handling:* The Owner delivers all materials to the floor where work is done. Any lifting/lowering by COLOUR CAT is priced separately by discussion.
5. *Owner-supplied materials:* The Owner ensures that supplied products are suitable for the intended application and available in sufficient quantities.
6. *Scaffolding / rope access:* Arrangements and responsibility are to be agreed in writing before commencement.
7. *Site conditions and delays:* Work is subject to safe access, suitable weather, appropriate surface conditions and timely material supply. Delays from material shortages, unsafe access or unsuitable surfaces may affect the schedule.
8. *Commencement and duration:* The start date is fixed after site measurement, written confirmation of the work scope, receipt of the agreed advance payment and handover of safe site access. The estimated duration is provided after measurement.
9. *Payment:* Payments are linked to measured and approved progress at regular intervals. The payment schedule (advance, running bills, milestones and retention) is mutually agreed in writing in the work order/contract before commencement. All payments are made directly to COLOUR CAT against a payment receipt. Delays in payment may affect the work schedule.
10. *Validity:* This quotation is valid for 30 days from the quotation date.
11. *Warranty:* Any workmanship warranty is agreed separately in writing, including duration, coverage and limitations.

**Extension-of-time events (Nil Nirjon):** late or insufficient supply of materials by the Owner; delay in handing over floors or flats, or lack of safe access, water or electricity; heavy rain, natural disasters or other events beyond COLOUR CAT's control; delay in payment, or additional work and changes in scope requested by the Owner. COLOUR CAT informs the Owner in writing of any expected delay and the revised completion date.

**Floor-wise payment (Nil Nirjon):** Payment is made floor by floor. When the work on a floor is completed, the Owner pays in full for all flats on that floor. Amount = number of flats on the floor × price per flat (Item 01), plus Item 02 for flats where it was required. Due upon completion of the floor; completion is recorded by a joint inspection by COLOUR CAT and the Owner's representative (the joint-inspection sentence is the assistant's addition, **[D]**).

**Moisture inspection paragraph:** COLOUR CAT will use a moisture meter, where appropriate, to assess accessible surfaces before work starts. Readings are indicative only and do not establish the moisture source or guarantee waterproofing performance. Areas with active leakage, excessive moisture or significant substrate defects may need corrective work before application.

**Bangla equivalents** of these clauses exist in `Pitu_Barua_Quotation_BN_3page.docx`, `Bakalia_Exterior_Quotation_BN_COLOUR_CAT.docx` and `Pitu_Barua_Contract_BN_StampPaper.docx` (Bengali wording by the assistant; the user edited the Pitu copy).

## Appendix C — QT-007 material price comparison data (dated 18/10/2026, valid 30 days) [S]

Prices in BDT per pack. Format: MRP / Offer.

| Product (pack) | Berger | Asian | Nippon |
|---|---|---|---|
| Damp Block 2K, powder + liquid (25/15/35 kg) | 5500 / 3800 | 4439 / 3500 | 11090 / 7650 |
| M. Putty, white (25 kg) | 2815 / 1780 | 2760 / 1720 | 2860 / 1720 |
| Water Sealer, white (18 ltr) | 5395 / 3600 | 5150 / 3450 | 4890 / 3500 |
| Weather coat Sealer, white (18 ltr) | 6210 / 4500 | 5982 / 4450 | 6055 / 4400 |
| Ext. Putty, white (18 ltr) | 2085 / 1550 | 2053 / 1500 | 1820 / 1400 |
| Enamel, white (3.6 ltr) | 2120 / 1800 | 2194 / 1780 | 2420 / 1800 |
| Thinner, white (4 ltr) | 1255 / 1150 | 1183 / 1150 | 1410 / 1250 |
| Latex Repair Polymer, white (5 ltr) | 2240 / 1900 | 2373 / 1880 | 2500 / 1910 |

## Appendix D — Reference files (attach these to the next AI assistant)

- Template: `1__Quotation_-Blank_doc.docx`
- Uploaded samples: `QT-002.pdf`, `QT-003.pdf`, `QT-004.pdf`, `QT-005.pdf`, `QT-005_1.pdf`, `QT-006.pdf`, `QT-007.pdf`, `QT-008.pdf`
- User-edited files: `Obokash_Tower_Quotation_English_Reordered_COLOUR_CAT.docx`, `Nil_Nikunja_Quotation_COLOUR_CAT_Qt_0011.docx`, `Pitu_Barua_Quotation_BN_finalcopy_3page.docx`, `Pitu_Barua_Quotation_BN_finalcopy_3page.pdf`
- Generated: `Obokash_Tower_Quotation_COLOUR_CAT_QT-008.docx/.pdf`, `Monir_Waterproofing_Quotation_COLOUR_CAT.docx/.pdf`, `Nil_Nirjon_Quotation_COLOUR_CAT.docx/.pdf`, `Nil_Nirjon_Work_Order_Contract_StampPaper.docx/.pdf`, `Nil_Nirjon_Contract_Annexure_B_Floor_Schedule.docx/.pdf`, `Pitu_Barua_Quotation_BN_3page.docx/.pdf`, `Pitu_Barua_Contract_BN_StampPaper.docx/.pdf`, `Bakalia_Exterior_Quotation_BN_COLOUR_CAT.docx/.pdf`, `COLOUR_CAT_Quotation_Info_Form.html`
- Other uploads seen but unrelated to the document formats: `COLOUR_CAT_Office_Lists.xlsx` (office lists; contents not used), `1000210753.jpg` (a photographed Bengali quotation form from another contractor listing tile rates per item (as read from the photo: bathroom wall/floor 20, kitchen wall/platform/floor 20, room floor 20, stairs 25, parking 20, building-outside ceramic 80, marble fittings 50, marble morning 80, granite row 80, plaster 20, tile clips 2–3 each; a few items could not be read reliably); the user said COLOUR CAT does **not** use this long-list system)

*End of handover document.*
