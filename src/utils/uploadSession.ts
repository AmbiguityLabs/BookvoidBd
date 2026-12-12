/**
 * Persistent Resumable Upload Session Store (PDFGate v4.9.1)
 * Saves multipart/single upload plan, signed session token, session_exp,
 * and completed part ETags in localStorage keyed by file fingerprint
 * (`name::size::lastModified`) so interrupted uploads can resume across
 * network drops, tab refreshes, or phone restarts.
 */

import type { UploadPlan } from '../types';

const STORAGE_KEY = 'ebookbd_resumable_uploads_v1';
const SAFETY_BUFFER_SEC = 90; // Avoid resuming a session about to expire

export interface SavedUploadSession {
  fingerprint: string;
  fileName: string;
  fileSize: number;
  lastModified: number;
  sha256: string;
  token: string;
  session_exp: number; // Unix seconds
  plan: UploadPlan;
  etags: Record<number, string>;
  meta: {
    title: string;
    author: string;
    authorBio?: string;
    category: string;
    language?: string;
    tags?: string[];
    description?: string;
    coverPublicUrl?: string;
    isPrivate?: boolean;
  };
  savedAt: number;
}

export function getFileFingerprint(file: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

function readAllRaw(): Record<string, SavedUploadSession> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllRaw(map: Record<string, SavedUploadSession>): void {
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch (err) {
    console.warn('[UploadSession] Could not persist resumable state:', err);
  }
}

function isSessionValid(session: SavedUploadSession): boolean {
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.session_exp && session.session_exp <= nowSec + SAFETY_BUFFER_SEC) {
    return false;
  }
  if (
    (session.plan.mode === 'multi' || session.plan.mode === 'single') &&
    session.plan.pexp &&
    session.plan.pexp <= nowSec + SAFETY_BUFFER_SEC
  ) {
    return false;
  }
  return true;
}

export function listActiveUploadSessions(): SavedUploadSession[] {
  const map = readAllRaw();
  const valid: SavedUploadSession[] = [];
  let mutated = false;

  for (const [k, s] of Object.entries(map)) {
    if (s && isSessionValid(s)) {
      valid.push(s);
    } else {
      delete map[k];
      mutated = true;
    }
  }

  if (mutated) writeAllRaw(map);
  return valid.sort((a, b) => b.savedAt - a.savedAt);
}

export function findUploadSession(file: File): SavedUploadSession | null {
  const fp = getFileFingerprint(file);
  const sessions = listActiveUploadSessions();
  return sessions.find((s) => s.fingerprint === fp) || null;
}

export function saveUploadSession(session: SavedUploadSession): void {
  const map = readAllRaw();
  map[session.fingerprint] = {
    ...session,
    savedAt: Date.now(),
  };
  writeAllRaw(map);
}

export function recordUploadedPartEtag(
  fingerprint: string,
  partIndex: number,
  etag: string
): void {
  const map = readAllRaw();
  const existing = map[fingerprint];
  if (!existing) return;
  existing.etags = {
    ...(existing.etags || {}),
    [partIndex]: etag,
  };
  existing.savedAt = Date.now();
  map[fingerprint] = existing;
  writeAllRaw(map);
}

export function removeUploadSession(fingerprint: string): void {
  const map = readAllRaw();
  if (fingerprint in map) {
    delete map[fingerprint];
    writeAllRaw(map);
  }
}

export function getSessionPartStats(session: SavedUploadSession): {
  completed: number;
  total: number;
  percent: number;
} {
  if (session.plan.mode === 'multi') {
    const total = session.plan.urls.length;
    const completed = Object.keys(session.etags || {}).length;
    const percent = total > 0 ? Math.min(99, Math.round((completed / total) * 100)) : 0;
    return { completed, total, percent };
  }
  if (session.plan.mode === 'single') {
    const completed = session.etags?.[0] ? 1 : 0;
    return { completed, total: 1, percent: completed ? 99 : 0 };
  }
  return { completed: 1, total: 1, percent: 100 };
}
