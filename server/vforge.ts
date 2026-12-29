import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The few direct calls the app itself makes to Vertex Forge: giving each Modeler its own tab, and putting it away. */
export function vertexForge(port: number) {
  const rpc = async (method: string, params: object = {}, instance_id?: string) => {
    let res: Response;
    try {
      res = await fetch(`http://127.0.0.1:${port}/rpc`, {
        method: 'POST', signal: AbortSignal.timeout(60_000), body: JSON.stringify({ method, params, instance_id }),
        headers: { 'Content-Type': 'application/json', 'X-VF-Token': readFileSync(join(homedir(), '.vertex-forge', `bridge-${port}.token`), 'utf8').trim() },
      });
    } catch { throw new Error('Vertex Forge is not open. Start it, then press Resume.'); }
    const body: any = await res.json();
    if (body.error) throw new Error(`Vertex Forge: ${body.error}`);
    return body.result;
  };
  return {
    /** A new tab comes with a default cube, which would end up in the model, so it is cleared first. */
    openTab: async (name: string): Promise<string> => {
      const { instance_id: id } = await rpc('instance_create', { name, show: false });
      const names = ((await rpc('run', { command: 'get_scene_info', params: {} }, id)).objects ?? []).map((o: any) => o.name);
      if (names.length) await rpc('run', { command: 'delete_objects', params: { objects: names } }, id);
      const left = (await rpc('run', { command: 'get_scene_info', params: {} }, id)).objects;
      if (!Array.isArray(left) || left.length) throw new Error('Vertex Forge: the new tab could not be cleared');
      return id;
    },
    /** Saved first, because closing a tab with unsaved changes would stop to ask the user. */
    closeTab: async (id: string, saveTo: string) => {
      await rpc('run', { command: 'save_project', params: { path: saveTo } }, id);
      await rpc('instance_close', { instance_id: id });
    },
    importModel: (id: string, path: string) => rpc('run', { command: 'import', params: { path } }, id),
    openProject: (id: string, path: string) => rpc('run', { command: 'open_project', params: { path } }, id),
  };
}
export type VertexForge = ReturnType<typeof vertexForge>;
