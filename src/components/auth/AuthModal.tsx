/**
 * Auth Modal Component for e-bookBd
 * Real Supabase Sign In & Sign Up
 * Fully accessible, mobile-first, bilingual support (English & Bengali)
 */

import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    authModalMode,
    closeAuthModal,
    signIn,
    signUp,
    resetPassword,
  } = useAuth();
  const { t, lang } = useI18n();

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(authModalMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Anti-spam & rate limiting state
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutRemaining, setLockoutRemaining] = useState(0);

  useEffect(() => {
    setMode(authModalMode);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPassword('');
  }, [authModalMode, isAuthModalOpen]);

  // Lockout countdown timer
  useEffect(() => {
    if (lockoutRemaining <= 0) return;
    const timer = setInterval(() => {
      setLockoutRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemaining]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAuthModalOpen) {
        setPassword('');
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (lockoutRemaining > 0) {
      setErrorMsg(
        lang === 'bn'
          ? `অতিরিক্ত ভুল চেষ্টার কারণে একাউন্ট ${lockoutRemaining} সেকেন্ডের জন্য স্থগিত রাখা হয়েছে।`
          : `Too many failed attempts. Please wait ${lockoutRemaining}s before trying again.`
      );
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে ইমেইল ঠিকানা দিন।' : 'Please enter your email address.');
      return;
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে সঠিক ইমেইল ফরম্যাট লিখুন।' : 'Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      setIsSubmitting(true);
      try {
        const res = await resetPassword(cleanEmail);
        if (res.success) {
          setSuccessMsg(res.error || (lang === 'bn' ? 'পাসওয়ার্ড রিসেট লিঙ্ক আপনার ইমেইলে পাঠানো হয়েছে।' : 'Password reset link sent to your email.'));
        } else {
          setErrorMsg(res.error || (lang === 'bn' ? 'রিসেট লিঙ্ক পাঠানো যায়নি।' : 'Could not send reset link.'));
        }
      } catch (err: any) {
        setErrorMsg(err?.message || (lang === 'bn' ? 'ত্রুটি ঘটেছে।' : 'An error occurred.'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg(t.auth?.emailPasswordRequired || 'Email and password are required.');
      return;
    }

    if (password.length < 8) {
      setErrorMsg(lang === 'bn' ? 'পাসওয়ার্ড অন্তত ৮ অক্ষরের হতে হবে।' : 'Password must be at least 8 characters long.');
      return;
    }

    if (mode === 'signup') {
      const hasLetter = /[a-zA-Z]/.test(password);
      const hasNumber = /[0-9]/.test(password);
      if (!hasLetter || !hasNumber) {
        setErrorMsg(
          lang === 'bn'
            ? 'পাসওয়ার্ডে অন্তত একটি বর্ণ এবং একটি সংখ্যা থাকা আবশ্যক।'
            : 'Password must contain both letters and numbers for safety.'
        );
        return;
      }

      if (!displayName.trim() || !username.trim()) {
        setErrorMsg(t.auth?.nameUsernameRequired || 'Full name and username are required.');
        return;
      }

      const cleanUsername = username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
        setErrorMsg(
          lang === 'bn'
            ? 'ইউজারনেম ৩ থেকে ৩০ অক্ষরের মধ্যে হতে হবে (ছোট ইংরেজি অক্ষর, সংখ্যা ও _)।'
            : 'Username must be 3-30 lowercase characters, digits, or underscore.'
        );
        return;
      }
    }

    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await signIn(cleanEmail, password);
        if (!res.success) {
          const nextAttempts = failedAttempts + 1;
          setFailedAttempts(nextAttempts);
          if (nextAttempts >= 5) {
            setLockoutRemaining(60);
            setErrorMsg(
              lang === 'bn'
                ? 'পরপর ৫ বার ভুল চেষ্টার কারণে ৬০ সেকেন্ডের জন্য লগইন স্থগিত করা হয়েছে।'
                : 'Account locked for 60 seconds due to repeated failed attempts.'
            );
          } else {
            setErrorMsg(res.error || (lang === 'bn' ? 'লগইন ব্যর্থ হয়েছে।' : 'Sign in failed.'));
          }
          setPassword('');
        } else {
          setFailedAttempts(0);
          setPassword('');
          closeAuthModal();
        }
      } else {
        const res = await signUp(cleanEmail, password, displayName.trim(), username.trim());
        if (!res.success) {
          setErrorMsg(res.error || (lang === 'bn' ? 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।' : 'Registration failed.'));
          setPassword('');
        } else {
          setPassword('');
          if (res.error) {
            setSuccessMsg(res.error);
          } else {
            closeAuthModal();
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || (lang === 'bn' ? 'নেটওয়ার্ক সংযোগ সমস্যা।' : 'Network connection issue.'));
      setPassword('');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
    >
      {/* Backdrop */}
      <div className="fixed inset-0" onClick={closeAuthModal} />

      <div className="relative w-full max-w-md bg-[var(--surface)] text-[var(--ink)] rounded-2xl shadow-2xl border border-[var(--line)] overflow-hidden z-10 flex flex-col">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-[var(--line)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shadow-xs">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                />
              </svg>
            </div>
            <div>
              <h2
                id="auth-modal-title"
                className="text-base sm:text-lg font-bold text-[var(--ink)] tracking-tight font-serif"
              >
                {mode === 'signin'
                  ? (t.auth?.signInTitle || 'Welcome Back')
                  : mode === 'signup'
                  ? (t.auth?.signUpTitle || 'Join the Library')
                  : (lang === 'bn' ? 'পাসওয়ার্ড পুনরুদ্ধার' : 'Reset Password')}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {mode === 'signin'
                  ? (t.auth?.signInSubtitle || 'Sign in to access your library')
                  : mode === 'signup'
                  ? (t.auth?.signUpSubtitle || 'Create a free reader account in seconds')
                  : (lang === 'bn' ? 'আপনার অ্যাকাউন্টের ইমেইল ঠিকানা লিখুন' : 'Enter your registered email address')}
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              setPassword('');
              closeAuthModal();
            }}
            className="w-9 h-9 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--bg)] flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
            aria-label="Close"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tab switchers */}
        <div className="flex border-b border-[var(--line)] bg-[var(--bg)] p-1.5 gap-1">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setErrorMsg(null);
            }}
            className={`flex-1 min-h-[40px] text-xs sm:text-sm font-semibold rounded-lg transition-all ${
              mode === 'signin'
                ? 'bg-[var(--surface)] text-[var(--brand)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.auth?.signInBtn || 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErrorMsg(null);
            }}
            className={`flex-1 min-h-[40px] text-xs sm:text-sm font-semibold rounded-lg transition-all ${
              mode === 'signup'
                ? 'bg-[var(--surface)] text-[var(--brand)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.auth?.signUpBtn || 'Create Account'}
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 text-xs sm:text-sm rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/50 flex items-start gap-2"
            >
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3 text-xs sm:text-sm rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50 flex items-start gap-2"
            >
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'signup' && (
            <>
              <Input
                label={t.auth?.displayName || 'Full Name'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t.auth?.displayNamePlaceholder || 'e.g. Mahbub Rahman'}
                required
                autoComplete="name"
              />
              <Input
                label={t.auth?.username || 'Username (lowercase letters & numbers)'}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder={t.auth?.usernamePlaceholder || 'e.g. reader_01'}
                required
                autoComplete="username"
              />
            </>
          )}

          <Input
            label={t.auth?.email || 'Email Address'}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.auth?.emailPlaceholder || 'reader@example.com'}
            required
            autoComplete="email"
            inputMode="email"
          />

          {mode !== 'forgot' && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--ink)]">
                  {t.auth?.password || 'Password'}
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-[11px] text-[var(--brand)] hover:underline focus-visible:outline-hidden"
                >
                  {showPassword
                    ? (lang === 'bn' ? 'লুকান' : 'Hide')
                    : (lang === 'bn' ? 'দেখান' : 'Show')}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={lang === 'bn' ? 'কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড' : 'At least 8 characters (letters & numbers)'}
                  required
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)] transition-all"
                />
              </div>
              {mode === 'signin' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="text-[11px] text-[var(--muted)] hover:text-[var(--brand)] hover:underline"
                  >
                    {lang === 'bn' ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot password?'}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              loading={isSubmitting}
              disabled={lockoutRemaining > 0}
            >
              {lockoutRemaining > 0
                ? (lang === 'bn' ? `${lockoutRemaining} সেকেন্ড অপেক্ষা করুন` : `Wait ${lockoutRemaining}s`)
                : mode === 'signin'
                ? (t.auth?.signInBtn || 'Sign In')
                : mode === 'signup'
                ? (t.auth?.signUpBtn || 'Create Account')
                : (lang === 'bn' ? 'রিসেট লিঙ্ক পাঠান' : 'Send Reset Link')}
            </Button>
          </div>

          <div className="text-center pt-2 text-xs text-[var(--muted)]">
            {mode === 'signin' ? (
              <p>
                {t.auth?.noAccount || "Don't have an account?"}{' '}
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className="font-semibold text-[var(--brand)] hover:underline"
                >
                  {t.auth?.switchToSignUp || 'Create one'}
                </button>
              </p>
            ) : mode === 'signup' ? (
              <p>
                {t.auth?.haveAccount || 'Already have an account?'}{' '}
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="font-semibold text-[var(--brand)] hover:underline"
                >
                  {t.auth?.switchToSignIn || 'Sign in here'}
                </button>
              </p>
            ) : (
              <p>
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="font-semibold text-[var(--brand)] hover:underline"
                >
                  ← {lang === 'bn' ? 'লগইনে ফিরে যান' : 'Back to Sign In'}
                </button>
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
