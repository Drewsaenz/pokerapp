# Poker App

Three small, dependency-free Texas Hold'em training tools. Open any of the HTML files in a browser — no build step, no server.

## Pre-Flop Action Generator (`index.html`)

Pick your position, what you're facing, and type a hand (e.g. `AKs`, `T9o`, `77`). The app looks the hand up in hand-coded range lists and tells you whether to raise, 3-bet, 4-bet, call, limp or fold.

Covers:

- **Raise first in** from UTG through the Button, plus a Small Blind strategy split into value raises, bluff raises and limps
- **Facing an open** from each position (3-bet / call / fold)
- **Facing a 3-bet** after you opened (4-bet / call / fold)

Ranges live in `app.js` as plain arrays, so they're easy to tweak to your own preferred charts.

## Pre-Flop Simulator (`simulator.html`)

A trainer. You get dealt two cards into a scenario, pick an action, and get graded with an explanation and a running score.

Scenario dimensions (each can be fixed or left random):

| Dimension | Options |
| --- | --- |
| Game | Cash game · Tournament early · Tournament middle (antes) · Bubble · Final table |
| Position | Early (UTG–UTG+2) · Middle (LJ, HJ) · Late (CO, BTN) · Blinds (SB, BB) |
| Stack depth | Short (8–15bb) · Medium (25–40bb) · Deep (100bb+), or realistic for the stage |
| Action to you | Folded to you · Facing a raise |
| Hands dealt | Mostly tough spots (near the decision boundary) · Fully random |

Keyboard: `1`–`3` to choose an action, `Enter` or `Space` for the next hand.

### How the simulator decides

Rather than hand-coding a range list for every combination of stage × position × stack × spot, `engine.js` ranks all 169 starting hands once and compares a hand's percentile against a threshold that's adjusted for the scenario:

1. **Two hand rankings, measured in real combos.** A hand's percentile is its share of all 1,326 starting combos counting it and every stronger hand (pairs are 6 combos, suited hands 4, offsuit 12), so the percentages below match real-world charts. `PLAY_RANKING` orders hands by playability (suited connectors and wheel aces rank high; suited junk like 62s ranks below K8o and A2o) and is used when stacks are deep enough to see flops. `SHOVE_RANKING` orders hands by all-in equity against a random hand (offsuit high cards rank high) and is used for short-stack push/fold spots.
2. **Base frequencies.** `OPEN_PCT` gives how often each position opens at 100bb; `SHOVE_PCT` gives open-jam frequencies at ~12bb; `VS_OPEN_PCT` and `VS_OPEN_SHORT_PCT` give 3-bet / call / re-jam frequencies by the opener's position group.
3. **Multipliers.** `HERO_VS_OPEN_MOD` adjusts for your own position (the BB defends wide, the SB mostly 3-bets or folds), `STACK_DEPTHS` tightens flat-calls at medium stacks, and `GAME_STAGES` applies tournament adjustments — wider opens once antes kick in, tighter calls under bubble and final-table ICM pressure, and shove ranges that widen as the stack shrinks.

The thresholds are approximations of common charts, not solver output. All the numbers are at the top of `engine.js` if you want to tune them.

## Range Charts (`charts.html`)

A cheat sheet for positions and pre-flop ranges, computed live from `engine.js`, so it always matches the simulator, the chart check and the bots:

- **Positions**: every seat's group, acting order before and after the flop, how often it opens, and what that seat means in practice.
- **Opening ranges at a glance**: a 13×13 grid for each seat, folded to you at 100bb, with the raise size (2.5bb, 3bb from the small blind; $12–15 live). A Cash / Live $1/2 switch shows the live version, which folds the weaker offsuit big-card hands (AJo, ATo, KQo, KJo) from early and middle seats, as the practice table does in Live mode.
- **Someone raised before you**: pick who raised, and see every seat after them as call, re-raise (3-bet) or fold, with the re-raise size (about 3.25× in position, 4× from the blinds, and the live dollar amount against a $15 raise).
- **Someone limped before you** (live $1/2): pick 1, 2 or 3+ limpers and see every seat's chart: raise big to isolate (about $13 plus $4 per limper), over-limp for $2 with pairs, suited aces and suited connectors, or fold; the big blind raises its top 10% and checks the rest. Same rules as the practice table's Live mode.
- **Range slider**: drag from 0% to 100% and the grid shades the top share of starting hands (by combos), with the hand and combo counts, the last hands in outlined, seat buttons that jump to each opening range, and a switch between the deep-stack ranking and the all-in ranking.
- **Range explorer**: pick folded-to-you or facing a raise, your seat, the raiser, stack depth and game stage, and see the full raise / 3-bet / call / all-in / fold chart with its share of hands.
- **Player types**: tight vs loose and passive vs aggressive, with what each type (TAG, LAG, Nit, calling station) means, how they play, how to spot them, how to beat them, and the practice-table bots' actual numbers for that style.
- **Rules of thumb** for using them.

