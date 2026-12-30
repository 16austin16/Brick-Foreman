import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export interface Config {
  port: number;
  /** Agents building at the same time (the orchestrator is not counted). */
  maxAgents: number;
  models: Record<'orchestrator' | 'scripter' | 'modeler' | 'reviewer', string>;
  efforts: Partial<Record<'orchestrator' | 'scripter' | 'modeler' | 'reviewer', string>>;
  /** Finished work is checked by the Reviewer before the owner sees it. */
  review: boolean;
  maxTurns: number;
  /** mcpServer: only for a Vertex Forge that is run from its source code. Otherwise it is found or chosen in Settings. */
  vertexForge: { mcpServer: string; port: number };
  /** The sharing service, https://… The public library, sharing with friends and the hourly player counts come from it. Empty: none of that is shown. */
  shareUrl: string;
  dataDir: string;
  /** Styles, shared by all games. */
  libraryDir: string;
  gamesDir: string;
}

const defaults: Config = {
  port: 4870,
  maxAgents: 2,
  models: { orchestrator: 'claude-opus-5-6', scripter: 'claude-sonnet-5-6', modeler: 'claude-opus-5-6', reviewer: 'claude-opus-5-6' },
  efforts: { modeler: 'xhigh', reviewer: 'high' },
  review: true,
  maxTurns: 150,
  vertexForge: { mcpServer: '', port: 7878 },
  shareUrl: 'https://brick-foreman-share.16austin16.workers.dev',
  dataDir: join(ROOT, 'data'),
  libraryDir: join(ROOT, 'library'),
  gamesDir: join(ROOT, 'games'),
};

/** config.json next to package.json overrides any of the defaults above. */
export function loadConfig(overrides: Partial<Config> = {}): Config {
  // GAME_MAKER_HOME keeps a second copy's data, games and port apart from the normal ones (the desktop app sets it to the project folder).
  const home = process.env.GAME_MAKER_HOME;
  if (home) overrides = { dataDir: join(home, 'data'), libraryDir: join(home, 'library'), gamesDir: join(home, 'games'), port: Number(process.env.GAME_MAKER_PORT ?? 4871), ...overrides };
  const file = join(home ?? ROOT, 'config.json');
  const user = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const c: Config = {
    ...defaults, ...user, ...overrides,
    models: { ...defaults.models, ...user.models, ...overrides.models },
    efforts: { ...defaults.efforts, ...user.efforts, ...overrides.efforts },
    vertexForge: { ...defaults.vertexForge, ...user.vertexForge, ...overrides.vertexForge },
  };
  for (const d of [c.dataDir, c.gamesDir, c.libraryDir, join(c.dataDir, 'work'), join(c.dataDir, 'shots'), join(c.dataDir, 'builds')]) mkdirSync(d, { recursive: true });
  return c;
}
