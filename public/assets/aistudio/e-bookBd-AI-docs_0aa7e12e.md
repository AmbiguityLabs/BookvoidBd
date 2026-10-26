# e-bookBd — Backend Documentation (for AI assistants)

> Give this file to an AI coding assistant as context. It describes everything needed to build a frontend or extend the backend. Facts here come from `schema_fixed.sql` and `worker.js`. Nothing has been run against live services yet, so verify on first deploy.

## 1. What this system is

A PDF e-book library. Three services:

| Part | Role |
|---|---|
| **Supabase** (Postgres + Auth + Storage) | Users, books metadata, social features, moderation, security (RLS) |
| **Hugging Face dataset repo** | Stores the PDF files (via Git LFS) |
| **Cloudflare Worker** (`worker.js`) | Trusted middle layer: uploads, moderation, read events. Holds secrets |

**Frontend does not exist yet.** It must talk to Supabase directly (supabase-js) for reads and social features, and to the Worker for uploads, moderation and read events.

```
Browser ──(anon key + user JWT)──► Supabase   (search, likes, reviews, profile, ...)
Browser ──(Bearer user JWT)──────► Worker ──(service_role)──► Supabase
                                       └──(HF token)────────► Hugging Face
Browser ──(presigned PUT)────────► Hugging Face   (PDF bytes go directly, not via Worker)
```

## 2. Security model (read before coding)

- **Never** put `SUPABASE_SERVICE_KEY` or `HF_TOKEN` in frontend code. They live only as Worker secrets.
- The frontend uses the Supabase **anon key** + the logged-in user's JWT. All access is controlled by Row Level Security.
- Clients **cannot** insert books (only admin can via RLS). Books are created by the Worker at `/upload/complete`.
- Clients **cannot** set `status='approved'` directly (DB trigger blocks it). Use Worker `/admin/approve`.
- Clients cannot change `role`, `banned*` on profiles, or any counter column.
- Banned users are blocked from writing almost everything (RLS checks `is_banned()`).
- Roles: `user` < `moderator` < `admin`. First admin is made manually:
  `update public.profiles set role='admin' where id='<user-id>';`
- Worker auth: `Authorization: Bearer <supabase access_token>`. The Worker validates it against `SUPABASE_URL/auth/v1/user`.

## 3. Worker API

Base URL: the deployed Cloudflare Worker URL. All bodies are JSON. CORS is controlled by `ALLOWED_ORIGINS`. Errors return `{"detail": "<message>"}` (messages are in Bengali).

### `GET /health`
Returns `{"ok":true}`.

### `POST /upload/init`
Auth required (unless `ALLOW_ANON=true`, test only).

Request:
```json
{
  "name": "book.pdf",            // required, must end with .pdf, max 255
  "size": 12345678,              // required, integer bytes, > 0, <= MAX_UPLOAD_MB (default 1024)
  "sha256": "<64 hex lowercase>",// required, SHA-256 of the whole file
  "rights_confirmed": true,      // required, must be literally true
  "head": "<base64>",            // optional, first ~1KB of file; quick PDF check ("%PDF-")
  "title": "…",                  // optional, max 200 (defaults to file name)
  "author": "…",                 // optional, max 100
  "category": "…",               // optional, max 50 — should match categories.name
  "description": "…"             // optional, max 1000
}
```
Response `200`:
```json
{ "token": "<signed session token, valid 3h>", "plan": { ... } }
```
`plan` has one of three shapes:

| `plan.mode` | Meaning | What the client does |
|---|---|---|
| `"single"` | `{url, headers}` | `PUT` the whole file to `url` with those headers |
| `"multi"` | `{chunk, urls[]}` | Split file into `chunk`-byte parts; `PUT` part *i* to `urls[i]`; collect each response's `ETag` header **in order** |
| `"exists"` | file already on HF | Skip uploading; go straight to `/upload/complete` with `etags: []` |

Errors: `400` bad name/size/sha/rights, `401` not logged in, `409` duplicate sha256 (book already exists), `413` too large, `415` not a PDF.

### `POST /upload/complete`
Auth required; must be the same user as `init`.

