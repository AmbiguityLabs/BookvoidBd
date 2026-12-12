/**
 * OpenShelf Type Definitions
 */

export type UserRole = 'user' | 'moderator' | 'admin';

export type PaletteTheme = 'indigo' | 'crimson' | 'amber' | 'teal' | 'cobalt' | 'plum';
export type FontScaleMode = 'compact' | 'default' | 'comfortable';
export type CornerStyleMode = 'sharp' | 'balanced' | 'rounded';
export type SurfaceStyleMode = 'glass' | 'solid';

export interface UserPreferences {
  theme?: 'light' | 'dark' | 'system';
  palette?: PaletteTheme;
  bengali_digits?: boolean;
  notifications_enabled?: boolean;
  font_size?: number; // reader font size
  banner_url?: string | null;
  author_photo_url?: string | null;
  use_avatar_as_author?: boolean;
  show_nav_labels?: boolean;
  auto_hide_nav?: boolean;
  font_scale?: FontScaleMode;
  corner_style?: CornerStyleMode;
  surface_style?: SurfaceStyleMode;
  reduce_motion?: boolean;
}

export interface Profile {
  id: string;
  email?: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  banner_url?: string | null;
  bio: string | null;
  role: UserRole;
  banned: boolean;
  banned_reason?: string | null;
  banned_at?: string | null;
  preferences: UserPreferences;
  created_at: string;
}

export type BookStatus = 'pending' | 'approved' | 'rejected' | 'removed';

export interface Book {
  id: string;
  title: string;
  author: string;
  category: string; // matches categories.name
  category_id?: number | null;
  description: string | null;
  language: string; // 'bn', 'en', etc.
  pages: number | null;
  size_bytes: number;
  sha256: string;
  file_url: string;
  cover_url: string | null;
  status: BookStatus;
  reject_reason: string | null;
  uploader_id: string;
  is_featured: boolean;
  featured_order: number | null;
  is_private?: boolean;
  view_count: number;
  download_count: number;
  like_count: number;
  bookmark_count: number;
  rating_count: number;
  rating_avg: number;
  tags?: string[];
  published_year?: number | null;
  published_date?: string | null;
  edition_number?: number | null;
  edition_label?: string | null;
  parent_book_id?: string | null;
  work_group_id?: string | null;
  author_avatar_url?: string | null;
  created_at: string;
  updated_at?: string;
  approved_at?: string | null;
}

export interface BookArchiveMetaUpdate {
  cover_url?: string | null;
  published_year?: number | null;
  published_date?: string | null;
  edition_number?: number | null;
  edition_label?: string | null;
  parent_book_id?: string | null;
  work_group_id?: string | null;
  author_avatar_url?: string | null;
}

export interface AuthorSummary {
  name: string;
  slug: string;
  avatar_url: string | null;
  bio?: string | null;
  book_count: number;
  total_downloads: number;
  total_views: number;
  avg_rating: number;
  earliest_year: number | null;
  latest_year: number | null;
  latest_upload_at: string;
  preview_covers: Array<{ book_id: string; title: string; cover_url: string | null }>;
  categories: string[];
  books?: Book[];
}

export interface Category {
  id?: number;
  name: string;
  slug: string;
  description: string | null;
  parent_id?: number | null;
  kind?: 'general' | 'level' | 'admission' | 'exam' | 'topic';
  sort_order: number;
  is_active: boolean;
  book_count?: number;
  total_book_count?: number;
  depth?: number;
}

export interface Tag {
  id?: number;
  name: string;
  slug: string;
  kind?: 'general' | 'subject' | 'topic' | 'exam';
}

export interface ReadingProgress {
  user_id: string;
  book_id: string;
  last_page: number;
  updated_at: string;
  book?: Book;
}

export interface ContinueReadingItem {
  book_id: string;
  last_page: number;
  updated_at: string;
  title: string;
  author: string;
  pages: number | null;
  cover_url: string | null;
  file_url: string;
  category: string;
}

