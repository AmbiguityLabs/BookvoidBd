import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Clean Toast notification hook.
 * Automatically clears previous timeouts to prevent overlapping alerts and unmount leaks.
 */
export function useToast(defaultMs = 3000) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((m: string, ms = defaultMs) => {
    clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), ms);
  }, [defaultMs]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return [msg, show] as const;
}
