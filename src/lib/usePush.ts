import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { disablePush, enablePush, getPushState, type PushState } from './push';

/** Phone/browser notification state for this device, plus turn on / off. */
export function usePush() {
  const { mode, familyId } = useApp();
  const isCloud = mode === 'cloud' && !!familyId;
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    getPushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);

  useEffect(() => {
    refresh();
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const enable = useCallback(async () => {
    if (!familyId) return;
    setBusy(true);
    setError(await enablePush(familyId));
    setBusy(false);
    refresh();
  }, [familyId, refresh]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      await disablePush();
      setError(null);
    } catch {
      setError('Couldn’t turn off notifications. Try again.');
    }
    setBusy(false);
    refresh();
  }, [refresh]);

  return { state, isCloud, busy, error, enable, disable };
}
