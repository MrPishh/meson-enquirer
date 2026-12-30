# CLAUDE.md

Meson Enquirer — Discord bot for a Meson support server.
A user opens a Ticket Tool ticket and puts a swap ID / transaction hash / explorer link (or just a wallet address) in the form; the bot looks it up on Meson, posts the details into the ticket and follows the swap until it completes.
Anyone can look up a swap with `/meson-query` inside the support ticket categories (who may use it is restricted in Discord's Integrations settings, not in code).

## Architecture overview

1. **In:** Discord delivers ticket messages (Ticket Tool's form, the user's own messages) and `/meson-query`; `src/index.js` wires these events and, at startup, starts recovery and the explorer check.
2. **Tickets** (`tickets.js`): find swap-shaped values in the text (`extract.js`), look them up (`meson.js`), post the details embed (`render.js`).
3. **Following** (`watch.js`): one shared check round re-checks every open swap, in batches; it edits the embed and posts ⏳ / 🔎 / ✅ / ↩️.
4. **Memory** (`ticket-state.js`) lives in memory only; after a restart, **recovery** (`recover.js`) rebuilds it from the bot's own Discord messages.
5. **Meson side** (`meson.js`): the explorer API (search, swap, batch, address), `relayer.meson.fi` as a stand-in while the explorer is down (limited details) and `rpcs.meson.fi` for the network notice; `deposit.js` checks the source chain for a deposit Meson does not know; `decode.js` unpacks the encoded swap, `presets.js` names chains and tokens, `explorer-check.js` watches the explorer's status logic, `website-offers.js` records daily what Meson's website offers.

External systems: Discord, Ticket Tool, `meson.fi` (the website), `explorer.meson.fi`, `relayer.meson.fi`, `rpcs.meson.fi`, the public chain nodes it lists and Sui's public GraphQL API — all public, no API key. Meson's terms (swap, LP, released, encoded swap…) are explained in [CONTEXT.md § Glossary](CONTEXT.md#glossary).

## How to navigate — read this first

1. **Find the area** in the [Quick reference](#quick-reference) below (file map, task map, flows, statuses). That is usually enough to know which file and function to open.
2. **Find the exact line** in [`CODE_INDEX.md`](CODE_INDEX.md) — a generated, line-accurate table of every event, slash command, setting, function and constant, with the section each belongs to.
   Grep it for the symbol, then `Read` that file at that line with a small `limit`.
   Do not read whole files to find something.
3. **Or open the file's own Contents block** — every code file starts (right after its header comment) with a generated list of its sections and their functions/constants, each with its line number.
   Reading the first ~30 lines of a file is enough to know where everything in it is.
4. **Read `CONTEXT.md` only when touching anything that talks to Meson** — endpoints, the encoded-swap layout, status meanings, and which obvious approaches do not work.
   Its first lines (like `README.md`'s) are a generated Contents block listing every section with its line — read that, then only the section you need.

### Code layout conventions

- **Sections.** Inside each file, related code sits together under a boxed header — a `// ` + 77 `=` bar, a `//   Name` line, another bar (the index builder matches exactly that shape); everything until the next header belongs to that section.
  Put new code in the section it belongs to (or add a header for a new group) — never append it at the bottom of an unrelated section.
- **Comments.** A comment paragraph is one line, however long — the reader scrolls.
  Only a paragraph over ~200 characters is split, one sentence per line.
  Don't hard-wrap comments at 80 columns.
  Lists, aligned tables and example commands inside comments keep their own lines.
- **Contents blocks and `CODE_INDEX.md` are generated** by `scripts/build-index.mjs` — never edit them by hand. That includes the heading Contents block (an HTML comment) at the top of every root doc of 150+ lines except `CLAUDE.md`, which is always read whole.
  They are rebuilt automatically: after every Edit/Write of a code file or root doc (Claude Code hook in `.claude/settings.json` → `scripts/index-hook.mjs`), when Claude finishes a turn (`scripts/stop-hook.mjs`) and before every `npm start` (where a failure only warns — the app still starts).
  The builder reads every file as text and never imports a project module, so it needs no `.env`, cannot start anything, and writes nothing at all if any file fails to parse.
  When editing by hand in an editor, keep `npm run index:watch` running — it rebuilds on every save.
  `npm run index` rebuilds once; `npm run index -- --check` changes nothing and exits 1 if anything is stale or a doc-drift error is found.
- **The hand-written docs are checked too** (`scripts/doc-checks.mjs`, part of every index run; its header lists every check). In short: file map, "Where to look for…" rows, code names, settings in all four places, slash commands, npm scripts and links must match the code; no hand-written line numbers (point to a heading or name); no unused code.
  Warnings (not failures): a definition without a purpose comment or outside any section, an export no other file uses.
  **When Claude finishes a turn that changed files, the Stop hook runs `--check` and, on drift, sends Claude back once to fix it** — so a change is only finished when its docs are. A turn that changed nothing is never held up.
- **Purpose text** in `CODE_INDEX.md` is the first sentence of the comment directly above each definition (one blank line between them is fine) — keep those comments accurate.

## Quick reference

### File map

| File | Owns |
| --- | --- |
| `src/index.js` | Entry point only: Discord client, event wiring, startup log + `recoverTickets` + `startExplorerCheck`, crash guards (client `error`, `unhandledRejection`) |
| `src/config.js` | Every `.env` setting, parsed once → `config` |
| `src/tickets.js` | Ticket auto-reply: `onTicketMessage` → `admitMessage` → `handleTicketMessage` → `postSwap` / `postWalletSwaps`; retrying a message while Meson is down (`queueMessage`, `retryDelay`, `worthRetrying`) and telling the ticket once (`noteOutage`); a deposit Meson has not registered (`showDeposit`, `followDeposit`) |
| `src/watch.js` | Follow-up after a swap is posted: ⏳ / 🔎 (`syncSupport`) / closing message, the shared batched check round (`runRound`), embed edits; `syncFollowUps` keeps earlier ⏳ / 🔎 / closing messages labelled |
| `src/ticket-state.js` | Per-ticket memory: swaps shown, known IDs/hashes, serial numbers, "closing soon" rule |
| `src/recover.js` | Restart recovery: on startup rebuilds every ticket from the bot's own messages, resumes its watches, handles messages missed while down |
| `src/commands.js` | Slash command definitions (`COMMANDS`) + handlers |
| `src/explorer-check.js` | Daily check that the explorer's status function still matches our port (`checkExplorerStatus`, `PORTED_FINGERPRINT`); a change is logged as a warning |
| `src/website-offers.js` | Daily record of what Meson's website offers — chains, tokens (and which its menus hide), limits — in `data/website-offers.jsonl` (`readOffers`, `saveOffers`, `startOfferRecord`); tells which swaps cannot have been started there (`notOffered`) |
| `src/discord-util.js` | `canReply` (the "is this a ticket?" check), `isStaff`, `messageText`, `sendOnce` (every ticket post: a quiet reply or plain send that is safe to retry), `CHANNEL_GONE` |
| `src/meson.js` | Meson API calls (incl. batched `getSwaps`, `jitter`; the relayer stand-in `lookupOnRelayer` while the explorer is down), keeping chain and token names current (`refreshPresets`, `ensureNamesKnown`), chain health for the ⚠️ network notice, status derivation, swap → display object, wallet listing |
| `src/deposit.js` | Finds a deposit to Meson on its source chain when Meson does not know the hash (`findDeposit`; one reader per kind of chain, `READERS`: EVM, Tron, Solana, Sui, Bitcoin); recognises Meson's own contract addresses (`isMesonContract`) |
| `src/extract.js` | Finds swap IDs / hashes / links / wallet addresses in free text, in priority order |
| `src/render.js` | Every embed and message text the bot posts, and the readers that recognise them again after a restart |
| `src/decode.js` | 32-byte encoded-swap decoder + amount formatting |
| `src/presets.js` | Chain / token names, Meson network IDs (`chainId`), per-chain explorer URLs, reading Meson's live table (`fetchLiveChains`, `mergeChains`) |
| `src/presets.json` | The table the bot starts from. **Generated** by `npm run refresh-presets` — never hand-edit |
| `scripts/register-commands.mjs` | `npm run register` — sends `COMMANDS` (from `src/commands.js`) to Discord |
| `scripts/lookup.mjs` | `npm run lookup` — one swap from the terminal (smoke test) |
| `scripts/lookup-address.mjs` | `npm run lookup-address` — a wallet's swaps from the terminal |
| `scripts/refresh-presets.mjs` | `npm run refresh-presets` — rebuilds `presets.json` |
| `test/bot.test.mjs` | `npm test`: follow-ups, restart recovery, bad records and ambiguous values, a wallet's swaps followed from its list, against fake Discord and Meson |
| `test/presets.test.mjs` | `npm test`: new chains and tokens are picked up from the live table |
| `test/no-follow.test.mjs` | `npm test`: behaviour with following switched off |
| `test/bundle.test.mjs` | `npm test`: followed swaps checked together (`SWAP_WATCH_BUNDLE=true`), never with an extra request |
| `test/no-bundle.test.mjs` | `npm test`: with `SWAP_WATCH_BUNDLE=false` each swap waits for its own interval |
| `test/relayer.test.mjs` | `npm test`: explorer down → limited embed from the relayer, follow-ups and full details once it is back (also after a restart); the outage notices, once per ticket |
| `test/deposit.test.mjs` | `npm test`: a deposit Meson does not know → 📥 notice instead of "couldn't find", the swap posted once Meson registers it (also after a restart) |
| `test/new-chain.test.mjs` | `npm test`: the deposit check covers a chain Meson has just added |
| `test/website-offers.test.mjs` | `npm test`: the daily record of the website's offer: hidden tokens, one entry a day, unreadable parts; the "not offered on the Meson website" note and the check just before posting it |
| `test/helpers.mjs` | The tests' fake settings, fake Meson and fake Discord |
| `scripts/check-explorer.mjs` | `npm run check-explorer` — the explorer status check from the terminal (`--show` prints the explorer's function for re-porting) |
| `scripts/offered.mjs` | `npm run offered` — what the website offered on a date, from that record |
| `scripts/build-index.mjs` | `npm run index` — rebuilds every file's Contents block, long docs' heading Contents blocks + `CODE_INDEX.md`, then runs the doc checks |
| `scripts/doc-checks.mjs` | The doc-drift checks `build-index.mjs` runs (`checkDocs`): file map, task table, code names, settings, commands, npm scripts, line numbers, links, unused code |
| `scripts/index-hook.mjs` | Claude Code hook: runs the index build after a code file or root doc is edited |
| `scripts/stop-hook.mjs` | Claude Code hook: when Claude finishes a turn that changed files, runs `--check` and sends Claude back once to fix doc drift |
| `.claude/settings.json` | Registers both hooks (PostToolUse on Edit/Write/MultiEdit; Stop) |
| `CODE_INDEX.md` | **Generated** line-level index — never hand-edit |
| `ecosystem.config.cjs` | pm2 definition of the `meson-bot` process |
| `CONTEXT.md` | How the Meson side was reverse-engineered; status meanings |

### Where to look for…

| Task | Go to |
| --- | --- |
| Change any wording the user sees (embeds, ⏳, 🔎, ✅, ↩️, ❓, 📥, outage notices) | `src/render.js`; the status reasons and support notes are in `statusFor` and `deriveStatus`, `src/meson.js` |
| Change where the bot replies / whose ticket messages are ignored (staff) | `canReply`, `isStaff` in `src/discord-util.js` (`REPLY_CATEGORY_IDS`, `STAFF_ROLE_IDS`) |
| Change what counts as a swap ID / encoding / hash / wallet | `extractCandidates`, `extractAddressCandidates` in `src/extract.js` |
| Change the 📥 notice for a deposit Meson has not registered (what counts, when, wording, how it is followed) | `findDeposit`, `READERS`, `listChains` in `src/deposit.js`; `showDeposit`, `followDeposit` in `src/tickets.js`; `buildDepositMessage` in `src/render.js` |
| Change what happens when a ticket message arrives | `handleTicketMessage` in `src/tickets.js` |
| Change the wallet fallback (which swaps, how far back, the list and its swaps' replies) | `postWalletSwaps`, `postWalletRows` (`src/tickets.js`), `listUnfinishedSwapsForAddress` (`src/meson.js`), `buildUnfinishedAddressEmbeds`, `relistWalletEmbeds` (`src/render.js`), `syncWalletList` (`src/watch.js`) |
| Change follow-ups, polling speed, when the ⏳ is removed | `watchSwap`, `watchDelay`, `ageOf`, `runRound` (the shared check round), `pickForRound` (which swaps it checks; `SWAP_WATCH_BUNDLE`), `applyCheck`, `postProcessing`, `syncSupport`, `withdrawProcessing` in `src/watch.js` |
| Change when a Releasing swap counts as stuck | `deriveStatus` in `src/meson.js` (`RELEASING_STUCK_AFTER_MINUTES`) |
| Change what happens while Meson is down (retries, back-off, random spacing, the relayer stand-in, the outage notices) | `getJson` (quick retries), `jitter`, `lookupOnRelayer`, `limitedView` in `src/meson.js`; `queueMessage`, `retryDelay`, `worthRetrying`, `noteOutage` in `src/tickets.js`; `buildOutageNotice` in `src/render.js`; `claim` in `src/recover.js` (`MESON_*`, `TICKET_RETRY_*`, `JITTER_PERCENT`) |
| Change the explorer status check (when, how it compares) | `checkExplorerStatus`, `startExplorerCheck`, `PORTED_FINGERPRINT` in `src/explorer-check.js` (`EXPLORER_CHECK_HOURS`) |
| Change the record of what Meson's website offers (what is read, when it is saved, how long it is kept) | `readOffers`, `parseHideRule`, `saveOffers`, `pruneOffers`, `startOfferRecord` in `src/website-offers.js`; `scripts/offered.mjs` |
| Change the "ℹ️ Not offered on the Meson website" note (when it shows, wording) | `notOffered`, `confirmOffers` (the check just before posting) in `src/website-offers.js`; `buildOffsiteNote` in `src/render.js` |
| Change how a status is worked out | `explorerStatus` (port of the explorer's — re-port, don't tune) and `deriveStatus` in `src/meson.js` (+ `CONTEXT.md` § Status derivation) |
| Change the ⚠️ network notice (when it shows, wording) | `troubledChainIds`, `addChainHealth` in `src/meson.js` (`CHAIN_HEALTH_CACHE_SECONDS`); `buildChainNotice` in `src/render.js` |
| Change the transaction hashes list (step order, names, what is hidden) | `STEP_ORDER`, `txSteps`, `txValue` in `src/render.js` |
| Change what happens after a restart | `recoverTicket` in `src/recover.js`; the readers `readSwapEmbed`, `readWalletEmbed`, `readWalletRows`, `readToldValues`, `readDepositMessage`, `followUpKind` in `src/render.js` (keep them in step with the message builders) |
| Change serial numbers / "ticket will be closed soon" | `serialOf`, `outcomeOpts` in `src/ticket-state.js`; re-rendering earlier ⏳ / closing messages: `syncFollowUps` in `src/watch.js` |
| Change the navigation index or what the doc checks enforce | `withToc`, `withMdToc`, `buildCodeIndex` in `scripts/build-index.mjs`; `checkDocs` in `scripts/doc-checks.mjs`; the Stop hook in `scripts/stop-hook.mjs` |
| Change how new chains and tokens are picked up | `refreshPresets`, `ensureNamesKnown`, `startPresetRefresh` in `src/meson.js`; `fetchLiveChains`, `mergeChains` in `src/presets.js` (`PRESETS_REFRESH_HOURS`) |
| Unknown chain / `token#NN` still showing | The bot reads Meson's live table by itself, so check the log for `!! could not read Meson's chain and token table` or a chain Meson's explorer does not know yet |

### When you add…

| Adding | Also do |
| --- | --- |
| A file in `src/` or `scripts/` | A row in the file map above; section headers; a purpose comment above each definition |
| A new code folder | Add it to `DIRS` in `scripts/build-index.mjs` and to the folder list in `checkFileMap` (`scripts/doc-checks.mjs`) — until then the index and the file-map check do not see it |
| A setting | `src/config.js` (section `Settings`) + `.env.example` + `.env` + README § Settings — every setting must be in `.env`; there are no defaults in code |
| A fix or new behaviour | A test in `test/` that fails without it |
| A slash command | `COMMANDS` + `onInteraction` + a `handle<Name>` function in `src/commands.js`; a row in § Slash commands; then `npm run register` |
| A message the bot posts | Its builder in `src/render.js`; if a restart must recognise it, a reader in `render.js` § Recognising our own messages |
| A root doc | Nothing — a doc of 150+ lines gets its section list automatically (CLAUDE.md never does: it is always read whole) |
| A change in behaviour | A description review (see "Descriptions must stay true" below) |

### Ticket flow (what happens to one message)

0. On startup (`recoverTickets`, `src/recover.js`) every ticket is first rebuilt from its history — see "All state is in memory" below; messages missed while down then enter at step 1 (`admitMessage`, `src/tickets.js`).
1. `onTicketMessage` (`src/tickets.js`) — skip unless the channel is under a `REPLY_CATEGORY_IDS` category and the bot may post there (`canReply` in `src/discord-util.js`: View, Send Messages, Embed Links, Read Message History); then `admitMessage` skips this bot's own messages and staff.
   Other bots (Ticket Tool's form) are read only for the first `AUTO_SCAN_MESSAGES` bot messages; the user's own messages for the whole ticket.
   Messages are queued so each ticket handles one at a time.
2. `handleTicketMessage` — `extractCandidates` finds every swap-shaped value and orders them: **1 Meson explorer link (its swap ID) → 2 swap ID / encoded swap → 3 chain explorer link (its hash — source or destination chain) → 4 bare chain hash** (Tron/BTC hex, Solana signature).
   Meson-specific before chain-level, and a link (which says what it is) before a bare value.
   `lookupSwap` sends every one through Meson's search, which resolves them all the same way — so the order decides only which is tried first, never what is found.
   (A "swap ID before hash" two-pass lookup was tried and removed: it changed nothing.) Values already known to the ticket are skipped without a lookup; each new swap found is posted (`postSwap`); one already shown is ignored.
   **Deposit check** (`showDeposit`) — each value Meson does not know is then looked up on every chain Meson lists whose hashes have its shape (`findDeposit`), the form's too — also a wallet-shaped value, which may be a Sui hash. If it is a successful transaction that paid into Meson's contract there, the ticket gets the 📥 notice (once per deposit) and neither the wallet fallback nor ❓ runs; Meson is first asked for the encoded swap, in case it knows the swap but not the hash (a Bitcoin payment carries none, so it is followed by its hash). `followDeposit` then asks Meson for it at the pace of `watchDelay` until it is registered, and posts the swap as a reply to the notice, followed like any other. The notice stays up. While it is open no closing message says "closed soon". With following off it is posted without the promise of an update.
3. **Wallet fallback** (`postWalletSwaps`, lookup priority 5 — after the four above) — only if nothing swap-shaped resolved *and* the ticket shows no swap yet, once per address.
   Shapes overlap, so Meson's search decides what a value is: a Sui hash has a wallet's shape and is posted as a swap (also in a ticket already showing one), and a Sui or Starknet wallet has a swap ID's shape and is listed as a wallet.
   Meson's own contract address is skipped (`isMesonContract`, `src/deposit.js`): users paste it from their transaction, and its swaps are other people's.
   The wallet counts as handled only once Discord has confirmed the whole list, so a failed send is retried in full.
   Lists the wallet's swaps that are not finished (Done, Released or Cancelled) — one embed, each row `n) <icon> <status>` over the linked swap ID — then posts every listed swap's details embed as a reply to that list (`postWalletRows`), so row n is swap #n and each is followed exactly like a pasted swap (⏳ / 🔎 / ✅ / ↩️, "closed soon" on the last).
   The list is edited (silently) as their statuses change (`syncWalletList`, `src/watch.js`): a finished row stays, with 🟢 or ↩️, and the title counts what is still open ("1 of 2", then "All Meson swaps for this wallet are now finished").
   A wallet that has never used Meson gets no reply (see "Deliberate choices"); one with nothing unfinished gets "No open Meson swaps for this wallet".
   If the user's pasted ID was not found, the wallet embed says so (no separate ❓).
4. **❓ "couldn't find"** — only for the user's own message (never the form, which is full of Discord IDs), only if nothing in it resolved, no deposit was found and the wallet fallback posted nothing (it did not run, Meson rejected the address, or the wallet has never used Meson).
   Once per value per ticket (`told` in `src/ticket-state.js`, rebuilt by `readToldValues`); the value is still looked up each time, as a swap can appear later. A wallet embed naming the value counts as telling the user.
5. `postSwap` → details embed (reply to the user's message, or plain send for the form).
   From the 2nd swap on, embeds, ⏳ / 🔎 lines and closing messages carry `#n` — #1's embed, ⏳ / 🔎 and closing message are re-rendered, so every swap's messages are always labelled alike.
   Each new swap also re-renders the earlier closing messages (`syncFollowUps`, `src/watch.js`): "ticket will be closed soon" is dropped from them while the new swap is open.
   Then `watchSwap` (`src/watch.js`): closing message if already finished, else ⏳ if `status.ok` or 🔎 if not (a failed post is retried by the re-checks, so it never ends the follow-up), then background re-checks — one shared round for every watched swap in every ticket, batched into one Meson request per 20 swaps (`runRound`, `getSwaps`); with `SWAP_WATCH_BUNDLE=true` the swaps not yet due fill the spare places of that request (`pickForRound`), so every followed swap is checked together without an extra request — that edit the embed on change, change the ⏳ to 🔎 and back as `status.ok` changes (`syncSupport`), and reply with the closing message once finished (Done / Released / Cancelled), deleting the ⏳ / 🔎 line. A completed swap (Done / Released) is no longer watched; a cancelled one stays watched, every `SWAP_WATCH_LONG_INTERVAL_MINUTES`, until its ticket is deleted, since Meson has released a swap after cancelling it: then the embed is updated, the ↩️ deleted and the new outcome posted as a fresh reply (`syncOutcome`).

### Statuses

The API has no status field. **The heading is always what the Meson explorer shows**: `explorerStatus` (`src/meson.js`) is a line-for-line port of the explorer's own status function; `deriveStatus` title-cases it and adds what the bot does with it. Don't hand-tune statuses — re-port from the explorer (CONTEXT.md § Status derivation).
`src/explorer-check.js` compares the explorer's live status function with our port at startup and every `EXPLORER_CHECK_HOURS` (fingerprint with minified names blanked, so a redeploy alone does not trip it) and logs `!! Meson's explorer changed its status function` when it differs — then re-port, re-verify on real swaps and update `PORTED_FINGERPRINT`.
The explorer's `*` (e.g. "Expired*") is kept: it is `status.star`, shown after `status.label` wherever a status is displayed — code checks only `status.label`.

Every status has a reason on the details embed (`status.detail`, what the status means). A swap the team has to step in on also has `status.supportNote`, the 🔎 reply.

| Status | Meaning | Status reply | Closing message | In wallet list | Watched |
| --- | --- | --- | --- | --- | --- |
| Pending / Requesting / Posted / Bonded / Locked | still moving (whatever the explorer shows before executed confirms) | ⏳ | — | yes | yes |
| Releasing | executed has confirmed (even past the deadline), or a release is requested / confirming / being retried | ⏳ | — | yes | yes |
| Releasing (stuck) | still Releasing `RELEASING_STUCK_AFTER_MINUTES` past the deadline (`status.stuck`) — the heading still says Releasing | 🔎 "taking longer than usual", funds are safe, support will look into it | — (✅/↩️ once resolved) | yes (🔴) | yes |
| Done | released to the recipient | — | ✅ Transaction Completed | no (a listed swap that finishes keeps its row: 🟢) | stops |
| Released | released, LP has not executed yet — complete for the user | — | ✅ Transaction Completed | no (kept: 🟢) | stops |
| Cancelled | funds returned to the initiator | — | ↩️ Transaction Cancelled | no (kept: ↩️) | yes, slowly, until the ticket is deleted (Meson has released a swap after cancelling it) |
| Expired | past deadline before executed — support may still cancel/refund or complete it, so nothing is promised about the outcome | 🔎 "not completed in time", funds are safe, support will look into it | — (✅/↩️ once resolved) | yes | yes |
| Unlocked | LP lock undone | 🔎 "did not go through", funds are safe, support will look into it | — (✅/↩️ once resolved) | yes | yes |
| Failed | only failed attempts so far (rare: any other step outranks it) | 🔎 "a step failed", funds are safe, support will look into it | — (✅/↩️ once resolved) | yes | yes |

"Finished" (`isFinished`) = Done, Released or Cancelled. "Ticket will be closed soon" goes only on the closing message of the swap that finishes last — when every *other* swap in the ticket is finished too; earlier closing messages lose it when a new swap joins and never get it back.

### Slash commands

| Command | Who | What |
| --- | --- | --- |
| `/meson-query swap:<…> [private]` | everyone, but only in `REPLY_CATEGORY_IDS` channels (elsewhere: private 🚫 refusal); restrict *who* in Discord: Server Settings → Integrations (deliberately no role check in code) | One swap's details embed from a swap ID, source/destination hash, or Meson / chain explorer link |

A `/meson-history` command (page through a wallet's history with count / date / status filters) was built and then dropped as unnecessary — do not re-add it unasked.

## Commands

The bot runs under **pm2** as `meson-bot` (defined in `ecosystem.config.cjs`), alongside the machine's other bots. After changing code, restart it there — do not start a second copy with `npm start`:

```bash
pm2 restart meson-bot       # pick up code / .env changes
pm2 logs meson-bot          # live log (startup line, posted swaps, errors), each line with an ISO timestamp (log_date_format in ecosystem.config.cjs)
pm2 save                    # after adding/removing pm2 apps, so reboots restore them
pm2 restart ecosystem.config.cjs --only meson-bot   # after changing ecosystem.config.cjs (a plain restart does not re-read it); then pm2 save
```

Start-on-reboot: the Windows scheduled task "PM2 Resurrect on Login" runs `pm2 resurrect` at login, restoring everything last `pm2 save`d.

```bash
npm install
npm start                   # run in the foreground (testing only — stop meson-bot in pm2 first)
npm run register            # register slash commands (needs APPLICATION_ID)
npm run lookup -- <swap id | tx hash | explorer link | ticket text>
npm run lookup-address -- <address | explorer link> [page] [--unfinished]
npm run refresh-presets     # after Meson adds a chain or token
npm run check-explorer      # does the explorer's status logic still match our port? (-- --show prints it)
npm run offered -- 2027-01-05 b2   # what Meson's website offered that day (no date = latest entry)
npm test                    # the tests in test/: fake Discord and Meson, no .env or network needed
npm run index               # rebuild Contents blocks + CODE_INDEX.md (also automatic)
npm run index -- --check    # report stale navigation and doc drift, change nothing (exit 1)
npm run index:watch         # rebuild on every save while editing by hand
```

`npm test` checks behaviour against fakes. `npm run lookup` / `npm run lookup-address` against a real swap/address is the smoke test; both hit the live API without connecting to Discord, but still load `.env`.

## Things to know before editing

- **Amounts are `BigInt` in 6-decimal units**, for every token including BTC. Never convert to `Number` — format with `formatAmount` (`src/decode.js`).
- **Upstream reports "not found" as HTTP 400 *or* 404 with an `error` body.** `getJson` checks the body, not the status code.
- **Meson's host has hiccups** — it can briefly return an HTML error page, even with HTTP 200, on a correct API path (in production this left a ticket unanswered). So:
  - **Quick retries:** `getJson` retries network errors, 429, 5xx *and* non-JSON bodies (`MESON_RETRIES`, waiting about 1s, 2s, 4s). Only "not found" is final — don't make non-JSON "fatal" again.
  - **Never give up on a ticket:** `queueMessage` (and restart recovery) retries a whole ticket message until it works — `TICKET_RETRY_SECONDS`, doubling up to `TICKET_RETRY_MAX_SECONDS` (`retryDelay`) — and stops only when the ticket is gone or Discord refused the bot (4xx, e.g. Missing Permissions; `worthRetrying`). Don't add a give-up limit. A failed re-check never ends a watch either.
  - **Outage notices:** while a message is being retried the ticket is told once (per kind, per ticket: `noteOutage` in `src/tickets.js`, `outageNotes` in `src/ticket-state.js`, text in `buildOutageNotice`): the **wallet** notice when a wallet's swap list cannot be read (also for the form's wallet, so FreeTech tickets get it during an outage — accepted), the **swap** notice when nothing in the user's own message could be looked up, not even on the relayer (never for the form, like ❓). The swap or list is still posted as usual once Meson answers. Recovery reads them back (`outageNoticeKind`), so a restart does not repeat them.
  - **Batches:** swaps are always re-checked in batches (`getSwaps`, also in recovery), never one request per swap. The batch form is undocumented, so anything it fails to deliver is looked up on its own; if those single lookups find swaps, the batch is skipped for an hour (`BATCH_PAUSE_MS`, logged) and then tried again. A real outage fails both, so it never pauses the batch.
  - **Relayer stand-in:** when the explorer fails (not "not found"), `lookupSwap` asks Meson's relayer (`lookupOnRelayer`) and posts the embed with `swap.limited` — title "Status unavailable (limited details)", grey, no status reason, no wallets or request time, the transactions "found so far (may still be confirming)". The relayer has no "confirming" flag or failed attempts, so its status is never shown — a confirming release would read as Done. Such a swap gets no ⏳ / 🔎 / closing message (`watchSwap`, `processingOwed`) until a check round reads the explorer again and replaces the embed with exactly the normal one; recovery recognises it by its title (`readSwapEmbed`). A value the relayer does not know is still retried, never "couldn't find" — but it does not hold back the message's other values: those are looked up first, and the message is retried after (`showSwap` returns `unavailable`, `handleTicketMessage`). There is no stand-in for the wallet list.
  - **Random spacing:** every repeated wait goes through `jitter` (`src/meson.js`, `JITTER_PERCENT`) — use it for any new timer that calls Meson.
- **An unknown or malformed wallet address is not an error** — the address endpoint returns an empty list (HTTP 200). That includes a checksummed (mixed-case) EVM wallet: **every Meson lookup matches hex only in lower case** — an upper-case swap ID, encoded swap or hash is "not found" too. So every value sent to Meson goes through `forMeson` (`src/meson.js`), which lowercases hex and leaves base58 / bech32 (case-sensitive themselves) alone; use it for any new Meson call.
- **`src/presets.json` is generated.** Fix the extractor (`fetchLiveChains`), not the JSON. It must keep "later definitions win" (see `CONTEXT.md`) or tokens get mislabelled on re-indexed chains.
- **New chains and tokens need no code change.** `refreshPresets` merges Meson's live table into memory at startup and every `PRESETS_REFRESH_HOURS`, and at once when a swap uses an unknown name (`ensureNamesKnown`, so the first embed is right); a failed read keeps the current table. Names are in the watch fingerprint, so a posted embed is corrected. The merge writes no file, and removes nothing, because older swaps still use dropped names.
- **Solana wallets vs signatures.** Wallet addresses are base58, 32–44 chars; transaction signatures 86–88.
  `SOLANA_SIGNATURE` in `src/extract.js` starts at 80 so a wallet is not treated as swap-shaped — keep that gap. The wallet step then asks Meson's search what the value is (`showSwap`, one extra request), because a Sui transaction hash has that same shape.
- **`allowFallback: false`** when scanning tickets for addresses — without it any sentence "matches" as an address. The CLI is the only caller that wants the fallback.
- **Where auto-reply runs: channels under a `REPLY_CATEGORY_IDS` category** (threads count by their parent channel's category), and only where the bot has View / Send / Embed / Read History. `canReply` skips any other channel before any lookup. `/meson-query` uses the same category check (`inReplyCategory`) but not the permission check — interaction replies need no Send Messages.
  In a private category the bot's role must be a support role on the Ticket Tool panel — ticket channels get the panel's overwrites, not the category's.
- **`.env` must be complete — the code has no defaults.** `src/config.js` stops the process if a line is missing or invalid. That applies to everything that loads it: the bot, `npm run register`, `npm run check-explorer`, `npm run offered` and the lookup CLIs (via `src/meson.js`). `npm run index` and the hooks do not load it — they read the code as text.
  A new setting therefore goes into `src/config.js`, `.env.example`, `.env` and README § Settings together.
- **MESSAGE CONTENT privileged intent is required** to read Ticket Tool's embed. Without it the bot silently never replies in tickets.
- **Nothing may crash the process** — a crash restarts the bot; recovery resumes the watches, but anything mid-send is lost and the restart costs a burst of startup requests. `index.js` logs Discord client errors and unhandled rejections; `onInteraction` catches a failed reply (e.g. Discord's 3-second window missed). Keep new handlers from throwing.
- **Everything posted in a ticket goes through `sendOnce`** (`src/discord-util.js`): its replies do not ping and post normally if the replied-to message was deleted, and it adds the protection below. Use it for anything new.
- **Discord can post a message without confirming it** (seen on 2026-12-30: a wallet list was up, but the bot thought it had failed, skipped the wallet on the retry and never posted its swaps; another swap was posted twice). So a message is marked as handled only after the send is confirmed, never before, and every message posted in a ticket carries a nonce, with which Discord returns the message already there instead of posting it again (for a few minutes):
  `sendOnce` makes the nonce from the message answered and what is posted (`what`: the swap, the wallet list, the deposit — never wording that can change between tries), so both discord.js's own repeats and the ticket retry are covered, and edits the message already there to the current details. The ⏳ / 🔎 and closing messages get a key that is kept only until the post is confirmed (`postFollowUp`, `src/watch.js`), as the same line may rightly be posted again after a delete; a ⏳ / 🔎 still unconfirmed when the swap finishes is looked up and removed (`clearUnconfirmedStatus`).
  Discord forgets a nonce after a few minutes (dropouts of 3 and 37 minutes were seen), so a retry first looks for the message among those Discord has sent the bot (`channel.messages.cache`), which has no such limit; a new Discord session runs recovery, which reads the ticket itself.
  If a swap is in a ticket twice anyway, recovery follows the copy with the ⏳ / 🔎 / closing message (the later one if that does not decide it).
- **Only the request time is shown** — on the details embed (the wallet list shows only each swap's status and linked ID; route, amounts and time are on its details embed). Expiry, completion time and "took X" were removed at the support team's request; don't re-add them unasked.
  Never derive a "took X" duration from `expireTs` — the API has no failure timestamp and `expireTs` can be over an hour off.
- **The address endpoint has no total count and `size` ≤ 20.** `list.length === size` is the only "maybe more" signal; it has no status or date filter (checked — `failed=true` is accepted but only filters for Meson's admins), so filtering is done locally and bounded by `ADDRESS_LOOKBACK_DAYS` / `ADDRESS_MAX_PAGES`.
- **The ⚠️ network notice is only a hint.** `fetchChainHealth` swallows every error (logged) and returns "no known problems"; a health failure must never fail a swap lookup, and a slow check delays one by at most `MESON_TIMEOUT_SECONDS` (it has no retries). One cached request (`CHAIN_HEALTH_CACHE_SECONDS`) serves every lookup.
- **The "Not offered on the Meson website" note** (asked for on 2026-12-28, for whoever checks the ticket) is on the details embed and in small print on the 📥 notice when a side of the swap uses a chain or token the website does not offer (`notOffered`). It says "not started there" only with a website check on both sides of the swap (Meson may have added the chain since the last one), otherwise "probably"; a swap from over 30 days before the record starts (`PROBABLE_MS`) only gets "may have been when this swap was sent". A chain the bot's own table does not know is never labelled. It judges chains and tokens only, not amounts or pairs, and stays silent when the record is missing or its hidden tokens could not be read — a wrong label is worse than none. Before a swap or deposit that would get the note is posted, the website is checked again if it was not since the swap was sent (`confirmOffers`; at most once a minute, waiting up to 10s), so a chain Meson has just added is not held against the user. The note is worked out whenever an embed is built, but a change in it alone does not trigger an edit.
- **The deposit check is only a hint too.** `findDeposit` never throws: a chain whose nodes do not answer, or Meson's lists failing, counts as "no deposit" (logged), so the user gets the usual ❓. It never judges the swap — it only says the contract received the deposit — so it promises nothing about the outcome.
  **New chains:** Meson's lists are re-read at most hourly (`CHAINS_CACHE_MS`), and a listed chain the table does not name yet triggers `refreshPresets` at once, so a new chain of a kind in `READERS` is covered without a code change. A kind without a reader logs `!! deposits on … cannot be checked` — add a reader, checked against real deposits. CKB is in that state: Meson lists it, but no swap from it was found to verify one with.
  `/meson-query` does not use it.
- **Releasing never becomes Expired** (the explorer checks EXECUTED before the deadline), so a release that never comes would look "in progress" forever. Hence `status.stuck` (`deriveStatus`, `RELEASING_STUCK_AFTER_MINUTES`; of 137 observed swaps the latest finished 8 minutes past its deadline), and a swap is never dropped: after `SWAP_WATCH_LONG_AFTER_HOURS` it is checked every `SWAP_WATCH_LONG_INTERVAL_MINUTES` until it completes or its ticket is closed — a cancelled one too, at that same pace.
- **A ⏳ only while the swap moves normally.** When `status.ok` turns false (stuck, Expired…), `syncSupport` edits the ⏳ into the 🔎 reply, and back if the swap moves again — in a check round and on restart recovery. An edit does not notify anyone, so a user whose ⏳ changes is not pinged; a swap first seen stuck gets a new 🔎 reply.
- **Descriptions must stay true.** The checks above prove that docs *point* to real things, not that they *say* the right thing. After any change in behaviour, review every description of it (docs, comments, user-facing text) and record the review in `.claude/last-description-review` — the next review starts from the commit that last changed that file.
- **Never publish secrets.** `.env` (bot token, server/channel/role IDs) and every `.env.*` variant except `.env.example` are git-ignored — keep it that way, keep the token and every ID out of `.env.example` (only non-secret values like `AUTO_SCAN_MESSAGES=6`), and never paste real IDs or tokens into code or docs.
  Throwaway test scripts go in a temp folder, not the project.
- **All state is in memory** (`ticket-state.js`, `watch.js`), and **Discord is the backup**: on startup, and after a reconnect that needed a new Discord session (messages are not replayed then), `recover.js` reads every ticket channel, rebuilds each ticket from the bot's own messages (details embeds in posting order = `#n`; ⏳ / 🔎 / ✅ / ↩️ by the embed they reply to; wallet embeds, and the swaps a numbered list follows (`readWalletRows`) — a listed swap whose details embed was never posted is posted then; values already answered with ❓; 📥 notices whose swap is not posted yet, which are followed again; outage notices already posted), resumes every unfinished swap (`watchSwap` `resumed` — no second ⏳; a swap that finished while down gets its closing message, and one whose outcome changed gets its embed updated and its old closing message replaced) and handles messages posted after the bot's last one as if new. Live messages wait in the ticket queue until its recovery is done.
  So **the bot's message formats are its saved state**: changing a title, a URL, a follow-up's first characters or the reply-to structure means changing the readers in `render.js` § Recognising our own messages too, or tickets stop being recovered. The bot writes one file, `data/website-offers.jsonl` (the daily record of what Meson's website offers, asked for on 2026-12-28; git-ignored; tickets only take the "Not offered on the Meson website" note from it, and it cannot be rebuilt, so never delete it; entries over two years old are pruned, `KEEP_YEARS`) — nothing about tickets (the dev tooling also writes: the generated index files and the Stop hook's fingerprint in `.git/`).

## Deliberate choices

These were decided for the circumstances at the time, and may change — they are not permanent rules. When a task runs into one (the user asks for something it rules out, or its reason no longer seems to hold), say so and let the user decide: never silently follow it against their request, and never silently override it. The same goes for the "don't re-add it unasked" notes elsewhere in this file.

- Uses `explorer.meson.fi/api/v1/*`, not the documented `relayer.meson.fi` API, whose swap endpoints carry event hashes, chains, tokens and amounts but no wallet addresses, failed attempts or pending flags — not enough for the details embed or the explorer's status. For swaps the relayer is used only as the stand-in while the explorer is down (limited details, see "Meson's host has hiccups"); its chain list gives `src/deposit.js` the contract addresses. Other public Meson endpoints (limits, pool liquidity, chain RPC health) are listed in `CONTEXT.md` § Other public endpoints.
- No API key anywhere; every endpoint used is public.
- The server supports two projects, Meson and FreeTech, and only Meson's swaps can be looked up. FreeTech's form requires a wallet, and people do not always pick the right ticket category, so categories cannot keep the bot out of those tickets. So a wallet that has never used Meson gets no reply (`postWalletSwaps`), and the wallet embeds always name Meson (`buildUnfinishedAddressEmbeds`). The one exception, accepted on 2026-11-10: while Meson's wallet list is down the bot cannot tell, so every wallet ticket gets the wallet outage notice once (it names Meson).
- Addresses and hashes are shown **in full**, not truncated — staff copy them.
- The details embed — and a wallet list's rows and title — is edited in place (silent); the closing message is a new reply (notifies the user). Embeds are never deleted and re-posted.
  The bot deletes only two kinds of message: the ⏳ / 🔎 line, once the closing message is up (also after a restart, via recovery), and a closing message whose outcome Meson later changed (seen: Cancelled, then released → Done) — the embed is updated and the new outcome posted as a fresh reply, so the ticket never shows both (`watchSwap` `resumed`). A closing message is otherwise never rewritten to another outcome (`syncFollowUps` keeps its own, `readOutcomeKind`).
  A cancelled swap stays watched (every `SWAP_WATCH_LONG_INTERVAL_MINUTES`) until its ticket is deleted, so such a change is seen within that time; a completed one is final — and at the next restart or new Discord session (recovery re-checks every swap).
  ⏳ / 🔎 and closing messages are edited only to change between ⏳ and 🔎, renumber them or drop "closed soon" when another swap joins the ticket (silent edits).
- User-facing follow-ups (⏳, 🔎, ✅, ↩️, ❓, 📥) are plain text, not embeds. The embed's description gives the status reason; "our support team will look into it" is in the 🔎 reply, not the embed (except on `/meson-query`, which has no reply).
- The ⏳ is posted straight away. Holding it back for fast swaps was built and removed: people open a ticket only once a swap has looked stuck for a while, so the ⏳ should reassure at once — don't re-add it unasked.
