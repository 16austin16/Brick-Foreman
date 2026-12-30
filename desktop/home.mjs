// Where the app and its data are. Read before anything else, because the data folder also decides whether the app is open already.
import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url))), NAME = 'Brick Foreman';
// Games and data stay in the project folder, so rebuilding the app never touches them. A copy from the installer keeps them in a folder of the
// Windows user, apart from the program, so updating or removing the app never touches them either.
const homeFile = join(ROOT, 'home.json');
export const installed = app.isPackaged && !existsSync(homeFile);
export const HOME = process.env.GAME_MAKER_HOME ?? (installed ? join(app.getPath('home'), NAME) : existsSync(homeFile) ? JSON.parse(readFileSync(homeFile, 'utf8')).home : ROOT);
export const data = join(HOME, 'data'); mkdirSync(data, { recursive: true });
app.setName(NAME); app.setAppUserModelId('local.brick-foreman'); app.setPath('userData', join(data, 'window'));
