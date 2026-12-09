/**
 * Centralized Bilingual User-Friendly Error Sanitizer
 * Converts raw technical, JS syntax, HTTP, Worker, and SQL/PostgREST errors
 * into clear, calm Bengali or English messages without exposing internals.
 */

export type AppLang = 'bn' | 'en';

const TECHNICAL_NOISE_RE =
  /(syntaxerror|typeerror|referenceerror|rangeerror|unexpected token|unexpected end of json|json\.parse|is not valid json|cannot read propert|cannot set propert|undefined is not|null is not|pgrst\d*|sqlstate|postgresql|postgres|supabase|cloudflare|hugging\s*face|worker|cors|econnrefused|enotfound|etimedout|err_network|invalid input syntax|violates|constraint|relation\s+"|column\s+"|schema cache|row-level security|stack trace|\.tsx?:|\.jsx?:|internal server error|bad gateway|gateway timeout)/i;

const AUTH_CREDENTIAL_RE = /(invalid login credentials|invalid_credentials|user not found)/i;
const EMAIL_UNCONFIRMED_RE = /(email not confirmed|email_not_confirmed)/i;
const ALREADY_EXISTS_AUTH_RE = /(already registered|already exists|duplicate|23505|unique)/i;
const WEAK_PASSWORD_RE = /(password should be at least|weak_password)/i;
const INVALID_EMAIL_RE = /(invalid email|unable to validate email|invalid format)/i;
const SESSION_EXPIRED_RE = /(jwt|session.*expired|token.*expired|not authenticated|unauthorized|invalid claim)/i;
const PERMISSION_RE = /(permission denied|not allowed|forbidden|row-level security|42501)/i;
const RATE_LIMIT_RE = /(rate limit|too many requests|quota|limit exceeded|p0001)/i;
const NETWORK_RE = /(failed to fetch|load failed|networkerror|network request failed|network error|internet|offline|timed?\s*out|timeout|aborted)/i;
const NOT_FOUND_RE = /(not found|could not find|pgrst116|does not exist)/i;

export function getActiveLang(): AppLang {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem('ebookbd_lang');
      if (saved === 'en' || saved === 'bn') return saved;
    } catch {}
  }
  return 'bn';
}

function defaultFallback(lang: AppLang): string {
  return lang === 'bn'
    ? 'কাজটি সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
    : 'Something went wrong. Please try again in a moment.';
}

/**
 * Checks whether an error detail string is already a clean, human-readable message
 * safe to show to end users (e.g. a localized business message from our API).
 */
export function sanitizeReadableDetail(detail: unknown, lang: AppLang): string | null {
  if (typeof detail !== 'string') return null;
  const trimmed = detail.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length > 220) return null;
  if (TECHNICAL_NOISE_RE.test(trimmed)) return null;
  // Reject raw HTTP-status-only or stack-like lines
  if (/^\s*(error|err|status)\s*[:=]/i.test(trimmed)) return null;
  if (/\bat\s+[a-z0-9_$.]+\s*\(/i.test(trimmed)) return null;

  // If caller is Bengali and message looks like raw English technical prose, avoid leaking
  if (lang === 'bn' && !/[\u0980-\u09FF]/.test(trimmed)) {
    // Allow short friendly English only if language is 'en'
    return null;
  }
  return trimmed;
}

/**
 * Converts any thrown error (Error, Supabase PostgrestError, WorkerApiError, string, unknown)
 * into a safe, concise, bilingual user-facing message.
 */
