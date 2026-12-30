// Starts the app. A version that was built while the app was open waits in resources/next and is put in place here, before anything of it is loaded:
// an open app reads some of its files only when it needs them, and would otherwise get parts of a version it does not fit.
import { app } from 'electron';
import { appendFileSync, cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { data, ROOT } from './home.mjs';

const next = join(dirname(ROOT), 'next');
let again = false;
if (app.isPackaged && existsSync(next) && app.requestSingleInstanceLock()) {
  try { cpSync(next, ROOT, { recursive: true }); rmSync(next, { recursive: true, force: true }); again = !existsSync(next); } catch (e) { appendFileSync(join(data, 'app.log'), `The new version could not be put in place: ${e.message}\n`); }
}
if (again) { app.relaunch(); app.exit(0); } else await import('./main.mjs');
