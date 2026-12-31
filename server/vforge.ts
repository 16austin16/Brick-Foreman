import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The few direct calls the app itself makes to Vertex Forge: giving each Modeler its own tab, and putting it away. */
export function vertexForge(port: number, /** Where its MCP server is, or null when it is not installed. */ server: () => string | null = () => null) {
  const CLOSED = 'Vertex Forge is not open. Start it, then press Resume.';
  const rpc = async (method: string, params: object = {}, instance_id?: string, patience = 60_000) => {
    let res: Response;
    try {
      res = await fetch(`http://127.0.0.1:${port}/rpc`, {
        method: 'POST', signal: AbortSignal.timeout(patience), body: JSON.stringify({ method, params, instance_id }),
        headers: { 'Content-Type': 'application/json', 'X-VF-Token': readFileSync(join(homedir(), '.vertex-forge', `bridge-${port}.token`), 'utf8').trim() },
      });
    } catch { throw new Error(CLOSED); }
    const body: any = await res.json();
    if (body.error) throw new Error(`Vertex Forge: ${body.error}`);
    return body.result;
  };
  /** After a restart Vertex Forge opens the tab again, says what is in it, and wants the call once more. */
  const run = async (id: string, command: string, params: object) => {
    try { return await rpc('run', { command, params }, id); } catch (e: any) { if (!/was not carried out/.test(e.message) || /an empty scene/.test(e.message)) throw e; return rpc('run', { command, params }, id); }
  };
  /** A batch that takes long goes on by itself, and everything else in that tab waits for it. It is stopped after the step it is at; what it did so far stays. */
  const stopBatch = async (id: string) => {
    let said = ''; try { await rpc('run', { command: 'batch', params: { job: '-' } }, id); } catch (e: any) { said = e.message; } // the refusal names those it knows
    if (/an empty scene/.test(said)) throw new Error(said);
    const last = /There are: ([\w, ]+)/.exec(said)?.[1].split(', ').at(-1); if (last) await rpc('run', { command: 'batch', params: { job: last, cancel: true } }, id, 110_000).catch(() => {});
  };
  /** Not running: it is started without a window, by its own starter. Versions before 0.9.0-beta.8 have none and must be open. */
  const ready = async () => {
    if (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) }).then(() => true, (e) => e.name === 'TimeoutError')) return; // busy is running too
    const at = server(), starter = at && join(dirname(at), 'launch.mjs'); if (!starter || !existsSync(starter)) throw new Error(CLOSED);
    let why: string | null; try { why = await (await import(pathToFileURL(starter).href)).ensureApp(port); } catch (e: any) { why = String(e?.message ?? e); }
    if (why) throw new Error(/turned off/.test(why) ? 'Vertex Forge is not open, and starting it by itself is turned off in its settings (AI agents). Open it, then press Resume.' : 'Vertex Forge is not open and could not be started. Open it yourself, then press Resume.');
  };
  return {
    /** A new tab comes with a default cube, which would end up in the model, so it is cleared first. */
    openTab: async (name: string): Promise<string> => {
      await ready();
      const { instance_id: id } = await rpc('instance_create', { name, show: false });
      const names = ((await rpc('run', { command: 'get_scene_info', params: {} }, id)).objects ?? []).map((o: any) => o.name);
      if (names.length) await rpc('run', { command: 'delete_objects', params: { objects: names } }, id);
      const left = (await rpc('run', { command: 'get_scene_info', params: {} }, id)).objects;
      if (!Array.isArray(left) || left.length) throw new Error('Vertex Forge: the new tab could not be cleared');
      return id;
    },
    /** Saved first, because closing a tab with unsaved changes would stop to ask the user. */
    closeTab: async (id: string, saveTo: string) => {
      let lost = false; try { await stopBatch(id); await run(id, 'save_project', { path: saveTo }); } catch (e: any) { if (!/an empty scene/.test(e.message)) throw e; lost = true; } // never an empty scene over what was kept before
      await rpc('instance_close', { instance_id: id });
      if (lost) throw new Error('Vertex Forge was restarted and had not saved this tab. What the app kept before stays.');
    },
    /** Whether a newer one is out, or with open its update window. Never starts it, and never installs anything. */
    update: (params: object): Promise<unknown> => rpc('app_update', params),
    importModel: (id: string, path: string) => run(id, 'import', { path }),
    openProject: (id: string, path: string) => run(id, 'open_project', { path }),
  };
}
export type VertexForge = ReturnType<typeof vertexForge>;
