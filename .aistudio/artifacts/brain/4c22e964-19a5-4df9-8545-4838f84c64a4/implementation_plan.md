# Eradication of Technical & Developer Jargon in Reader UI

A comprehensive cleanup plan to eliminate developer-facing terminology—such as checksums, file hashing, database constraint errors, Git LFS, and cloud worker status labels—replacing them with warm, minimal, and natural Bengali & English library reader copy.

## User Review & Critical Decisions

> [!IMPORTANT]
> The following directions were confirmed during the planning clarification:
> - **Duplicate Volume Notice**: Completely remove phrases mentioning "checksum match" or "identical checksum preserved in our archives". Replace with simple, reassuring library language: *"এই বইটি ইতোমধ্যে আমাদের লাইব্রেরিতে যুক্ত আছে"* / *"This book is already available in our library collection"*.
> - **Error Messages ("যতটুকু না দিলেই নয়")**: Strictly minimal, human-friendly error messages. Suppress all database error codes (e.g. `23505`, `42501`, SQL exceptions) and technical details from readers.
> - **Upload Processing Phrasing**: Eliminate technical references to "computing hash" or "checksum verification". Use clean, standard terminology: *"আপলোড হচ্ছে..."* / *"Uploading book..."*.

---

## 1. Overview & Core Concept

- **What It Does**: Conducts a thorough editorial audit across all user-facing views, forms, modals, and localization files (`UploadScreen`, `BookDetailScreen`, `LibraryScreen`, `bn.ts`, and `en.ts`). Replaces any internal infrastructure exposure with elegant, literary phrasing suitable for general book lovers and students.
- **Target Audience**: General Bengali and English readers, students, educators, and book lovers who expect a polished, distraction-free literary sanctuary rather than a software development console.
- **Key Value**: Professionalism, trust, and zero cognitive load from unnecessary software plumbing.

---

## 2. User Experience & Visual Design

### Phrasing & Copy Replacements

| Screen / Area | Current Technical Wording | New Reader-Centric Phrasing |
| :--- | :--- | :--- |
| **Upload (Duplicate)** | *"This exact book (checksum match) is already in the library catalog."* | **"এই বইটি ইতোমধ্যে লাইব্রেরিতে সংরক্ষিত আছে।"** / *"This book is already available in the library."* |
| **Upload (Duplicate Sub)** | *"A file with this identical checksum is already preserved in our archives."* | **"একই বই ইতোমধ্যে লাইব্রেরিতে রয়েছে। নতুন করে আপলোড করার প্রয়োজন নেই।"** / *"This volume is already part of our library collection."* |
| **Upload (Progress Header)** | *"Preparing document / Computing hash / Transferring to cloud storage"* | **"আপলোড হচ্ছে..."** / *"Uploading volume..."* (Standard, minimal reader indicator) |
| **Upload (Error State)** | Exposing raw error strings or storage failure dumps | **"বই আপলোড সম্পন্ন করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।"** / *"Upload could not be completed. Please try again."* |
| **Download / Reading** | Raw `WorkerApiError` details or ticket network strings | **"পিডিএফ ফাইলটি লোড করতে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।"** / *"Unable to load PDF file. Please try again shortly."* |
| **System / Settings** | *"ক্লাউডফ্লেয়ার ওয়ার্কার সংযোগ"* / *"Storage & Gateway Status"* | Completely hidden from regular readers |

### Visual Identity & Tone

- **Tone of Voice**: Courteous, calm, and respectful. Phrased as a librarian speaking to a reader.
- **Visual Design**: Retains tactile paper (`--bg: #FBF9F5`) and deep forest ink (`--brand: #0F5E54`) aesthetics.
- **Status Badges**: Clean unboxed text with subtle color washes (`--ok-bg`, `--vote-bg`, `--danger-bg`) and standard typography.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Standard Single-State Upload Copy vs. Multi-Phase Technical Status**
  - *Chosen Approach*: Show a unified, clean *"আপলোড হচ্ছে..."* / *"Uploading..."* with standard percentage and byte counts, eliminating intermediate "hashing" and "cloud transfer" banners.
  - *Why*: Direct alignment with user requirement (*"ফাইল প্রসেসিং জাস্ট লেখা থাকবে যে আপলোডিং বেশি কিছু করার দরকার নেই যেরকমটা স্ট্যান্ডার্ড মেসেজ এই যথেষ্ট"*).
  - *Alternatives Considered*: Showing "যাচাই করা হচ্ছে" was considered unnecessary cognitive clutter for regular users.

- **Decision 2: Fail-Safe Error Sanitization**
  - *Chosen Approach*: Wrap all API error handlers to sanitize outgoing messages before rendering toasts or error cards. If an error contains database codes or technical traces, fall back to safe Bengali/English text.
  - *Why*: Guarantees that unexpected backend hiccups never reveal database column names, constraint IDs, or infrastructure URLs.

---

## 4. Technical Architecture & Data Strategy

### System Flow & Error Sanitization

```
┌─────────────────────────────────────────────────────────────┐
│                 Client Interaction (Upload/Read)            │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│             Sanitization & Human Translation Layer          │
│   - Intercepts raw exceptions & status codes                │
│   - Maps 409 (Duplicate) -> "এই বইটি ইতোমধ্যে..."           │
│   - Maps 413 (Too large) -> "ফাইলের আকার সর্বোচ্চ..."       │
│   - Maps 5xx/Network -> "সাময়িক সমস্যা হয়েছে..."            │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                       Clean Reader UI                       │
│    - UploadScreen (Clean duplicate & upload dialog)         │
│    - BookDetailScreen (Polite download feedback)            │
│    - Localization Dictionaries (src/i18n/bn.ts & en.ts)     │
└─────────────────────────────────────────────────────────────┘
```

### Affected Files & Scope of Work

1. `src/components/screens/UploadScreen.tsx`:
   - Replace duplicate card title & subtitle.
   - Simplify progress header to standard upload phrasing.
   - Sanitize error messages.
2. `src/i18n/en.ts` & `src/i18n/bn.ts`:
   - Replace `duplicateError` text.
   - Clean up or remove system gateway terminology.
3. `src/components/screens/BookDetailScreen.tsx` & `src/components/screens/LibraryScreen.tsx`:
   - Ensure download error fallbacks display polite, user-friendly language.
