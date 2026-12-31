import { useEffect, useLayoutEffect, useRef } from 'react';
import connect from '../sample/plugin-connect.webp';
import on from '../sample/plugin-on.webp';
import panel from '../sample/plugin-use.webp';
import { Rich } from './rich.tsx';

/** page: the screen that opens for this step. at: what gets a ring around it, a page's own entry otherwise. */
export interface Step { page?: string; at?: string; title: string; text: string; /** Which part of the page. */ sub?: string; /** A drawing of what is outside this app, and what it shows. */ picture?: [string, string]; /** What the small line at the end says instead of the usual one. */ note?: string }
export const STEPS: Step[] = [
  { title: 'Welcome to Brick Foreman', text: 'Take a quick look at every page and what it is for.\n\nThe pages show **Food Truck Town** for now, a made-up game, so you see what they look like in use. Click around if you like: nothing you do here reaches your own games.' },
  { at: 'game', title: 'Your games', text: 'Everything here belongs to a game. You choose which one you work on at the top left.\n\n- **New game** starts from your idea, or from a game you already have.\n- A game you import is backed up first.' },
  { page: 'chat', title: 'Orchestrator', text: 'This is who you talk to. It plans the game with you and hands the work to the agents.\n\n- Say what you want in your own words. You can paste pictures too.\n- When it needs a decision, it asks. Click an answer or write your own.\n- On the right you see what is in progress and what is settled about the game.' },
  { page: 'agents', title: 'Agents', text: 'See who is working on what.\n\n- Click an agent to see each step, write to it, or stop it.\n- Agents test in Studio windows of their own, which open and close by themselves.\n- Closing the app stops the agents. You can resume them the next time.' },
  { page: 'review', title: 'Review', text: 'Finished work waits here. Nothing goes into your game before you approve it.\n\n- Turn models around, read how to check a change, or try it in Studio first.\n- Sounds have a play button. Agents make them from code in a few versions, and you pick one by ear.\n- Then approve it, request a change, or deny it. The next version shows what you asked for.\n- Changed your mind later? Open it again to undo it.' },
  { at: 'studio', title: 'Play your game', text: 'At the bottom left, **Open game in Studio** opens your game with what you have approved. Then press **Play** in Studio.\n\n- **Play as** starts you with a test save, such as a new player.\n- With the Studio plugin, work you approve goes into your open place by itself. That comes next.' },
  { at: 'settings', page: 'settings', sub: 'studio', title: 'Turn on the Studio plugin', picture: [on, 'Settings, Roblox Studio, with the Turn on button next to Syncing'], note: 'This is your own setting. If it is on already, you see Turn off here.', text: 'A small plugin in Roblox Studio puts the work you approve into your open place.\n\n1. Go to **Settings**, **Roblox Studio**, and click **Turn on** next to **Syncing**. You can do that after the tour.\n2. Restart Studio if it was open.\n3. Studio asks whether the plugin may connect to localhost and change scripts. Allow both.' },
  { at: 'studio', title: 'Connect your place', picture: [connect, 'Studio with the Plugins tab open: 1 the Brick Foreman button, 2 Choose a game, 3 Connect to Food Truck Town'], note: 'Drawn after the real panel in Studio.', text: 'A place you open with **Open game in Studio** is connected already. For a place that you build in online, do this once in Studio:\n\n1. Open the **Plugins** tab and click **Brick Foreman**.\n2. Click **Choose a game**.\n3. Click **Connect** with the name of your game.' },
  { at: 'studio', title: 'Use the panel', picture: [panel, 'The Brick Foreman panel in Studio: 1 Add 2 models, 2 Put it in for a map change'], note: 'Drawn after the real panel in Studio.', text: 'Approved scripts go in by themselves. The panel shows what waits for your click:\n\n1. **Add** puts approved models into the game. Their meshes and pictures are uploaded to your Roblox account.\n2. **Put it in** changes your map. It reminds you to save a copy first.\n\nThen save your place with **Ctrl+S**.' },
  { page: 'admin', title: 'Admin', text: 'For a game that people already play. Ask the orchestrator to set these up for you.\n\n- **Controls** are buttons that reach your running servers, such as a message to all players. Only you can press them.\n- **Feedback** shows what players wrote to you, and you can answer.\n- **Notes** is the list from your game\'s own admin menu.' },
  { page: 'roblox', title: 'Roblox page', text: 'Everything for putting your game on Roblox. Agents never publish, only you do.\n\n- Write the title and description, and ask the orchestrator for an icon and pictures.\n- Add a Roblox API key once. After that, one button publishes the game.\n- Animations and sounds that you approved go there with one click each.\n- Restart the servers, or plan an update for later.' },
  { page: 'numbers', title: 'Numbers', text: 'How your published game is doing: players, how many come back, sales, and when new players leave.\n\n**What to fix first** says where to start, and hands it to the orchestrator if you want.' },
  { page: 'library', title: 'Library', text: 'Models and ways of making things, to use in any game.\n\n- **This game** has what was made here. **Saved** is what you keep for your other games.\n- **Shared with me** is from your friends, and **Public** is from everybody. You only sign in to share something yourself.' },
  { page: 'trends', title: 'Trending', text: 'What people play on Roblox right now.\n\nTick a few games you like and click **Get ideas**. The orchestrator looks at what makes them work and suggests ideas for a game of your own.' },
  { page: 'usage', title: 'Usage', text: 'Agents run on your Claude or ChatGPT plan. This page shows what each agent and game used of it.\n\n**Where the tokens go** shows what they spend on thinking, reading and long chats, and what stands out.\n\nIn **Settings**, **Agents** you can let agents stop at a percentage, so some is left for you.\n\nClaude Max and Ultra come with API credits each month. In **Settings**, **Accounts** you can add an API key, so agents use them first or only when your plan has run out. This page then shows what is left.' },
  { page: 'settings', title: 'Settings', note: 'These are your own settings. You can change them after the tour.', text: 'How your agents work.\n\n- **Agents**: how many work at once, and which model each one uses.\n- **Accounts**: your Claude and ChatGPT sign-ins.\n- **Roblox Studio** and **3D modeling**: what agents need to test games and make models.\n- **Backups**: a daily copy of all your games and chats.' },
  { title: 'That is everything', text: 'You can see this tour again in **Settings**, **About**.\n\nThe [step-by-step tutorial](https://github.com/16austin16/Brick-Foreman/blob/main/docs/TUTORIAL.md) builds a first game with you, from the first message to playing it.' },
];
/** The step for a page, when the owner goes there by themselves during the tour. */
export const stepOf = (page: string) => STEPS.findIndex((s) => s.page === page && !s.sub);

