/**
 * Auth Context for OpenShelf
 * 100% Real Supabase Authentication & Session Management
 * Direct integration with https://msuetondmaoivismldpy.supabase.co
 * Provides real user profile, genuine JWT token for Worker, and role state.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase, getProfile, updateProfilePreferences } from '../api/supabase';
import { invalidate, invalidateUserCaches, setAuthCacheScope, userCacheKey } from '../api/cache';
import { getActiveLang, toUserFriendlyError } from '../utils/errorMessage';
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

function dispatchAuthChanged(uid: string | null) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ebookbd:auth_changed', { detail: { uid } }));
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [supabaseUser, setSupabaseUser] = useState<any | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  const inflightRef = useRef<Map<string, Promise<void>>>(new Map());
  const currentUidRef = useRef<string | null>(null);
  const bootstrappedRef = useRef(false);
  const userRef = useRef<Profile | null>(null);
  userRef.current = user;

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
        const fetchedProfile = await getProfile(userId);
        if (currentUidRef.current !== userId) return;
        if (fetchedProfile) {
          setUser({
            ...fetchedProfile,
            email: email || fetchedProfile.email,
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

  // Initialize session and listen for auth state changes cleanly without init/listener races
  useEffect(() => {
    let mounted = true;

    const applySession = async (session: any | null, fromInitialBoot = false) => {
      if (!mounted) return;
      const nextUid = session?.user?.id ?? null;
      const prevUid = currentUidRef.current;
      const uidChanged = nextUid !== prevUid;

      if (!session?.user) {
        if (prevUid !== null || fromInitialBoot) {
          setAuthCacheScope(null);
          if (prevUid !== null) {
            invalidateUserCaches();
          }
          currentUidRef.current = null;
          setSupabaseUser(null);
          setUser(null);
          setToken(null);
          if (!fromInitialBoot && prevUid !== null) {
            dispatchAuthChanged(null);
          }
        }
        if (mounted) setIsLoading(false);
        return;
      }

      setToken(session.access_token);

      if (!uidChanged && bootstrappedRef.current) {
        // Token refresh for same user: update token without re-fetching profile
        if (mounted) setIsLoading(false);
        return;
      }

      if (uidChanged) {
        setAuthCacheScope(nextUid);
        invalidateUserCaches();
      }
      currentUidRef.current = nextUid;
      setSupabaseUser(session.user);

      await loadProfile(session.user.id, session.user.email, session.user.user_metadata);
      if (mounted) {
        setIsLoading(false);
        if (!fromInitialBoot && uidChanged) {
          dispatchAuthChanged(nextUid);
        }
      }
    };

    async function initSession() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.warn('Supabase getSession error:', error.message);
        }
        await applySession(session, true);
      } catch (err) {
        console.warn('Auth init error:', err);
        if (mounted) setIsLoading(false);
      } finally {
        bootstrappedRef.current = true;
      }
    }

    initSession();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;
        // Skip duplicate INITIAL_SESSION if initSession already handled or is handling it
        if (event === 'INITIAL_SESSION') return;
        if (event === 'TOKEN_REFRESHED' && session?.user?.id === currentUidRef.current) {
          setToken(session.access_token);
          return;
        }
        void applySession(session, false);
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
        const lang = getActiveLang();
        const raw = String(error.message || '');
        let code: string | undefined;
        if (raw.includes('Invalid login credentials') || raw.includes('User not found')) {
          code = 'invalid_credentials';
        } else if (raw.includes('Email not confirmed')) {
          code = 'email_not_confirmed';
        }
        const msg = toUserFriendlyError(
          error,
          lang,
          lang === 'bn' ? 'লগইন সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Could not sign in. Please try again.'
        );
        return { success: false, error: msg, code };
      }

      if (data.session) {
        const nextUid = data.user?.id ?? null;
        if (nextUid && currentUidRef.current !== nextUid) {
          setAuthCacheScope(nextUid);
          invalidateUserCaches();
          currentUidRef.current = nextUid;
        }
        setSupabaseUser(data.user);
        setToken(data.session.access_token);
        if (data.user) {
          await loadProfile(data.user.id, data.user.email, data.user.user_metadata);
        }
        dispatchAuthChanged(nextUid);
        closeAuthModal();
        return { success: true };
      }

      const lang = getActiveLang();
      return {
        success: false,
        error: lang === 'bn' ? 'লগইন ব্যর্থ হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Sign in failed. Please try again.',
      };
    } catch (err: any) {
      const lang = getActiveLang();
      return {
        success: false,
        error: toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'নেটওয়ার্ক সংযোগে ত্রুটি দেখা দিয়েছে।' : 'Network connection issue. Please try again.'
        ),
      };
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
        const lang = getActiveLang();
        const raw = String(error.message || '');
        let code: string | undefined;
        if (raw.includes('User already registered')) {
          code = 'already_exists';
        } else if (raw.includes('Password should be at least')) {
          code = 'weak_password';
        }
        const msg = toUserFriendlyError(
          error,
          lang,
          lang === 'bn' ? 'নিবন্ধন সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Could not complete registration.'
        );
        return { success: false, error: msg, code };
      }

      // Supabase returns empty identities array when email confirmation is enabled and account already exists
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        const lang = getActiveLang();
        return {
          success: false,
          code: 'already_exists',
          error:
            lang === 'bn'
              ? 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট রয়েছে। সঠিক পাসওয়ার্ড দিন অথবা পাসওয়ার্ড রিসেট করুন।'
              : 'An account with this email already exists. Enter your password or reset it.',
        };
      }

      if (data.session) {
        const nextUid = data.user?.id ?? null;
        if (nextUid && currentUidRef.current !== nextUid) {
          setAuthCacheScope(nextUid);
          invalidateUserCaches();
          currentUidRef.current = nextUid;
        }
        setSupabaseUser(data.user);
        setToken(data.session.access_token);
        if (data.user) {
          await loadProfile(data.user.id, data.user.email, data.user.user_metadata);
        }
        dispatchAuthChanged(nextUid);
        closeAuthModal();
        return { success: true };
      } else if (data.user) {
        const lang = getActiveLang();
        return {
          success: true,
          error:
            lang === 'bn'
              ? 'নিবন্ধন সম্পন্ন হয়েছে! আপনার ইনবক্সে ভেরিফিকেশন লিঙ্ক পাঠানো হয়েছে।'
              : 'Registration complete! Please check your inbox for the verification link.',
        };
      }

      const lang = getActiveLang();
      return {
        success: false,
        error: lang === 'bn' ? 'নিবন্ধন প্রক্রিয়া সম্পন্ন করা যায়নি।' : 'Could not complete registration.',
      };
    } catch (err: any) {
      const lang = getActiveLang();
      return {
        success: false,
        error: toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'নিবন্ধন প্রক্রিয়া ব্যর্থ হয়েছে।' : 'Registration failed. Please try again.'
        ),
      };
    }
  }, [loadProfile, closeAuthModal]);

  // Sign Out
  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Sign out error:', err);
    } finally {
      setAuthCacheScope(null);
      invalidateUserCaches();
      currentUidRef.current = null;
      setSupabaseUser(null);
      setUser(null);
      setToken(null);
      dispatchAuthChanged(null);
    }
  }, []);

  // Update preferences
  const updatePreferences = useCallback(async (prefs: Partial<UserPreferences>) => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    const newPrefs = { ...currentUser.preferences, ...prefs };
    const updatedUser: Profile = { ...currentUser, preferences: newPrefs };
    userRef.current = updatedUser;
    setUser(updatedUser);
    if (currentUser.id) {
      await updateProfilePreferences(currentUser.id, newPrefs);
    }
  }, []);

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

      invalidate('profile:');
      invalidate(userCacheKey(user.id, 'profile'));
      invalidate('collections:owner:');

      setUser(prev => prev ? {
        ...prev,
        display_name: details.display_name?.trim() || prev.display_name,
        bio: details.bio?.trim() ?? prev.bio,
      } : null);

      return { success: true };
    } catch (err: any) {
      const lang = getActiveLang();
      return {
        success: false,
        error: toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'প্রোফাইল আপডেট ব্যর্থ হয়েছে।' : 'Profile update failed.'
        ),
      };
    }
  }, [user]);

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      invalidate('profile:');
      invalidate(userCacheKey(user.id, 'profile'));
      invalidate('collections:owner:');
      await loadProfile(user.id, user.email);
    }
  }, [user, loadProfile]);

  // Password recovery via Supabase Auth
  const resetPassword = useCallback(async (email: string): Promise<{ success: boolean; error?: string }> => {
    const lang = getActiveLang();
    try {
      const cleanEmail = email.trim();
      if (!cleanEmail) {
        return {
          success: false,
          error: lang === 'bn' ? 'অনুগ্রহ করে ইমেইল ঠিকানা প্রদান করুন।' : 'Please enter your email address.',
        };
      }
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/#/profile`,
      });
      if (error) {
        return {
          success: false,
          error: toUserFriendlyError(
            error,
            lang,
            lang === 'bn' ? 'রিসেট লিঙ্ক পাঠানো যায়নি।' : 'Could not send reset link.'
          ),
        };
      }
      return {
        success: true,
        error:
          lang === 'bn'
            ? 'পাসওয়ার্ড রিসেট লিঙ্ক আপনার ইমেইলে পাঠানো হয়েছে।'
            : 'Password reset link has been sent to your email.',
      };
    } catch (err: any) {
      return {
        success: false,
        error: toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'রিসেট অনুরোধ সম্পন্ন করা যায়নি।' : 'Could not complete reset request.'
        ),
      };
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
