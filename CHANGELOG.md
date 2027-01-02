# What's new

## Not released yet

**New**
- An agent can **play your game blind**: as a made-up person who knows nothing about it. It sees only the screen, and has keys, a mouse (or a finger on a phone) and a diary for what it likes, skips, buys and why. It never gets your files, settled rules, prices, chat or other tasks. Add one in Settings, Agents, with "Plays the game blind", or ask your orchestrator, and say who should play: age, taste, patience and how many Robux they have. It walks around as an ordinary Roblox character, not as your own avatar. It starts without your passes, and what it buys in the game works, but no real Robux move. [How to use it](docs/TUTORIAL.md#let-somebody-play-who-knows-nothing)
- The **AI on this PC can look at pictures**, when the file for that lies beside the model (its name begins with mmproj). It then checks its own work on the screen too. Without the file, or when it does not load, everything stays as it was.

- A **waiting task says what it waits for**, on its card and to your orchestrator: your plan's usage and when it goes on, no free place, another task, or the AI on this PC with something else to do first.
- **Did an update help?** on the Numbers page: pick an update, and see how far new players got before and after it, step by step, and how many stayed 1, 5, 10 and 20 minutes. Only differences that are hardly chance are called better or worse. The steps need a game that reports them.
- Agents **get around your map much better**. They find narrow doors, go around shop windows, and get over low fences. An agent that plays blind now points at a spot it sees and walks there, and it can look around and zoom like a player with a mouse. Before, it had to guess for how many seconds to hold W.
- The setting **Renews on day** for your API credits says where to find that day.
- An **agent's chat follows along** as new messages and pictures come in, and so does the chat with the orchestrator. Scroll up and it stays where you are reading; **Go to the newest** takes you back down.
- **Brick Foreman's share**, in Settings, Accounts: choose how much of a plan your agents may use, for each week and for each 5 hours. Only what Brick Foreman uses counts, so what you use elsewhere does not take from it. The Usage page shows about how much of each plan was Brick Foreman and how much was something else. The app keeps measuring while agents work, so this gets better with use.
- The usage pop-up at the bottom left shows each plan in a block of its own. A paid Google plan has two allowances, one for Gemini models and one for Claude and GPT models: they stand under their own headings, and when one is used up, agents on the other go on. A Claude model of the Gemini plan says so in its name, and the orchestrator can choose whose plan an agent uses. Before, it took your Claude plan when both had the same model.
- **Gemini** as a third choice beside Claude and ChatGPT, for the orchestrator and every agent. It uses your Google AI plan, or the small free amount without one. Set it up in Settings, Accounts: the app downloads Google's own program (about 340 MB), and you sign in on Google's page. When a plan is used up, another account you are signed in to takes over: Claude first, then ChatGPT, then Gemini.

**Fixed**
- "Stop at" for Gemini in Settings, Accounts was not saved.
- An agent that tested your game heard "Success" after every walk, also when it stood in front of a wall. Now it hears whether it arrived, and otherwise where it stopped, how far is left and what is in the way.
- An agent lost its Studio window after 5 minutes without a click, also while your game was running and it waited for something in it. While the game runs it has 20 minutes now, and so does the AI on your PC, which thinks longer between two steps.
- Agents can type into text boxes while they play your game, such as a name for a shop. Before, Studio refused it every time. Keys they call Enter, Shift or 1 work too.
- When Studio broke down in an agent's window, because the graphics card stopped answering, the agent waited for it until you clicked the message away. The app closes that window by itself now, and the agent goes on in a new one.
- An agent on ChatGPT could stop at once and say that the project is read-only, although it can save files. Codex told it so about tools of its own, which the app does not use.
- When you raised the percentage from which scripting moves to the AI on your PC, new scripting tasks still went there until your usage reset, even after a restart. The new percentage counts right away now.
- The Numbers page asked Roblox more than the 30 questions a minute it allows, so some numbers were left out or it said "Roblox answered 429". Questions wait their turn now. What is there already shows at once, and what players do follows within a minute or two.
- **When new players leave** on the Numbers page was wrong: it took seconds for minutes, and players who were still there for players who left. Far more can leave in the first five minutes than it said, so "What to fix first" may change too.
- On the Numbers page, the steps of new players had the heading FUNNEL_TYPE_ONBOARDING, a code word of Roblox. They are called "New players' first steps" now.
- When an agent tried your game as a phone with a notch, its clicks landed beside the button it meant. They hit now.
- A click at the moment another agent's Studio window closes was never answered, and the agent waited a minute for it. Now it goes on after a few seconds and looks at what happened first.

## 0.1.0 beta 14, 1 January 2027

**New**
- **AI on this PC**, on the Agents page: a free model on your own graphics card writes code, so your plan lasts longer. You choose the percentage of your plan from which scripting tasks go to it, or let it do all of them, and where everything else stops. The app starts the model when a task needs it and ends it a few minutes later. The orchestrator, modeling, careful tasks and the Reviewer stay with your own account, and a task it gets stuck on goes back there. It needs llama.cpp, a model and a strong graphics card. [How to set it up](docs/TUTORIAL.md#save-on-usage)
- **An agent of its own for the AI on this PC**: add it with one click, or ask your orchestrator to. What you or the orchestrator give to that agent always goes to this AI, whatever the percentage. What it gets stuck on goes to the Scripter's account.
- **Tokens saved** on the Usage page: what the AI on this PC read and wrote instead of your plan, and about what that would have cost. Work your own account had to take over is not counted.
- Being tried out, and not open to everybody yet: the games of a **friend** are in your list of games now, and open in the same pages as your own. You can look at everything there, but not change it. You link with a friend in Settings, Friends. Both of you need this version.
- You and a friend can **write to each other**, also right under a piece of work. What they say about your game can go to your orchestrator with one click. A message waits when their PC is off.
- Several approved map changes at once: **Add all** in the Brick Foreman panel in Studio puts them in one after another. It asks once, each one stays its own step in Undo, and it stops if one does not fit, because the ones after it may build on it.
- A game that was put on Roblox from this app can be built in its online place from then on: **Build in the online place from now on**, under "Connect an online place instead" and on the Roblox page. "Open game in Studio" opens that place then. You can switch back.

**Better**
- Your **orchestrator hears when work comes back**. It sees what the Reviewer or you sent back with its next turn. When a task came back three times, it hears that at once, also while you are away. So a rule like "after three times, give it to another agent" works by itself.
- The **Reviewer reads what was said to an agent after it started**, from you and from the orchestrator, and your answers to its questions. Where that changes the brief, it counts.
- The Reviewer knows that the AI on this PC cannot see pictures. It asks for test results in words instead of a screenshot.
- An agent that takes over a task gets its own tries with the Reviewer. Before, the tries of the earlier agent counted for it too.
- Pictures in the chat, in an agent's steps and in the library open big inside the app instead of in the browser, which could not show those of a friend's game.
- "Connect an online place instead" takes the link of your game right there.

## 0.1.0 beta 13, 1 January 2027

**New**
- Being tried out, and not open to everybody yet: **Friends**. Link with a friend who uses Brick Foreman too, and look at each other's games while both PCs are on. You see what their agents are doing and made, with pictures, 3D models, sounds and code changes. You can copy their models into your library. Each of you picks which games the other sees, and nothing is shared until you tick it. Nobody can change anything in the other's game. What goes between the two PCs is encrypted, and the sharing service cannot read it.
- Your orchestrator can look into a friend's game when you ask for something from it. It reads the approved code there and what the agents made, and plans the same for your game. Before it adds one of their models, it asks you.

## 0.1.0 beta 12, 31 December 2026

**New**
- Being tried out, and not open to everybody yet: Brick Foreman on your phone. Read the chat, write to the orchestrator, answer questions, and look at finished work and approve it, while your PC runs at home. You sign in with the GitHub or Discord account you use for sharing and link the phone once with a code. You can send pictures and screenshots to the orchestrator and to agents, pause all agents, and start an update of the app from there. In a review you turn 3D models with your finger, listen to sounds and pick a version, and read what changed in the code. It also shows how much of your plan is left, how your published game is doing, its page on Roblox with what players can buy, what players wrote, your library, and what is popular on Roblox, and can tell you when a question or finished work waits. It is off until you turn it on under Settings, Phone.
- **Pause all agents** on the Agents page. Everybody finishes their step, and nobody starts until you let them go on, also after a restart. The orchestrator still answers you meanwhile, and you can review.
- The orchestrator can read the feedback from your players, after you allow it once. Ask what they want, and it tells you what it would build and what you could answer. It cannot answer players itself.

**Fixed**
- The Feedback tab on the Admin page could stay empty although players had sent feedback. Roblox answers the way the app asked for the list with nothing, and no error. The app now asks differently, and says so when it really finds no feedback.
- One damaged message hid all other feedback of that player.
- When Roblox was busy for a moment, feedback and other saved data showed an error at once. The app now asks again a few times first.

## 0.1.0 beta 11, 31 December 2026

**New**
- Wherever the app asks you to add a permission to your Roblox key, it now links to your keys in the Creator Hub. The orchestrator gives you the link too.

**Fixed**
- In a game with more than 60 map changes, agents could not hand in work, check their map changes or open Studio. The message named a different file each time and said it "must return { about = ... }", although the files were fine.

## 0.1.0 beta 10, 31 December 2026

**New**
- **Trailers**: ask the orchestrator for a trailer of your game, or of a new update. A scripter films up to 16 shots in its own Studio window, with a moving camera and without menus in the way. The app joins the best parts into one video of 5 to 30 seconds in full HD, with fades, short captions, your logo and sounds made from code. You watch it in Review like other work, and find it on the Roblox page under **Trailer**. Uploading is up to you, in the Creator Hub: Roblox takes videos only by hand, and three a month.
- **More on the Numbers page**: what players earn and spend of the game's own money, how much a player has on average, and how often things happen in the game. Your game has to report these to Roblox itself. **Ask the orchestrator** on the Numbers page starts that: it shows you a short list of what it would report, and then a scripter builds it in. It is free, only counts in the published game, and shows up about a day later.
- **Lights in map changes**: agents can now put real lights on lamps, signs and other things in the map, and change or switch off lights that are there. They can also tag things for the game's scripts to find, and keep what belongs together in one folder. Before this, a script had to add all of that when the game started. If Studio was open while the app updated, close it and open it again first.

**Fixed**
- The orchestrator, and agents on long tasks, did not know about new features after an update, or about some changed settings. Claude Code keeps the instructions a chat started with until the chat is summarized. The app now tells a running chat what changed, once, with your next message.
- During an update, agents that waited for Studio opened it as soon as another agent paused, so the update took minutes longer. Now nobody gets a new Studio window once an update begins, and those in line pause at once.
- The Admin page told you to add "universe-messaging-service" to your Roblox key, but the list in the Creator Hub calls it **messaging-service**.
- An agent whose chat was summarized while it paused for an update started to work again.

## 0.1.0 beta 9, 31 December 2026

**New**
- **Where the tokens go**, on the Usage page: what your agents spend on thinking, writing, new material and reading long chats, for each agent and tool, and what stands out the most. The app reads the conversations that Claude Code saved on your PC when you click **Analyze**. It keeps only counts and uses no tokens for it. Runs on Codex are not in it.
- **API credits beside your plan**: Claude Max comes with $100 of API credits each month and Ultra with $200. Save an API key in **Settings**, **Accounts**, say how much there is each month and how much to leave for other things, and choose: use it first and then your plan, or only when your plan has run out. Agents stop using the key at that amount and go on with your plan, your other account, or when your usage is back.
- The Usage page and the usage ring show what is left of your API credits this month. The app counts what its agents used, because Anthropic does not tell apps the balance of a key.
- If Claude only runs on an API key, you can set an amount each month there too. Agents then wait at it until the next month.
- **Sounds from code**: ask the orchestrator for a sound, such as a button click, a cash register, wind or an engine note. A scripter makes it for free, in two to four versions. In Review you play each one, pick the one you like and approve it. Then put it on Roblox with one click on the Roblox page, one by one or all at once. For voices, music and other real recordings, the Creator Store is still the better place.

**Uses fewer tokens**
- The orchestrator sees the photos of a search in one overview picture. Many single pictures filled its chat, and then the whole chat was read again at full price.
- The orchestrator goes on from a summary at about 300,000 tokens instead of close to a million. It still gets your last messages word for word, and what is settled about the game is kept in full.
- Modelers keep more of their work in mind before their chat is summarized, so they forget less and read less twice.
- Answers of Vertex Forge reach agents without empty layout and repeated names, which is about a quarter less text.

**Fixed**
- Agents handed work in with tests left out, because the orchestrator told them that a run stops at 150 steps. Long tasks have been going on by themselves since beta 2, and now the orchestrator and the agents know that.
- When an agent started a test with several players, the new Studio windows could flicker over your other windows and hold on to the keyboard. They now go behind as soon as they show up.

## 0.1.0 beta 8, 31 December 2026

**New**
- A tour of every page, which says what each one is for and fills it with an example game. It also shows with pictures how to turn on the Studio plugin, connect your place and use its panel. It opens once by itself, also after this update, can be skipped at any time, and is always in **Settings**, **About**.
- When a version you sent back is ready again, its review starts with what you asked to change last time, with the pictures you added. Earlier requests are below it.
- In a copy built from the source code, the bar for a newer build has a **What's new** list with what changed since the build that is open.
- The chat shows code blocks, with colors for Luau and other languages and a **Copy** button, as wide as the chat. Links, italics, crossed-out words, lists inside lists, checklists, heading sizes and dividers show as they should too, also in briefs, summaries and release notes. The orchestrator knows what it can use. A link opens in your browser after the app has shown you its whole address.
- When a newer Vertex Forge is out, a notice at the top of the app says so, once for each version. **Update Vertex Forge** opens its own update window, where you confirm. The button waits while a modeler is working in it, because updating restarts Vertex Forge. The orchestrator also tells you what is new for your modelers and whether now is a good time. Under **Settings**, **3D modeling** you see your version and can check yourself.
- Daily backups, under **Settings**, **Backups**. Choose a folder, best on another drive, and the app copies your chats, tasks, library, pictures, unfinished work and the folders of your games there once a day. The first backup can take a while; after that only what changed is copied. **Bring back** puts everything, or one game, back as it was. What you had until then is kept in a backup of its own first. It is off until you turn it on. If a drive has damaged files, the backup saves everything else, and the app tells you which files they are and that the drive may be failing.

**Better**
- Modelers can use the new tools of Vertex Forge 0.9.0 beta 9: patches that follow a surface, a look for slits from all sides, fewer triangles without losing the shape, and long steps that go on by themselves. They can also delete groups, use lattices and start an empty scene now. When you pause a modeler, a long step in Vertex Forge is stopped first, so its work is saved.
- Agents waste fewer steps. They can read long results that Claude Code saves for them, which the app refused before. A mouse click works without saying which button, a modeler can save its scene again without naming the file, and when something is refused, the answer says what to do instead.
- Map changes can also set how the map loads and how much detail it keeps from far away: the streaming distances of the whole world, and the level of detail, streaming mode and render fidelity of buildings and other things. Before, you had to change those in Studio yourself.
- **Update now** first lets your agents finish their step and pauses them. Then the app closes, a window shows while the new version installs, and the app opens again, where the agents go on by themselves. You can cancel, or not wait for them. Before, the app just disappeared for a while. If you close the app yourself while an update is ready, Windows shows a message that it is being installed. A copy built from the source code has the button too, when a newer build waits.
- The Agents page shows work that is being checked first, then agents that are working, then what needs you, and what has not started yet at the end. The list beside the chat has the same order.
- The Admin page uses the whole window: controls, feedback and notes are cards side by side, and new notes are written next to the list.

## 0.1.0 beta 7, 30 December 2026

**New**
- The orchestrator can look through what friends shared with you, and through all your saved models. When something fits, it asks with a button, and your yes saves it in your library and adds it to the game.

**Better**
- In the library, each card of a 3D model shows the model itself. Before, models an agent made showed the pictures of their task, so several could look the same. Those pictures are still there when you open the model, and a thumbnail you chose stays.
- Admins of the sharing service can share as much as they like. For everyone else the limits stay as they were.

## 0.1.0 beta 6, 30 December 2026

**New**
- New page: Admin. It holds controls that reach every running server of your game, such as a message to all players or the start of an event. Ask the orchestrator for one: it designs the dialog, with text boxes, menus, sliders, player names, its own buttons and more, and an agent writes the script your game needs. Only you can press the buttons. Your Roblox API key needs one more permission for it, which the Roblox page describes.
- The Admin page also shows what players wrote in your game's own feedback form, and you can reply from the app. Your game runs each reply through Roblox's filter and hands it to the player. The orchestrator can add the script for that, or a whole feedback form.

**Better**
- The Notes page is now part of the Admin page.
- Agents that do not model get a much smaller copy of the game, without the Vertex Forge and Blender project files. Their tasks start sooner, and Windows Defender has less to check.

**Fixed**
- When a check was paused and its agent then got a message, the task failed and its version could not be checked any more. Now that version goes to the Reviewer after all.

## 0.1.0 beta 5, 30 December 2026

**New**
- An agent can book its Studio window for up to an hour, for a test that must not be cut short, such as letting the game run for 30 minutes. The Agents page shows until when.

**Fixed**
- Restarting the servers with a message for the players failed with "Arguments provided in the request are invalid". Planned updates with a message had the same problem.
- An agent that got new steps for a long task lost its Studio window, so a test in it had to start over.
- When Studio lost its connection for a few seconds, the agent started its test over. Now it waits until Studio is back.

## 0.1.0 beta 4, 30 December 2026

**The app**
- New page: Notes. It shows the notes you write in your own game's admin menu. You can add notes from the app, tick them off, and send the ones you choose to the orchestrator.
- The library has check boxes, so you can save, add to a game, share, approve or remove several things at once.
- The library's This game page shows only models. It no longer lists every approved piece as a design choice; you save those yourself, in Review.
- Learn from a project can now also learn from a game you have in Brick Foreman. It reads how approved work was made too, not only the files.
- Clearer wording in the app, the installer and the uninstaller, which now says that your games stay.
- There is a [tutorial](https://github.com/16austin16/Brick-Foreman/blob/main/docs/TUTORIAL.md) for your first game, with pictures.

**Your Roblox page**
- When you restart the servers, now or with a planned update, you can write a message for the players in them.
- You can remove pictures from "Made for this page", one by one or several at once, and put them back.

**Studio**
- Scripts you change in Studio can come back into the app. It shows what you changed, and puts it together with what agents changed in the same file. Restart Studio once to get the new panel.
- The Studio panel shows the file name of each map change, such as 01-CityHill, next to what it does.
- The app measures how much memory Studio windows take in each of your games, instead of counting on 3 GB for each. Agents wait when another window would not fit, and Settings shows the number.
- A test with several players waits until enough Studio windows are free. Before, the agent was told to leave the test out when other agents had windows open.
- In a test with several players, the window of a player who comes back stays behind your other windows too.

**Fixed**
- Work could stay with the Reviewer or an agent forever when your ChatGPT usage reached the limit you set just as it started.
- A check by the Reviewer that is silent for 10 minutes starts again once by itself, and none takes longer than 45 minutes. The orchestrator can also restart one when you ask.
- Picking another test player while Studio was still open could keep the save of the one before.

## 0.1.0 beta 3, 30 December 2026

**The app**
- The side bars can be dragged wider or narrower, and folded away with the small arrow on their edge. The menu then shows only its icons.
- The messages at the top, such as the one about used-up usage, can be closed. They come back only when there is something new to say.
- When a new version is ready, the app shows its patch notes.
- The usage ring at the bottom left shows the plan the orchestrator runs on, Claude or ChatGPT.
- Right-click any picture to copy it, for example from the Roblox page into the chat.

**The orchestrator**
- Can set reminders, for example for a deadline you tell it. You get a Windows notification and a line at the top of the app. One that comes due while the app is closed shows when you open it again.
- Reads the game's whole Roblox page: title, description, icon, images, numbers, what is for sale and planned updates.
- Can list and remove the test saves of a game. Saves that agents make only to check a piece of work go away when you approve it.

**Studio and models**
- Approved models can go into your place by themselves, like scripts do. Turn it on in Settings, Studio.
- With that setting on, they are uploaded to Roblox even while your place is closed, from a small Studio window in the background. This starts after your place was open once with this version.
- Adding models is faster: several shapes are uploaded at the same time, small models go first, and nothing is uploaded again after Studio was closed.
- Models you approved look real in every test, also while playing, before they are in your place.

**Maps**
- Map changes can use the game's own models, such as guard rails, and stretch each copy to fit. A copy can have its own shadows, collision, color and other properties.
- Map tests are much faster: a window that is still open only takes over what changed, and large map plans are worked out in about half the time.
- Agents check their map work for holes, steps, floating or stuck things and flickering faces before you see it.
- Agents can let a car drive a whole route by itself, also with a trailer, and get a list of every bump, jump and place where it gets stuck.

**Publishing**
- Games you build in their place on Roblox can be published from the app: it publishes what you last saved there, right away or as a planned update. The API key needs one more permission for this, legacy-asset (manage).
- Tests of such a game start from the map you last saved on Roblox, not from an older file on your PC.
- The Roblox page shows changes you made on roblox.com as soon as you come back to the app.

**Agents**
- You can keep a part of your ChatGPT plan for making pictures. Agents stop using it before that point.
- Photos you paste, and photos the orchestrator saves, are put into the task's folder, so modelers can line their work up with them and show you both side by side.
- Modelers give every new model tags, and the library search looks through them, with the words in any order. Ask the orchestrator to tag your older models, or change tags yourself under Edit.
- Modelers work faster with the newest [Vertex Forge](https://github.com/16austin16/Vertex-Forge): they build, measure and take pictures in groups instead of one at a time.
- Up to 20 screenshots and 12 before and after spots for each version, and whole test files can run in Studio.
- After a merge, the Reviewer only checks the files the merge touched, not the whole work again.

**Fixed**
- Large models, such as detailed engines, could freeze the app for many seconds while Studio windows loaded them.
- Pausing the agents did not hold work that was with the Reviewer, so an agent could start again during a pause.
- A planned update could have published an old place file from your PC for a game that is saved on Roblox. That file now only goes out if you choose it.
- A planned update that could not go out sometimes said nothing. The app now tells you why.
- A new version of a model could remove something you had put inside one of its parts in Studio. It moves along to the new version now.
- Some pictures a task names did not reach the agent.
- A material could be given a picture from outside the project folder.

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