Request:
```json
{ "token": "<from init>", "etags": ["<etag1>", "<etag2>"] }  // etags only for mode "multi", count must match parts
```
What it does: finalizes LFS upload, commits the file to the HF repo at `pdf/<random>.pdf`, re-reads the file to verify size + `%PDF-` header + `%%EOF` trailer, then inserts a `books` row with `status='pending'`. On any failure after commit, the HF file is deleted (rollback).

Response `200`:
```json
{ "ok": true, "book_id": "<uuid>", "status": "pending", "repo": "…", "path": "pdf/xxxx.pdf",
  "size": 123, "sha256": "…", "name": "book.pdf", "meta": { "title": "", "author": "", "category": "", "description": "" },
  "url": "https://huggingface.co/datasets/<repo>/resolve/main/pdf/xxxx.pdf" }
```
Errors: `400` etag count wrong, `403` session belongs to another user, `410` session expired, `422` file not a valid/complete PDF or size mismatch, `409` duplicate, `502` storage problem.

### `POST /admin/approve`
Role `admin` or `moderator` (not banned). Body: `{"book_id":"<uuid>"}`. Sets `status='approved'`, `approved_at`, `moderated_by`, `moderated_at`. DB trigger notifies the uploader and writes an audit entry. Response: `{"ok":true,"book_id":"…","status":"approved"}`.

### `POST /admin/reject`
Same auth. Body: `{"book_id":"<uuid>","reason":"<required, max 500>"}`. Sets `status='rejected'`.

### `POST /book/event`
Login required (anonymous not allowed). Body:
```json
{ "book_id": "<uuid>", "action": "view" | "download" | "read", "last_page": 12 }
```
`last_page` is required (integer 1–100000) only for `read`. Book must be `approved`. Writes a `history` row; a DB trigger upserts `reading_progress` for `read`. For `view`/`download` it also increments `view_count`/`download_count`, but only once per user per book per hour.

### Worker error codes
`400` bad request · `401` login needed/expired · `403` forbidden · `404` not found · `409` duplicate · `410` session expired · `413` too large · `415` not PDF · `422` invalid PDF · `500` Worker misconfigured (message lists missing env) · `502` upstream (HF/Supabase) failure.

### Worker environment

| Name | Type | Notes |
|---|---|---|
| `HF_TOKEN` | **Secret** | HF token with write access to the dataset repo |
| `SIGN_KEY` | **Secret** | Random long string; signs upload session tokens |
| `SUPABASE_SERVICE_KEY` | **Secret** | Supabase `service_role` key |
| `HF_REPO` | var | `owner/name` of a *public dataset* repo |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | var | Anon key is public by design |
| `ALLOW_ANON` | var | Default `"false"`. Keep false in production |
| `ALLOWED_ORIGINS` | var | Comma list of frontend origins; `*` only for testing |
| `MAX_UPLOAD_MB` | var | Default 1024 |
| `STRICT_EOF` | var | Default `true`; requires `%%EOF` near file end |
| `HF_ENDPOINT` | var | Default `https://huggingface.co` |

## 4. Database (call directly from the frontend with supabase-js)

### Tables (all in `public`, all have RLS)

