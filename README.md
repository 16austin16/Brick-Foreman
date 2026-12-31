<p align="center"><img src="desktop/icon.png" width="128" alt=""></p>

# Brick Foreman

A Windows app for making Roblox games with a team of AI agents. You talk to an orchestrator about your game. It asks questions, plans, and hands work to agents that write code and make 3D models. **Nothing goes into your game until you approve it.**

> This is a beta. Things can break or change, so keep backups of games that matter to you. Found a problem, or have an idea? [Tell us on the Issues page](https://github.com/16austin16/Brick-Foreman/issues/new/choose).

## What it does

- **Orchestrator:** describe your game in a chat, paste pictures, and answer its questions by clicking a card. It can change work that is still waiting, pause agents for you, and correct a line in your notes after you agree.
- **Reminders:** tell the orchestrator about a deadline and it reminds you in time, with a Windows notification while the app is open.
- **Saved data:** if you allow it, the orchestrator can look at one thing your published game saved, such as a list of notes from your admin menu. It asks once for each data store. It can also change something there, such as ticking off a note: you see the old and new values first, agree each time, and can bring the old version back.
- **Notes from your game:** if your game's admin menu has a list of notes, the Notes page shows it. Add notes there too, tick them off, and send the ones you choose to the orchestrator.
- **Agents:** see what each one is doing, step by step. Message, stop or resume them. Make your own kinds, such as four car modelers on a stronger model.
- **Review:** look at finished work, with 3D models you can turn and code shown as changes. Approve it, deny it, or ask for a change. An optional reviewer agent checks it for bugs first. Agents add pictures and short videos from the game, also at phone size.
- **Placing models:** agents decide where approved models stand, you look at it in 3D and approve it, and Studio puts them there. What you move or delete yourself stays that way. Models wait for one click in Studio, or go in by themselves if you turn that on in Settings.
- **Models in pieces:** a car can arrive with its doors, hood and damaged versions as separate models, each where your game's code looks for it. For real things, the orchestrator looks up photos first, shows you the ones it keeps, and asks you for what it can't find, such as a blueprint.
- **Roblox Studio:** agents try the game in Studio windows of their own, several at the same time. A window takes from 3 GB of memory for a small game to 7 GB or more for a big one; the app measures that and lets agents wait when there is no room. They can also test with two or three players at once, for things like trades. A small plugin brings approved work into your open place, and scripts you change there come back into the app when you say so.
- **Character animations:** agents make new ones for players and NPCs, and you put them on Roblox with one click.
- **Creator Store:** if you turn it on, agents may use free models and sounds. Every script is taken out of a model first.
- **Import a game** you already have, from its folder or from a Claude Code or Codex session. The folder is backed up and the backup is checked first.
- **Library:** keep models, and ways of making things, to use in any game. Tick several to save, add, share or remove them together.
- **Public library:** look through what others shared and save it to your own library, no account needed. Sign in with GitHub or Discord to share something yourself. An admin looks at it first.
- **Share with a friend:** type their GitHub or Discord username, and they find it under **Shared with me**. Nobody else sees it.
- **Roblox page:** title, description, icon and images, and a button that publishes to your account or a group. The orchestrator can read the page too, and you can right-click any picture to copy it. Restart the servers from there, or plan an update: it publishes and restarts the servers at a time you choose, once, every day or every week, while the app is open. You can add a message for the players in those servers, which a script in your game shows them. If you build the game in its place on Roblox, what you last saved there goes out.
- **Numbers:** how your published game is doing, from Roblox: players, how many come back, sales, where new players leave, and what to fix first.
- **Trending:** live Roblox charts with graphs of how many people play each game, to help you come up with an idea.
- **Usage:** what each agent and game used of your plan. With both a Claude and a ChatGPT plan signed in, the other one takes over when one is used up, and hands back when it returns. You can also let agents stop at a percentage you set, to keep some for yourself.
- **Limits you set:** how many agents work and how many Studio windows are open at the same time. The app can also shut down your PC when all agents are done.
- **Up to 20 agents at once,** each on the model you choose. When your Claude or ChatGPT plan is used up, the other one can take over, and you can tell single agents to never switch.
- **AI pictures:** icons, thumbnails and other art made by OpenAI's image model on your ChatGPT plan. You can keep a part of that plan just for pictures, or switch this off.
- **Two agents, one file:** when both changed the same file, the app joins their work after you approve one, and the Reviewer checks that both still work together. Lines that both only added are both kept. If they changed the same lines, the agent sorts it out first. Models, maps and test saves are never mixed.
- **Agents talk to each other** while they work, also a Claude agent with a GPT one, when their pieces have to fit together. You can read along.

## What you need

- Windows 10 or 11
- [Roblox Studio](https://create.roblox.com), installed and signed in. You play your game and put approved models and map changes into it there, and agents test their work in it
- [Git](https://git-scm.com/download/win)
- [Rojo](https://rojo.space), which builds the games. The app downloads it from its GitHub page if you do not have version 7.7 or newer
- One of these for the agents: [Claude Code](https://code.claude.com), signed in; an Anthropic API key, for which the app downloads Anthropic's Claude program; or Codex with a ChatGPT plan, which the app can download too
- For 3D models: Vertex Forge or Blender. The app can download both. You can leave this out if your agents do not have to make models.

Agents use up your plan or cost money on your API key. The Usage page shows how much.

## Install

1. Download **Brick-Foreman-Setup** from the newest entry on the [Releases page](https://github.com/16austin16/Brick-Foreman/releases).
2. Open it. It installs for your Windows user only and needs no administrator.
3. Windows may say it protected your PC, because the installer is not signed yet. If you downloaded it from the page above, choose **More info**, then **Run anyway**.

The first time, the app asks what the agents should sign in with.

## Updates

The app looks for a new version when it starts and every few hours. It downloads it by itself, checks it against the checksum GitHub lists, and installs it when you close the app. You can also press **Restart now**. If agents are working, it asks before it stops them. **Settings**, **About** shows your version and has a **Check now** button. [What's new](CHANGELOG.md) lists the changes in each version.

Your games, chats and settings are in a `Brick Foreman` folder in your Windows user folder, apart from the program. Updating or uninstalling the app leaves them alone.

## Start

1. In Roblox Studio, open **Assistant**, **...**, **Manage MCP Servers** and turn on **Enable Studio as MCP server**. Agents need it to test in Studio. It also lets other AI programs on your PC use Studio.
2. Make a new game, or choose **Import a game**.
3. Tell the orchestrator what you want.
4. Approve, deny or change what lands in **Review**.
5. Click **Open game in Studio** to play it.

Closing the window stops the agents. You can resume them later.

## Your games are safe

- Agents work in a copy. Only what you approve is put in your game, and each approval is one step in its git history.
- Agents never publish or upload anything. Only the buttons on the Roblox page do, and an update you planned there yourself. Publishing asks before it replaces something.
- Nobody checks what a friend sends you, so only save things from people you know. What you save from others is marked for your agents as a description of how something looks, which gives them no permissions.
- The orchestrator can prepare passes and developer products, but they are made or changed on Roblox only when you agree to its card, which shows every price.
- API keys are locked by Windows for your user, and the app's pages cannot read them. Claude Code keeps its own sign-in.
- Games, chats and your library stay on this PC. What agents need goes to the AI you chose. When the orchestrator looks up photos, its search words go to Wikimedia Commons and Openverse. The public library and the player counts for the trend graphs come from [this project's sharing service](share/README.md), which also sees the search words you type there. Apart from that, only things you share or publish go anywhere else.

## Not there yet

- The map of an imported game stays in Studio. Agents only see its files.
- The installer is not signed, so Windows warns about it.

## Problems and suggestions

Tell us on the [Issues page](https://github.com/16austin16/Brick-Foreman/issues/new/choose): choose **Something does not work** or **Suggestion**. The app has a link to it under **Settings**, **About**. Everybody can read issues, so leave out API keys and private parts of your game.

## Build it yourself

You need [Node.js](https://nodejs.org) 24 or newer.

```powershell
git clone https://github.com/16austin16/Brick-Foreman.git
cd Brick-Foreman
npm install
npm run app
```

Then open the **Brick Foreman** shortcut that appears in the folder. A copy like this keeps its games in that folder and does not update itself: get the new code and run `npm run app` again.

## More

- [How it works, and how to change it](docs/DEVELOPMENT.md)
- [Running your own sharing service](share/README.md)

`config.json` is optional. It belongs in the `Brick Foreman` folder in your user folder, or next to this file if you built the app yourself. It can set, for example, `{ "maxAgents": 2, "shareUrl": "https://..." }`.

The app runs Claude through Claude Code or your own API key. If you want to offer it to others, read Anthropic's [rules](https://code.claude.com/docs/en/legal-and-compliance) first.

## License

Brick Foreman is under the [MIT License](LICENSE): use it, change it, share it or sell it, as long as the license text stays with it.

Parts made by others keep their own terms: `server/vendor/luau` (MIT), `server/vendor/jpeg-decoder.cjs` (Apache License 2.0), and the packages in `package.json`. One of those, Anthropic's Claude Agent SDK, is not open source and follows Anthropic's rules linked above.

Brick Foreman is not made or endorsed by Roblox, Anthropic or OpenAI.
