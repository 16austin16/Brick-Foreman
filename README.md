<p align="center"><img src="desktop/icon.png" width="112" alt=""></p>
<h1 align="center">Brick Foreman</h1>
<p align="center">Make Roblox games with a team of AI agents.<br>You say what you want. They write the code and make the 3D models. <b>You approve every piece.</b></p>
<p align="center"><a href="https://github.com/16austin16/Brick-Foreman/releases"><b>Download for Windows</b></a> &nbsp;·&nbsp; <a href="docs/TUTORIAL.md"><b>Tutorial</b></a> &nbsp;·&nbsp; <a href="docs/FEATURES.md">All features</a> &nbsp;·&nbsp; <a href="CHANGELOG.md">What's new</a></p>

![The chat with the orchestrator, which asks how players should get their next truck](docs/images/chat.webp)

> This is a beta. Things can break or change, so keep backups of games that matter to you.

## How it works

1. **Describe your game** to the orchestrator. It asks questions and makes a plan.
2. **Agents build it**, each on its own piece, and try their work in Roblox Studio.
3. **You review** each piece: approve it, ask for a change, or deny it.
4. **Play it in Studio** and put it on Roblox when you like it.

| Watch the agents work | Turn new models around |
|:--:|:--:|
| ![Agents working on a food truck game, with the steps of one of them](docs/images/agents.webp) | ![A food truck model in Review, with buttons to approve it or ask for a change](docs/images/review-model.webp) |
| **Keep models for your next game** | **Get your Roblox page ready** |
| ![Six models in the library](docs/images/library.webp) | ![The title, description, icon and pictures of a game](docs/images/roblox-page.webp) |

The pictures show a made-up sample game.

There is more: import a game you already have, share models with friends, see how your game is doing, plan updates. [See all features](docs/FEATURES.md).

## What you need

- Windows 10 or 11
- [Roblox Studio](https://create.roblox.com), signed in
- [Git](https://git-scm.com/download/win)
- Something for the agents to run on: a Claude plan with [Claude Code](https://code.claude.com), a ChatGPT plan, a Google account (Gemini), or an Anthropic API key

The app can download the rest: [Rojo](https://rojo.space), which builds the games, and [Vertex Forge](https://github.com/16austin16/Vertex-Forge) or Blender for 3D models.

**Agents use up your plan, or cost money on an API key.** The Usage page shows how much.

## Get started

1. Download **Brick-Foreman-Setup** from the [Releases page](https://github.com/16austin16/Brick-Foreman/releases) and open it.
2. Windows may warn you, because the installer is not signed yet. If you got it from that page, choose **More info**, then **Run anyway**.
3. Follow the [tutorial](docs/TUTORIAL.md) to make your first game.

The app updates itself. Your games stay when you update or uninstall it.

## Is it safe?

- Agents work in a copy. Only what you approve goes into your game, and you can undo it.
- Agents never publish your game. Only you do.
- Your games, chats and keys stay on your PC. What the agents need goes to the AI you chose.

[More about safety and privacy](docs/FEATURES.md#safety-and-privacy)

## Problems and ideas

Tell us on the [Issues page](https://github.com/16austin16/Brick-Foreman/issues/new/choose). Everybody can read it, so leave out API keys and private parts of your game.

Known limits: agents cannot see the map of an imported game, only its files.

## For developers

<details><summary>Build it yourself</summary>

You need [Node.js](https://nodejs.org) 24 or newer.

```powershell
git clone https://github.com/16austin16/Brick-Foreman.git
cd Brick-Foreman
npm install
npm run app
```

Then open the **Brick Foreman** shortcut that appears in the folder. A copy like this keeps its games in that folder and does not update itself: get the new code and run `npm run app` again.

`config.json` is optional. It belongs in the `Brick Foreman` folder in your user folder, or next to this file if you built the app yourself. It can set, for example, `{ "maxAgents": 2, "shareUrl": "https://..." }`.

</details>

- [How it works, and how to change it](docs/DEVELOPMENT.md)
- [Running your own sharing service](share/README.md)

The app runs Claude through Claude Code or your own API key. If you want to offer it to others, read Anthropic's [rules](https://code.claude.com/docs/en/legal-and-compliance) first.

## License

Brick Foreman is under the [MIT License](LICENSE): use it, change it and share it, as long as the license text stays with it.

Parts made by others keep their own terms: `server/vendor/luau` (MIT), `server/vendor/jpeg-decoder.cjs` (Apache License 2.0), and the packages in `package.json`. One of those, Anthropic's Claude Agent SDK, is not open source and follows Anthropic's rules linked above.

Brick Foreman is not made or endorsed by Roblox, Anthropic or OpenAI.