| Table | Purpose / key columns | Client access |
|---|---|---|
| `profiles` | `id`(=auth user), `username`(`^[a-z0-9_]{3,30}$`, unique), `display_name`≤60, `avatar_url`, `bio`≤500, `role`, `banned`, `preferences` jsonb | Read own (staff read all); update own *except* role/ban fields |
| `books` | `id`, `title`, `author`, `category`(text, matches `categories.name`), `description`, `language`(default `bn`), `pages`, `size_bytes`, `sha256`, `file_url`, `cover_url`, `status`(`pending`/`approved`/`rejected`/`removed`), `reject_reason`, `uploader_id`, `is_featured`, `featured_order`, `view_count`, `download_count`, `like_count`, `bookmark_count`, `rating_count`, `rating_avg`, `search_vector`, timestamps | Read: approved, or own, or staff. Uploader may update only title/author/category/description/language. No client insert |
| `categories` | `name`(unique), `slug`, `description`, `sort_order`, `is_active` | Read active. Admin writes |
| `tags`, `book_tags` | `tags(slug,name)`, join table | Read all. Staff write |
| `book_likes` | `(user_id, book_id)` | Insert/delete own on approved books; read own |
| `bookmarks` | `(user_id, book_id)`, `note`≤500 | CRUD own |
| `book_reviews` | `rating` 1–5, `body`≤3000, `status`(`visible`/`hidden`), unique per `(book_id,user_id)` | Read visible; insert/update/delete own (if `reviews_enabled` setting) |
| `reading_progress` | `(user_id, book_id)`, `last_page` | All ops on own |
| `history` | `action` (`view`/`download`/`read`) | Read/delete own. **Writes only via Worker `/book/event`** |
| `collections`, `collection_books` | User lists; `is_public`; max 100 collections per user | Owner CRUD; public ones readable by anyone |
| `reports` | `target_type`(`book`/`review`/`user`/`collection`), `target_id`, `reason`(`copyright`/`inappropriate`/`broken_file`/`spam`/`other`), `details`≤2000 | Insert own (max 20/24h, one open report per target); staff manage |
| `notifications` | `kind`, `title`, `body`, `link`, `is_read` | Read/update/delete own. Created by triggers |
| `announcements` | `title`, `body`, `level`(`info`/`warning`/`success`), `starts_at`, `ends_at` | Read active; admin writes |
| `site_settings` | `key`, `value` jsonb, `is_public` | Public ones readable by all; admin writes |
| `audit_log` | action history | Admin read only |
| `jobs` | Legacy upload job tracking | Read own |

Counter columns (`like_count`, `bookmark_count`, `rating_*`, `view_count`, `download_count`) are maintained by triggers or the Worker. Never write them from the client.

### Views
`public_profiles` (id, display_name, avatar_url, created_at) · `category_counts` (name, slug, sort_order, book_count) · `my_continue_reading` (own progress + book info) · `my_bookmarks` · `review_feed` (visible reviews + reviewer name).

### RPC functions (supabase-js `.rpc(name, args)`)

| Function | Args | Returns |
|---|---|---|
| `search_books` | `p_q`, `p_category`, `p_language`, `p_tag`(slug), `p_sort` (`newest`\|`popular`\|`downloads`\|`rating`\|`relevance`), `p_limit`(≤100, default 20), `p_offset` | approved books |
| `trending_books` | `p_days`(1–90, default 7), `p_limit` | approved books ranked by recent `history` activity |
| `related_books` | `p_book`(uuid), `p_limit`(≤50) | books in same category or sharing tags |
| `admin_stats` | — | JSON stats (staff only) |
| `ban_user` | `target`, `reason` | admin only; cannot ban self or admins |
| `unban_user` | `target` | admin only |
| `set_user_role` | `target`, `new_role` | admin only; cannot change own role |

### Storage
- Bucket `avatars` (public read, 2 MB, webp/jpeg/png): path must be `<user_id>/<filename>`; users write only their own folder.
- Bucket `covers` (public read, 5 MB): **client cannot write**. Nothing currently generates covers, so `cover_url` is empty unless set by an admin/service role.

### Settings keys (`site_settings`)
`site_name`, `maintenance_mode`, `registration_open` (false blocks new sign-ups at DB level), `uploads_enabled`, `reviews_enabled`, `max_upload_mb`, `daily_jobs_per_user`. Frontend should read public ones to show/hide features.

## 5. Typical flows

**Upload (frontend):**
1. Compute SHA-256 of the file (use incremental hashing for large files, e.g. a WASM hasher; `crypto.subtle.digest` needs the whole file in memory).
2. `POST /upload/init` with metadata + `rights_confirmed:true`.
3. Upload per `plan.mode`. For `multi`, record ETags in part order.
4. `POST /upload/complete` → book is now `pending`.

**Moderation:** staff lists `books` where `status='pending'` (RLS allows staff to see them) → calls `/admin/approve` or `/admin/reject`.

**Reading:** frontend opens `books.file_url`; calls `/book/event` with `view` on open, `read` + `last_page` while reading, `download` on download. "Continue reading" comes from the `my_continue_reading` view.

**Browse:** categories from `category_counts`; lists from `search_books`; home page from `trending_books` + `books` where `is_featured`.

## 6. Known limitations / pitfalls

