# e-bookBd Frontend — Build Prompt (give this to your AI together with the 4 files listed in §0)

## 0. Inputs the AI must read first
`e-bookBd-AI-docs.md` (backend contract), `UI-custom-instructions.md` (quality rules), `schema_fixed.sql` + `categories_upgrade.sql` + `requests_voting.sql` (database). The visual reference is the "e-bookBd — বেস ডিজাইন" canvas (3 phone screens: Home, Demand/Vote, Admin categories). Match it. Do not invent endpoints, tables or columns.

## 1. Stack (decided; do not ask)
React 18 + Vite + TypeScript, `@supabase/supabase-js` v2, `react-router-dom` (hash routing), plain CSS with variables (no UI library). PDF viewing: open `books.file_url` in a built-in reader using `pdfjs-dist`. Deployed as static files on Cloudflare Pages. Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_WORKER_URL`. No other secrets anywhere.

## 2. Product rules
- Language: Bengali UI, mobile-first (390px), desktop up to 1200px container.
- Roles: guest (browse only), user (upload, request, vote, like, bookmark, review), moderator, admin ("owner").
- **Owner/admin powers in the UI:** create/edit/reorder/deactivate categories (tree, max 4 levels), create tags, approve/reject uploads, fulfil/reject book requests, ban users, edit site settings (`registration_open`, `uploads_enabled`, `reviews_enabled`, `requests_enabled`, `votes_enabled`).
- **Demand & voting:** any logged-in user can request a book (limit 3/day, 10 open) and vote once per request. Requests are ranked by `vote_count` (top first). Staff fulfil a request by linking an approved book; voters get a notification.
- Email verification is off: signup logs in immediately. Show clear errors for banned users and closed registration.

## 3. Design tokens (CSS variables, from the base design)
```
--bg:#F6F7F9; --surface:#FFFFFF; --ink:#14202B; --muted:#52606D; --line:#D9DEE4;
--brand:#0B6E6E; --brand-ink:#FFFFFF; --vote:#B45309; --vote-bg:#FFF1E0;
--ok:#166534; --ok-bg:#DCFCE7; --danger:#B42318; --danger-bg:#FEE4E2;
--radius:12px; --radius-sm:8px; --space:4px (use multiples 4,8,12,16,24,32);
font: "Hind Siliguri", "Noto Sans Bengali", system-ui; body 16px/1.7; h1 24, h2 18, small 13.
touch target ≥44px; focus ring: 2px solid var(--brand) offset 2px.
```
Dark theme: redefine the same variables under `prefers-color-scheme: dark` (bg #0F1720, surface #17212B, ink #E8EDF2, muted #A5B1BD, line #2B3946, brand #3FB6B0 with ink #06201F). Verify 4.5:1 contrast.

## 4. Screens, data bindings, states
All lists need loading skeleton, empty state, error + retry. Use these exact calls.

| Screen (route) | Data | Actions |
|---|---|---|
| **Home** `#/` | `rpc('top_requests',{p_limit:2})`; `rpc('search_books',{p_sort:'newest',p_limit:6})`; `from('category_tree').select()` (top-level chips) | tap category → Browse |
| **Browse** `#/browse?cat=&tag=&q=&sort=` | `rpc('search_books',{p_q,p_category_id,p_tag,p_sort,p_limit:20,p_offset})`; infinite scroll | filters: category tree sheet, tag chips (subject/topic), sort (newest/popular/downloads/rating/relevance) |
| **Book** `#/book/:id` | `from('books').select().eq('id')`, `rpc('related_books')`, `review_feed` view | Read (opens Reader + `POST /book/event view`), Download (+`download` event), like/bookmark (`book_likes`, `bookmarks`), review (`book_reviews`), report (`reports`) |
| **Reader** `#/read/:id` | pdf.js on `file_url`; resume from `reading_progress.last_page` | save page: `POST /book/event {action:'read', last_page}` debounced 5s + on exit |
| **Demand** `#/demand` | `rpc('top_requests',{p_status,p_sort,p_category_id,p_limit,p_offset})` | vote = insert `request_votes`, unvote = delete; optimistic update with rollback on error; "নতুন বই চান" sheet inserts `book_requests {title, author, category_id, note}` (map DB error messages to toasts). Top card shows "সবার উপরে" badge; fulfilled shows "বই যোগ হয়েছে" + link |
| **Upload** `#/upload` | `categories` tree, `tags` | flow in `e-bookBd-AI-docs.md` §5; fields: file, title, author, category_id, tag_ids(≤5), description, rights checkbox; progress bar; success → "অনুমোদনের অপেক্ষায়" |
| **Library** `#/library` | `my_continue_reading`, `my_bookmarks`, own `collections`, `history` | remove/clear |
| **Notifications** `#/notifications` | `notifications` own, newest first | mark read |
| **Profile** `#/profile` | `profiles` own | edit display_name/bio/avatar (bucket `avatars/<uid>/…`), theme toggle saved to `preferences` |
| **Auth** `#/login` | `supabase.auth` email+password | sign up, sign in, sign out |
| **Admin: Categories** `#/admin/categories` | `from('categories')` all (staff sees inactive) | create/rename/move (change `parent_id`)/reorder (`sort_order`)/deactivate (`is_active=false`), `kind` select; show DB error text on cycle/depth |
| **Admin: Approvals** `#/admin/approvals` | `books` where `status='pending'` | `POST /admin/approve`, `/admin/reject` (reason required); preview via file_url |
| **Admin: Requests** `#/admin/requests` | `rpc('top_requests')` + rejected via table | `rpc('fulfill_request',{p_request,p_book})` (pick book via search), `rpc('reject_request',{p_request,p_reason})` |
| **Admin: Users & Settings** `#/admin/users`, `#/admin/settings` | `profiles`, `rpc('admin_stats')`, `site_settings` | `rpc('ban_user')`, `unban_user`, `set_user_role`; toggle settings |

