// The owner changes what their Roblox key may do on Roblox's own page. Every text that asks for that links there.
import type { ReactNode } from 'react';
import { KEYS } from '../../server/keys.ts';

export const KeyLink = ({ children = 'your key' }: { children?: ReactNode }) => <a href={KEYS} target="_blank" rel="noreferrer">{children}</a>;
/** A text from the app's server, with the first words about the key as a link. */
export function keyed(text: string): ReactNode {
  const m = /\bopen the (?:API )?key\b/i.exec(text) ?? /\byour (?:Roblox )?API key\b/i.exec(text); if (!m) return text;
  return <>{text.slice(0, m.index)}<KeyLink>{m[0]}</KeyLink>{text.slice(m.index + m[0].length)}</>;
}
