/** Files of a new, empty game: a Rojo project that builds into a place with a floor and a spawn. */
export function starterFiles(name: string): Record<string, string> {
  const part = (cls: string, size: number[], pos: number[], color: number[], material: string) => ({ $className: cls, $properties: { Anchored: true, Size: size, CFrame: [...pos, 1, 0, 0, 0, 1, 0, 0, 0, 1], Color: color, Material: material, TopSurface: 'Smooth', BottomSurface: 'Smooth' } });
  const project = {
    name, tree: {
      $className: 'DataModel',
      ServerScriptService: { Server: { $path: 'src/server' } },
      ReplicatedStorage: { Shared: { $path: 'src/shared' } },
      StarterPlayer: { StarterPlayerScripts: { Client: { $path: 'src/client' } } },
      Workspace: {
        Baseplate: part('Part', [512, 16, 512], [0, -8, 0], [0.36, 0.6, 0.35], 'Grass'),
        SpawnLocation: part('SpawnLocation', [12, 1, 12], [0, 0.5, 0], [0.64, 0.64, 0.66], 'SmoothPlastic'),
      },
      Lighting: { $properties: { Ambient: [0.27, 0.27, 0.3], Brightness: 2, GlobalShadows: true, ClockTime: 14 } },
    },
  };
  return {
    'default.project.json': JSON.stringify(project, null, 2) + '\n',
    'src/server/.gitkeep': '', 'src/client/.gitkeep': '', 'src/shared/.gitkeep': '',
    '.gitattributes': '* -text\n*.glb binary\n*.vforge binary\n*.blend binary\n*.png binary\n',
    '.gitignore': '*.rbxl\n*.rbxlx\n*.lock\n',
  };
}