## Practice Table (`holdem.html`)

A 9-handed table where you play full hands against eight bots, then get feedback on them.

- **Games**: cash (100bb, 40bb or 15bb buy-in) or a tournament whose blinds rise every 6, 10 or 15 hands, moving through the early, middle (big-blind ante), bubble and final-table stages. Busted bots are replaced so the table stays full.
- **Live $1/2 mode**: simulates a live Texas card room, tuned from about 210 hands logged out of Lodge $1/2 and $1/3 streams and vlogs. Bots buy in for $200-$300 (the max), and you sit down at a game that's been running, so some stacks are $500-900. Opens are $10-15 as standard and $16-40 over a straddle or limpers (isolation raises follow the Lodge coach: $17 plus $5 per limper, so $22 over one and $27 over two); about 28% of hands have a straddle ($5 mostly, sometimes $10 or $20). Lots of limping and calling: about 3.9 players see each flop and a third of flops are five-way or more. Normal-size re-raises get called (often by more than one player), and aces or kings sometimes re-raise huge or just call to trap. After the flop, callers stick around against small and medium bets; facing a big turn or river bet it depends on the player (from 36 Lodge streams, where these bets were called about half the time and the callers usually lost): Stations and short stacks call down, Nits and TAGs fold one pair, and a turn or river raise makes everyone but a Station let one pair go. Bluffs come mostly from LAGs, as flop and turn raises and semi-bluffs rather than river bets; passive players make small probe bets that fold to a raise, size up with strong hands, and slow-play sets. Your chart check and range view switch to live advice, and your re-raise buttons are about 30% bigger at live tables against normal $10-16 opens because small re-raises don't fold anyone, and about 10% smaller against opens of 10bb or more, which are already big.
- **Your seat**: leave it on "Rotates" for normal play, or lock yourself into one position (UTG through the big blind) to drill it hand after hand. It applies from the next hand, mid-session. On short tables, seats that don't exist (UTG at 6-handed) fall back to first to act.
- **Table mood** (Live mode): Typical, Passive, Wild or Action game. Passive is mostly calling stations: about 4.2 players per flop, nearly 40% of flops limped, few bluffs. Wild is a table of aggressive regulars: opens of $16-40, a straddle on about 45% of hands, light re-raises and more bluffing. Action game is modelled on 36 "Low Stakes At The Lodge" streams (about 1,750 logged hands, nearly all with a "nit game" side bet running): opens of $20-30 (about $25 on average), almost no limping (under 10% of flops), re-raises that get called far more than folded to, and wide pre-flop all-ins. Your chart adjusts too: these openers raise far wider than a normal chart, so facing a raise it re-raises about 1.75× as many hands for value (up to the top 10%) and calls a bit wider, but only against normal-size opens (up to 20bb); raises of 25bb or more cut the calling range in half, and set-mining needs stacks of at least 15× the call. It takes a new session, and the mood is written into the hand histories sent to Claude.
- **Table size**: 9-handed, 6-handed, or "Varies", where (in cash games) players leave and sit down between hands, anywhere from 3 to 9. Short-handed tables drop the earliest positions, so 6-handed runs LJ, HJ, CO, BTN, SB, BB with those seats' ranges.
- **Re-raise sizes**: 3-bet buttons are about 3.25× the raise in position and 4× out of position, plus one more raise-size per caller; 4-bets are about 2.4× in position and 2.65× out of it, each with a bigger option. Bots use the same sizes.
- **Tight spots in the chart**: facing a raise and a 3-bet, 4-bet only AA, KK and AK (QQ calls in position); facing a limp-reraise, 4-bet AA and KK, call QQ and AK, fold the rest; in Live mode after your open is 3-bet, 4-bet AA, KK and AK, call a few pairs and suited Broadways, and fold offsuit hands; and with a raise and a call in front of you, 3-bet or fold offsuit hands.
- **Bots** each have a style shown on their seat: TAG (tight-aggressive), LAG (loose-aggressive), Nit (tight-passive) or Station (calling station). Pre-flop they play the simulator's chart ranges, widened or narrowed by style. Post-flop (`bots.js`) they:
  - estimate each opponent's range from that opponent's actions in the hand (an open, a 3-bet, a call, bets on earlier streets),
  - simulate a few hundred run-outs against those ranges to get their equity, without ever seeing your cards,
  - then value-bet, slow-play, c-bet, semi-bluff, bluff, raise, call or fold, at frequencies set by their style, sizing bets to the board.