/** The card in the corner. It is not a modal one: the page behind can be used and looked at. */
export function Tour({ step, go, end }: { step: number; go: (step: number) => void; end: (finished: boolean) => void }) {
  const box = useRef<HTMLElement>(null), ring = useRef<HTMLDivElement>(null), was = box.current?.getBoundingClientRect(); // where it is before this change is drawn
  const middle = !(STEPS[step].at ?? STEPS[step].page); // the welcome and the end belong to no page
  // The card stands beside what it is about, and the frame lies around that. In a narrow window the card stays at the bottom.
  const place = () => {
    const card = box.current, frame = ring.current, on = document.querySelector('.ringed'), wide = innerWidth > 760; if (!card || !frame) return;
    const hidden = !frame.classList.contains('on'); frame.classList.toggle('on', !!on);
    if (on) { const r = on.getBoundingClientRect(); if (hidden) frame.style.transition = 'opacity .3s'; Object.assign(frame.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` }); if (hidden) { frame.getBoundingClientRect(); frame.style.transition = ''; }
      if (wide) { const h = card.offsetHeight, y = r.top + r.height / 2, top = Math.max(12, Math.min(y - 44, innerHeight - h - 12)); Object.assign(card.style, { left: `${r.right + 20}px`, top: `${top}px` }); card.style.setProperty('--point', `${Math.max(16, Math.min(y - top, h - 16))}px`); return; } }
    card.style.left = card.style.top = '';
  };
  useLayoutEffect(() => {
    document.querySelector('.ringed')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); place(); const card = box.current!, now = card.getBoundingClientRect();
    if (was && !matchMedia('(prefers-reduced-motion:reduce)').matches) card.animate([{ transform: `translate(${was.left - now.left}px,${was.top - now.top}px) scale(${was.width / now.width})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 550, easing: 'cubic-bezier(.3,.9,.3,1)' });
    const watch = new ResizeObserver(place), on = document.querySelector('.ringed'); watch.observe(card); if (on) watch.observe(on);
    addEventListener('resize', place); addEventListener('scroll', place, true); return () => { watch.disconnect(); removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [step]);
  const s = STEPS[step], next = useRef<HTMLButtonElement>(null), last = step === STEPS.length - 1; useEffect(() => { next.current?.focus({ preventScroll: true }); }, []);
  return <><div className={`tour-dim${middle ? ' on' : ''}`} /><div ref={ring} className="tour-ring" /><section ref={box} className={`tour${middle ? ' first' : s.picture ? ' wide' : ''}`} role="dialog" aria-label="Tour" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } }}>
    <div className="tour-text" aria-live="polite" key={step} tabIndex={-1}>{step > 0 && !last && <p className="muted small">{step} of {STEPS.length - 2}</p>}<h2>{s.title}</h2>{s.picture && <img src={s.picture[0]} alt={s.picture[1]} />}
      <Rich text={s.text} />{step > 0 && !last && <p className="muted small">{s.note ?? 'You are looking at an example game.'}</p>}</div>
    <div className="tour-row">{!last && <button className="quiet" onClick={() => end(false)}>Skip tour</button>}<span />{step > 0 && <button onClick={() => go(step - 1)}>Back</button>}<button ref={next} className="primary" onClick={() => last ? end(true) : go(step + 1)}>{last ? 'Start building' : step ? 'Next' : 'Show me around'}</button></div>
  </section></>;
}
