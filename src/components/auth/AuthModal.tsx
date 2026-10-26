/**
 * Auth Modal Component for e-bookBd
 * 100% Real Supabase Sign In & Sign Up
 * Fully accessible, mobile-first, Bengali localization
 */

import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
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
      setErrorMsg('ইমেইল ও পাসওয়ার্ড প্রদান আবশ্যক।');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      return;
    }

    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (!res.success) {
          setErrorMsg(res.error || 'লগইন ব্যর্থ হয়েছে।');
        } else {
          closeAuthModal();
        }
      } else {
        if (!displayName.trim()) {
          setErrorMsg('আপনার নাম লিখুন।');
          setIsSubmitting(false);
          return;
        }
        if (!username.trim()) {
          setErrorMsg('একটি ইউজারনেম লিখুন (যেমন: reader_01)।');
          setIsSubmitting(false);
          return;
        }

        const res = await signUp(email, password, displayName, username);
        if (!res.success) {
          setErrorMsg(res.error || 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।');
        } else {
          if (res.error) {
            setSuccessMsg(res.error);
          } else {
            closeAuthModal();
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'নেটওয়ার্ক সংযোগ সমস্যা।');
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

      <div className="relative w-full max-w-md bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden z-10 flex flex-col">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--brand-600)] flex items-center justify-center text-white shadow-xs">
              <svg
                className="w-4 h-4"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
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
                className="text-lg font-bold text-neutral-900 dark:text-neutral-100"
              >
                {mode === 'signin' ? 'e-bookBd-তে প্রবেশ' : 'নতুন অ্যাকাউন্ট তৈরি করুন'}
              </h2>
              <p className="text-xs text-neutral-500">
                আসল Supabase একাউন্টে লগইন
              </p>
            </div>
          </div>

          <button
            onClick={closeAuthModal}
            className="min-h-[44px] min-w-[44px] rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand-600)]"
            aria-label="বন্ধ করুন"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tab switchers */}
        <div className="flex border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/40 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setErrorMsg(null);
            }}
            className={`flex-1 min-h-[44px] text-sm font-semibold rounded-lg transition-all ${
              mode === 'signin'
                ? 'bg-white dark:bg-neutral-900 text-[var(--brand-600)] dark:text-[var(--brand-300)] shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            ইমেইল লগইন
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErrorMsg(null);
            }}
            className={`flex-1 min-h-[44px] text-sm font-semibold rounded-lg transition-all ${
              mode === 'signup'
                ? 'bg-white dark:bg-neutral-900 text-[var(--brand-600)] dark:text-[var(--brand-300)] shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            নতুন নিবন্ধন
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 text-xs sm:text-sm rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2"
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
                label="আপনার নাম (Display Name)"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="উদা: আরিফুর রহমান"
                required
                autoComplete="name"
              />
              <Input
                label="ইউজারনেম (Username - শুধু ছোট হাতের ইংরেজি ও সংখ্যা)"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="উদা: arif_reader"
                required
                autoComplete="username"
              />
            </>
          )}

          <Input
            label="ইমেইল ঠিকানা"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="যেমন: sb2127061@gmail.com"
            required
            autoComplete="email"
            inputMode="email"
          />

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                পাসওয়ার্ড
              </label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-[11px] text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline focus-visible:outline-hidden"
              >
                {showPassword ? 'লুকান' : 'দেখান'}
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="কমপক্ষে ৬ অক্ষর"
                required
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus:outline-hidden focus:ring-2 focus:ring-[var(--brand-600)] transition-all"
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
              {mode === 'signin' ? 'লগইন করুন' : 'নিবন্ধন সম্পন্ন করুন'}
            </Button>
          </div>

          <div className="text-center pt-2 text-xs text-neutral-500">
            {mode === 'signin' ? (
              <p>
                নতুন পাঠক?{' '}
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className="font-semibold text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline"
                >
                  বিনামূল্যে অ্যাকাউন্ট তৈরি করুন
                </button>
              </p>
            ) : (
              <p>
                ইতিমধ্যে অ্যাকাউন্ট আছে?{' '}
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="font-semibold text-[var(--brand-600)] dark:text-[var(--brand-300)] hover:underline"
                >
                  লগইন করুন
                </button>
              </p>
            )}
          </div>
        </form>

        {/* Live Supabase Connection Note */}
        <div className="bg-neutral-50 dark:bg-neutral-950/60 p-4 border-t border-neutral-100 dark:border-neutral-800 text-[11px] text-neutral-500 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Supabase Live Auth
          </span>
          <span className="font-mono text-[10px] text-neutral-400">
            msuetondmaoivismldpy.supabase.co
          </span>
        </div>
      </div>
    </div>
  );
};