- **$ or bb**: a switch in the options panel shows every amount in dollars (the default) or in big blinds ($1/$2 blinds, so 100bb is $200; chip counts in tournaments). Hand histories sent to Claude stay in big blinds. Buy-ins are listed in dollars ($200 default, up to $300).
- **Result on the table**: when a hand ends, a banner in the middle says who won, how much and with what hand ("Zara wins 364.5bb with Top pair (Kings), Ace kicker"), and the line above it switches to "You had …" or "You folded …".
- **Table look**: a wood rail and textured felt, chip stacks for every bet and the pot (white $1, red $5, green $25, black $100, purple $500), larger avatars beside each player's cards, and restyled cards and dealer button. All drawn in CSS, no image files.
- **Avatars and player reads**: every bot has a cartoon avatar drawn from its name (never from its style). Set **Types** to Hidden and the TAG / LAG / Nit / Station labels come off the seats and out of the histories sent to Claude. Tap a player for a scouting card with what you've seen them do this session (how often they play and raise before the flop, bets vs calls after it, showdowns), then guess their type. A guess reveals the label for the rest of the session, and the Session panel keeps your score.
- **Compact layout**: the settings fold into one "Settings" bar with a summary (Live $1/2 · 9-handed · Buy-in $300 · Typical); tap it to open them. It starts folded, remembers your choice, and opens by itself when a change needs a new session. On desktop the table scales to the window height, and Tip, the custom raise and Range view share one line, so the whole left column fits in an 800px-tall window.
- **Thumb-friendly controls** (phones): action buttons are right-aligned and run right to left, so Fold sits on the far right in the same spot as Deal next hand, with Call next to it and All-in furthest away. Fold and Deal next hand are the same big size.
- **Chart result up top**: as soon as you make your pre-flop decision, a "Matches chart" / "Close to chart" / "Off chart" line appears at the top of the action area (with what you did and what the chart says), and stays until the next hand, so phones don't have to scroll to the hand panel. The full breakdown is still in the hand panel.
- **Tip** (or press T): for a close spot, a clue instead of the answer. Before the flop it gives your hand's rank among starting hands, the raiser's likely range (adjusted for their style when you can see it, the table mood and the raise size), whether your hand is near the top of, inside, just outside or well below that range, and the price against the stacks. After the flop: your made hand and draws, the board texture, what the bet usually means from that player at that size and street, your rough equity against the hands their actions point to, your fair share, and the equity the price needs. It never names a play, but hands where you open a tip are left out of your chart-off score.
- **Mini chart**: on every pre-flop decision, a colors-only chart in the table's corner shows the range for your spot with your hand enlarged and ringed in white, still in its chart color, and the chart's action above it. Tap it for the full range view.
- **Chart on/off**: switch the chart off in the options bar to play unassisted: no mini chart, no range view, and the misclick guard stops quoting the chart (it still asks twice for 25bb+). Hands are still graded against the chart afterwards, and the Session panel compares your on-chart rate without the chart to with it. Turning the chart back on mid-hand counts that hand as assisted. The Progress panel keeps the same split for all time ("Chart off: 85% on chart (27 hands) · Chart on: 100% (13)"), and every archived hand records whether the chart was off, so reviews can judge unassisted play on its own.
- **Range view**: while deciding pre-flop, press R or tap Range view to see the full chart for your exact seat and situation (folded to you, limpers, facing a raise, a 3-bet, a 4-bet or an all-in), with your hand outlined and the chart's reasoning.
- **Chart check**: after each hand, every pre-flop decision you made is graded against the chart: folded to you, facing a raise, facing a 3-bet (cold, after calling, or after opening), facing a 4-bet, facing an all-in or a stack-committing raise, and limped pots in the big blind.
- **You have**: a line under the board always says what you're holding in plain English, e.g. "Top pair (Jacks), King kicker · flush draw", "Overpair (Queens)" or "KJ suited" before the flop.
- **Everyone's cards at the end**: when a hand ends, every player's hole cards turn face up on the table, folded players included (dimmed), and the run-out is shown when the hand ended early. Hide it per hand if you like.
- **Play it again**: after any hand, "Play hand N again" deals it again with the same seats, stacks and cards. Every random choice in a hand (the shuffle, bot decisions, bet sizes) comes from a per-hand seed, so the bots repeat their moves until you do something different, and then react to what you actually did. Replays are practice: they skip ahead to your first decision, aren't counted in your stats or saved to your hands, and aren't sent for review. The real table comes back when you deal the next hand.
- **Undo last hand**: until you deal again, "Undo hand N" (tap twice) puts every stack, the button and the blind level back to before your most recent hand and removes it from your stats, saved hands, chart check and archive. One undo per deal.
- **Misclick guard**: pre-flop calls and raises the chart says to fold, and any move that puts in 25bb or more, need a second tap (the button lights up and says why). Turn it off with the "Misclick guard" link under the action buttons.
- **See the rest of the hand**: when a hand ends without a showdown, reveal the cards that would have come next, everyone's hole cards, and who would have won if it had been checked down. It's hindsight, so it isn't sent to Claude reviews.
- **Hand archive**: every hand is kept as its written history (plus any review) until you erase it. "Download all hands" saves a .txt file and "Copy all hands" copies it, ready to paste into a Claude chat. In the Claude version the archive lives on your Claude account where the page's owner can read it, so Claude can pull your hands into a chat for review.
- **Stack-aware reviews**: the hand history sent to Claude lists everyone's stack behind on each street and marks a bet that puts the last opponent all-in, so a review judges whether to bet, not why the bet was "small".
- **Review grades**: Excellent, Good, Okay, Questionable, Mistake or Big mistake, color-coded in the review and the hand list.
- **Two devices at once**: each open page writes its hands to its own archive file, and before every save it adds its changes to whatever another device saved, so nothing is overwritten. Coming back to a device picks up the table from the other one. If your Claude account can't be reached, hands wait on the device and are sent later.
- **Chart score**: with the chart hidden, "hands to play" (the chart wants a call or raise) are scored separately from folds, because most hands are easy folds and hide how you do on the rest.
- **Live chart**: late seats open tighter than online (CO 27%, BTN 36%, SB 28%), and raises over limpers are for value (LJ 14%, HJ 16%, CO 18%, BTN 21%, SB 11%); pairs, suited aces and close suited cards limp behind. The rules live in `engine.js`, shared with the Range Charts page. The hand order is a judgement based on published charts, not solver output.
- **Saved progress** (`storage.js`): your table, every session's results, a results chart and your last 100 hands survive closing the page. On the hosted site they're saved in that browser (each device keeps its own). Opened as a Claude artifact, they're saved privately to your Claude account (last 40 hands) and follow you across devices.
- **Claude feedback**: opened as a Claude artifact, the page can send a hand (or your last 10) to Claude and show a review in the page. Anywhere else, use "Copy hand history" and paste it into a chat.