- **Untested** against real Supabase/HF/Cloudflare. Expect to debug the first deploy.
- The HF dataset repo is **public**: a pending (unapproved) PDF is technically reachable by anyone who knows its path. Approval gates the *listing*, not the raw file.
- No cover image generation. No Worker endpoint to delete/replace a file; deleting a `books` row (admin) leaves the HF file behind.
- `/book/event` requires login; anonymous reads are not counted.
- Browsers can only read the `ETag` header from HF multipart responses if HF exposes it via CORS; verify this during first large-file test.
- `books.category` is plain text matching `categories.name`, not a foreign key; keep them consistent.
- If SQL errors with "column does not exist" appear when re-running the schema, an older conflicting table exists; drop the schema's tables first (see the drop script in the chat history) or use a fresh project.
- Error messages are Bengali; map by HTTP status if you need other languages.

## 7. Files in this project

| File | Purpose |
|---|---|
| `schema_fixed.sql` | Full Supabase schema: tables, RLS, triggers, RPCs, views, storage. Run once in SQL Editor |
| `worker.js` | Cloudflare Worker (upload, moderation, read events) |
| `e-bookBd-AI-docs.md` | This file |

## 8. Update: category tree, subject/topic tags, pending limit (`categories_upgrade.sql`)

Run `categories_upgrade.sql` once after `schema_fixed.sql`. Do not re-run `schema_fixed.sql` afterwards.

**Model:** categories are the *shelves* (tree, max 4 levels); tags are cross-cutting *facets* (subject/topic). A book has one `category_id` and up to 5 tags.
- `categories` gains `parent_id`, `kind` (`general`/`level`/`admission`/`exam`/`topic`). Names are unique per parent, not globally.
- Seeded tree: `শ্রেণিভিত্তিক বই` (class-primary, 6-8, 9-10, 11-12, university), `ভর্তি প্রস্তুতি` (medical, engineering, university, guccho), `চাকরি ও প্রতিযোগিতা` (BCS, bank, primary teacher). Admins edit via `categories` table.
- `tags` gains `kind` (`general`/`subject`/`topic`/`exam`). Seeded subjects (bangla, english, math, …) and topics (question-bank, textbook, guide, suggestion, model-test, previous-questions).
- `books.category_id` (FK). `books.category` text is auto-synced to the category name by a trigger; do not write it from the client.
- View `category_tree` (id, parent_id, name, slug, kind, sort_order, `book_count` including all descendants). Build the browse UI from this.
- RPC `search_books` gains `p_category_id` (bigint, includes all sub-categories). `p_tag` still takes one tag slug.
- Worker `/upload/init` additionally accepts `category_id` (integer, must be an active category) and `tag_ids` (array of ≤5 integers). The old free-text `category` still works if `category_id` is omitted.
- Worker `/upload/init` returns `429` when the user already has `MAX_PENDING` (default 10) pending books (admins/moderators exempt). Banned users get `403`.
- Email confirmation can be disabled in Supabase (Authentication → Sign In / Providers → Email → "Confirm email" off). The pending limit and the approval queue are the spam defenses.

## 9. Update: book requests & voting (`requests_voting.sql`)

Run after `categories_upgrade.sql`. Tables: `book_requests` (title, author, category_id, note, status `open`/`fulfilled`/`rejected`, `vote_count`, `fulfilled_book_id`, `reject_reason`) and `request_votes (user_id, request_id)`.
- Read: anyone (rejected ones only to owner/staff). Insert a request: logged-in, not banned; limits 3 per 24h and 10 open; duplicate open title blocked (error `23505`). New requests start with the requester's own vote.
- Vote: insert/delete own row in `request_votes` (one per request, open requests only, `votes_enabled` setting). `vote_count` is maintained by trigger; never write it.
- `rpc('top_requests', {p_status:'open'|'fulfilled', p_sort:'votes'|'new', p_category_id, p_limit, p_offset})` → rows with `category_name`, `requester_name`, `i_voted`. Default order: most votes first.
- Staff: `rpc('fulfill_request', {p_request, p_book})` (book must be approved; voters get a notification), `rpc('reject_request', {p_request, p_reason})`.
- Settings: `requests_enabled`, `votes_enabled`.
- Owner/admin category management uses the `categories` table directly (RLS: admin only).
