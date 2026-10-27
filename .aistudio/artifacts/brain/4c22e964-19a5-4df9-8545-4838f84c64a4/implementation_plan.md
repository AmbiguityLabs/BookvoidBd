# Uploader Profile & Uploaded Books Management

A comprehensive user profile and book contribution system for e-bookBd, requiring user accounts to upload books, offering a dedicated tabbed dashboard for personal contributions (approved, pending, and rejected books with reasons), and providing public uploader profiles for community discovery.

## User Review & Critical Decisions

> [!IMPORTANT]
> The following product decisions were confirmed during the planning clarification:
> - **Mandatory Authentication for Upload**: Users must be signed in with a profile before uploading books to ensure accountability, rights compliance, and upload tracking.
> - **Tabbed Personal Uploads**: Users can inspect all their uploaded volumes categorized into **Approved**, **Pending (Under Review)**, and **Rejected (with Feedback/Reason)**.
> - **Public Uploader Profiles**: Clicking an uploader's name on a book page opens their public profile displaying their avatar, bio, join date, and public catalog of approved books.

---

## 1. Overview & Core Concept

- **What It Does**: Transforms e-bookBd from an open-ended upload form into an accountable, community-driven library where registered readers build their contributor reputation. Contributors can track their submissions through every stage of editorial review, view readers' engagement (views, downloads, likes, ratings), and see clear editorial feedback if a submission requires adjustment.
- **Target Audience / Persona**:
  - *Contributors & Curators*: Bengali students, researchers, teachers, and book enthusiasts uploading digitized textbooks, literature, and notes.
  - *General Readers*: Visitors discovering related works published by their favorite contributors.
- **Key Value**: Transparency in editorial review, zero lost submissions, and contributor recognition across the platform.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Upload Auth Gate**:
   - When a guest navigates to the Upload tab, they are greeted by an elegant, welcoming prompt: *"বই আপলোড করতে একটি প্রোফাইল থাকা প্রয়োজন"* with a primary action button to **Sign In / Register**.
   - Upon logging in, the upload form instantly unlocks, pre-associating their user ID with the submission.

2. **Personal Uploads Management in Profile**:
   - The user profile features a prominent **"আমার আপলোডসমূহ" (My Submissions)** section directly on the profile dashboard, complemented by the stats counter.
   - Users can switch seamlessly between four segmented filters:
     - **সব (All)**: Chronological list of all user submissions with clear status badges.
     - **অনুমোদিত (Approved)**: Live books with view and download counts, direct link to reader/details.
     - **অপেক্ষমাণ (Pending)**: Submissions currently queued in the moderation workflow, displaying queue guidance.
     - **প্রত্যাখ্যাত (Rejected)**: Submissions declined by curators, displaying the curator's specific rejection note so the user can re-upload or understand copyright/quality issues.

3. **Public Uploader Profile**:
   - On the Book Details page (`BookDetailScreen`), the uploader's display name and avatar become an interactive link.
   - Clicking opens the **Public Contributor Profile** showing:
     - Contributor avatar, display name, `@username`, and bio.
     - Total approved library contributions count.
     - Grid/list of all approved books contributed by that user.
     - Back navigation to the referring book.

### Visual Identity & Theme

- **Aesthetic Direction**: Tactile paper and deep forest ink typography honoring traditional Bengali book typography, clean lines, and zero mechanical clutter.
- **Color Palette & Tokens**:
  - Background: Paper tint `--bg` (`#FBF9F5` in light, `#101214` in dark).
  - Surfaces: Clean cards `--surface` (`#FFFFFF` in light, `#181B1E` in dark).
  - Brand: Forest Evergreen `--brand` (`#0F5E54` in light, `#38A99B` in dark).
  - Status Indicators (Text & subtle wash, zero garish static pills):
    - *Approved*: `--ok` forest green tone (`#196D3D` text with `#EAF7EF` soft ground).
    - *Pending*: Amber/terracotta tone (`#BA5427` text with `#FDF3EC` soft ground).
    - *Rejected*: Quiet crimson tone (`#B42318` text with `#FEE4E2` soft ground).
- **Typography & Hierarchy**:
  - Bengali Display Headings: *Literata* / *Hind Siliguri* for rich literary cadence.
  - Body & Metadata: *Hind Siliguri* / *Plus Jakarta Sans* with line-height 1.65–1.7.
