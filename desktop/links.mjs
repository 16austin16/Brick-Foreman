// Which web pages the app opens in the normal browser. Pages it names itself open at once; one from a chat only after a look at its whole address.
import { REPO } from './update.mjs';

const OWN = [`${REPO}/issues/new/choose`, `${REPO}/blob/main/docs/TUTORIAL.md`, 'https://github.com/16austin16/Vertex-Forge/releases', 'https://www.blender.org/download/', 'https://code.claude.com/docs/en/setup', 'https://platform.claude.com/settings/keys'];
/** open, ask, or no: not a web page, or one that hides where it goes. */
export function linkKind(url) {
  let u; try { u = new URL(url); } catch { return 'no'; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || url.length > 2000) return 'no';
  return OWN.includes(url) || url.startsWith('https://www.roblox.com/') || url.startsWith('https://create.roblox.com/dashboard/') ? 'open' : 'ask';
}