export function toUserFriendlyError(
  err: unknown,
  lang: AppLang = getActiveLang(),
  fallback?: string
): string {
  const safeFallback = fallback || defaultFallback(lang);

  // Offline check first
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। সংযোগ ঠিক করে আবার চেষ্টা করুন।'
      : 'You appear to be offline. Check your connection and try again.';
  }

  const anyErr = err as Record<string, any> | null | undefined;
  const status = Number(anyErr?.status || anyErr?.statusCode || 0);
  const code = String(anyErr?.code || '');
  const rawDetail = typeof anyErr?.detail === 'string' ? anyErr.detail : '';
  const rawMessage =
    typeof err === 'string'
      ? err
      : typeof anyErr?.message === 'string'
      ? anyErr.message
      : '';
  const combined = `${code} ${rawDetail} ${rawMessage}`.trim();

  // 1. User-cancelled actions
  if (anyErr?.name === 'AbortError') {
    return lang === 'bn' ? 'কাজটি বাতিল করা হয়েছে।' : 'Action was cancelled.';
  }

  // 2. Network / timeout
  if (status === 0 && NETWORK_RE.test(combined)) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
      : 'Please check your internet connection and try again.';
  }
  if (NETWORK_RE.test(rawMessage)) {
    return lang === 'bn'
      ? 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।'
      : 'Could not reach the server. Please try again shortly.';
  }

  // 3. Explicit HTTP status mapping
  if (status === 401 || SESSION_EXPIRED_RE.test(combined)) {
    return lang === 'bn'
      ? 'আপনার লগইন সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সাইন ইন করুন।'
      : 'Your session has expired. Please sign in again.';
  }
  if (status === 403 || code === '42501' || PERMISSION_RE.test(combined)) {
    return lang === 'bn'
      ? 'এই কাজটি করার অনুমতি আপনার নেই।'
      : 'You do not have permission to perform this action.';
  }
  if (status === 409 || code === '23505') {
    return lang === 'bn'
      ? 'এই তথ্যটি ইতিমধ্যেই সংরক্ষিত রয়েছে।'
      : 'This item already exists.';
  }
  if (status === 410) {
    return lang === 'bn'
      ? 'সেশন বা লিংকের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      : 'Your session expired. Please try again.';
  }
  if (status === 413) {
    return lang === 'bn'
      ? 'ফাইলের আকার নির্ধারিত সীমার চেয়ে বেশি।'
      : 'The file exceeds the maximum allowed size.';
  }
  if (status === 415 || status === 422) {
    return lang === 'bn'
      ? 'ফাইলটি সঠিক ফরম্যাটে নেই বা ক্ষতিগ্রস্ত হতে পারে।'
      : 'The file format is unsupported or appears damaged.';
  }
  if (status === 429 || code === 'P0001' || RATE_LIMIT_RE.test(combined)) {
    return lang === 'bn'
      ? 'দৈনিক সীমা বা অনুমোদিত চেষ্টার সংখ্যা পূর্ণ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।'
      : 'Daily limit or rate limit reached. Please try again later.';
  }
  if (status === 404 || code === 'PGRST116') {
    return lang === 'bn'
      ? 'কাঙ্ক্ষিত তথ্যটি খুঁজে পাওয়া যায়নি।'
      : 'The requested item could not be found.';
  }
  if (status >= 500) {
    return lang === 'bn'
      ? 'সার্ভারে সাময়িক সমস্যা দেখা দিয়েছে। অনুগ্রহ করে একটু পর চেষ্টা করুন।'
      : 'Temporary server issue. Please try again shortly.';
  }

  // 4. Auth-specific error matching
  if (AUTH_CREDENTIAL_RE.test(combined)) {
    return lang === 'bn'
      ? 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।'
      : 'Incorrect email or password.';
  }
  if (EMAIL_UNCONFIRMED_RE.test(combined)) {
    return lang === 'bn'
      ? 'আপনার ইমেইল ঠিকানা এখনো যাচাই করা হয়নি। ইনবক্স দেখুন।'
      : 'Your email is not verified yet. Please check your inbox.';
  }
  if (WEAK_PASSWORD_RE.test(combined)) {
    return lang === 'bn'
      ? 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।'
      : 'Password must be at least 6 characters long.';
  }
  if (INVALID_EMAIL_RE.test(combined)) {
    return lang === 'bn'
      ? 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন।'
      : 'Please enter a valid email address.';
  }
  if (ALREADY_EXISTS_AUTH_RE.test(combined)) {
    return lang === 'bn'
      ? 'এই তথ্যটি ইতিমধ্যেই ব্যবহৃত হয়েছে।'
      : 'This record already exists.';
  }
  if (NOT_FOUND_RE.test(combined) && !TECHNICAL_NOISE_RE.test(combined)) {
    return lang === 'bn'
      ? 'তথ্যটি খুঁজে পাওয়া যায়নি।'
      : 'Could not find the requested item.';
  }

  // 5. Preserve intentionally clean human detail/message (e.g., Worker localized response)
  const cleanDetail = sanitizeReadableDetail(rawDetail, lang);
  if (cleanDetail) return cleanDetail;

  const cleanMessage = sanitizeReadableDetail(rawMessage, lang);
  if (cleanMessage) return cleanMessage;

  return safeFallback;
}