export interface Bookmark {
  user_id: string;
  book_id: string;
  note: string | null;
  created_at: string;
  book?: Book;
}

export type PageMarkType = 'bookmark' | 'highlight';
export type PageMarkColor = 'amber' | 'emerald' | 'sky' | 'rose';

export type PdfAnnotationKind =
  | 'highlight'
  | 'stroke'
  | 'shape'
  | 'text'
  | 'sticky'
  | 'signature';

export type PenStyle = 'pen' | 'fountain' | 'pencil' | 'marker' | 'crayon';

export type ShapeKind =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'rect'
  | 'rounded-rect'
  | 'circle'
  | 'triangle'
  | 'star'
  | 'callout';

export type NormalizedPoint = [number, number];

export interface NormalizedRect {
  /** Normalized horizontal offset (0..1) in unrotated rotation=0 base page coordinates */
  x: number;
  /** Normalized vertical offset (0..1) in unrotated rotation=0 base page coordinates */
  y: number;
  /** Normalized width (0..1) in unrotated rotation=0 base page coordinates */
  w: number;
  /** Normalized height (0..1) in unrotated rotation=0 base page coordinates */
  h: number;
  /** Rich vector annotation payload persisted inside page_marks.rect JSONB */
  v?: 2;
  kind?: PdfAnnotationKind;
  pen?: PenStyle;
  shape?: ShapeKind;
  hex?: string;
  opacity?: number;
  strokeW?: number;
  filled?: boolean;
  points?: NormalizedPoint[];
  paths?: NormalizedPoint[][];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  /** Annotation surface: directly on PDF page or on companion Teacher Notebook sheet */
  surface?: 'page' | 'notebook';
  text?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
}

export interface PageMark {
  id: string;
  user_id: string;
  book_id: string;
  page_number: number;
  mark_type: PageMarkType;
  color: PageMarkColor;
  note: string | null;
  rect: NormalizedRect | null;
  created_at: string;
  updated_at: string;
}

export interface BookReview {
  id: string;
  book_id: string;
  user_id: string;
  rating: number; // 1 - 5
  body: string | null;
  status: 'visible' | 'hidden';
  created_at: string;
  author_name?: string;
  author_avatar?: string | null;
}

export interface HistoryItem {
  id: string;
  user_id: string;
  book_id: string;
  action: 'view' | 'download' | 'read';
  created_at: string;
  book?: Book;
}

export type CollectionKind = 'somogro' | 'series' | 'curated' | 'reading_list';
export type CollectionAccentTone = 'evergreen' | 'rust' | 'indigo' | 'amber' | 'crimson';

export interface CollectionPreviewBook {
  book_id: string;
  title: string;
  author: string;
  cover_url: string | null;
  category?: string;
}

export interface CollectionBookItem {
  collection_id: string;
  book_id: string;
  position: number;
  volume_label?: string | null;
  curator_note?: string | null;
  added_at: string;
  book: Book;
}

export interface BookCollection {
  id: string;
  owner_id: string;
  user_id?: string; // legacy alias
  slug?: string | null;
  name: string;
  title?: string; // legacy alias
  description: string | null;
  kind: CollectionKind;
  author_focus?: string | null;
  cover_url?: string | null;
  accent_tone?: CollectionAccentTone;
  is_public: boolean;
  is_featured?: boolean;
  featured_order?: number | null;
  profile_pinned?: boolean;
  profile_order?: number;
  book_count: number;
  save_count: number;
  view_count?: number;
  created_at: string;
  updated_at?: string;
  owner_name?: string | null;
  owner_username?: string | null;
  owner_avatar?: string | null;
  i_saved?: boolean;
  preview_covers?: CollectionPreviewBook[];
  items?: CollectionBookItem[];
  books?: Book[];
  isSamplePreview?: boolean;
}

export interface ReaderPlaylistContext {
  collection: BookCollection;
  items: CollectionBookItem[];
  currentIndex: number;
}

