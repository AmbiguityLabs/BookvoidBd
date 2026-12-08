/**
 * Cloudflare Turnstile Helper
 * - Uses dynamic sitekey from /app/config (fallback to VITE_TURNSTILE_SITEKEY)
 * - Single-flight serialized execution so rapid double-clicks never stack widgets
 * - Invisible by default; reveals a calm centered interactive sheet ONLY if Cloudflare requires human input
 * - Supports AbortSignal so cancelling an operation aborts verification cleanly
 */

import { WorkerApiError } from '../api/errors';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          size?: 'normal' | 'compact' | 'invisible' | 'flexible';
          appearance?: 'always' | 'execute' | 'interaction-only';
          callback?: (token: string) => void;
          'error-callback'?: (errorCode: string) => void;
          'expired-callback'?: () => void;
          'before-interactive-callback'?: () => void;
          'after-interactive-callback'?: () => void;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          [key: string]: unknown;
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
      execute: (container?: string | HTMLElement, options?: unknown) => void;
    };
  }
}

const FALLBACK_TURNSTILE_SITEKEY =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_TURNSTILE_SITEKEY) ||
  '0x4AAAAAAFn18Pcbur-M0UOb';

let scriptLoadingPromise: Promise<void> | null = null;
let challengeQueue: Promise<unknown> = Promise.resolve();

/**
 * Ensures the Cloudflare Turnstile script is loaded in the DOM
 */
export function ensureTurnstileLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();

  if (window.turnstile) {
    return Promise.resolve();
  }

  if (scriptLoadingPromise) {
    return scriptLoadingPromise;
  }

  scriptLoadingPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector('script[src*="turnstile"]');
    if (existing) {
      const checkInterval = setInterval(() => {
        if (window.turnstile) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 50);
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve();
      }, 5000);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;

    script.onload = () => {
      const checkInterval = setInterval(() => {
        if (window.turnstile) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 50);
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve();
      }, 4000);
    };

    script.onerror = () => {
      scriptLoadingPromise = null;
      resolve();
    };

    document.head.appendChild(script);
  });

  return scriptLoadingPromise;
}

function getTurnstileContainer(): { overlay: HTMLElement; mount: HTMLElement } {
  let overlay = document.getElementById('cf-turnstile-wrapper');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'cf-turnstile-wrapper';
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.zIndex = '999999';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.padding = '16px';
    overlay.style.background = 'rgba(10, 11, 13, 0.42)';
    overlay.style.backdropFilter = 'blur(4px)';
    overlay.style.opacity = '0';
    overlay.style.pointerEvents = 'none';
    overlay.style.transition = 'opacity 180ms ease-out';

    const card = document.createElement('div');
    card.id = 'cf-turnstile-card';
    card.style.background = 'var(--surface, #ffffff)';
    card.style.color = 'var(--ink, #18181b)';
    card.style.border = '1px solid var(--line, #e5e2da)';
    card.style.borderRadius = '16px';
    card.style.padding = '20px';
    card.style.boxShadow = '0 20px 44px -12px rgba(0, 0, 0, 0.25)';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.alignItems = 'center';
    card.style.gap = '10px';
    card.style.maxWidth = '360px';

    const label = document.createElement('p');
    label.textContent = 'নিরাপত্তা যাচাই সম্পন্ন করুন';
    label.style.margin = '0';
    label.style.fontSize = '13px';
    label.style.fontWeight = '600';

    const mount = document.createElement('div');
    mount.id = 'cf-turnstile-mount';

    card.appendChild(label);
    card.appendChild(mount);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  const mount = (overlay.querySelector('#cf-turnstile-mount') as HTMLElement) || overlay;
  return { overlay, mount };
}

function setInteractiveVisibility(overlay: HTMLElement, visible: boolean) {
  overlay.style.opacity = visible ? '1' : '0';
  overlay.style.pointerEvents = visible ? 'auto' : 'none';
}

export interface TurnstileOptions {
  sitekey?: string | null;
  signal?: AbortSignal;
}

async function executeChallenge(
  action: 'download' | 'read' | 'upload',
  options: TurnstileOptions = {}
): Promise<string> {
  if (typeof window === 'undefined') return '';
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  await ensureTurnstileLoaded();

  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const turnstile = window.turnstile;
  if (!turnstile) {
    throw new WorkerApiError(403, 'টার্নস্টাইল স্ক্রিপ্ট লোড করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।');
  }

  const resolvedSitekey = (options.sitekey || '').trim() || FALLBACK_TURNSTILE_SITEKEY;
  const { overlay, mount } = getTurnstileContainer();
  setInteractiveVisibility(overlay, false);

  const isDark = document.documentElement.classList.contains('dark');

  return new Promise<string>((resolve, reject) => {
    let widgetId: string | null = null;
    let isSettled = false;

    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort);
      setInteractiveVisibility(overlay, false);
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore cleanup failures
        }
      }
      mount.innerHTML = '';
    };

    const onAbort = () => {
      if (!isSettled) {
        isSettled = true;
        clearTimeout(timer);
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      }
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      if (!isSettled) {
        isSettled = true;
        cleanup();
        reject(new WorkerApiError(403, 'ভেরিফিকেশন সময় শেষ হয়ে গেছে, অনুগ্রহ করে আবার চেষ্টা করুন।'));
      }
    }, 20000);

    try {
      widgetId = turnstile.render(mount, {
        sitekey: resolvedSitekey,
        size: 'invisible',
        appearance: 'interaction-only',
        theme: isDark ? 'dark' : 'light',
        action,
        'before-interactive-callback': () => {
          if (!isSettled) {
            setInteractiveVisibility(overlay, true);
          }
        },
        'after-interactive-callback': () => {
          setInteractiveVisibility(overlay, false);
        },
        callback: (token: string) => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            cleanup();
            resolve(token);
          }
        },
        'error-callback': (code: string) => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            cleanup();
            let message = 'ভেরিফিকেশন ব্যর্থ হয়েছে (Turnstile), আবার চেষ্টা করুন।';
            if (code === '110200') {
              message = 'টার্নস্টাইলে এই ডোমেইনটি অনুমোদিত নয় (Error 110200)। Cloudflare ড্যাশবোর্ডে ডোমেইনটি যোগ করুন।';
            }
            reject(new WorkerApiError(403, message));
          }
        },
        'expired-callback': () => {
          if (!isSettled && widgetId && window.turnstile) {
            try {
              window.turnstile.reset(widgetId);
            } catch {
              // ignore
            }
          }
        },
      });
    } catch (err: any) {
      if (!isSettled) {
        isSettled = true;
        clearTimeout(timer);
        cleanup();
        reject(new WorkerApiError(403, err?.message || 'টার্নস্টাইল ভেরিফিকেশনে ত্রুটি ঘটেছে।'));
      }
    }
  });
}

/**
 * Acquire a Turnstile verification token serialized through a single-flight queue.
 */
export function getTurnstileToken(
  action: 'download' | 'read' | 'upload' = 'download',
  options?: TurnstileOptions
): Promise<string> {
  const run = challengeQueue.then(
    () => executeChallenge(action, options),
    () => executeChallenge(action, options)
  );
  challengeQueue = run.catch(() => undefined);
  return run;
}
