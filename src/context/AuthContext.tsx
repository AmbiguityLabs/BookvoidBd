/**
 * Auth Context for e-bookBd
 * 100% Real Supabase Authentication & Session Management
 * Direct integration with https://msuetondmaoivismldpy.supabase.co
 * Provides real user profile, genuine JWT token for Worker, and role state.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase, getProfile, updateProfilePreferences } from '../api/supabase';
import { invalidate, invalidateUserCaches } from '../api/cache';
import { clearAllPdfTickets } from '../api/worker';
import type { Profile, UserRole, UserPreferences } from '../types';

interface AuthContextType {
  user: Profile | null;
  supabaseUser: any | null;
  token: string | null;
  role: UserRole;
  isAdminOrMod: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  isAuthModalOpen: boolean;
  authModalMode: 'signin' | 'signup';
  openAuthModal: (mode?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  signIn: (email: string, pass: string) => Promise<{ success: boolean; error?: string; code?: string }>;
  signUp: (email: string, pass: string, displayName: string, username: string) => Promise<{ success: boolean; error?: string; code?: string }>;
  resetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  updatePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
  updateProfileDetails: (details: { display_name?: string; bio?: string }) => Promise<{ success: boolean; error?: string }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [supabaseUser, setSupabaseUser] = useState<any | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  const inflightRef = useRef<Map<string, Promise<void>>>(new Map());
  const currentUidRef = useRef<string | null>(null);

  const openAuthModal = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  // Fetch full profile from Supabase with in-flight deduplication
  const loadProfile = useCallback((userId: string, email?: string, userMetadata?: any): Promise<void> => {
    const hit = inflightRef.current.get(userId);
    if (hit) return hit;

    const p = (async () => {
      try {
        const p = await getProfile(userId);
        if (p) {
          setUser({
            ...p,
            email: email || p.email,
          });
        } else {
          const fallbackProfile: Profile = {
            id: userId,
            email: email,
            username: userMetadata?.username || (email ? email.split('@')[0] : 'reader'),
            display_name: userMetadata?.display_name || userMetadata?.username || 'পাঠক',
            avatar_url: null,
            bio: null,
            role: (userMetadata?.role === 'admin' || userMetadata?.role === 'moderator') ? userMetadata.role : 'user',
            banned: false,
            preferences: {
              theme: 'light',
              palette: 'indigo',
              bengali_digits: true,
              notifications_enabled: true,
            },
            created_at: new Date().toISOString(),
          };
          setUser(fallbackProfile);
        }
      } catch (err) {
        console.warn('Error loading profile from Supabase:', err);
      }
    })().finally(() => inflightRef.current.delete(userId));

    inflightRef.current.set(userId, p);
    return p;
  }, []);

  // Initialize session and listen for auth state changes
  useEffect(() => {
    let mounted = true;

    async function initSession() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.warn('Supabase getSession error:', error.message);
        }

        if (session && session.user && mounted) {
          currentUidRef.current = session.user.id;
          setSupabaseUser(session.user);
          setToken(session.access_token);
          await loadProfile(
            session.user.id,
            session.user.email,
            session.user.user_metadata
          );
        } else if (mounted) {
          currentUidRef.current = null;
          setSupabaseUser(null);
          setUser(null);
          setToken(null);
        }
      } catch (err) {
        console.warn('Auth init error:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    initSession();

    // Listen to real auth state changes without duplicate profile loading on token refresh
    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!mounted) return;

        if (!session?.user) {
          invalidateUserCaches();
          clearAllPdfTickets();
          currentUidRef.current = null;
          setSupabaseUser(null);
          setUser(null);
          setToken(null);
          setIsLoading(false);
          return;
        }

        setToken(session.access_token);
        if (currentUidRef.current === session.user.id) {
          setIsLoading(false);
          return;
        }

        if (currentUidRef.current && currentUidRef.current !== session.user.id) {
          invalidateUserCaches();
          clearAllPdfTickets();
        }
        currentUidRef.current = session.user.id;
        setSupabaseUser(session.user);

        setTimeout(async () => {
          if (!mounted) return;
          await loadProfile(session.user.id, session.user.email, session.user.user_metadata);
          if (mounted) setIsLoading(false);
        }, 0);
      }
    );

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [loadProfile]);

  // Real Sign In with Supabase email & password
  const signIn = useCallback(async (email: string, pass: string): Promise<{ success: boolean; error?: string; code?: string }> => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: pass,
      });

      if (error) {
        let msg = error.message;
        let code: string | undefined;
        if (msg.includes('Invalid login credentials')) {
          msg = 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।';
          code = 'invalid_credentials';
        } else if (msg.includes('Email not confirmed')) {
          msg = 'আপনার ইমেইল ঠিকানা এখনো নিশ্চিত করা হয়নি। ইনবক্সে ভেরিফিকেশন লিঙ্ক দেখুন।';
          code = 'email_not_confirmed';
        } else if (msg.includes('User not found')) {
          msg = 'এই ইমেইল দিয়ে কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।';
          code = 'invalid_credentials';
        }
        return { success: false, error: msg, code };
      }

      if (data.session) {
        if (data.user) {
          currentUidRef.current = data.user.id;
        }
        setSupabaseUser(data.user);
        setToken(data.session.access_token);
        if (data.user) {
          await loadProfile(data.user.id, data.user.email, data.user.user_metadata);
        }
        closeAuthModal();
        return { success: true };
      }

      return { success: false, error: 'লগইন ব্যর্থ হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।' };
    } catch (err: any) {
      return { success: false, error: err.message || 'নেটওয়ার্ক সংযোগে ত্রুটি দেখা দিয়েছে।' };
    }
  }, [loadProfile, closeAuthModal]);

  // Real Sign Up with Supabase
  const signUp = useCallback(async (
    email: string,
    pass: string,
    displayName: string,
    username: string
  ): Promise<{ success: boolean; error?: string; code?: string }> => {
    try {
      const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (cleanUsername.length < 3 || cleanUsername.length > 30) {
        return { success: false, error: 'ইউজারনেম ৩ থেকে ৩০ অক্ষরের মধ্যে হতে হবে (শুধু ইংরেজি ছোট অক্ষর, সংখ্যা ও _)।' };
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: pass,
        options: {
          data: {
            username: cleanUsername,
            display_name: displayName.trim() || cleanUsername,
          },
        },
      });

      if (error) {
        let msg = error.message;
        let code: string | undefined;
        if (msg.includes('User already registered')) {
          msg = 'এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট নিবন্ধিত রয়েছে। সঠিক পাসওয়ার্ড দিয়ে প্রবেশ করুন।';
          code = 'already_exists';
        } else if (msg.includes('Password should be at least')) {
          msg = 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।';
          code = 'weak_password';
        } else if (msg.includes('invalid format')) {
          msg = 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন।';
        }
        return { success: false, error: msg, code };
      }

      // Supabase returns empty identities array when email confirmation is enabled and account already exists
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          success: false,
          code: 'already_exists',
          error: 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট রয়েছে। সঠিক পাসওয়ার্ড দিন অথবা পাসওয়ার্ড রিসেট করুন।',
        };
      }

      if (data.session) {
        if (data.user) {
          currentUidRef.current = data.user.id;
        }
        setSupabaseUser(data.user);
        setToken(data.session.access_token);
        if (data.user) {
          await loadProfile(data.user.id, data.user.email, data.user.user_metadata);
        }
        closeAuthModal();
        return { success: true };
      } else if (data.user) {
        return {
          success: true,
          error: 'নিবন্ধন সম্পন্ন হয়েছে! আপনার ইনবক্সে ভেরিফিকেশন লিঙ্ক পাঠানো হয়েছে।',
        };
      }

      return { success: false, error: 'নিবন্ধন প্রক্রিয়া সম্পন্ন করা যায়নি।' };
    } catch (err: any) {
      return { success: false, error: err.message || 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।' };
    }
  }, [loadProfile, closeAuthModal]);

  // Sign Out
  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Sign out error:', err);
    } finally {
      invalidateUserCaches();
      clearAllPdfTickets();
      currentUidRef.current = null;
      setSupabaseUser(null);
      setUser(null);
      setToken(null);
    }
  }, []);

  // Update preferences
  const updatePreferences = useCallback(async (prefs: Partial<UserPreferences>) => {
    if (!user) return;
    const newPrefs = { ...user.preferences, ...prefs };
    setUser(prev => prev ? { ...prev, preferences: newPrefs } : null);
    if (user.id) {
      await updateProfilePreferences(user.id, newPrefs);
    }
  }, [user]);

  // Update profile details
  const updateProfileDetails = useCallback(async (details: { display_name?: string; bio?: string }) => {
    if (!user) return { success: false, error: 'লগইন করা নেই।' };

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          display_name: details.display_name?.trim() || user.display_name,
          bio: details.bio?.trim() ?? user.bio,
        })
        .eq('id', user.id);

      if (error) throw error;

      invalidate(`profile:${user.id}`);
      invalidate(`u:${user.id}:profile`);

      setUser(prev => prev ? {
        ...prev,
        display_name: details.display_name?.trim() || prev.display_name,
        bio: details.bio?.trim() ?? prev.bio,
      } : null);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'প্রোফাইল আপডেট ব্যর্থ হয়েছে।' };
    }
  }, [user]);

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      invalidate(`profile:${user.id}`);
      invalidate(`u:${user.id}:profile`);
      await loadProfile(user.id, user.email);
    }
  }, [user, loadProfile]);

  // Password recovery via Supabase Auth
  const resetPassword = useCallback(async (email: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const cleanEmail = email.trim();
      if (!cleanEmail) {
        return { success: false, error: 'অনুগ্রহ করে ইমেইল ঠিকানা প্রদান করুন।' };
      }
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/#/profile`,
      });
      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true, error: 'পাসওয়ার্ড রিসেট লিঙ্ক আপনার ইমেইলে পাঠানো হয়েছে।' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'রিসেট অনুরোধ সম্পন্ন করা যায়নি।' };
    }
  }, []);

  const role: UserRole = user?.role || 'user';
  const isAdmin = role === 'admin';
  const isAdminOrMod = role === 'admin' || role === 'moderator';

  const value = useMemo(
    () => ({
      user, supabaseUser, token, role, isAdminOrMod, isAdmin, isLoading,
      isAuthModalOpen, authModalMode, openAuthModal, closeAuthModal,
      signIn, signUp, resetPassword, signOut, updatePreferences, updateProfileDetails, refreshProfile,
    }),
    [user, supabaseUser, token, role, isAdminOrMod, isAdmin, isLoading,
     isAuthModalOpen, authModalMode, openAuthModal, closeAuthModal,
     signIn, signUp, resetPassword, signOut, updatePreferences, updateProfileDetails, refreshProfile]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
