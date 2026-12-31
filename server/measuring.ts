// What a game can report about itself to Roblox (AnalyticsService), for the scripter who builds it in. The Numbers page shows it.
import { z } from 'zod';
import type { AppTool } from './runner.ts';

export const measureTool: AppTool = { name: 'how_to_measure', description: 'Explains how a game reports to Roblox what players do: steps of new players, money earned and spent, own events. Read it before you use AnalyticsService.', schema: { about: z.string().max(200).default('').describe('Leave out') }, run: () => GUIDE };
export const GUIDE = `How a game reports to Roblox. All of it is free, runs in server scripts only, and arrives only from the published game: in Studio the calls do nothing, so test that your code reaches them, and say in the summary that the numbers show up about a day after publishing.

local A = game:GetService("AnalyticsService"). Put every call in one server module of the game, so names are written once. Wrap each in pcall: a failed report must never stop the game. Look first whether the game calls AnalyticsService already, and extend that.

1. First steps of new players, once per player:
A:LogOnboardingFunnelStepEvent(player, step, "Got a car")
5 to 10 steps from 1 "Joined" to the first real success, in the order everyone meets them. Repeats are ignored, and a later step counts the earlier ones as done, so never report a step for players who were past it before this was built in. Never give a number a new meaning later.

2. Money of the game, at every change of it:
A:LogEconomyEvent(player, Enum.AnalyticsEconomyFlowType.Source, "Cash", 500, balanceAfter, Enum.AnalyticsEconomyTransactionType.Gameplay.Name, "CarSold")
Source is earned, Sink is spent. The amount is always above zero, and the balance is the one after the change. Kinds: IAP (bought with Robux), Shop, Gameplay, TimedReward, Onboarding, ContextualPurchase, or a word of your own. The last one says what it was for: always give it. Report after the change really happened, never on the click. Best done in the one function that changes money, with the reason passed in; find every place that changes it another way. Loading a save is no income.

3. Something with steps that happens again and again, like a purchase or a race:
A:LogFunnelStepEvent(player, "BuyCar", id, step, "Looked at it")
id is new for each round (HttpService:GenerateGUID(false)); without it all rounds become one.

4. Anything else worth counting:
A:LogCustomEvent(player, "CarRepaired", value)
value is optional, such as seconds or points. Pick 3 to 8 things that would change a decision, not everything.

Extra fields: a last argument { [Enum.AnalyticsCustomFieldKeys.CustomField01.Name] = "Class - Truck" }, up to three, always text. Use them instead of more names: "CarRepaired" with the kind of car, not one event for each car. No player names or chat in them.

Limits for a game: 10 currencies, 10 funnels, 100 steps in each, 100 event names, 8,000 different values in the fields, and 120 calls a minute plus 20 for each player. Beyond that Roblox drops them silently. What happens often, like money each second or every hit, is added up and reported once a minute and when the player leaves.

Roblox counts these by itself, so leave them out: joins, time played, coming back, Robux, sales of passes and products, crashes, errors, frame rate.

What a client says is only a hint: decide on the server whether a step was reached. In your summary, list every name you report, when it is sent and what question it answers.`;
