/**
 * Unified One-Way Reader Access & Registration Modal for e-bookBd
 * Single linear flow: enter email + password -> signs in returning readers immediately,
 * or advances seamlessly to complete profile registration for new readers.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';

type AuthStep = 'entry' | 'complete' | 'forgot';

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    signIn,
    signUp,
    resetPassword,
  } = useAuth();
  const { t, lang } = useI18n();

  const [step, setStep] = useState<AuthStep>('entry');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Anti-spam & rate limiting state
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutRemaining, setLockoutRemaining] = useState(0);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isAuthModalOpen) {
      setStep('entry');
      setErrorMsg(null);
      setInfoMsg(null);
      setSuccessMsg(null);
      setPassword('');
    }
  }, [isAuthModalOpen]);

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

  useEffect(() => {
    if (step === 'complete') {
      const id = setTimeout(() => nameInputRef.current?.focus(), 60);
      return () => clearTimeout(id);
    }
  }, [step]);

  if (!isAuthModalOpen) return null;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const suggestUsernameFromEmail = (rawEmail: string): string => {
    const local = rawEmail.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '') || '';
    if (local.length >= 3) return local.slice(0, 24);
    return '';
  };

  const registerFailedAttempt = (customMsg?: string) => {
    const nextAttempts = failedAttempts + 1;
    setFailedAttempts(nextAttempts);
    if (nextAttempts >= 5) {
      setLockoutRemaining(60);
      setErrorMsg(
        lang === 'bn'
          ? 'অতিরিক্ত ভুল চেষ্টার কারণে ৬০ সেকেন্ডের জন্য প্রবেশ স্থগিত করা হয়েছে।'
          : 'Too many failed attempts. Access paused for 60 seconds.'
      );
    } else if (customMsg) {
      setErrorMsg(customMsg);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSuccessMsg(null);

    if (lockoutRemaining > 0) {
      setErrorMsg(
        lang === 'bn'
          ? `অনুগ্রহ করে ${lockoutRemaining} সেকেন্ড পর চেষ্টা করুন।`
          : `Please wait ${lockoutRemaining}s before trying again.`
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

    if (step === 'forgot') {
      setIsSubmitting(true);
      try {
        const res = await resetPassword(cleanEmail);
        if (res.success) {
          setSuccessMsg(
            res.error ||
              (lang === 'bn'
                ? 'পাসওয়ার্ড রিসেট লিঙ্ক আপনার ইমেইলে পাঠানো হয়েছে।'
                : 'Password reset link sent to your email.')
          );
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

    if (password.length < 6) {
      setErrorMsg(
        t.auth?.passwordMinLength ||
          (lang === 'bn' ? 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।' : 'Password must be at least 6 characters long.')
      );
      return;
    }

    if (step === 'entry') {
      setIsSubmitting(true);
      try {
        const res = await signIn(cleanEmail, password);
        if (res.success) {
          setFailedAttempts(0);
          setPassword('');
          closeAuthModal();
          return;
        }

        if (res.code === 'email_not_confirmed') {
          setErrorMsg(res.error || (lang === 'bn' ? 'ইমেইল এখনো যাচাই করা হয়নি।' : 'Please confirm your email first.'));
          return;
        }

        if (res.code === 'invalid_credentials') {
          // Advance seamlessly along the single one-way registration path
          if (!username.trim()) {
            const suggested = suggestUsernameFromEmail(cleanEmail);
            if (suggested) setUsername(suggested);
          }
          setStep('complete');
          setInfoMsg(
            lang === 'bn'
              ? 'নতুন পাঠক হলে নাম ও ইউজারনেম দিয়ে নিবন্ধন সম্পন্ন করুন; পূর্বের অ্যাকাউন্ট থাকলে ফিরে গিয়ে পাসওয়ার্ড যাচাই করুন।'
              : 'New reader? Enter your name and username to complete registration, or go back to verify your password.'
          );
          return;
        }

        registerFailedAttempt(res.error || (lang === 'bn' ? 'প্রবেশ ব্যর্থ হয়েছে।' : 'Access failed.'));
      } catch (err: any) {
        setErrorMsg(err?.message || (lang === 'bn' ? 'নেটওয়ার্ক সংযোগ সমস্যা।' : 'Network connection issue.'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // step === 'complete'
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

    setIsSubmitting(true);
    try {
      const res = await signUp(cleanEmail, password, displayName.trim(), cleanUsername);
      if (!res.success) {
        if (res.code === 'already_exists') {
          setStep('entry');
          setPassword('');
          registerFailedAttempt(
            res.error ||
              (lang === 'bn'
                ? 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট রয়েছে। সঠিক পাসওয়ার্ড দিন অথবা পাসওয়ার্ড রিসেট করুন।'
                : 'An account already exists with this email. Enter the correct password or reset it.')
          );
        } else {
          setErrorMsg(res.error || (lang === 'bn' ? 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।' : 'Registration failed.'));
        }
        return;
      }

      setFailedAttempts(0);
      setPassword('');
      if (res.error) {
        setSuccessMsg(res.error);
      } else {
        closeAuthModal();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || (lang === 'bn' ? 'নেটওয়ার্ক সংযোগ সমস্যা।' : 'Network connection issue.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
    >
      {/* Backdrop */}
      <div className="fixed inset-0" onClick={closeAuthModal} />

      <div className="relative w-full max-w-md bg-[var(--surface)] text-[var(--ink)] rounded-xl shadow-2xl border border-[var(--line)] overflow-hidden z-10 flex flex-col animate-scale-in">
        {/* Header */}
        <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h2
                id="auth-modal-title"
                className="text-base sm:text-lg font-bold text-[var(--ink)] tracking-tight font-display truncate"
              >
                {step === 'entry'
                  ? (lang === 'bn' ? 'পাঠক প্রবেশ ও নিবন্ধন' : 'Reader Access')
                  : step === 'complete'
                  ? (lang === 'bn' ? 'নতুন পাঠক নিবন্ধন' : 'Complete Registration')
                  : (lang === 'bn' ? 'পাসওয়ার্ড পুনরুদ্ধার' : 'Reset Password')}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setPassword('');
              closeAuthModal();
            }}
            className="w-9 h-9 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer shrink-0"
            aria-label="Close"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Minimal One-Way Progress Hairline */}
        {step !== 'forgot' && (
          <div className="h-[2px] w-full bg-[var(--line)]/50">
            <div
              className={`h-full bg-[var(--brand)] transition-all duration-300 ease-out ${
                step === 'entry' ? 'w-1/2' : 'w-full'
              }`}
            />
          </div>
        )}

        {/* Single Unified Form Body */}
        <form onSubmit={handleSubmit} className="p-6 pt-5 flex flex-col gap-3.5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 text-xs sm:text-sm rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)] flex items-start gap-2"
            >
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && !errorMsg && (
            <div
              role="status"
              className="p-3.5 text-xs rounded-lg border border-[var(--brand)]/20 bg-[var(--brand-50)] text-[var(--brand)] leading-relaxed"
            >
              {infoMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3.5 text-xs sm:text-sm rounded-lg border border-[var(--ok)]/25 bg-[var(--ok-bg)] text-[var(--ok)] flex items-start gap-2"
            >
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
              <span>{successMsg}</span>
            </div>
          )}

          {step === 'entry' && (
            <>
              <Input
                label={t.auth?.email || 'Email'}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                inputMode="email"
              />

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--ink)]">
                    {t.auth?.password || 'Password'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-[11px] text-[var(--brand)] hover:underline focus-visible:outline-hidden cursor-pointer"
                  >
                    {showPassword
                      ? (lang === 'bn' ? 'লুকান' : 'Hide')
                      : (lang === 'bn' ? 'দেখান' : 'Show')}
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
                <div className="flex justify-end pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('forgot');
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="text-[11px] text-[var(--muted)] hover:text-[var(--brand)] hover:underline cursor-pointer"
                  >
                    {lang === 'bn' ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot password?'}
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 'complete' && !successMsg && (
            <>
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] text-xs">
                <span className="truncate font-medium text-[var(--ink)]">{email.trim()}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('entry');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="text-[var(--brand)] font-semibold hover:underline shrink-0 cursor-pointer"
                >
                  {lang === 'bn' ? 'পরিবর্তন' : 'Edit'}
                </button>
              </div>

              <Input
                ref={nameInputRef}
                label={t.auth?.displayName || 'Full Name'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                autoComplete="name"
              />

              <Input
                label={t.auth?.username || 'Username'}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                required
                autoComplete="username"
              />
            </>
          )}

          {step === 'forgot' && (
            <Input
              label={t.auth?.email || 'Email'}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              inputMode="email"
            />
          )}

          <div className="pt-1.5">
            {successMsg ? (
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={closeAuthModal}
              >
                {lang === 'bn' ? 'ঠিক আছে' : 'Done'}
              </Button>
            ) : (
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
                  : step === 'entry'
                  ? (lang === 'bn' ? 'এগিয়ে যান' : 'Continue')
                  : step === 'complete'
                  ? (lang === 'bn' ? 'নিবন্ধন সম্পন্ন করুন' : 'Complete Registration')
                  : (lang === 'bn' ? 'রিসেট লিঙ্ক পাঠান' : 'Send Reset Link')}
              </Button>
            )}
          </div>

          {step !== 'entry' && !successMsg && (
            <div className="flex items-center justify-between pt-1 text-xs text-[var(--muted)]">
              <button
                type="button"
                onClick={() => {
                  setStep('entry');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="font-semibold text-[var(--brand)] hover:underline cursor-pointer"
              >
                ← {lang === 'bn' ? 'ফিরে যান' : 'Back'}
              </button>

              {step === 'complete' && (
                <button
                  type="button"
                  onClick={() => {
                    setStep('forgot');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="hover:text-[var(--brand)] hover:underline cursor-pointer"
                >
                  {lang === 'bn' ? 'পাসওয়ার্ড রিসেট?' : 'Reset password?'}
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
