// The program that makes and draws sounds for sounds.ts.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { measure, picture, render, unwav, wav } from './synth.ts';

process.on('message', (m: any) => {
  try {
    if (m.files) return void process.send!({ png: picture(m.files.map((f: string) => unwav(readFileSync(f)))).toString('base64') });
    const x = render(m.recipe), heard = measure(x, m.recipe.loop); for (const [f, d] of [[m.file, wav(x)], [m.info, JSON.stringify(heard)]] as const) { writeFileSync(`${f}.new`, d); renameSync(`${f}.new`, f); } process.send!({ heard });
  } catch (e: any) { process.send!({ error: String(e?.message ?? e).slice(0, 500) }); }
});
process.on('disconnect', () => process.exit()); // the app is gone
