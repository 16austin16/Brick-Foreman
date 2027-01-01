# Sharing service

A Cloudflare Worker for the optional account in Brick Foreman. It signs people in with GitHub or Discord, takes what they share, and lets admins approve it, deny it or take it down. Anyone may look through what is approved and download it, without an account.

People can also share something with friends only, by their exact GitHub or Discord username. Only those friends see it, and no admin does unless one of them reports it. Everyone can remove what they got, and block who sent it.

It keeps an account number, a name and a username for each person, who shared what with whom, who blocked whom, and reports. It does not ask for e-mail addresses, and it does not keep anything GitHub or Discord hands out for signing in.

Tests: `npm install` here, then `node --test test/share.test.ts` in the project folder. They run this service on your PC, with stand-ins for GitHub and Discord.

The page for the owner's phone is here too, at `/brickforeman/`. The service passes messages between the phone and the PC, which are encrypted between those two, and keeps none of them. For now only admins and the accounts in `PHONES` can use it. See "The phone page" in `docs/DEVELOPMENT.md`.

Friends who link their apps meet here as well, one meeting place for each link. That is encrypted between the two apps too, and for the same accounts for now. See "Friends" there.

It also notes the player counts in Roblox's public charts every hour, for the graphs on the Trending page: hourly for five weeks, then one a day for two years. Anyone may read those; they say nothing about people.

## Going online

Run these in this folder.

1. `npx wrangler login` and allow it in the browser.
2. `npx wrangler d1 create brick-foreman`, and put the `database_id` it prints in `wrangler.jsonc`.
   Make two R2 buckets: `npx wrangler r2 bucket create brick-foreman-pending` and `npx wrangler r2 bucket create brick-foreman-models`.
3. `npx wrangler d1 migrations apply brick-foreman --remote`
4. `npm run deploy`, which builds the phone page and puts everything online. Run `npm install` in the project folder first. It prints the address, `https://brick-foreman-share.<your name>.workers.dev`.
5. Make the two sign-ins:
   - GitHub: Settings > Developer settings > OAuth Apps > New. Callback URL: `<address>/signin/github/callback`
   - Discord: discord.com/developers/applications > New Application > OAuth2. Redirect: `<address>/signin/discord/callback`
6. Store what they give you, one at a time. Wrangler asks for the value, so it is never in a file: `npx wrangler secret put GITHUB_CLIENT_ID`, then `GITHUB_CLIENT_SECRET`, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`.
7. The app uses this project's service unless you put `"shareUrl": "<address>"` in `config.json`; `""` turns all of it off. Start the app again after that. The buttons are under Settings > Accounts.
8. To approve uploads yourself: `npx wrangler secret put ADMINS`, with your account number, like `github:123`. After signing in once it is in the `users` table. Admins have no limit on how many things they share; the largest file sizes and the 9 GB for everything together still count.
