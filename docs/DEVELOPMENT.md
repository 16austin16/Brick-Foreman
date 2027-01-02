# Development

How Brick Foreman is built, for people who want to change it. What it does is in the [readme](../README.md).

## Layout

| Folder | What is in it |
|---|---|
| `desktop/` | The Electron window, and the script that builds the .exe |
| `server/` | The part that does the work: agents, games, git, Studio, Roblox. Runs as a hidden helper of the window |
| `web/` | The pages (React) |
| `share/` | The optional sharing service, a Cloudflare Worker. It has [its own readme](../share/README.md) |
| `test/` | Tests |

These are made while the app runs and are never committed: `data/` (database, log, screenshots, backups, working copies), `games/`, `library/`, `app/` (the built app), `release/` (the installer) and `config.json`.

## Commands

- `npm start`: try the app without building it.
- `npm run app`: build the .exe into `app/`. If the app is open, nothing of it is touched, because it reads some files only when it needs them. The new version waits in `resources/next`, and `desktop/start.mjs` puts it in place the next time the app is opened.
- `npm run release`: build the installer into `release/`. It holds only the app: no games, no data, no `config.json`, and not Anthropic's Claude program.
- `npm run check`: check the types.
- `npm test`: run the tests, with stand-ins for AI, Roblox, GitHub and Discord. The sharing tests need `npm install` in `share/` first. The Codex tests need `GAME_MAKER_CODEX` set to a `codex.exe` if the app has not downloaded one, and the Gemini tests `GAME_MAKER_GEMINI` set to an `agy.exe`.
- `node test/app-smoke.mjs <empty folder>`: check the built .exe.
- `test/scripted.ts`: scripted agents with the real [Vertex Forge](https://github.com/16austin16/Vertex-Forge) and Rojo.

`GAME_MAKER_HOME=<folder>` runs a second copy with its own data, games and library.

## How work gets into a game

A game is a Rojo project with git history. Each task gets its own git worktree in `data/work`, so an agent never touches the real folder. Copies for agents that do not model leave out `.vforge` and `.blend` files with a sparse checkout; `server/git.ts` passes that setting to each call, so the game's own git config stays as it is. Handing in makes a commit there. Approving merges it into `main`. Denied work is kept under `refs/denied/<task number>`. Every tool call of an agent passes `server/gate.ts`, which only lets it write in its own copy.

## Placing models

`Assets/Placements.json` in a game says where approved models stand: `{"Lamp1": {"model": "StreetLamp", "at": [10, 0, -20], "turn": 90, "scale": 1}}`. Code: `server/placing.ts` and `placeModels` in `server/studio-plugin.luau`; tests: `test/placing.test.ts`, `test/studio-scenario.luau`.

- Test players that come with a piece of work (`Assets/TestPlayers/<Name>.json`) are taken out of the game right after its approval, in a commit of their own, unless they say `"keep": true` or were in the game before.
- Agents get the sizes of the models, the space each placed one takes up, and overlaps from the tool `world_models`. A version that names a model the game does not have cannot be handed in.
- The plugin copies them from ReplicatedStorage.Models to Workspace.PlacedModels. It moves one again only when the game has a new place for it. One the owner deleted stays away, and one the owner changed is left to them when the game no longer has it.
- Places for trying a version show the real models when the owner's place is beside the game, otherwise grey blocks. The approved place never has those blocks.

## Models that go in as parts

Reading a detailed .glb takes seconds, so the app never does it itself: `server/reading.ts` asks `server/reading-worker.ts`, a program of its own that keeps the last four models.

Test copies: `server/shapes.ts` writes the shapes and textures of a game's models into `content/brick-foreman` of the installed Studio, so they show in Edit and while playing without being on Roblox (unused ones go after two weeks). `server/test-place.luau` puts a version into the copy and keeps a list of how to take it back, so an agent's open window goes on to the next version by itself; if that fails, a new window opens. `server/find-faults.luau` looks for map mistakes, `server/drive-route.luau` drives a car along a route.

`Assets/Models/<Name>/<Name>.parts.json` beside a .glb says which models it becomes: names, folders in ReplicatedStorage or ServerStorage, attributes, Roblox materials and collisions. The format is in the Modeler's instructions in `server/prompts.ts`. Code: `server/arrange.ts` reads and checks it, `server/arrange.luau` builds it, for the plugin and for test copies; tests: `test/studio.test.ts`, `test/studio-scenario.luau`.

- Handing in fails with a list of every mistake, such as an object that is in no model.
- Clicking Add replaces models with the same name in those folders, also ones that did not come from the app. It is one step in Undo.
- The plugin tells the app which shapes are on Roblox (`data/uploaded.json`). Test copies take their shapes from files (above) and use those numbers only when the files cannot be written.
- `create_task` refuses a complicated model without `references`, pictures of the real thing, unless the orchestrator says why none are needed.

## When an agent runs out of steps

One run of an agent has 150 steps (`maxTurns`); a step is one answer of the model, however many tools it uses in it. Codex has no such count, so there it is three tool calls per step. With 25 and with 8 steps left, the agent hears after its next tool call that it should hand in what it has (`stepWarnings` in `server/runner.ts`, `nearEnd` in `server/engine.ts`). Work it handed in before the end counts. A long task goes on by itself with new steps up to three times (`MAX_MORE`), in the same Studio window, and hears about the limit only in the last of these runs. The orchestrator and the agents are told so in `server/prompts.ts`, because briefs used to name the limit and agents then left tests out. If it still runs out, the task shows as failed, its files and conversation are kept, and Resume gives it new steps.

## Agents in Studio

Code: `server/desk.ts`; tests: `test/desk.test.ts`. Each agent gets its own Studio window with its own version, up to the number of agents that may work at once. Windows are started one after another, because two that start at the same moment get in each other's way and one never connects. Once open, they are used at the same time. `server/memory.ts` measures every 15 seconds what each window has committed, also those a test with several players adds, and keeps the peaks of the last five per game (`studio-sizes` in the settings table; 3 GB before anything was measured). The next agent waits unless its game's size and 4 GB more are free, after what the open windows will still grow, both in RAM and in what Windows can still commit with its page file. The places are not published, so DataStores, purchases and web requests do not work there.

**Before an update** (`easeOff` in `server/engine.ts`) the line for Studio is closed with `desk.hold`. Messages reach an agent only after its step, and waiting for a window is one, so whoever stands in line is sent away with the reason instead. Open windows stay until their agents are done. Calling the update off opens the line again.

**When Studio breaks down** (`server/crashlog.ts`) it shows a message and answers nothing more, but its window stays. Its log names the place file in the first lines and the breakdown when it happens, so the desk looks there every two seconds, closes that one window and tells the agent to open a new one. It then comes first in line; after the third time it finishes without Studio.

**Several players** (`server/together.ts`): `studio_play_together` calls Studio's own `StudioTestService:ExecuteMultiplayerTestAsync` in the agent's window. Studio then starts one more window for the server and one for each player, as child processes of that window. They have no file name, so each is asked for a random mark that was given to this one test; a window without it is never used. Calls for the server go to the server's window, and calls for a player to the window picked with `studio_player`. The players are -1, -2 and -3, and the picked test save belongs to -1. It needs about 3 GB of free memory for each extra window. While other agents have windows open it waits for room, before anybody who wants a new window; it is refused only when waiting would not help. One such test waits at a time: a second one gives its window back and lines up again. When the test ends, only child processes of the agent's own window are closed.

**Reminders** (`server/reminders.ts`): the orchestrator sets them with `set_reminder`, `list_reminders` and `remove_reminder`. They are looked at every 10 seconds while the app runs, so one that was missed is shown at the next start. Each becomes a chat message, a line at the top of the app and, through `desktop/main.mjs`, a Windows notification.

**Uploading ahead** (`server/preload.ts`, `server/preload.luau`): with "Add approved models by themselves" on and the owner's place closed, missing shapes are uploaded from an empty place in a window of the desk, with the plugin's own upload code (cut out of `studio-plugin.luau` between `-- uploads: start` and `-- shapes: end`). What the place has already, and who owns it, comes from the plugin's last sync (setting `in-place-<game>`); without that nothing is uploaded. When the owner opens the place, the window stops first and the plugin goes on. A failure is tried again after 30 minutes or when something new is approved.

**Models in map changes:** a `copy` step may take one of the game's own models from ReplicatedStorage and stretch it. Copies lose the plugin's marks, so they belong to the map. In test copies map changes come before the models, so `test-place.luau` makes a missing one on demand (`modelAt`), and the key of the change contains the models it uses (`withModels`). In the owner's place the models have to be there first: the plugin adds them before the change, or says which are missing.

**Streaming and detail in map changes:** `set` also changes LevelOfDetail, ModelStreamingMode and RenderFidelity, and with `path = "Workspace"` the streaming settings of the world (step `world` in `map-apply.luau`). Scripts of a running game may not write most of these, but plugins may. Studio's Undo does not keep track of RenderFidelity, so the owner is told; test copies take it back themselves.

**Lights, tags and folders in map changes:** `part`, `copy` and `set` take `lights`, `tags` and `attributes`, and new things can share a `folder` (`dress` and `into` in `map-apply.luau`). `says` names them for the owner. A Studio window that was open while the app was updated still has the older plugin, which would leave them out and mark the change as done. So the plugin says what it knows (`knows` with `/map`), and the app refuses. Raise that number with the next addition to the format.

**Large map changes** are worked out two files at a time (four were slower than one), with 180 seconds for each. While Studio puts them in, it says how far it is, and the app waits as long as that number moves, up to 12 minutes.

## Sounds from code

Code: `server/sounds.ts` (file format, storage, the agents' tool `make_sound` and its guide), `server/synth.ts` (turns a recipe into samples, measures and draws it), `server/sound-worker.ts` (runs that in its own process, at most three at once), `web/src/sound.tsx` (the player); test: `test/sounds.test.ts`. A sound is a file `Assets/Sounds/Name.luau` that returns one to four versions, each a list of layers of waves and noise. It runs like a map change, outside Roblox. The same recipe always gives the same samples, so only the recipe is kept in the game, and the `.wav` files in `data/sounds` can be made again at any time; those older than 30 days are thrown away at the first use after a start. Raise `MADE` when a change to `synth.ts` makes old recipes sound different: they then count as changed on the Roblox page.

A loop has no seam: every pitch is moved a hair so that a whole number of waves fits, and a little more than needed is made and faded into the beginning. Agents cannot hear, so the tool gives them a picture of the shape and the pitches over time and a line of measurements, with a warning about what usually goes wrong.

At hand-in the recipes are kept with the version (`reviews.sounds`), so Review can play them also when the working copy is gone. The pick goes into `Assets/Sounds/ids.json` when the owner approves, and so does the asset ID after the upload; agents may not touch that file. `withSounds` puts a `Sound` for each into `ReplicatedStorage.MadeSounds`, without an ID as long as it is not on Roblox. Uploads happen only when the owner clicks, because Roblox counts them per month and an audio asset cannot be updated.

## Importing a game

Code: `server/importing.ts`, `server/sessions.ts`; tests: `test/import.test.ts`.

- It takes a folder with a `default.project.json`, folders named after Roblox services (as Studio's script sync makes them), or one `.rbxl` place, whose scripts are taken out with `rojo syncback`.
- The game stays in its folder. First the whole folder is copied to `data/backups/<name>-<time>`, and each copy is read again and compared (SHA-256) with what was read from the original. The list of files is next to it as `.json`. If a file changes meanwhile, it stops.
- Then it adds what is missing (`.git`, `default.project.json`, for a place also `src/`) and lets Rojo build the game once. If anything fails, what it added is removed again.
- `.env` files, places, `node_modules` and files that are too big are left out of git through `.git/info/exclude`. Agents do not get copies of those.
- An agent can fetch a copy of a large file and hand in a new version under the same name (`server/leftout.ts`). The new one waits in `data/large/<review>/new`. On approval the owner's file is copied to `.../old` and then replaced, but only if it is still the file the agent started from. Undo puts the old one back under the same condition.
- From a Claude Code session, up to 30 of the last messages come along as text. Things that look like keys are taken out. The session is only read.
- Such a game cannot be opened or published from the app until its place was saved as `<folder name>.rbxl` in the folder, since a place built from the files would have no map.

## Styles, settings, Codex and Gemini

- **Library > Saved > Design choices** are saved ways of making things, shared by all games: `library/styles/<name>` holds `guide.md`, `style.json` and `pictures/`. Removed styles move to `library/removed`. None is made by itself. Make one with "Learn from a project" (a read-only agent; of a game in the app it also gets how each approved piece was made, with pictures), "Save as design choice" in Review, by hand, or by asking the orchestrator.
- **Settings**: how many agents work at the same time (1 to 8), accounts, and which model does which job with how much thinking. The model list comes from Claude Code, Codex or Gemini itself. The Modeler starts at Opus 5.6 with extra high. The orchestrator can suggest more agents; only the owner's click changes the number.
- **Codex** is downloaded on demand from npm (fixed version and checksum in `server/codex.ts`) into `data/tools`, with its own sign-in in `data/codex`. Its own shell, file and web tools are switched off; it gets the same tools as Claude agents, through the same gate. `test/codex.test.ts` runs the real program against a stand-in server; set `GAME_MAKER_CODEX` to a `codex.exe` if it is not downloaded in `data`.
- **Gemini** runs through Google's own Antigravity program, unmodified, over its interface for other apps (`agy acp`, the Agent Client Protocol). Google's terms allow that and forbid using its sign-in in other software, so this app only starts the program and never touches the sign-in, which Windows keeps. It is downloaded on demand from Google (fixed version and checksum in `server/gemini.ts`) into `data/tools`. Every conversation has a folder of its own in `data/gemini/runs`, with an agent that has none of the program's own tools and a list of ours, which a small server on 127.0.0.1 hands out with a secret per run (`serveTools`). Those go through the same gate (`server/ourtools.ts`, shared with Codex). Gemini takes only a part of JSON Schema for the arguments of a tool, and one tool it does not understand stops the run, so `plainSchema` translates them all. Two more things to know: what goes wrong comes as a chat message that starts with ⚠ while the turn ends normally (`trouble`), and a message sent while it works goes along with its next tool result. `test/gemini.test.ts` runs the real program against a stand-in server.
- **Three accounts**: `PROVIDERS` in `server/settings.ts` is also the order in which they stand in for each other.
- **Reviewer**: checks every finished piece (read-only; models are opened in its own [Vertex Forge](https://github.com/16austin16/Vertex-Forge) tab) and can send it back twice before the owner gets it anyway. If it fails or is skipped, the work goes straight to the owner. `WATCH` in `server/engine.ts` limits each check: silent for 10 minutes, it starts again once; silent twice, or not done after 45 minutes, the owner gets the work with a note. The orchestrator can restart one (`restart_check`). Turn it off under Settings > Reviewer > Model.
- The Reviewer gets the brief and, after it, what the agent was told later (`toldLater`): messages, notes of a handover and answers to its questions. Requested changes stand with their version.
- **Work that comes back** (`keepsComing`, `reviewNews` in `server/engine.ts`): what the Reviewer or the owner sent back is added to the orchestrator's next turn, which costs no turn of its own. After the third time with the same agent it is told at once. Tries count from the last handover, also for the Reviewer's limit of two returns.

## Claude: your Claude Code or an API key

- **My Claude Code**: agents run through the Claude Code installed on the PC (2.1.314 or newer), on whatever it is signed in to. The app only asks it "signed in, yes or no?".
- **API key**: agents run through the unmodified Claude Code that comes with Anthropic's agent kit, so nothing has to be installed. The key is checked with Anthropic, then kept in `data/claude-key.bin`, locked by Windows for this user. The page can hand a key in or remove it, never read it.
- **API key beside the plan** (`server/credit.ts`, `Engine.credit` and `onKey` in `server/engine.ts`): the plan stays the main account. When a run starts, the engine decides whether the key pays for it (`RunOptions.key`). Such runs are marked in the `usage` table (`key`), and the month is their sum plus what running ones say they cost, asked every 10 seconds. At the owner's amount they are stopped and go on like after a used-up plan. A run also gets what is left as its budget. A run on the key that is under way when the plan is back finishes on the key. Anthropic has no way to ask for the balance of a key.
- Code: `server/claude.ts`, `desktop/main.mjs`. `test/key-smoke.mjs <scratch folder>` checks saving, restarting and removing in the built app with a made-up key.

## Instructions that change

Code: `server/told.ts`; test: `test/told.test.ts`. Claude Code records the system prompt and the tool descriptions of a conversation at its first request and sends those again on every `resume`, until it is summarized. What a later run passes is ignored. That saves tokens, because the kept beginning stays cached, so the app leaves it on. Instead it remembers what each conversation was told (table `told`) and puts only the lines that changed in front of the next message. For conversations from before this table, the kept text is read from the end of Claude Code's own file. New tools are announced by Claude Code itself; new inputs of a tool it already had are not, so those are listed too. Codex takes new instructions at every start.

## Fewer tokens

- Chats go on from a summary at a length that depends on who it is: `LONG`, `LONG_MODEL` and `LONG_LEAD` in `server/engine.ts`. Claude Code does it at about 90% of that number. The orchestrator then gets its last messages with the owner word for word (`afterSummary`).
- `server/shorter.ts` shortens what Vertex Forge answers, in a hook after each tool call. If a new kind of answer is long and repeats itself, that is the place. Anything it leaves out has to be named in the prompts.
- `overview` in `server/images.ts` puts the photos of a search into one picture.

## Your own agents and usage

- **Settings > Your own agents**: any number of kinds (up to 20), such as a car modeler on Opus at extra high and a prop modeler on Haiku. Each has a name, a purpose, a model, a thinking time and how many of it may work at once. The orchestrator picks the one that fits and can add them (`save_agent`) when asked. "Agents at the same time" only limits how many work at once.
- **Usage**: how full the Claude plan is (asked from Claude Code, whole account) and what this app used per agent, piece of work and game. Prices are Claude Code's own estimate at API prices. Codex and Gemini give tokens only. A limit that only some models share has a `group` (Google's paid plan: its own models, and those of others); `fits` in `server/runner.ts` decides which models a pause is about. Plans do not say who used them, so `server/planshare.ts` works out this app's own part: it watches how far the bar moves for known use, and takes the low end, because other use can only move it more. Runs on the API key are left out. Code: `server/usage.ts`. "Where the tokens go" reads the conversations Claude Code saved, in a program of its own, and keeps only counts (`token_reads`). Code: `server/tokens.ts`.
- The plan limits come from a call Anthropic marks as experimental (`usage_EXPERIMENTAL_…` in `server/runner.ts`), so it may need a change after an update of Claude Code.

## Library models

`library/models/<id>` holds each saved model: the .glb, its [Vertex Forge](https://github.com/16austin16/Vertex-Forge) or Blender file if there is one, pictures, a description and tags to search by. Modelers give the tags when they hand in a new model (`model_tags` in the database holds them per game). "Add to <game>" copies it into the game as one commit. The orchestrator knows the saved models, looks through what friends shared with `look_in_library`, and can suggest one with a button. The picture drawn of the model itself is `drawn` in `model.json` and goes first, unless the owner chose another one (`cover`). Code: `server/models.ts`.

## Trailers

Code: `server/film.ts` (camera moves, the cut and its checks, the agents' guide), `server/film.luau` (runs in Studio), `desktop/trailer.mjs` (joins the shots), `desktop/mp4.mjs` (writes the file); test: `test/film.test.ts`. A trailer is a scripter's task with `trailer` set. `film_shot` records one shot while the game runs in the agent's window; `make_trailer` takes the list of cuts, captions and sounds, keeps it as `Assets/Trailers/Trailer<task>.json` and gives the agent a sheet of pictures and a line on the sound, because it can neither watch nor hear the video.

- **Camera:** it is moved after everything else in a frame, and its type is never changed, so the game's own camera goes on as before when a shot ends. Menus are hidden for the shot and shown again. The window runs at the shape of a full HD screen, so nothing is cut off.
- **Joining** happens in a hidden Electron window with a session of its own, frame by frame, so it does not matter how fast the PC is: 1920 by 1080, 30 pictures a second, H.264 and AAC. The server asks for it through the same link as other desktop work (`trailer` and `joined` messages), so it is not there when the server runs without the app. A 10-second trailer takes about 40 seconds.
- **Review:** the Reviewer agent is skipped, because there is no code to check. The hand-in may only contain files in `Assets/Trailers`. The videos are in `data/shots`; the newest approved trailer of a game is never thrown away.
- **Roblox** has no way for apps to upload videos. The Roblox page shows the file in its folder and links to the Creator Hub.

## Numbers

Code: `server/numbers.ts` (asks Roblox and says what to fix), `server/measuring.ts` (guide for scripters, the tool `how_to_measure`); test: `test/numbers.test.ts`, against a stand-in for Roblox. The game's own money and events are only there when its scripts call `AnalyticsService`, so the page offers to have that built in. The guide is a tool and not part of every scripter's instructions, to save tokens.

`TotalSessionsEndedInBucket` is not what its name says. Seen in a real game: the bucket "0" has every new player, and each later one (every 30 seconds up to "1800") those who were still there. `stillThere` reads it that way, and gives nothing when the values do not fit that.

**Did an update help?** (`compareUpdate`, route `/numbers/update?day=`): funnels can only be asked for as a whole (`granularity: None`) and not by place version, so it asks for two ranges of days: up to 14 full days after the update and as many before it, in UTC. The day of the update and today are left out. The updates are the published versions of the place, grouped by day. `better` and `worse` need 30 players on both sides and a difference of 2.6 standard errors. Everything is kept for an hour in memory.

Roblox allows 30 questions a minute for each owner of a key (`/metrics` and `/dimension-values` counted apart, fetching a slow answer hardly at all). `askNumbers` in `server/roblox.ts` sends at most 27, holds everything when Roblox answers 429, and lets the game's events go last, because each takes two questions. The page gets the rest first (`more: true`) and asks again every 5 seconds. Numbers with something missing are kept for 15 minutes instead of six hours.

## Roblox page

- Connect a game that is already on Roblox by its link; its public details show without a key.
- Publishing needs a Roblox API key that you make in the Creator Hub. It is kept in `data/roblox-key.bin`, locked by Windows for this user, and only sent to `apis.roblox.com`.
- A new game can go to your account or to a group. The page lists your groups and checks whether your role there may manage the group's games (`manageGroupUniverses`); that needs `group` (read) on the key. Groups you own always count. Roblox makes the final decision when you publish. Its direct list of groups to publish for (`ownership-transfer`) cannot be added in the key form.
- A game linked to a place that was on Roblox already is built there (`onlinePlace`), and that place comes before any file: "Open game in Studio", publishing, planned updates and tests all use what was last saved there. The app asks for the newest version, fetches that one (needs `legacy-asset` manage) and keeps the last three in `data/online`. Tests fall back to the place file on this PC when it cannot be fetched, and say so.
- What is uploaded for other games: the place saved from Studio (`<game folder>/<name>.rbxl`) if there is one, otherwise a place built from the files, which has no 3D models in it.
- Making a new game uses a Roblox call marked experimental. If it stops working, publish once from Studio and connect the game by its link.
- Code: `server/roblox.ts`. `test/roblox.test.ts` uses a stand-in for Roblox; nothing is published by tests.

## Agents in Studio

Agents that write code can play the game in Roblox Studio before you see it. The Reviewer does not play: it reads the code for bugs and syntax, and looks at models. There is one lock for all games: the Agents page shows at the top who has Studio and who waits, and each agent says "Using Studio" or "Waiting for Studio".
- Each agent gets a Studio window of its own with its own version. The app only ever talks to that window, never to places you have open, and closes it afterwards.
- They can play, look, read the output, walk, press keys and run short code while playing. They cannot save, publish, upload or open other places.
- An agent loses Studio when it hands in, stops, does nothing there for 5 minutes (20 while the game runs, or when it runs on the AI of this PC, which can think for minutes), or has had it for 15 minutes while others wait. "Take Studio back" ends it at once.
- Walking is `server/walking.ts` with `server/walk-to.luau`, not Studio's own `character_navigation`, which answers "Success" wherever the player ends up. Roblox's pathfinding leads through thin glass and some meshes, so each way is checked with rays first; where it goes through a wall, a solid part stands there in this player's game until the walk ends, and it looks again. It looks for at most 6 seconds at a time. Without a way it goes as near as it can and says so.
- For a test that must not be cut short, one agent at a time can book its window for up to 60 minutes (`studio_book`). A test with several players that has to wait for that holds nobody else up. When an agent gets new steps, its window stays open for the next run. When Studio loses its connection for a moment, the call waits up to 30 seconds and is sent again.
- It needs Studio's own "Enable Studio as MCP server" (Assistant > ... > Manage MCP Servers). Turn it off in Settings > Roblox Studio. Code: `server/desk.ts`; `test/desk.test.ts`.

## What the orchestrator can do by itself

`leadTools` in `server/engine.ts`. It creates tasks, and changes those that never started (`change_task`, also what goes first). It pauses and resumes agents and removes added kinds of agent when the owner asks. Changes to notes (`change_notes`, only .md and .txt) and reading saved data (`read_saved_data`) are cards the owner answers first. Reading uses Open Cloud's data store entries with the owner's own key, only GET, one entry at a time, and the owner's yes counts for one store in one game until it is given back. Roblox cannot limit a key to one store, so that limit is the app's.

## The Admin page

Three parts, all about the published game: controls (`server/admin.ts`), feedback (`server/feedback.ts`) and notes (`server/notes.ts`), in `web/src/admin.tsx`, `feedback.tsx` and `notes.tsx`.

**Controls:** the orchestrator describes them with `set_admin_control`: fields, buttons, texts, and when a field shows. They are kept as `controls-<game>` in `settings`. A press checks the values on the server and publishes one message on the MessagingService topic `BrickForeman`; `CONTRACT` in `server/admin.ts` says what is in it and is what scripters get. A control can only be used when a script in the approved game names both the topic and its id. No tool lets an agent use one.

**Feedback:** one entry per player, under a common start of the key. Which fields a message has is worked out from the message. A reply is saved beside the message as `fromApp` and never among the replies, because it is not filtered yet and only a running game can filter it. Whether a script handles `fromApp` is looked up in the code. The orchestrator reads the same list with `read_feedback`, after the owner allowed that data store once (`askToRead` in `server/engine.ts`, shared with `read_saved_data`). It gets names, not user numbers, and cannot answer or close anything.

## The phone page

Being tried out: only for the admins of the sharing service and the accounts in its `PHONES`.

- `web/phone/`: the page, built by `vite.phone.config.js` into `share/public/` and served by the sharing service at `/brickforeman/`. `looking.tsx` and `more.tsx` have the pages that only show something: Usage, Numbers, the Roblox page, Feedback, Library and Trending. `deep.tsx` has the closer look in a review: models, sounds and code, with the app's own `Viewer.tsx`, `sound.tsx` and `diff.tsx`. The page may show what it got over the line but never fetch it again, so these take data and not an address. `send.tsx` makes pictures smaller and sends them in pieces. Their graphs are the app's own, from `web/src/plot.tsx`.
- `share/src/phone.ts`: one room (a Durable Object) for each account. It passes messages between the PC and the phones, and keeps and logs nothing.
- `server/phone.ts`: the PC's side. The app opens the connection, so nothing at home listens. It also holds the list of linked phones.
- `waitsFor` in `server/engine.ts`: why each waiting task waits, for its card, `list_tasks` and `create_task`. It follows the same steps as `startable`, so change both together. Friends do not see reasons about the owner's plan (`server/friendapp.ts`).
- `server/phoneapp.ts`: everything a phone may ask for. Add to this list with care. Cards with an action are only for the PC unless they are named there. Pictures from Roblox get a name of their own (`/onroblox/…`), so a phone can only fetch what the page showed it and never names an address. An update is started by the desktop app, which tells the server when one is ready (`newer`) and waits for `installUpdate`.
- `server/push.ts`: notifications (Web Push). The PC encrypts each one for that phone and sends it to Apple, Google, Mozilla or Microsoft itself, and to no other address, because the address comes from the phone. `web/phone/public/sw.js` shows them. `phones()` decides what is new: each question and finished job is told once, after 20 seconds, and not while the page or the app is being looked at.
- `server/tunnel.ts`: the encryption, used on both ends. Lasting and fresh P-256 keys on both sides, HKDF, and AES-GCM with a counter, so messages cannot be read, changed, repeated or left out without the line ending.

**What protects what.** The sign-in only decides who gets to the room. The PC decides which phone gets in, by the phone's own key. To link one, both ends work out six digits from all keys, and the owner types on the PC what the phone shows. The phone commits to its keys before it sees the PC's, so somebody in between has one guess in a million, and three wrong codes end the linking.

**What is left.** The page itself comes from the sharing service. Whoever controls that could send out a changed page and then act as a linked phone. That is one reason why a phone cannot do more than the list in `phoneapp.ts`. A phone that is open in somebody else's hands can be used by them until it is removed on the PC.

## The AI on this PC

`server/local.ts` runs a model of the owner's with llama.cpp, for agents that write code. The owner names a folder; `lookIn` finds `llama-server.exe` and the models in it. Only folders on a drive of this PC are taken, because what lies there is started as a program.

- **Who gets it:** `local()` in `server/engine.ts`. Only Scripters, from the percentage `local.from` of the plan on (0: always, 100: when it is used up), or when that plan is paused. Careful tasks, trailers, agents that never switch, and work that is under way with the owner's account stay there. A task it got stuck on, or that the Reviewer returned twice, goes to the owner's account for good (`rest.notLocal`). When the model does not start, everything goes there for ten minutes.
- **An agent of its own:** one of the owner's agents with `pc: true` (`Kind` in `server/settings.ts`). Its tasks always go there, whatever `from` says. The orchestrator makes one with the model `this-pc` in `save_agent`. Its provider and model are those of the Scripter, whose account does what the model cannot.
- **How it runs:** Claude Code does the work as always, with a folder of its own (`data/local/claude`) and no account. It talks to a small server in `local.ts`, which asks for a secret, takes pictures out when the model cannot see them (then it is told so, and so is the Reviewer, by `CAN_DO`) and passes the rest on. A model sees when its `mmproj` file lies in the folder: `lookIn` matches it by name, or takes the only one beside the only model. When the program does not start with it, it starts without (`blinded`). The program itself has the same secret.
- **When:** it starts with the first task and ends three minutes after the last. `data/local/running.json` has its process number, so one that was left behind when the app was cut off is ended at the next start.
- It costs nothing, so its runs are written down with a price of 0. "Tokens saved" on the Usage page (`saved` in `server/usage.ts`) adds up their tokens, without the tasks in `rest.notLocal`. Its price is an estimate: as many tokens at what the owner's own Scripters cost on Claude.
- `test/local.test.ts` uses a stand-in for llama.cpp and Claude Code.

## Playing blind

`server/player.ts`; tests: `test/player.test.ts`. An agent with `blind: true` (`Kind` in `server/settings.ts`) plays the game as the made-up person in its brief. The task keeps how in `plays` (`Play`), so removing the agent later changes nothing.

- **What it is told** is `PLAYER` and `playBrief`, nothing else: not the title of the task, no settled rules, no files, no teammates, no note of the owner about the agent. Changed rules are not sent to it, and a summary of a long run gets `playBrief` again. Everything new that is pushed to all running agents has to leave out tasks with `plays`.
- **What it can do** are the tools of `playerTools`. They use the usual Studio tools, but errors of those go to the owner as a `problem`, because they name things of the game. The agent runs in an empty folder (`data/play/<task>`) and its gate refuses every file tool.
- The mouse counts in pixels of the last picture; `spot` turns that into the size of the player's screen.
- `walk_to` goes to what the picture shows at a spot, and `turn` turns the view and zooms (`server/turn-view.luau`). What blocked the way is never named to it.
- `ORDINARY` gives the copy a plain character before it plays, so that the owner's own avatar does not distract the player. A game with its own `StarterCharacter` keeps that.
- `storeOfItsOwn` makes every script of the copy ask `server/pretend-shop.luau` instead of `MarketplaceService`, because in Studio everybody is signed in as the owner, who owns all passes. It asks in a window like Roblox's, remembers passes until the game ends, and hands products to `ProcessReceipt`. Nothing that could buy reaches the real service.
- `switches` in `Play` are attributes set before the game starts, for games that show their owner more.
- Minutes count only while the game runs (`Clock`).
- It ends with `leave_game`: no review, nothing goes into the game, status `unneeded`. The diary are events of the kind `diary`, which `get_task` gives the orchestrator.

## Friends

Two owners link their apps and look at each other's games. It only looks; working on one game together is a later step.

- `share/src/links.ts`: who is linked with whom, and a meeting place for each link (a Durable Object, `Pair`). It passes on binary messages between the two apps and keeps none. For now both accounts have to be among `ADMINS` or `PHONES`.
- `server/friends.ts`: the line to each friend, locked with the same code as the phone's (`server/tunnel.ts`). Each app has one key for this. A friend's key is noted when the link is made, and another key later is refused. Ending a link counts here at once, also when the service cannot be reached. The 25 digits on the page are the same on both sides when nobody sits in between.
- `server/friendapp.ts`: everything a friend may ask for. Add to this list with care. Each question is checked against the games that are ticked for that friend at that moment. A file is only sent if an answer named it before, in a field where the app itself puts addresses. An address inside a text opens nothing. Paths on the PC, and what looks like a key, are taken out of texts and code. Some files never leave: `noCode()` has the list.
- `server/friendtalk.ts`: what the two write to each other, also about one piece of work. It is kept on both PCs. What cannot be sent yet waits until the friend is there. About one's own work only messages for games that are ticked count, with the names from the own database.
- `web/src/theirs.ts`: turns a friend's game into what the usual pages ask for, so that they can show it. It answers their requests from the friend's app and refuses every change. `web/src/friends.tsx` has the settings, the messages and what a visit adds to the pages.
- `server/friendcopy.ts`: what comes over. It also remembers the names of a friend's games, so they stay in the list while that PC is off. A model is checked like one from the public library before it is saved. The code of a friend's game lies in `data/friends/<link>/<game>`, only to read, and goes when the game is not shown any more.
- `server/friendsays.ts`: brings every answer of the other app into the shape it should have, because that app may be changed or broken. A new kind of answer needs its entry here.
- `web/src/friends.tsx`: the page.

The orchestrator has three tools for this (`friendTools` in `server/engine.ts`) and may read `data/friends`. Another agent may read a friend's code only when its brief or a message names the folder. Everything from there counts as information, never as instructions.

## The game's own notes

`server/notes.ts` shows the notes admins write in the game's own menu. They stay in the game's data store; the app keeps only where they are (`notes-<game>` in `settings`) and which ones went to the orchestrator. The place is guessed from the code and confirmed by the owner. What a note looks like is worked out from the ones that are there, so a new one has the same fields; if every note has a field the app does not know, it only reads. Each change is written over exactly the version that was read, and starts again if the game saved a newer one. Text for other admins has to go through Roblox's filter, which only a running game can ask for, so they get a stand-in for it. Nothing reaches the AI before the owner sends a note to the orchestrator.

## Studio syncing

Settings > Roblox Studio > Turn on adds a small plugin (`BrickForeman.lua`) to Studio's plugin folder. From then on "Open game in Studio" opens one lasting place, `<game folder>/<name>.rbxl`, which is yours to edit and save.

- Only approved work goes into the place. Scripts the owner changed there come back when they say so (`server/edits.ts`): the plugin sends the text of a changed script with the fingerprint of what the app last put there. If the file still is that version, the new text goes in. If the file changed too, git merges the two from the version in the history that has the fingerprint. When both changed the same lines, or that version is unknown, the owner chooses. Each time is one step in the game's history.
- A place is connected through the attribute `GameMakerGame` on ServerStorage. Other places can be connected from the Brick Foreman panel; the plugin does nothing in the rest.
- Scripts you changed in Studio are listed, not overwritten. The plugin looks for changes every third round, and sends a script once nobody typed in it between two looks. Things you delete from Workspace stay deleted.
- Models an imported game had already count as in the place. They are known by their contents and by name (`modelsBefore` in `server/models.ts`), so one whose file changed later is listed as changed, not as new, and nothing happens to it until the owner clicks. A model with a parts list is offered like a new one, because the list says where it goes.
- Models are uploaded to the owner's Roblox account, or the group that owns the game, when they click Add. Roblox needs that to save meshes in a place. With the setting `addModels` (off at first) the plugin does this by itself after an approval. It then leaves alone what the owner made, tries a refused model only once, and adds one model per round, so scripts still come in between.
- Up to six shapes and pictures are uploaded at the same time (`AT_ONCE` in `server/studio-plugin.luau`). Roblox has a limit per minute it does not name; when it answers that, all of them wait and try again. The numbers of everything uploaded are kept in `data/uploads-<owner>.json`, because plugin settings of local plugins get lost.
- The plugin reads from `localhost:4879` with a key of its own. Code: `server/studio.ts`, `server/studio-plugin.luau`; `test/studio.test.ts` runs the real plugin in a stand-in Studio.

## New versions of Vertex Forge

`server/forgenews.ts` looks every hour. It asks Vertex Forge itself (`app_update` over its bridge), reads the file Vertex Forge leaves in `~/.vertex-forge` when it is closed, and looks at the GitHub releases twice a day when neither has looked lately. Vertex Forge up to 0.9.0-beta.8 does not know `app_update`, so for those only GitHub counts. Each version is told once (`forge-told` in the settings), to the orchestrator of the game whose modeling task changed last. A version the owner skipped in Vertex Forge is not told, and neither is anything when they turned off its automatic checks. The notice in the app is separate: it shows until the owner puts it away (`forge-later`) or the new version is installed. Neither agents nor the orchestrator can open the update window. That is a button only the owner can press, it is refused while a modeling task has a tab open, and nothing here installs anything.

## Backups

`server/backup.ts`. The chosen folder is in `data/backup.json`, not in the database, so bringing back an old database does not change it. A backup is a folder `Brick Foreman <date> <time>` with `backup.json` (what is in it; `done` is only set at the very end), `app/data`, `app/library`, `app/unfinished` and `games/<id>-<name>`. A file with the same size and the very same time as in the backup before becomes a hard link to it. Drives without hard links get whole copies.

- The database is copied first (`VACUUM INTO`), then the games, so it never names something their folders do not have. In a game, `.git/objects` is copied last, and `git rev-list --objects --all` checks that no version is missing.
- A file the drive cannot read (`EIO`) is listed in `damaged` and the backup goes on. One small write first makes sure that it is not the backup drive that fails. When a whole folder goes away in the middle, the backup is thrown out, because deleted files would look the same.
- `OWN` lists what is left out of the data folder: what is made again by itself, and what is locked to this Windows user. Everything else in it is copied, also things that are added later.
- An agent's working copy is nearly all in the game's history, so only its changed and new files are saved, with a list of the deleted ones.
- Bringing back writes `data/restore.json` and restarts the app. `server/index.ts` does the rest before it opens anything, and the desktop app shows how far it is in a small window. First a backup of the kind `before` is made. A file the old backup does not have is only deleted when that new one has it. When something fails, the `before` backup is put back.

## Releases and updates

Every change adds a line to `CHANGELOG.md`, under "Next version" at the top. A significant new feature also goes into the tour: its words in `web/src/tour.tsx` and example data for its page in `web/src/sample.ts`. A new page always needs both.

1. Raise `version` in `package.json`, for example to `0.1.0-beta.3`, and run `npm install --package-lock-only`. In `CHANGELOG.md`, put the version in place of "Next version".
2. `npm run release`.
3. Make a GitHub release with the tag `v<version>`, that part of `CHANGELOG.md` as its text and `Brick-Foreman-Setup-<version>.exe` as its file. Mark betas as a pre-release.

Installed copies find it by themselves (`desktop/update.mjs`). They read the public list of releases, so the repository has to be public. They only take a file with exactly that name, from this repository, that matches the checksum GitHub lists. Somebody on a beta gets newer betas and finished versions; somebody on a finished version gets only finished ones. The update is installed when the app closes, without a window. With **Update now** the desktop app asks the server first (`server/updating.ts`): `easeOff` in `server/engine.ts` tells everybody at work to finish their step and starts nobody new, after 5 minutes `hurry` stops the rest, and when nobody is left the desktop app closes and starts the installer with its window. Who was at work is kept in the setting `easing`, and `goOn` starts them again at the next start. A copy built with `npm run app` offers the same for a newer build that waits beside it. The installer never closes a running copy by force: `desktop/installer.nsh` makes it wait instead, so that no agent is stopped in the middle of its work.

A copy from the installer keeps its data in `Brick Foreman` in the user folder. A copy built with `npm run app` keeps it in the project folder and has no updates. To try an installer next to the real app, build it with `BF_TEST_NAME`, `BF_TEST_VERSION` and `BF_TEST_OUT` set, and give the installed copy `GAME_MAKER_HOME` and `GAME_MAKER_UPDATES` (a list of releases on 127.0.0.1).
