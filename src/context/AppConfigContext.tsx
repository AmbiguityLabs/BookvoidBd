/**
 * AppConfigContext
 * Loads public backend configuration from GET /app/config on startup
 * (max_upload_mb, device_cache_sec, Turnstile sitekey & flags, quotas, embed flags).
 */

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { DEFAULT_APP_CONFIG, getAppConfig } from '../api/worker';
import type { AppConfig } from '../types';

interface AppConfigContextValue {
  config: AppConfig;
  configLoaded: boolean;
  refreshConfig: () => Promise<void>;
}

const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_APP_CONFIG,
  configLoaded: false,
  refreshConfig: async () => {},
});

export const AppConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);

  const refreshConfig = useCallback(async () => {
    const fresh = await getAppConfig();
    setConfig(fresh);
    setConfigLoaded(true);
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
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppConfigContext.Provider value={{ config, configLoaded, refreshConfig }}>
      {children}
    </AppConfigContext.Provider>
  );
};

export const useAppConfig = () => useContext(AppConfigContext);
