/**
 * AppConfigContext
 * Loads public backend configuration from GET /app/config
 * and public site branding/settings from Supabase `site_settings` on startup.
 */

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { DEFAULT_APP_CONFIG, getAppConfig } from '../api/worker';
import { DEFAULT_SITE_SETTINGS, getSiteSettings } from '../api/supabase';
import { subscribeCacheKey } from '../api/cache';
import type { AppConfig, SiteSettings } from '../types';

interface AppConfigContextValue {
  config: AppConfig;
  configLoaded: boolean;
  refreshConfig: () => Promise<void>;
  siteSettings: SiteSettings;
  refreshSiteSettings: () => Promise<void>;
}

const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_APP_CONFIG,
  configLoaded: false,
  refreshConfig: async () => {},
  siteSettings: DEFAULT_SITE_SETTINGS,
  refreshSiteSettings: async () => {},
});

export const AppConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);

  const refreshConfig = useCallback(async () => {
    const fresh = await getAppConfig();
    setConfig(fresh);
    setConfigLoaded(true);
  }, []);

  const refreshSiteSettings = useCallback(async () => {
    const fresh = await getSiteSettings();
    setSiteSettings(fresh);
  }, []);

  useEffect(() => {
    let active = true;
    getAppConfig()
      .then((fresh) => {
        if (active) {
          setConfig(fresh);
          setConfigLoaded(true);
        }
      })
      .catch(() => {
        if (active) setConfigLoaded(true);
      });

    getSiteSettings()
      .then((fresh) => {
        if (active) setSiteSettings(fresh);
      })
      .catch(() => {});

    const unsubSettings = subscribeCacheKey<SiteSettings>('site_settings', (fresh) => {
      if (active && fresh) setSiteSettings(fresh);
    });

    const handleSettingsChanged = () => {
      getSiteSettings()
        .then((fresh) => {
          if (active) setSiteSettings(fresh);
        })
        .catch(() => {});
    };

    window.addEventListener('ebookbd:site_settings_changed', handleSettingsChanged);

    return () => {
      active = false;
      unsubSettings();
      window.removeEventListener('ebookbd:site_settings_changed', handleSettingsChanged);
    };
  }, []);

  return (
    <AppConfigContext.Provider
      value={{ config, configLoaded, refreshConfig, siteSettings, refreshSiteSettings }}
    >
      {children}
    </AppConfigContext.Provider>
  );
};

export const useAppConfig = () => useContext(AppConfigContext);
