/**
 * Cloudflare Turnstile Helper (Invisible Mode)
 * Sitekey: import.meta.env.VITE_TURNSTILE_SITEKEY || '0x4AAAAAAFn18Pcbur-M0UOb'
 * Obtains a fresh Turnstile verification token before each ticket request.
 */

import { WorkerApiError } from '../api/worker';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          size?: 'normal' | 'compact' | 'invisible' | 'flexible';
          callback?: (token: string) => void;
          'error-callback'?: (errorCode: string) => void;
          'expired-callback'?: () => void;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          [key: string]: any;
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
      execute: (container?: string | HTMLElement, options?: any) => void;
    };
  }
}

const TURNSTILE_SITEKEY =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_TURNSTILE_SITEKEY) ||
  '0x4AAAAAAFn18Pcbur-M0UOb';

let scriptLoadingPromise: Promise<void> | null = null;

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
    // Check if already in DOM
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
      console.warn('Cloudflare Turnstile script load issue.');
      resolve();
    };

    document.head.appendChild(script);
  });

  return scriptLoadingPromise;
}

function getTurnstileContainer(): HTMLElement {
  let el = document.getElementById('cf-turnstile-wrapper');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cf-turnstile-wrapper';
    el.style.position = 'fixed';
    el.style.bottom = '16px';
    el.style.right = '16px';
    el.style.zIndex = '999999';
    document.body.appendChild(el);
  }
  return el;
}

let turnstileQueue: Promise<void> = Promise.resolve();

/**
 * Acquire a fresh Turnstile verification token in invisible mode.
 * Serialized so concurrent/restarted mounts never wipe an active widget container.
 */
export function getTurnstileToken(
  action: 'download' | 'read' | 'upload' = 'download',
  sitekeyOverride?: string,
  signal?: AbortSignal
): Promise<string> {
  if (typeof window === 'undefined') return Promise.resolve('');
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  const run = async (): Promise<string> => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    await ensureTurnstileLoaded();
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (!window.turnstile) {
      throw new WorkerApiError(403, 'টার্নস্টাইল স্ক্রিপ্ট লোড করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।');
    }

    const activeSitekey = (sitekeyOverride && sitekeyOverride.trim()) || TURNSTILE_SITEKEY;
    const container = getTurnstileContainer();

    return new Promise<string>((resolve, reject) => {
      const turnstile = window.turnstile;
      if (!turnstile) {
        reject(new WorkerApiError(403, 'টার্নস্টাইল ভেরিফিকেশন সিস্টেম প্রস্তুত নয়।'));
        return;
      }

      let widgetId: string | null = null;
      let isSettled = false;

      const onAbort = () => {
        if (!isSettled) {
          isSettled = true;
          clearTimeout(timer);
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        }
      };

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        if (widgetId && window.turnstile) {
          try {
            window.turnstile.remove(widgetId);
          } catch {}
        }
        container.innerHTML = '';
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      // 15s timeout in case interactive challenge is shown to the user
      const timer = setTimeout(() => {
        if (!isSettled) {
          isSettled = true;
          cleanup();
          reject(new WorkerApiError(403, 'ভেরিফিকেশন সময় শেষ হয়ে গেছে, অনুগ্রহ করে আবার চেষ্টা করুন।'));
        }
      }, 15000);

      try {
        widgetId = turnstile.render(container, {
          sitekey: activeSitekey,
          size: 'invisible',
          action,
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
              console.warn('Turnstile challenge returned code:', code);
              let message = 'ভেরিফিকেশন ব্যর্থ হয়েছে (Turnstile), আবার চেষ্টা করুন।';
              if (code === '110200') {
                message = 'টার্নস্টাইলে এই ডোমেইনটি অনুমোদিত নয় (Error 110200)। Cloudflare ড্যাশবোর্ডে ডোমেইনটি যোগ করুন।';
              }
              reject(new WorkerApiError(403, message));
            }
          },
          'expired-callback': () => {
            if (widgetId && window.turnstile) {
              try {
                window.turnstile.reset(widgetId);
              } catch {}
            }
          },
        });
      } catch (err: any) {
        if (!isSettled) {
          isSettled = true;
          clearTimeout(timer);
          cleanup();
          reject(new WorkerApiError(403, 'নিরাপত্তা যাচাই সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'));
        }
      }
    });
  };

  const result = turnstileQueue.then(run, run);
  turnstileQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}
