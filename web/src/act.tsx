import { useState } from 'react';
import { keyed } from './keylink.tsx';

/** Runs an action, shows its error next to it, and blocks double clicks. */
export function useAct() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const act = async (fn: () => Promise<unknown>) => { if (busy) return false; setBusy(true); setError(''); try { await fn(); return true; } catch (e: any) { setError(e.message); return false; } finally { setBusy(false); } };
  return { busy, error, act, note: error && <p className="error" role="alert">{keyed(error)}</p> };
}
