/**
 * Profile Screen for e-bookBd
 * 100% Real Supabase Profile, Preferences & Account Management
 * Clean Bengali UI, zero mock data
 */

import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { checkWorkerHealth } from '../../api/worker';
import { WORKER_BASE_URL, SUPABASE_URL } from '../../api/config';
import { getCategories, getTags } from '../../api/supabase';
import { Switch } from '../ui/Switch';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { bn } from '../../i18n/bn';
import type { PaletteTheme } from '../../types';

export const ProfileScreen: React.FC = () => {
  const {
    user,
    role,
    isAdminOrMod,
    signOut,
    openAuthModal,
    updateProfileDetails,
  } = useAuth();

  const {
    isDark,
    toggleTheme,
    bengaliDigits,
    toggleBengaliDigits,
    palette,
    setPalette,
  } = useTheme();

  const [workerOnline, setWorkerOnline] = useState<boolean | null>(null);
  const [checkingWorker, setCheckingWorker] = useState(false);
  const [dbStats, setDbStats] = useState<{ categoriesCount: number; tagsCount: number } | null>(null);

  // Edit profile state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(user?.display_name || '');
  const [editBio, setEditBio] = useState(user?.bio || '');
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (user) {
      setEditName(user.display_name || '');
      setEditBio(user.bio || '');
    }
  }, [user]);

  const testWorker = async () => {
    setCheckingWorker(true);
    const ok = await checkWorkerHealth();
    setWorkerOnline(ok);
    setCheckingWorker(false);
  };

  useEffect(() => {
    testWorker();
    Promise.all([getCategories(), getTags()])
      .then(([cats, tags]) => {
        setDbStats({ categoriesCount: cats.length, tagsCount: tags.length });
      })
      .catch(console.warn);
  }, []);

  const palettes: { id: PaletteTheme; label: string; color: string; desc: string }[] = [
    { id: 'indigo', label: 'রয়্যাল ইন্ডিগো', color: '#4f46e5', desc: 'সাহিত্যের আভিজাত্য' },
    { id: 'crimson', label: 'ওয়াইন ক্রিমসন', color: '#e11d48', desc: 'গাঢ় রক্তিম ও আধুনিক' },
    { id: 'amber', label: 'অ্যাম্বার গোল্ড', color: '#d97706', desc: 'প্রাচীন পুঁথি ও ক্লাসিক' },
    { id: 'teal', label: 'বনানী টিয়াল', color: '#0d9488', desc: 'প্রশান্তিময় পাঠাভিজ্ঞতা' },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveStatus(null);

    const res = await updateProfileDetails({
      display_name: editName,
      bio: editBio,
    });

    setIsSaving(false);
    if (res.success) {
      setSaveStatus('প্রোফাইল সফলভাবে আপডেট করা হয়েছে।');
      setIsEditing(false);
      setTimeout(() => setSaveStatus(null), 3000);
    } else {
      setSaveStatus(res.error || 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const copyToClipboard = (text: string, setCopied: (v: boolean) => void) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-12 flex flex-col gap-6">
      
      {/* User Info or Guest State */}
      {user ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-[var(--brand-600)] text-white font-bold text-2xl flex items-center justify-center shrink-0 shadow-sm transition-colors">
                {user.display_name?.charAt(0) || user.username?.charAt(0) || 'প'}
              </div>
              <div className="flex flex-col min-w-0">
                <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 truncate">
                  {user.display_name}
                </h1>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
                  @{user.username}
                </span>
                {user.email && (
                  <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {user.email}
                  </span>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 text-[var(--brand-700)] dark:text-[var(--brand-300)] border border-[var(--brand-600)]/20">
                    {role === 'admin'
                      ? bn.profile.adminBadge
                      : role === 'moderator'
                      ? bn.profile.moderatorBadge
                      : bn.profile.userBadge}
                  </span>
                  {user.banned && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-rose-50 text-rose-700 border border-rose-200">
                      স্থগিত (Banned)
                    </span>
                  )}
                </div>
              </div>
            </div>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setIsEditing(!isEditing)}
            >
              {isEditing ? 'বাতিল' : 'সম্পাদনা'}
            </Button>
          </div>

          {user.bio && !isEditing && (
            <p className="text-sm text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-xl border border-neutral-100 dark:border-neutral-800/60 leading-relaxed">
              {user.bio}
            </p>
          )}

          {/* User ID & Role Details for Supabase Verification */}
          <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-500 font-medium">সুপাবেজ ইউজার আইডি (UUID):</span>
              <button
                onClick={() => copyToClipboard(user.id, setCopiedId)}
                className="font-mono text-neutral-700 dark:text-neutral-300 hover:text-[var(--brand-600)] flex items-center gap-1.5 focus-visible:outline-hidden"
                title="কপি করতে ক্লিক করুন"
              >
                <span>{user.id.slice(0, 18)}...</span>
                <span className="text-[11px] text-[var(--brand-600)] dark:text-[var(--brand-300)] underline">
                  {copiedId ? 'কপি হয়েছে!' : 'কপি'}
                </span>
              </button>
            </div>
          </div>

          {/* Profile Edit Form */}
          {isEditing && (
            <form onSubmit={handleSaveProfile} className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-3">
              <Input
                label="প্রদর্শন নাম (Display Name)"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
              <Textarea
                label="আপনার পরিচিতি / বায়ো (ঐচ্ছিক)"
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                rows={3}
                placeholder="নিজের সম্পর্কে কিছু লিখুন..."
              />
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsEditing(false)}
                >
                  বাতিল
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={isSaving}
                >
                  সংরক্ষণ করুন
                </Button>
              </div>
            </form>
          )}

          {saveStatus && (
            <div className="p-3 text-xs rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50">
              {saveStatus}
            </div>
          )}

          {/* Sign Out Button */}
          <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex justify-end">
            <Button
              size="sm"
              variant="danger"
              onClick={signOut}
              icon={
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
                </svg>
              }
            >
              লগআউট করুন
            </Button>
          </div>
        </div>
      ) : (
        /* Guest / Not Logged In State */
        <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col items-center text-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 text-[var(--brand-600)] dark:text-[var(--brand-300)] flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
              e-bookBd অ্যাকাউন্টে স্বাগতম
            </h1>
            <p className="text-xs text-neutral-500 max-w-md mt-1">
              লগইন করলে আপনার বুকমার্ক, পঠন অগ্রগতি এবং বই আপলোড করার সুযোগ সংরক্ষিত থাকবে। কোনো নকল ডাটা নেই—সরাসরি মূল সুপাবেজ ডাটাবেজে আপনার অ্যাকাউন্ট তৈরি হবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => openAuthModal('signin')}
            >
              লগইন করুন
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => openAuthModal('signup')}
            >
              নতুন অ্যাকাউন্ট নিবন্ধন
            </Button>
          </div>
        </div>
      )}

      {/* Preferences Section */}
      <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-5">
        <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
          {bn.profile.preferences}
        </h2>

        {/* Color Palette Chooser */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            ডিজাইন কালার প্যালেট
          </span>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            আপনার পছন্দের থিম কালার বাছাই করুন। পারফরম্যান্সে কোনো প্রভাব পড়বে না।
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            {palettes.map((p) => {
              const isSelected = palette === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setPalette(p.id)}
                  className={`flex flex-col items-center p-3 rounded-xl border text-center transition-all touch-press select-none ${
                    isSelected
                      ? 'border-[var(--brand-600)] bg-[var(--brand-50)]/40 dark:bg-[var(--brand-950)]/30 ring-1 ring-[var(--brand-600)]'
                      : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-850'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-full mb-2 shadow-xs transition-transform"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    {p.label}
                  </span>
                  <span className="text-[10px] text-neutral-500 mt-0.5 line-clamp-1">
                    {p.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-neutral-100 dark:border-neutral-800" />

        {/* Dark Mode Switch */}
        <Switch
          label={bn.profile.themeMode}
          description={isDark ? bn.profile.darkTheme : bn.profile.lightTheme}
          checked={isDark}
          onChange={toggleTheme}
        />

        <div className="border-t border-neutral-100 dark:border-neutral-800" />

        {/* Bengali Digits Switch */}
        <Switch
          label={bn.profile.bengaliDigits}
          description={bn.profile.bengaliDigitsDesc}
          checked={bengaliDigits}
          onChange={toggleBengaliDigits}
        />
      </div>

      {/* Real Supabase Database Connection Card */}
      <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            মূল সুপাবেজ ডাটাবেজ (১০০% অরিজিনাল)
          </h2>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">
            লাইভ সক্রিয়
          </span>
        </div>

        <p className="text-xs font-mono text-neutral-500 break-all bg-neutral-100 dark:bg-neutral-800 p-2.5 rounded-lg">
          {SUPABASE_URL}
        </p>

        {dbStats && (
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700/50">
              <span className="text-neutral-500 block">ক্যাটাগরি ট্রির সক্রিয় স্তর:</span>
              <span className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                {dbStats.categoriesCount} টি ক্যাটাগরি
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700/50">
              <span className="text-neutral-500 block">বিষয় ও পরীক্ষার ট্যাগ:</span>
              <span className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                {dbStats.tagsCount} টি সক্রিয় ট্যাগ
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Cloudflare Worker Connection Status */}
      <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
            {bn.profile.workerStatus}
          </h2>
          <Button
            size="sm"
            variant="secondary"
            loading={checkingWorker}
            onClick={testWorker}
          >
            পুনরায় যাচাই
          </Button>
        </div>

        <p className="text-xs font-mono text-neutral-500 break-all bg-neutral-100 dark:bg-neutral-800 p-2.5 rounded-lg">
          {WORKER_BASE_URL}
        </p>

        <div className="flex items-center gap-2 pt-1 text-sm font-medium">
          {checkingWorker ? (
            <span className="text-neutral-500">{bn.profile.workerChecking}</span>
          ) : workerOnline ? (
            <span className="text-[var(--brand-600)] dark:text-[var(--brand-300)] flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-600)]" />
              {bn.profile.workerConnected}
            </span>
          ) : (
            <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              {bn.profile.workerError}
            </span>
          )}
        </div>
      </div>

      {/* Admin Privilege Guidance */}
      {user && (
        <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs flex flex-col gap-3">
          <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
            অ্যাডমিন বা মডারেটর রোল সক্রিয় করার নিয়ম
          </h2>
          <p className="text-xs text-neutral-500 leading-relaxed">
            সুপাবেজের নিরাপত্তা নিয়ম (RLS) অনুযায়ী কোনো ইউজার ব্রাউজার থেকে নিজে নিজের রোল পরিবর্তন করতে পারে না। আপনার অ্যাকাউন্টকে অ্যাডমিন করতে আপনার Supabase ড্যাশবোর্ডের <strong>SQL Editor</strong>-এ নিচের কোয়েরিটি চালান:
          </p>

          <div className="p-3 bg-neutral-900 text-neutral-100 rounded-xl font-mono text-xs overflow-x-auto relative group">
            <code>update public.profiles set role='admin' where id='{user.id}';</code>
            <button
              onClick={() => copyToClipboard(`update public.profiles set role='admin' where id='${user.id}';`, setCopiedCmd)}
              className="absolute right-2 top-2 px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-[10px] text-neutral-300"
            >
              {copiedCmd ? 'কপি হয়েছে!' : 'কোয়েরি কপি'}
            </button>
          </div>
          {isAdminOrMod && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
              <span>আপনার অ্যাকাউন্টে অ্যাডমিন/মডারেটর ক্ষমতা সক্রিয় রয়েছে।</span>
            </div>
          )}
        </div>
      )}

    </div>
  );
};
