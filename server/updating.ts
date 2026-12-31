// Before the app is updated, everybody at work comes to a good stopping point. Then the desktop app closes itself and starts the installer.
export interface Updating { /** Everybody is told to pause, or has. */ on: boolean; /** Who is still finishing something. */ names: string[]; /** What else has to end first, such as an import. */ other: string; /** Nothing is left, so the app closes now. */ closing: boolean }
export function updating(d: { engine: { easeOff: () => void; hurry: () => void; goOn: () => void; finishing: () => string[] }; other: () => string; close: () => void; changed: () => void; every?: number; /** So long stopped agents may take to end. */ patience?: number }) {
  const none: Updating = { on: false, names: [], other: '', closing: false }; let now = none, timer: NodeJS.Timeout | undefined, cut = 0;
  const set = (x: Updating) => { const same = JSON.stringify(x) === JSON.stringify(now); now = x; if (!same) d.changed(); };
  const look = () => {
    if (!now.on || now.closing) return; const names = cut && Date.now() - cut > (d.patience ?? 8000) ? [] : d.engine.finishing(), other = d.other();
    if (names.length || other) return set({ on: true, names, other, closing: false });
    clearInterval(timer); set({ on: true, names: [], other: '', closing: true }); d.close();
  };
  return {
    info: () => now,
    start() { if (now.on) return; cut = 0; set({ ...none, on: true }); d.engine.easeOff(); timer = setInterval(look, d.every ?? 400); look(); },
    /** Does not wait for the agents any longer. */
    hurry() { if (!now.on || now.closing || cut) return; cut = Date.now(); d.engine.hurry(); look(); },
    cancel() { if (!now.on || now.closing) return; clearInterval(timer); set(none); d.engine.goOn(); },
  };
}