- **Zero-Pill Discipline**: Metadata (file size, page counts, dates, upload status) rendered with clean typographic bullet separators (`·`) and unboxed semantic text.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: In-Profile Section vs. Separate Route for My Uploads**
  - *Chosen Approach*: Embed the tabbed uploaded books viewer directly within the Profile screen (with smooth scrolling and deep-linking from the "Submissions" stat card), while also allowing full-screen focus.
  - *Why*: Mobile users benefit from a unified hub where profile editing, personal statistics, and uploaded books live in one thumb-accessible screen without navigating through nested URLs.
  - *Alternatives Considered*: Sending users to a separate screen caused navigation fragmentation and disconnected the contributor's stats from their actual volumes.

- **Decision 2: Public Profile Security & Data Privacy**
  - *Chosen Approach*: Query only the `public_profiles` view and `books` table where `status = 'approved'` for other users.
  - *Why*: Strictly complies with PostgreSQL Row Level Security (RLS). Other users can never inspect another user's pending, rejected, or private reading data.
  - *Alternatives Considered*: Direct queries to `profiles` table would fail or expose email/preferences.

- **Decision 3: Rejection Feedback Visibility**
  - *Chosen Approach*: Display the `reject_reason` field directly in the user's rejected books card.
  - *Why*: Reduces user frustration by providing immediate clarity (e.g., *"অস্পষ্ট স্ক্যান"* or *"কপিরাইট লঙ্ঘন"*), enabling them to fix issues on subsequent uploads.

---

## 4. Technical Architecture & Data Strategy

### System & Component Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│                               Browser UI                               │
├───────────────────┬────────────────────────────────┬───────────────────┤
│   UploadScreen    │         ProfileScreen          │ BookDetailScreen  │
│   (Auth Gate)     │   (My Uploads Tabbed View)     │ (Uploader Badge)  │
└─────────┬─────────┴────────────────┬───────────────┴─────────┬─────────┘
          │                          │                         │
          ▼                          ▼                         ▼
┌───────────────────┐      ┌───────────────────┐     ┌───────────────────┐
│ Auth State Check  │      │ Segmented Filters │     │ Public Contributor│
│ (Login Required)  │      │ All|Appr|Pend|Rej │     │  Profile Modal    │
└─────────┬─────────┘      └─────────┬─────────┘     └─────────┬─────────┘
          │                          │                         │
          └──────────────────────────┼─────────────────────────┘
                                     ▼
                    ┌─────────────────────────────────┐
                    │       src/api/supabase.ts       │
                    │ - getUserUploadedBooks()        │
                    │ - getPublicProfile()            │
                    │ - getPublicUploaderBooks()      │
                    └────────────────┬────────────────┘
                                     │
                     Supabase RLS Enforced Queries
                                     │
                                     ▼
     ┌───────────────────────────────────────────────────────────────┐
     │                     PostgreSQL Database                       │
     │ - public.books (uploader_id, status, reject_reason)           │
     │ - public.public_profiles (id, display_name, avatar_url)       │
     │ - public.notifications (triggers upon approval/rejection)     │
     └───────────────────────────────────────────────────────────────┘
```

### Data Model & State Mapping

- **Personal Uploads State**:
  - `myUploadedBooks`: Array of `Book` records where `uploader_id = user.id`.
  - `activeUploadFilter`: `'all' | 'approved' | 'pending' | 'rejected'`.
  - `stats`: Computed counts for approved, pending, and rejected books.
- **Public Profile State**:
  - `publicProfile`: Record from `public_profiles` matching `targetUserId`.
  - `publicBooks`: Array of `Book` records where `uploader_id = targetUserId` and `status = 'approved'`.
- **Event Listeners**:
  - Listen for `'ebookbd:books_changed'` custom events to refresh personal uploads list immediately after an upload completes.

### Interactive Handlers & Transitions

1. **Upload Auth Gate**:
   - `handleStartUpload()` checks `user` / `token`. If null, dispatches `openAuthModal('signin')`.
2. **Tabbed Filter Transition**:
   - Seamless client-side filtering with animated active indicator tab.
3. **Public Uploader Modal**:
   - Traps keyboard focus, handles `Escape` key and outside tap, and enables direct navigation to any of the contributor's other approved books.