Hands are evaluated in `holdem.js` (best five of seven, side pots, split pots). `engine.js` holds the shared pre-flop ranges and `bots.js` the bots' hand reading and decisions.

## Multiway Drill (`multiway.html`)

The live $1/2 spot most training skips: you raised before the flop, two to seven players called, and the flop is out. Either someone leads into you (a third of the pot, half or full pot) and others call or fold before it's your turn, or it's checked to you. You choose fold / call / raise, or check / bet half / bet pot.

Each opponent has a live style (mostly calling stations and loose players). Their hands are drawn from what fits their pre-flop call and their action on this flop: a full-pot lead from a Station is mostly two pair or better, sets and big draws; a LAG's lead is much wider. The grade compares your equity against everyone still in (Monte Carlo, with players behind you counted only when they'd call) to the price, discounted when players behind can still raise. The breakdown shows your equity, your fair share of the pot, the equity needed, your equity against the leader alone, and what the leader's bet represents. Then the turn, river and everyone's cards show one way it could have finished. Every player shows their stack behind (live-style: mostly $200-300 buy-ins, some deeper), the spot line shows the effective stack and SPR against the leader, bets and calls are capped by stacks, and an all-in call counts all of your equity since no one can bet you off it. Filters: number of callers, spot type, and your hand (overpair or top pair).