export type ReportTargetType = 'book' | 'review' | 'user' | 'collection';
export type ReportReason = 'copyright' | 'inappropriate' | 'broken_file' | 'spam' | 'other';

export interface Report {
  id: string;
  reporter_id: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: ReportReason;
  details: string | null;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'warning' | 'success';
  starts_at: string;
  ends_at: string | null;
}

export interface SiteSettings {
  site_name: string;
  site_logo_url?: string | null;
  site_tagline?: string | null;
  site_hide_title?: boolean;
  maintenance_mode: boolean;
  registration_open: boolean;
  uploads_enabled: boolean;
  reviews_enabled: boolean;
  max_upload_mb: number;
  daily_jobs_per_user: number;
}

export interface UploadPlanSingle {
  mode: 'single';
  url: string;
  headers?: Record<string, string>;
  // Worker proxy fields (issued by /upload/init)
  canProxy?: boolean;
  psig?: string;
  pexp?: number;
  proxyMax?: number;
}

export interface UploadPlanMulti {
  mode: 'multi';
  chunk: number;
  urls: string[];
  // Worker proxy fields (issued by /upload/init)
  canProxy?: boolean;
  psigs?: string[];
  pexp?: number;
  proxyMax?: number;
}

export interface UploadPlanExists {
  mode: 'exists';
}

export type UploadPlan = UploadPlanSingle | UploadPlanMulti | UploadPlanExists;

export interface UploadInitResponse {
  token: string;
  session_exp?: number;
  plan: UploadPlan;
}

export interface AppConfig {
  ok: boolean;
  version: string;
  max_upload_mb: number;
  proxy_max_mb: number;
  allow_anon: boolean;
  edge_cache: boolean;
  device_cache_sec: number;
  turnstile_sitekey: string;
  turnstile_download: boolean;
  turnstile_upload: boolean;
  resumable: {
    upload_ttl_sec: number;
    download_ttl_sec: number;
  };
  read: {
    strict_range: boolean;
    max_chunk_mb: number;
    ticket_ttl_sec: number;
  };
  quotas: {
    dl_per_day: number;
    view_per_day: number;
    uploads_per_user_day: number;
    max_pending: number;
  };
  embed: {
    enabled: boolean;
    guest_ready: boolean;
  };
}

export interface UserQuota {
  ok: boolean;
  user_id: string;
  role: UserRole;
  banned: boolean;
  unlimited: boolean;
  downloads: { used: number; limit: number };
  views: { used: number; limit: number };
  uploads: { used: number; limit: number };
  pending: { count: number; limit: number };
}

export interface PdfTicketResponse {
  ok?: boolean;
  scope?: 'read' | 'download';
  book_id?: string;
  title?: string;
  author?: string;
  size_bytes?: number;
  sha256?: string;
  last_page?: number;
  read_strict?: boolean;
  max_chunk_bytes?: number;
  device_cache_sec?: number;
  exp?: number;
  token?: string;
  url: string;
}

export interface UploadCompleteResponse {
  ok: boolean;
  book_id: string;
  status: BookStatus;
  is_private?: boolean;
  repo: string;
  path: string;
  size: number;
  sha256: string;
  name: string;
  meta: {
    title: string;
    author: string;
    category: string;
    description: string;
  };
  url: string;
}

export interface AdminStats {
  total_books: number;
  approved_books: number;
  pending_books: number;
  total_users: number;
  total_views: number;
  total_downloads: number;
  total_reports: number;
}

export interface BookRequest {
  id: string;
  user_id?: string;
  title: string;
  author: string;
  category_id?: number | null;
  category_name?: string | null;
  category?: string | null;
  note?: string | null;
  cover_url?: string | null;
  status: 'open' | 'fulfilled' | 'rejected';
  fulfilled_book_id?: string | null;
  fulfilled_book?: Book | null;
  reject_reason?: string | null;
  vote_count: number;
  i_voted?: boolean;
  requester_name?: string | null;
  created_at: string;
}

