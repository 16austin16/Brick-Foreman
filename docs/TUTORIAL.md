# Tutorial: make your first game

You will make a small food truck game, from the first message to playing it in Studio. The pictures show a sample game, so yours will look a little different.

1. [Set up the app](#1-set-up-the-app)
2. [Let agents use Studio](#2-let-agents-use-studio)
3. [Start a game](#3-start-a-game)
4. [Talk to the orchestrator](#4-talk-to-the-orchestrator)
5. [Watch the agents](#5-watch-the-agents)
6. [Review the work](#6-review-the-work)
7. [Play your game](#7-play-your-game)
8. [Put it on Roblox](#8-put-it-on-roblox)

## 1. Set up the app

Install [Roblox Studio](https://create.roblox.com) and [Git](https://git-scm.com/download/win), then Brick Foreman from the [Releases page](https://github.com/16austin16/Brick-Foreman/releases).

The first time, choose what your agents run on. You can add the others later in **Settings**, **Accounts**.

![The first screen, with a choice between Claude, Codex and Gemini](images/welcome.webp)

- **Claude** uses the Claude Code on your PC and your plan, or an API key that costs money for each use.
- **Codex** uses your ChatGPT plan.
- **Gemini** uses your Google AI plan, or the small free amount that Google gives without one.

Then open **Settings**, **3D modeling**, pick [**Vertex Forge**](https://github.com/16austin16/Vertex-Forge) or **Blender**, and press **Download** if it is not on your PC yet. Skip this if you do not need 3D models.

## 2. Let agents use Studio

Agents play the game to test their work. Studio only allows that when you turn it on once:

1. Open Roblox Studio and any place in it.
2. Open **Assistant**, then **...**, then **Manage MCP Servers**.
3. Turn on **Enable Studio as MCP server**.

This also lets other AI programs on your PC use Studio.

### Turn on the Studio plugin

A small plugin puts the work you approve into your open place.

![Settings, Roblox Studio, with the Turn on button next to Syncing](../web/sample/plugin-on.webp)

1. In Brick Foreman, open **Settings**, **Roblox Studio** and click **Turn on** next to **Syncing**.
2. Restart Studio if it was open.
3. Studio asks whether the plugin may connect to localhost and change scripts. Allow both.

A place you open with **Open game in Studio** is connected already. For a place that you build in online, do this once in Studio:

![Studio with the Plugins tab open, and the panel of a place that is not connected](../web/sample/plugin-connect.webp)

1. Open the **Plugins** tab and click **Brick Foreman**.
2. Click **Choose a game**.
3. Click **Connect** with the name of your game.

## 3. Start a game

Click **New game** at the top left. Give it a name and say what players do.

![The New game screen, filled in for a food truck game](images/new-game.webp)

A few sentences are enough. Say what players **do**, how it should **feel**, and name a game it is a bit like. Then click **Create and start planning**.

Do you already have a game? Choose **Import a game** instead. Its folder is backed up first.

## 4. Talk to the orchestrator

The orchestrator is the one you talk to. It plans, asks you things, and hands work to the agents.

![The chat, with a question from the orchestrator and three answers to choose from](images/chat.webp)

- **Answer its questions** by clicking a card, or type your own answer.
- **Paste pictures** to show what you mean.
- On the right you see what is **in progress**, and what is **settled about the game**. Click the X next to something that no longer counts.

Good first messages:

> Start with one truck, three foods and customers who walk up and order. No shop yet.

> The colors are too dark. Make everything brighter and more cartoony.

> What should we build next?

**Tip:** start small. One thing you can play beats ten half-finished ones.

## 5. Watch the agents

Open **Agents** to see who works on what. Click a card to see every step. A card under **Up next** says what it waits for, such as your plan's usage or a free place.

![The Agents page, with two agents at work and the steps of one of them](images/agents.webp)

You can write to an agent while it works, or stop it. Studio windows may open and close by themselves while agents test. They stay behind your other windows.

Closing the app stops the agents. You can resume them the next time.

## 6. Review the work

Finished pieces land in **Review**. Nothing goes into your game before you approve it.

Turn models around with the mouse. The gray figure shows how big a player is.

![A food truck model in Review](images/review-model.webp)

For code, read **How to check it** and click **Try this version in Studio** to play it first. The **Code** tab shows what changed, if you want to look.

![The changed lines of a script in Review](images/review-code.webp)

Then choose:

- **Approve** puts it into your game.
- **Request change** sends it back. Write what should be different, like "The awning should be red and white". You can paste a picture too.
- **Deny** throws this version away.

Changed your mind later? Open the approved piece in Review and click **Undo this…**.

## 7. Play your game

Click **Open game in Studio** at the bottom left, then press **Play** in Studio.

Approved scripts go into your open place by themselves. Models and map changes can wait for your click in the **Brick Foreman** panel in Studio:

![The panel with two new models and a map change](../web/sample/plugin-use.webp)

1. **Add** puts approved models into the game. Their meshes and pictures are uploaded to your Roblox account.
2. **Put it in** changes your map. Save a copy of your place first, as it reminds you. With several map changes, **Add all** puts them in one after another.

Then save your place with **Ctrl+S**.

Does your game save things, like money? Use **Play as** below the button to start as a new player or as one with a full save. If there are none yet, ask the orchestrator to make some.

Tell the orchestrator what you noticed while playing. That is how the game gets better: play, say what is wrong, review, play again.

## 8. Put it on Roblox

Open **Roblox page**. Write a title and a description, and ask the orchestrator for an icon and pictures. They show up under **Made for this page**.

![The Roblox page screen, with an icon, a description and pictures](images/roblox-page.webp)

1. Under **Roblox API key**, open **How to make one** and follow the steps. The key lets the app publish for you, without your password.
2. Choose who owns the game: you or a group.
3. Save your place in Studio, so your newest models are in it.
4. Click **Put it on Roblox**.

New games normally start private. You choose who can play in Roblox's Creator Hub.

## Save on usage

Agents use up your Claude, ChatGPT or Gemini plan. In **Settings**, **Agents** you choose how many work at the same time, and which model each one uses.

![The settings for agents: how many work at once, and the model of each](images/settings.webp)

- **Fewer agents at once** use your plan more slowly.
- **Stronger models** do better work but use more. Strong ones pay off most for 3D models.
- You can let agents **stop at a percentage** of your plan, so some is left for you. Or give **Brick Foreman's share** in Settings, Accounts: then only what it uses itself counts, not what you use in other apps.
- **AI on this PC** writes code with a free model on your own graphics card, from a percentage of your plan on. It is slower and makes more mistakes, but the Reviewer still checks everything. To set it up:
  1. Download the newest Windows version of [llama.cpp](https://github.com/ggml-org/llama.cpp/releases) for your graphics card (the one with CUDA for NVIDIA), and unpack it into a new folder.
  2. Put a model beside it, as a `.gguf` file. With a graphics card of 12 GB and 64 GB of memory, Qwen4 35B A3B in the size Q4_K_M worked well for us. A model that does not fit the card is very slow, unless its name has an A with a number, like A3B. If the place you got it from has a file whose name begins with `mmproj`, put it there too: with it the model can look at pictures.
  3. On the **Agents** page, click **Set up** next to **AI on this PC**, choose the folder, turn it on, and click **Try it**.
  4. Choose when scripting moves to it. The app starts and ends the model by itself. While it works it fills the graphics card, so turn it off before you play a big game.
  5. To decide yourself what it does, click **Add an agent** there. Then tell the orchestrator, for example: "Give this to the Local Scripter". Small, clear tasks suit it best.

## Let somebody play who knows nothing

You know your game too well to see what is unclear in it. An agent can play it as a made-up person who sees it for the first time.

1. In **Settings**, **Agents**, add an agent and choose **Plays the game blind**. Your orchestrator can do that for you too.
2. Tell the orchestrator who should play: "Let Ava play on a phone. She is 9, loves animals, gets bored quickly and has 80 Robux." One task is one person. It can also start with one of your test players, for somebody who has played before.
3. When the person leaves the game, open the task in **Agents** and read the diary. The orchestrator reads it too and tells you what several of them have in common.

- The player sees only the screen. Your files, rules, prices, chat and other tasks stay hidden, so do not put hints into the description of the person.
- It looks like an ordinary Roblox player with plain clothes, not like your own avatar. That is only so in its test copy.
- The player starts without your passes and can buy things in a window that looks like Roblox's own. No real Robux move, and what is bought works for the rest of that play.
- If your game shows its owner an admin menu or free buttons, tell the orchestrator to switch those off for the player. In Studio everybody counts as the owner.
- It looks at many pictures, which uses a lot of your plan. Try one person before you send eight.
- These are made-up people. They show you what is confusing, annoying or badly timed, not what real players will spend.

## When something goes wrong

| What you see | What to do |
|---|---|
| An agent stopped or failed | Open it in **Agents** and resume it. Its work is still there. |
| Agents wait for Studio | Not enough memory or windows are free. They go on by themselves. |
| Agents cannot get into Studio | Check **Enable Studio as MCP server** ([step 2](#2-let-agents-use-studio)). |
| Paused: your plan is used up | It goes on by itself when your plan is back. You can still review. |
| You approved something that broke the game | Open it in **Review** and click **Undo this…**. |

Still stuck? [Tell us on the Issues page](https://github.com/16austin16/Brick-Foreman/issues/new/choose). More to discover: [all features](FEATURES.md).
