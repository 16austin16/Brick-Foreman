import { isAbsolute, resolve } from 'node:path';
/** Only folders on a drive of this PC: what lies there is started as a program. */
export function checkFolder(folder: string) { if (folder && (!isAbsolute(folder) || /^[\\/]{2}/.test(folder) || folder.length > 400)) throw new Error('Choose a folder on this PC'); return folder ? resolve(folder) : ''; }