Admin routes render only if `profiles.role` is `admin` (all) or `moderator` (Approvals, Requests, reports). Hide, but rely on RLS for real security.

## 5. Components (build first, in this order)
Button, IconButton, Chip, Input, TextArea, Select, Switch, Card, BookCard (2:3 cover placeholder from title initial when `cover_url` empty), VoteButton (52×64, up-arrow + Bengali count, filled when `i_voted`), CategoryTree (indented, collapsible), BottomNav (হোম, খোঁজ, চাহিদা, প্রোফাইল) + top bar, Sheet/Modal (focus trap), Toast, Skeleton, EmptyState, ErrorState, ProgressBar, Rating, DataTable (admin, scrolls inside its box).

## 6. Copy (use these exact Bengali strings where listed)
- Demand title: "বইয়ের চাহিদা"; sub: "যে বই দরকার তার জন্য ভোট দিন। বেশি ভোট পাওয়া বই আগে যোগ করা হয়।"; buttons: "নতুন বই চান", "ভোট দিন", "ভোট তুলে নিন".
- Upload success: "বইটি জমা হয়েছে। অনুমোদনের পর সাইটে দেখা যাবে।"
- Empty library: "এখনো কোনো বই সংরক্ষণ করা হয়নি।"
- Numbers: render with `Intl.NumberFormat('bn-BD')`.

## 7. Milestones (deliver one per reply; each as complete runnable files)
1. **M1:** project scaffold, tokens, components, router, auth (login/signup/logout), session handling, layout with BottomNav.
2. **M2:** Home, Browse, Book detail, Reader (+ events).
3. **M3:** Demand & voting (list, vote, new request).
4. **M4:** Upload flow.
5. **M5:** Library, Notifications, Profile.
6. **M6:** Admin (Categories, Approvals, Requests, Users & Settings).

**Acceptance for every milestone:** works at 360px and 1280px; keyboard operable; all five data states; no secrets in code; Bengali strings in one `strings.ts`; ends with the self-check from `UI-custom-instructions.md` §12.

## 8. Reply format
State assumptions in ≤3 lines, list the files created, then the self-check. Do not ask questions unless blocked.