**Real Lodge hands** (the Spots setting): fifteen flop, turn and river decisions rebuilt from Lodge $1/2 and $1/3 footage: ten from two coach reviews of stream hands, two from the counts across 36 streams, three from players' own vlogs. Examples: three barrels after a re-raise with KQ, value-bet size with the nuts on the turn, a small river bet from a Station, a tight player's river check-raise, kings on an ace-high flop, finishing a bluff. Each shows the line that led there, every player's style, the pot and the price; after you choose, it shows the coach's answer (or the player's own, for the vlog hands), your equity against the range each player would have (run out to the river), the equity needed to call, and what actually happened. The transcripts rarely name every card, so missing cards are filled in to fit the action, and each spot says which. The hands live in `multiway-hands.js`.

## Dealer Hold'em (`dealer.html`)

A trainer for the play-the-dealer hold'em table game you'll find in casinos, using its standard rules and pay tables. You play against the dealer, not other players:

- Post equal **Ante** and **Blind** bets (plus an optional **Trips** side bet), and get two cards.
- **Before the flop**: check, or bet 3× or 4× your Ante. **On the flop**: check or bet 2×. **On the river**: bet 1× or fold.
- The dealer needs a pair or better to qualify. If not, your Ante pushes. The Play bet wins even money; the Blind pays only when you win with a straight or better (up to 500 to 1 for a royal); Trips pays on your own hand (three of a kind or better).

Every decision is graded: before and on the flop against the standard basic strategy, and on the river against exact math (the page deals the dealer every possible two cards and compares the average result of betting with folding). Coach mode highlights the strategy play before you choose; turn it off to test yourself. Keys: Space deals, C checks, F folds, B bets (4× before the flop, 2× on the flop, 1× on the river) and T bets 3×. Your stack sits on the table under your cards: it drops as you bet, shows what's in play, then the last hand's result; bets you can't cover are disabled, and you can rebuy when you run out. Pick your buy-in ($100 to $1,000, $300 by default); it applies to rebuys and to "New session", which starts your stack and stats over. The page keeps your accuracy by street, and your last 25 hands in this browser. Played perfectly, the game costs about 2% of your Ante per hand.

## Hosting

Everything is static, so any static host works. On GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / `(root)`**. The site then lives at `https://<user>.github.io/pokerapp/`, with the Action Generator at the root and `simulator.html` and `holdem.html` beside it. `.nojekyll` tells Pages to serve the files as-is.

On a hosted copy the Practice Table can't ask Claude for feedback in the page, since that only works inside Claude. It shows "Copy hand history" instead, for pasting into a chat.

## Updating the hosted site

GitHub Pages lets browsers reuse cached files for up to 10 minutes, so each page links its scripts and stylesheets with a version tag (`holdem.js?v=52`). When you change any `.js` or `.css` file, bump the `?v=` number in `index.html`, `simulator.html` and `holdem.html`, and the version label in the Practice Table header, so visitors get the new code on their next load.

## Using this app with Claude elsewhere

`CLAUDE_BRIEF.md` explains the app, its strategy rules, the bots and the hand-history format for an AI coach. Upload it to a Claude chat or Project (or connect this repo to it) so that Claude can run scenarios and review pasted hands with the same context.

## Files

```
ui.css                                    Shared look for every page: colors, type, header, buttons, panels
index.html / app.js / style.css          Action Generator
dealer.html / dealer.js / dealer.css      Dealer Hold'em
multiway.html / multiway.js / multiway.css   Multiway Drill (uses dealer.css too)
multiway-hands.js                          Real Lodge hands for the drill (data)
charts.html / charts.js / charts.css      Range Charts
simulator.html / simulator.js / simulator.css   Simulator
holdem.html / holdem.js / holdem.css      Practice Table
bots.js                                   Practice Table bot styles, hand reading and post-flop decisions
storage.js                                Practice Table saved progress (browser or Claude account)
engine.js                                 Pre-flop ranges shared by Simulator and Practice Table
casino.png                                Favicon
poker-5.jpg                               Old Action Generator background (no longer used)
```

## Tests

`node --test tests/*.test.js` checks the saving rules (two devices, offline, undo, erase) and the chart rules. No packages needed.
