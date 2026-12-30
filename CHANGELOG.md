# What's new

## Next version

- Fixed: large models, such as detailed engines, could freeze the app for many seconds while Studio windows loaded them. They are now read outside the app itself, and about three times as fast.
- Fixed: pausing the agents did not hold work that was with the Reviewer, so an agent could start again during a pause. The check is now paused too, and starts again when you resume.
- Fixed: building a new version while the app was open could stop agents from testing until the app was opened again.
- Games you build in their place on Roblox can be published from the app: it publishes what you last saved there, right away or as a planned update. The API key needs one more permission for this, legacy-asset (manage).
- Tests use that place too: agents and "Try this version in Studio" now start from the map you last saved on Roblox, not from an older file on your PC.
- Approved models can go into your place by themselves, like scripts do. Turn it on in Settings, Studio. They are uploaded to your Roblox account or group when they go in.
- Adding models in Studio is faster: several shapes are uploaded at the same time, small models go first, and nothing is uploaded again after Studio was closed.
- Fixed: while models went in, a map change said "until you click" without showing a button. You can click it now, and it goes in once the model is done.
- The orchestrator can set reminders, for example for a deadline you tell it. You get a Windows notification and a line at the top of the app, and what is set is listed next to the chat. One that comes due while the app is closed shows when you open it again.
- When a new version is ready, the app shows its patch notes.
- The usage ring at the bottom left shows the plan the orchestrator runs on, Claude or ChatGPT.
- Approved models are uploaded to Roblox even while your place is closed, from a small Studio window in the background. When you open your place they only have to be put in. It uses the setting "Add approved models by themselves", and starts after your place was open once with this version.
- Map changes can use the game's own models, such as guard rails, and stretch each copy to fit. They stand in your map right away, without pressing Play.
- The Studio panel says when approved models go in by themselves, and that the place has to stay open for it.
- Test saves that agents make for a piece of work now go away when you approve it, unless you ask for one that stays. The orchestrator can list and remove the test saves of a game.
- Fixed: a planned update for such a game could have published an old place file from your PC. That file now only goes out if you choose it.
- Every picture a task names now lands in the agent's photo folder. Some were left out when the task was older or only gave the file name.
- You can keep a part of your ChatGPT plan for making pictures. Agents stop using it before that point.
- Right-click any picture to copy it, for example from the Roblox page into the chat.
- The orchestrator can read the game's whole Roblox page: title, description, icon, images, numbers, what is for sale and planned updates.
- Models you approved look real in every test, also while playing, before you click Add in Studio.
- Map tests are much faster: a window that is still open only takes over what changed, in seconds, and large map plans are worked out in about half the time.
- Agents check their map work for holes, steps, floating or stuck things and flickering faces before you see it.
- Agents can let a car drive a whole route by itself, also with a trailer, and get a list of every bump, jump and place where it gets stuck.
- Up to 20 screenshots and 12 before and after spots for each version, and whole test files can run in Studio.
- Photos you paste, and photos the orchestrator saves, are put into the task's folder, so modelers can line their work up with them and show you both side by side.
- After a merge, the Reviewer only checks the files the merge touched, not the whole work again.
- Modelers give every new model tags, and the library search looks through them. You can change the tags of a saved model under Edit.
- Older models can get tags too: ask the orchestrator to tag them.
- The search on the Public page finds models by their tags, with the words in any order.
- Modelers work faster with the next version of Vertex Forge: they build, measure and take pictures in groups instead of one at a time.
- Closed a gap: a material could be given a picture from outside the project folder.

## 0.1.0 beta 2, 29 December 2026

**Sharing**
- The public library is open to everyone. Look through it and save things without an account.
- Send models and design choices to friends by typing their GitHub or Discord username.
- One search box covers every library page.

**Agents**
- When your Claude or ChatGPT plan is used up, the other one can take over. You can turn this off for single agents.
- Up to 20 agents can work at once, and you can limit how many Studio windows are open.
- Agents can stop at a percentage of your plan that you choose.
- Agents can write to each other while they work.
- When two agents change the same file, their work is joined and checked again.
- Long tasks use less of your plan and no longer stop early.

**The orchestrator**
- Looks up photos of real things, such as cars, before they are built.
- Makes icons and other art with GPT, if you have a ChatGPT plan.
- Can change data your published game saved, after you agree to each change.
- Can give a started task to another agent.
- Tables show up properly in the chat.

**Publishing**
- Restart your game's servers from the Roblox page.
- Plan an update for later: it publishes and restarts the servers by itself while the app is open.

**Setup and speed**
- The app downloads Rojo by itself if you do not have it.
- Large map changes open faster after the first time.
- It keeps working after Roblox updates Studio.
- It can shut down your PC when all agents are done.

**Good to know**
- This is a beta. Restarting servers, planned updates and changing saved data have not been tried on a live game yet, so start with something small.
- You need Windows 10 or 11, Roblox Studio and Git. The [readme](https://github.com/16austin16/Brick-Foreman#what-you-need) has the full list.
- Windows may warn you, because the installer is not signed. Choose **More info**, then **Run anyway**.
- If you already have beta 1, the app finds this update by itself.

## 0.1.0 beta 1, 29 December 2026

The first version for everyone.
