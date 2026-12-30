// Turns the PC off once, after the agents are done. The switch is not kept: closing the app forgets it.
export interface PowerOff { /** This app can turn this PC off. */ can: boolean; on: boolean; /** When it goes off, once everything is done. */ at: number | null }
export function powerOff(d: { can: boolean; /** Nothing works any more and nothing starts by itself. */ resting: () => boolean; off: () => void; changed: () => void; /** So long nothing may have happened before the countdown starts. */ quiet?: number; countdown?: number; every?: number }) {
  const { quiet = 60_000, countdown = 120_000, every = 5000 } = d; let on = false, since = 0, at: number | null = null, timer: NodeJS.Timeout | undefined;
  const look = () => {
    const now = Date.now(); if (!d.resting()) { since = 0; if (at !== null) { at = null; d.changed(); } return; } // something started again, so it waits for that too
    since ||= now; if (at === null) { if (now - since >= quiet) { at = now + countdown; d.changed(); } return; }
    if (now >= at) { set(false); d.off(); }
  };
  const set = (want: boolean) => {
    if (want && !d.can) throw new Error('This only works in the Brick Foreman app on Windows'); if (want && !on && d.resting()) throw new Error('Nothing is being worked on now. Start something first, then turn this on.');
    on = want; since = 0; at = null; clearInterval(timer); if (on) { timer = setInterval(look, every); timer.unref(); } d.changed();
  };
  return { info: (): PowerOff => ({ can: d.can, on, at }), set };
}
