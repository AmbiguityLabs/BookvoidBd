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
  } = useAuth();
  const { t, lang } = useI18n();

  const [mode, setMode] = useState<'signin' | 'signup'>(authModalMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    setMode(authModalMode);
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [authModalMode, isAuthModalOpen]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAuthModalOpen) {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg(t.auth?.emailPasswordRequired || 'Email and password are required.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg(t.auth?.passwordMinLength || 'Password must be at least 6 characters.');
      return;
    }

    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (!res.success) {
          setErrorMsg(res.error || (lang === 'bn' ? 'লগইন ব্যর্থ হয়েছে।' : 'Sign in failed.'));
        } else {
          closeAuthModal();
        }
      } else {
        if (!displayName.trim() || !username.trim()) {
          setErrorMsg(t.auth?.nameUsernameRequired || 'Full name and username are required.');
          setIsSubmitting(false);
          return;
        }

        const res = await signUp(email, password, displayName, username);
        if (!res.success) {
          setErrorMsg(res.error || (lang === 'bn' ? 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।' : 'Registration failed.'));
        } else {
          if (res.error) {
            setSuccessMsg(res.error);
          } else {
            closeAuthModal();
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || (lang === 'bn' ? 'নেটওয়ার্ক সংযোগ সমস্যা।' : 'Network connection issue.'));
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
                  : (t.auth?.signUpTitle || 'Join the Library')}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {mode === 'signin'
                  ? (t.auth?.signInSubtitle || 'Sign in to access your library')
                  : (t.auth?.signUpSubtitle || 'Create a free reader account in seconds')}
              </p>
            </div>
          </div>

          <button
            onClick={closeAuthModal}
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
                placeholder={t.auth?.passwordPlaceholder || 'At least 6 characters'}
                required
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)] transition-all"
              />
            </div>
          </div>

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              loading={isSubmitting}
            >
              {mode === 'signin'
                ? (t.auth?.signInBtn || 'Sign In')
                : (t.auth?.signUpBtn || 'Create Account')}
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
            ) : (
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
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
