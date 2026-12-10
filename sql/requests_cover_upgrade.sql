-- e-bookBd Optional Schema Upgrade: Request Cover Photos
-- Idempotent SQL script (run in Supabase SQL Editor for native DB cover_url support on book_requests).
-- The frontend also supports automatic cover URL hydration before migration.

alter table public.book_requests
  add column if not exists cover_url text;

create index if not exists idx_book_requests_status_votes
  on public.book_requests (status, vote_count desc, created_at desc);
