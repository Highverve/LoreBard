# Changelog

All notable changes to LoreBard are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **World export and import.** An Export button on each world saves it and everything assigned to it as one .zip: its places, map and roads, the characters who live there, its catalog items, creatures and quests, optionally the adventures played in it (with their player characters), any of its own ambience sounds, and every picture and sound they use. Exports are kept in the data folder's `exports` (and downloaded in a browser). "Import a world (.zip)" under the Worlds buttons brings one back; if that world is already here, it can replace it or be kept beside it as a separate copy with new ids throughout. Characters, items and creatures shared with other worlds keep those worlds.
- **Generating is about three times faster.** Characters, creatures and quests are now written four at a time (LM Studio answers several requests together): four characters took 106 s, where one alone took 80 s. The world generator, and the Characters, Creatures and Quests dialogs, all do this; a quest line still goes in order. The places inside each level of a world are also made four at a time. Estimates account for it.
- **Time estimates from your own runs.** Each kind of thing generated (a world, a place, an item, character and creature ideas and sheets, quest ideas and quests) learns how many tokens one usually takes; estimates are that times how many are left, over the model's current speed. Pictures learn their own times. Used across the world generator, the Places and Characters dialogs and the Gallery's picture queue, and busy lines show the time left as it goes.
- The world generator's Places estimate now gives a range from the fewest to the most places the options can make, counting every level of places inside.
- World generator (phase 1): a Generate button beside New world opens a step-by-step wizard with Back/Next and page dots. Each step saves into the world, so closing halfway keeps the work, and Generate offers to pick an unfinished world up again.
- Its World step: an idea, a genre, sliders for Light↔Heavy, magic, danger and hope, themes, and a naming style. It makes three name choices, a pitch, and lore in sections (history, powers and factions, magic, beliefs, the trouble now), each rewritable or editable. It avoids names already used by your other worlds and characters, and the feel is saved on the world.
- Its Places step: how many top-level places, 1-3 levels, how many inside each, must-include places and lands. They fill in level by level as a tree: untick what you don't want, star where adventures start, or redo the inside of any place.
- World generator (phase 2): an Items step: categories (weapons, armor & clothing, consumables, trinkets, tools, quest items, or your own like daggers), a rarity mix (mundane, mixed, magical) and how many; the items fill a grid by category to untick, rename or replace one at a time, and are saved to the world's catalog.
- And a Characters step: how many, kinds of people (merchants, guards, possible companions…), where (any of the world's places, or all), and anything else. Quick ideas come first to untick, rename or replace; saving writes each one out in full, keeping those already written if stopped.
- Generated characters carry the world's own catalog items where they fit, rarer ones only for those of the right station; gear named a little longer than a catalog item ("Dredger's Furskin Cloak") still counts as it.
- World generator (phase 3): a Creatures step (how many, threats, kinds, anything else; ideas to untick, rename or replace, then stat blocks written on save), creatures of the world's own lands.
- And a Quests step (how many, kind, one quest line or separate quests, length, reach, what about), built from the world's places, people, items and creatures; each quest's steps are written on save.
- And an optional Pictures step: draws whatever in the world has no picture yet (its picture, places, character and creature portraits, item icons), each kind ticked on or off, with the last picture shown as the next is made. The Done page counts everything made.
- World generator: a Map layout note on the Places step ("the capital in the middle, mountains to the north…"). Places on each map are laid out like a real map from it and from what they are, instead of packed into a spiral.
- World generator: saving Places joins each place to its nearest with roads, on every map it filled, so all of them are connected (it can be turned off). The map editor's Roads mode has the same "Join the rest to their nearest" for any map.
- Trading: a merchant card in the story with their wares in a grid and your pack beside it. Click things into a basket (buy and sell in one trade), see what you pay or get, and confirm. Coins and items move both ways, and the merchant answers.
- Merchants stock catalog items that suit their trade, mostly common ones, plus anything of their own they aren't wearing (including what you sold them). A merchant with an empty till gets one.
- Haggling, once a visit: your Charisma against their Wisdom or Charisma. Winning means better prices for the visit, losing means worse ones.
- A trade closes by itself when the group moves on, when anything more dangerous than a harmless creature turns up, or when the merchant leaves. The closed card says why.
- Start trading with the new Trade button on a character in the scene, with /trade @name, or when the story gets to shopping (the DM opens the card).
- Roll again: an action's game line (from the party panel or /action) has a re-roll button on hover. It resolves the action again from the state just before it, and if characters had already answered, their replies are written again. Available until you post something after it.
- **Typed actions take a target and details**: `/action Convince @Serra hand over the ledger` (or `/item … @who …`). Typing @ lists who's present, and picking an action already offers them. Full or first names work, and what follows the name is the details, used like the party panel's details box. `/action Dash: to the gate` gives details without a target, and the older "… on Lyra" still works. A typed action aimed at someone applies its effect when it takes hold, like a panel cast.
- **Details for an action.** A box under the party panel's Target says what exactly you do with the next action or item ("convince her to hand over the ledger"). It goes into the game log in place of the action's generic description, helps decide what resists it, and decides what a resisted action does when it takes hold. It clears after use.
- **Opposed rolls.** An action aimed at someone who can resist it (a charm, a compulsion, a shove, a net, a poison) is now an opposed roll: both sides roll d20 + an ability modifier, ties go to the target, and it only takes hold if the user wins. Their reply plays out what the dice decided.
  - Each action and creature attack has a **Resisted by** setting: an ability, "Not resisted", or a guess from its name and description (shown in the menu). Damage still rolls against armor unless an ability is picked.
  - The user's side is matched to the resisting ability: Charisma against Wisdom or Charisma, Strength against Strength, Dexterity or Intelligence against Dexterity, Intelligence or Charisma against Intelligence.
  - The DM can call a contest when the story has someone try to force something on another character (grappling, intimidating, deceiving, pickpocketing, sneaking past them, a creature's poison or grab), but not a second one for what was just rolled.
  - When a resisted action from the party panel wins, its effect is applied right away from its description ("remove all of their clothes" takes off every worn piece; a charm adds a condition), on the cast's own log line, so undoing the cast undoes it. The target's reply shows what already happened.
  - **Contest card**: shows both sides, with portraits, two d20s that tumble and land in turn, the modifiers and totals, then the verdict.
- **Sorting** on Items (A-Z, rarity, created, kind, value), Creatures (threat, A-Z, level, type, created), Quests (tier, A-Z, created, reward, length) and Characters (A-Z, level, class, created), with a button to reverse the order. Each page remembers its choice. Parts of a quest line stay in play order.
- **Generate buttons on text fields.** Each writes that one field from what's already filled in; text already in the field is kept as a draft and written out properly.
  - Characters: description (from name, class, tags and home), personality (from the description), greeting (from the description and personality).
  - Worlds: each place's description, from the world and the places around it.
  - Items: description, from name, kind and rarity.
  - Creatures: description; picture and behavior from the description.
  - Quests: title, hook, notes for the DM, and each step's goal and ways through (following the steps before it).
- **Quests in adventures.**
  - **Offering:** a quest giver in the scene brings up their quest in their own words when the moment fits (the narrator does the same for quests with no giver, where they start). The offer shows as a card with **Accept quest** and **Not now**; turned down, they may ask again later. Quests that need others finished first wait until those are done in that adventure.
  - **Quest panel** in the party panel: each active quest's steps, with the current one's place and ways through, a tick to mark a step done by hand and an X to give it up; offers waiting; quests to be had here (with **Take**); finished quests.
  - **Steering:** the narrator knows each current aim and the DM's secret notes, and opens ways toward it without forcing it; group members know what the group is after.
  - **Tracking:** the game ticks a step off itself when the group arrives at its place, gets or hands over its item or defeats its creature, and the DM reads every message for any other way through, a step that can no longer be done (the quest goes on another way), a changed goal, or a quest won or lost outright. All of it is shown as chips on the message and undone with it.
  - **Rewards:** finishing a quest gives the player its coins and items, and everyone in the group its XP.
  - **Errands found in play:** when someone asks a small favour that isn't a known quest, it's offered as an errand; **Add to world** keeps it in the Quests tab.
- **Quests tab.** Each world's quests in three tiers: **Main quest** (the world's big story), **Side quest** (a story of its own) and **Errand** (a small favour). Quest lines show first, as a chain in the order they're played; other quests follow. Search and filter by world and tier.
  - **Quest editor:** title, tier, world, who gives it and where it starts, the hook the player hears, notes for the DM only (secrets, twists, how it fails), ordered steps, a reward (coins, XP and items from the catalog) and prerequisites.
  - **Steps are goals**, not scripts ("Get into the Vault"), each with a kind (go to, talk to, find, deliver, defeat, discover) pointing at a place, person, catalog item or creature, and known ways through (bribe the guard; the sewers; an invisibility spell). Any way the story finds will count.
  - **Prerequisites:** a main or side quest can require others to be finished first (loops are prevented); errands stand alone. Quests in the same quest line are grouped and ordered.
  - **Generate quests:** pick a world, the places they're found in, a tier, how many and what they're about. First a quick list (title, tier, hook, giver, place) to tick; steps, DM notes and rewards are written for the ones you keep, from the world's places, the people who live there, its items and creatures. **Quest line** writes one story in 2-8 parts, each unlocked by the one before; if a part fails, saving again carries on from the last part saved.
  - **Length** (short, medium, long) sets how many steps each quest gets within its tier. **Reach** keeps steps near where the quest starts, by the place tree: Local (that place, the place around it and its neighbours), Region (its top-level place) or the whole world.
  - Characters you play are never quest givers, and a step only points at a catalog item or creature when it is actually about it.
- **Coins and XP.** Characters carry coins and earn experience; both show on their party card (coins, and an XP bar toward the next level), and their starting coins and XP are set in the character editor. What happens in an adventure stays with it and undoes with the message, like damage and items.
  - The DM tracks coins changing hands: paying, buying, selling, bribes, loot, rewards. Money the model lists as an item becomes coins; coins handed to someone in your own message come out of your purse; spending more than you have is refused with a note. The DM and characters see everyone's coins.
  - Defeating a creature gives everyone in the group XP by its threat (Harmless 5, Minion 15, Standard 40, Elite 120, Boss 400, Legendary 1,200), whether it falls to damage or the story kills it. The next level takes 100 XP per current level; a level-up raises max HP by 4 + CON and other bars by a tenth, and fills them by as much.
  - Generated characters get starting coins that fit their station (a beggar a few, a noble hundreds).
- **Creatures** tab (second row now Items, Creatures, Quests): a bestiary of monsters and beasts your worlds can use, as cards with portrait, threat, type, level, HP, AC and attacks, with search and world, threat and type filters.
  - **Threat**: Minion, Standard, Elite, Boss or Legendary, each with its colour and usual level, HP, AC and attack dice (the numbers follow the threat until you change them).
  - **Create a creature** (or click a card to edit): name, type, threat, level, HP, AC, abilities, whether it can talk, attacks (name, dice, effect), description, behavior (how it fights; the model plays it that way) and worlds. Draw its portrait, or upload one.
  - **Generate creatures**: describe what to make, how many, the world, and optionally a fixed threat and type. First you get a quick list of ideas (name, threat, type, one line) to tick; stats, attacks and behavior are written only for the ones you keep, when you save, each saved as soon as it's done.
- **Creatures in chats**: the DM brings them in when the story turns dangerous (one from the world's bestiary by name, or one it makes up), only as many as aren't already there. They appear in a **Creatures** section of the right panel, between the characters and the crowd, with threat, AC and HP; **+** adds some from the bestiary, and each card can act now or flee / be cleared away. They take their own turns, after your group, using their attacks and behavior; they keep no memories or feelings.
  - Attacks on a creature (a weapon or a damaging action) roll to hit against its AC and take the damage off its HP on a hit (a natural 20 doubles the dice). With no target named, an attack goes at the first creature standing. Creatures' own attacks hit your party the same way. A creature at 0 HP is slain.
- **Generate location** in the world editor (left of "+ Add location"): describe what you want (or leave it empty), how many (up to 10) and where they go, and the model invents places from the world's lore, to tick before they're added. The wand on a place (between its map and + buttons) does the same inside that place, fitting it and what's already there. Text only; paint their pictures afterwards.
- **Collapsible party cards**: your card, your group's and the other characters' start collapsed to portrait, name, level line and their first bar (usually HP). Click a card's name to open it; LoreBard remembers which ones you opened.
- **Items** tab: a catalog of items your worlds can hand out, shown as cards with their icon, rarity, kind, dice, effect and value, with search and world, rarity and kind filters.
  - **Create an item** (or click a card to edit): name, kind, rarity, value in coins, dice, effect, description, icon and worlds (none means any world).
  - **Rarity**: Common, Uncommon, Rare, Very Rare, Legendary or Artifact, each with its colour and usual worth (10, 40, 400, 4,000, 20,000 and 100,000 coins; the value follows the rarity until you change it). Each rarity also has a loot weight, for chests later.
  - **Draw item** draws its icon in your style, with more ornate detail for rarer items, and keeps it in the Gallery's Items tab too. **Draw N missing icons** queues every item shown that has none.
  - **Generate items**: describe what to make ("common daggers"), how many (up to 50), the world (its lore shapes names, makers and uses) and, if you like, a fixed rarity and kind. Items arrive in batches of five, text only, for you to tick or untick before saving.
  - When a character gains an item whose name is in their world's catalog, they get a copy of it (dice, effect, value, icon); the copy can then change on its own. Items the last few messages name are described to the characters and narrator as the catalog has them.
- **Gallery** (was Portraits) has two new tabs: **Locations**, every world and place picture (from the world editor, or painted when the group arrives somewhere new), and **Scenes**, every "Picture this moment" picture from your chats. Click one to see it large, open its world or chat, or delete it.
- **Drag locations** by the handle left of each one: drop on the top or bottom edge of another place to put it before or after, or on its middle to put it inside. Hovering over a closed place opens it; the list scrolls near its edges; Escape cancels.
- Locations with places inside can be collapsed, and start collapsed.
- **Memories**: every 8 messages the DM writes down what each character present will remember (one sentence each, at most two per character): events, promises, secrets, what others did to them. They belong to that character in that chat and go into their prompt: the most recent ones plus those that match what's being talked about, so the story survives old messages scrolling out of the model's context. The 🧠 button on a party card lists them, with search, add, edit and delete.
- **Relationship sensitivity** per character (character editor, ×0 to ×2, default ×0.5): multiplies every change in how they feel about someone.
- **Slow replies fix themselves**: a reply under 8 tokens per second means the chat model spilled out of video memory, so LoreBard frees ComfyUI's memory and loads the model back (status line: "Speeding up…"; at most once every 5 minutes). When the chat model takes the GPU back from ComfyUI, LoreBard now restarts ComfyUI instead of only asking it to free memory, because on AMD/ROCm ComfyUI kept 3–4 GB after /free and made text 3–4 times slower. The restart uses a small ComfyUI extension in `tools/comfyui`, which launch.bat copies into ComfyUI (without it, LoreBard falls back to /free). Reloading the page while ComfyUI has the GPU no longer forgets to take it back.
- launch.bat starts ComfyUI without opening its page in the browser.
- **Model status** above the sidebar buttons: Loading, Ready, Thinking, Drawing a picture (model set aside), No model loaded or LM Studio offline, with the speed of the last reply in tokens per second (well under 10 usually means the model spilled out of VRAM).
- Portraits drawn from a character's description, and portraits you upload for a character, are also added to the Portraits gallery.
- **Relationships**: every character has a score from -100 (Nemesis) to 100 (Devoted) for how they feel about you and about the other characters (background figures have none). After a character's own reply, the DM judges whether their feelings changed and why. A change of 6 or more adds a card to the chat with both faces, the new standing, the score before and after, and the reason; smaller ones show as a chip. Party cards show how each character feels about you (and anyone they don't feel neutral about), and characters get their feelings in their prompt. Like HP, scores come from the chat's events, so deleting or regenerating a message undoes its change.
- **/action, /item and /check** in the chat box use your character's actions, items and ability checks, just like the party panel's buttons; add "on Lyra" to aim one. Typing `/action ` (or `/actions`, `/item`, `/items`, `/check`) lists what your character has, filtered as you type, with costs and quantities.
- **Command menu keys**: ↑/↓ pick a suggestion, Tab or Enter completes it (Enter again sends), Esc closes the menu.
- **Maps**: every level of a world has its own map on parchment with a faint grid: the world map holds the top-level places, and each place's map holds the places inside it. Places show their picture (or a paper card) with the name on top. New places are put on the first free square around the middle; places found while exploring appear on the map of the place they were found in.
- **Edit map** in the world editor (next to "+ Add location", and on each place that has places inside): drag places to other squares (dropping on a taken square swaps them), double-click a place to arrange its inside, and switch to Roads to join two places with a hand-drawn road (click two joined places to remove it).
- **The chat map** replaces the location dropdown: drag to scroll, wheel to zoom, a marker shows where the group is (or which place it's inside of), double-click a place to look inside, and the expand button opens it large. Clicking a place asks whether to take the group there; the narrator then describes the journey and the arrival.
- **Repaint queue** on the Portraits page: repaint buttons stay clickable while pictures are being made and add to the queue (waiting tiles say Queued). Portraits remember the style they were drawn in, and "Repaint N in the current style" queues every drawn picture made in another style.
- **Select portrait** for characters: clicking a character's portrait opens a picker with every library portrait (filter by name or tags, loads more as you scroll), plus upload your own, draw from the description, or no portrait. Replaces the old upload-only button.
- **Style presets**: eight looks to pick from in Settings → Pictures (oil painting, watercolor storybook, ink & sepia, grimdark, anime, 70s paperback, illuminated manuscript, cinematic realism), each with a thumbnail. Picking one fills in the style and a new "Avoid" box (words kept out of every picture).
- **Backdrop blur** slider in Settings. Backdrops are now stored sharp and blurred when shown, so the slider applies to pictures already made (places painted before this change stay extra soft until repainted).
- **Pictures for worlds and locations** in the world editor: each location has a picture to the left of its details, with paint, upload and remove. A place without its own picture shows its parent's (or the world's), dimmed and labeled, and uses it as the chat backdrop.
- **Upload and Create on the Portraits page**: add your own picture, or describe one to draw, as a portrait or an item icon, with tags (suggested tags for portraits). Existing entries' names and tags can be edited.
- **Ambiences page** (new button below the sidebar): add, rename, delete and reorder ambiences, set their keywords and loudness, replace their sound with your own file, and preview them. The bundled sounds are added once as ordinary entries.
- **Pictures, drawn locally with ComfyUI.** Settings has a new Pictures section: the ComfyUI address, image model, a style added to every picture, sampler settings, and a width × height for each kind of picture with a landscape/portrait swap. Pictures are drawn at about 1024 px in the same shape (what SDXL models need to draw cleanly) and shrunk to your size.
- **Image library** (new button below the sidebar): makes a starter set of 72 portraits for background figures and 42 item icons in one batch, about 10 seconds each. Entries can be redrawn or deleted.
- **Faces for the crowd.** The DM now notes each new figure's look (gender, age, ancestry, role) and they get the closest library portrait, different from the others in the scene. Click a crowd figure's face to pick another, use your own picture, or draw a new one from what the story has said about them.
- **Item icons** in character inventories, matched from the library by the item's name.
- **Places get painted on request** (brush button in the chat header). A dimmed, blurred copy becomes the chat's backdrop; places without a picture use their parent place's.
- **Picture this moment**: a button on each message draws the scene, shown under the message; click it to see it large.
- **Draw portrait** in the character editor, from the character's description.
- **Background ambience**: each place plays a looping sound (tavern, forest, night, cave, city, rain, sea, wind, fireside), guessed from its name and description or chosen per place in the side panel. It crossfades when you travel. A volume slider is in Settings and a mute button in the chat header. The sounds are CC0; see public/ambience/CREDITS.md.
- **GPU sharing.** While pictures are drawn, LoreBard unloads the chat model in LM Studio and loads it back afterwards with the same settings, because a 16 GB card can't hold both. A batch keeps the GPU until it's done, chat requests wait for the model to come back, and the model is never unloaded mid-request. This can be turned off in Settings.
- `launch.bat` also starts ComfyUI, in its own minimized window, when it's installed in the folder named at the top of the file.
- `launch.bat`: one double-click to start LoreBard. It starts LM Studio's server with CORS enabled, loads the chat model if it isn't loaded yet, installs dependencies on first run, starts the dev server and opens the app in your browser.

### Changed
- Pictures from ComfyUI are no longer left in its output folder: it now draws into its temp folder, which it clears itself. LoreBard keeps its own copy as before.
- Settings is now a wide window with sections on the left (Language model, Story, Dungeon Master, Pictures, Sound) and a search bar that finds settings across every section. It remembers the last section you opened.
- **Characters page**: every character is a card in a grid on the main panel; the side panel lists the worlds (with counts, plus "No world") and picking one shows only who lives there. A character opens in a modal, like items and creatures. A new character made while a world is picked lives in that world.
- **Every delete takes two clicks.** A small trash icon turns into a checkmark, and a "Delete" button turns into "Confirm", for 3 seconds; the second click deletes. This covers characters, worlds, items, creatures, quests, quest steps, pictures, icons, portraits, memories, sounds, adventures and messages.
- Casting a spell on someone else from the party panel names them and what the spell does in the game log ("Bram casts Coerce on Lyra: …"). They answer, and their reply shows its effect.
- The quest editor's title for a new quest is now "Create a quest".
- **XP scales with level.** Quest and creature XP is now given times each character's level, so a reward is the same share of a level at any level. Base values are lower to match: errand 10, side quest 40, main quest 150; creatures from harmless 2 to legendary 300.
- **Chats are now Adventures** throughout the app: the sidebar tab and list, **New adventure** (was New chat), **Start adventure** in the character editor, and the hints and messages that mentioned chats. Saved chats carry over unchanged. "Chat model" (the text model in LM Studio) keeps its name.
- **Generate characters** (was Generate in world), in the Characters sidebar, the world editor and New chat: say who to make (or leave it empty), how many (up to 20), the world and any number of places they're found in, picked from a collapsible tree of the world's places with search (none means anywhere). First you get a quick list (name, role, age and gender, one line, place) to tick; full characters (looks, personality, greeting, stats, actions and gear) are written only for the ones you keep, each saved as soon as it's done, and the first opens in the editor.
  - With mature content on, new characters also get 1-2 undergarments, taken from the world's Items catalog when one fits (any gear named like a catalog item becomes a copy of it).
- **Inventory** in the character editor: **New item** (was Add item) writes one just for this character; **Add item** picks from the Items catalog, with search, world, kind and rarity filters, loading more as you scroll. Picked items are copies (icon, rarity, value); picking one again adds another. Inventory rows show the item's icon, and its rarity colour, when it has them.
- **Gallery: Creatures tab** with every creature's portrait. Open one to go to its editor, or delete the portrait.
- **Item icons stay on the item.** Drawing or uploading a catalog item's icon no longer adds it to the Gallery; a redraw replaces the old picture (deleted if nothing else shows it). The Gallery's Items tab has **Delete unused**, which removes item icons nothing uses any more (earlier redraws, renamed or deleted items). Starter icons and icons made in the Gallery stay, since items without an icon borrow them by name.
- **Creature picture traits**: a new Picture field in the creature editor holds what its portrait shows, as visual traits (body plan first, then what makes it unusual). The creature generator writes it; the wand writes one from the description for older creatures. Empty means the description is used.
- **Harmless** creature threat, below Minion: animals and critters that are no danger (a deer, a cat, a farm horse). 1-4 HP, a 1d2 bite at most; they keep their distance and flee rather than fight. The DM and the creature generator can use it.
- **The GPU changes hands only when needed.** After a picture, ComfyUI keeps the GPU and the chat model stays unloaded (status line: "Pictures ready · … loads on next reply"), so the next picture starts at once instead of waiting for the chat model to load and unload again. The next reply, DM decision or other text request frees ComfyUI and loads the chat model back first (about 10 seconds). Before, the chat model was loaded back after every picture or batch.
- The sidebar tabs are in two rows: Chats, Worlds, Characters; then Items, Creatures, Quests (Quests is coming).
- The Portraits page is now the Gallery, and its "Item icons" tab is now "Items".
- **Death can be undone**: a character who dies stays in the world and the scene at their lowest HP, marked dead, instead of being removed. Death is replayed from the messages like HP, so deleting or regenerating the message that killed them brings them back, and healing them above 0 HP revives them. Characters marked dead in older chats come back as away.
- A non-player character brought to 0 HP falls unconscious instead of dying; only the story saying they die kills them. The unconscious and the dead no longer take turns.
- Long picture descriptions written by the DM put the style first, and the DM no longer adds words like "photorealistic", so drawn portraits follow the style in Settings.
- **Starter portraits look like different people**: each has its own skin tone, age, face shape, hair colour and style natural to its people (silver or pale gold for elves, rust red or copper for dwarves, grey or white when old), facial hair for men, and an expression (smiling, laughing, scowling, sad, tired, wary…). Skin, age and expression are emphasised so the painting style doesn't wash them out. Crowd faces drawn during a story get the same variety, picked at random.
- The starter set is now 90 portraits: three humans and two of the other peoples per role, with men and women of every people (there were no dwarf men, elf women, halfling women or orc men before).
- Orcs get green skin, tusks and a heavy brow, and dwarves a stocky build. Portraits keep horns out unless the description asks for them, and pointed ears out unless the face is an elf or an orc.
- The Portraits page offers to remove the old starter portraits (from before this change) in one go.
- Creating a picture on the Portraits page now shows the drawing in the dialog first: edit the description and paint again as often as you like, then Save (only the kept drawing is stored).
- Picture buttons (paint, upload, remove) on worlds and locations sit in a row below the picture instead of over it, so small pictures no longer clip them. Portraits page tiles show their buttons in the name row on hover.
- A world's picture is its icon in the Worlds list.
- Deleting a library portrait keeps the picture file if a character or crowd figure still uses it.
- Settings and the image library moved out of the sidebar header into a small card of their own below the sidebar.
- The image library is now called Portraits.

### Fixed
- Generation slowed to a crawl (3-4 minutes a character) when the model spilled out of video memory, usually because ComfyUI kept some after drawing; the automatic recovery only watched chat replies. It now watches generation requests too, frees ComfyUI's memory and reloads the model.
- **Data is saved to files in the browser too.** Run with `npm run dev`, LoreBard used to keep everything in the browser's own storage, where a cache clear or a new browser profile wiped it. The dev server now saves to the same folder as the desktop app (Windows: `%APPDATA%\com.lorebard.app`, or `LOREBARD_DATA` if set): worlds, characters, chats, items, creatures, quests and settings as JSON files, pictures and sounds beside them. Data already in the browser is copied over the first time (pictures as they're first shown). Browser storage is only used when there's no data folder at all, with a warning in the console.
- World generator: "Generate again" on Items, Characters and Creatures cleared the list, and saving Items again deleted the items it had saved before, so only the last round was kept. Generating now adds to the list ("Generate more"), saving only adds, and each step shows what's already saved for the world (also after resuming). Quests add up too, except a new quest line, which replaces the old one.
- Character ideas could be cut off ("ran past its 400-token limit") when asked for several at once.
- Item names no longer copy the prompt's example ("Cinderhold Shiv") into other worlds.
- The DM put a merchant into your group while they pitched their wares. Joining the group now takes words to that effect.
- A resisted attack (like Subdue, resisted by Strength) rolled the opposed roll and then an armor roll on top, so it could win and still miss. Winning the opposed roll is the hit now: straight to damage.
- Subdue ("tackle her and pin her") undressed Lyra: the spell-effect pass reached for unequips on anything. Gear only comes off now when the action says so; a tackle gives conditions like pinned and prone.
- The opposed-roll outcome said "it takes hold", which read as magic, so a tackle was played as another compulsion. It now says the action succeeds, and the reply is told to show this action as described, not earlier ones.
- The DM made a character "cast" someone else's spell when they only talked about it (Voss mentioning "coercive magic"). Only the speaker casts, and only actions they have.
- Feelings: a reason about someone else ("Serra is embarrassed…" on Voss's change) is dropped, and the sign now follows the reason ("furious at Bram" can't make her warmer).
- The DM repeated an earlier undressing on a later message that never mentions it. Putting on or taking off now needs the message to name the item, and to change something.
- Regenerating a message reuses the direction it was written with, so its new versions follow the same steer. A character's turn started with a direction now records it, too.
- Undressing was read from dialogue too: Magistrate Voss saying "you forced a sorceress to strip naked" took off her own robes. Only what characters do counts now, not what they say, and being told to dress or undress isn't doing it.
- The DM rolled two contests (one each way, unnamed) on a plain retort ("It's a heart tattoo! Are you blind?!"). Talking, arguing and insults are no longer contests. Only the speaker can start one, it needs a name, and there's at most one per message.
- Undressing in general words ("strips down to her lingerie", "strips naked", "takes everything off") often took off nothing, or only a weapon. A character's own reply is now read against what they're wearing: a worn piece named after a removal word ("unfastens her drakebone corset", "steps out of her skirt") comes off; "strips naked" or "takes everything off" takes off every worn piece; "strips down to" or "stands in only" something takes off everything else. The DM also sees which items are worn. A character who loses a contest is told the effect takes hold in full.
- The DM made a "place" out of someone stepping closer to others ("Closer to Bram and Lyra") and moved the group there. Moving around within a place (closer to someone, across the room, to the door) is no longer travel, and names like that are refused even if the DM suggests one.
- A spell cast on a character from the party panel was ignored: the log line didn't say who it was aimed at or what it did, and nobody took a turn afterwards.
- The DM sometimes counted magic done TO a character as that character casting one of their own spells (Lyra "cast" Scorching Ray while being coerced). A character's cast now only counts when their reply mentions the spell.
- Characters ignored what was just done from the party panel (taking off clothes, a roll, someone leaving): those game lines were easy for the model to skip. The reply instruction now repeats them as what just happened: the speaker's own actions to show and carry on from, the rest to react to; the narrator takes them into account. Someone with clothing but none of it on is now described as undressed.
- A JSON reply cut off at its token limit now says so, instead of failing with an unclear error.
- Deleting a Gallery picture could delete the file while a character's gear or a chat still showed it; it now checks those too.
- **Creature portraits drawn as people.** Pictures of made-up creatures came out as characters: mushrooms with eyes, arms and legs, and fey as fairy girls. The prompt began "portrait of a <name>, a <type> monster… facing the viewer", and the name means nothing to the picture model. Creature pictures now lead with what it looks like and what kind of thing it is (an animal, a mushroom), drop size comparisons like "rabbit-sized" (which drew a rabbit), and keep out people for animals and faces and limbs for plants and slimes. Person-only fixes (no horns or animal ears) no longer apply to creatures.
- Item icons were often drawn on an open book or a square of parchment: styles like Watercolor storybook ("storybook", "paper texture"), 70s paperback, Ink & sepia and Illuminated manuscript describe books and paper, and alone with one object the image model drew them. Icons now leave those words out of the style, keep books and paper out of the picture (unless the item is a book, scroll, map and so on) and ask harder for the plain dark background. Icons drawn before keep their old look until redrawn.
- Damage the story doesn't show (insults, a slap, a stumble) no longer costs HP: damage needs a named injury, one blow per person per message, and a blow already counted in the last few messages isn't counted again when the DM rereads them.
- Background figures from the same group ("Guard (at gate)", "a guard", "the guard's companion") are matched to the group already in the scene ("Guards") instead of being added again.
- "[OOC: …]" asides the model writes are hidden from replies (your own messages keep theirs) and no longer read back to the model.
- If LM Studio has no model loaded when the DM or a character speaks (for example, another window unloaded it to make a picture, or a window was closed mid-picture), the chat model is loaded back with its previous settings and the request tried again, instead of failing with "No models loaded".


## [0.1.0] - 2026-12-20

The first version of LoreBard (developed as "Onward Saga").

### Added

**Foundation**
- Tauri 2 desktop app built with React, TypeScript, Vite, Tailwind CSS v4, Motion and Zustand.
- Characters, worlds and chats stored as JSON files in the app-data folder (localStorage when run in a plain browser).
- LM Studio backend over its OpenAI-compatible API, with streamed replies. Optional separate model for the DM.
- Settings for the model, response lengths (Brief, Moderate, Long) for characters and the narrator, mature content, and DM behavior.

**Characters and worlds**
- Character editor: portrait, accent color, description, personality, greeting, example dialogue, tags, abilities, level, class and armor class.
- Custom bars (HP, Mana, Stamina, Sanity or anything else) with color, Min, Max and Start values.
- Actions with a cost paid from any bar, dice, effect, range and a group (Spellbook, Techniques...).
- Inventory with item kinds, dice and an equipped state.
- Worlds with lore and nested locations. Characters are tagged with the worlds they belong to and the places they're often found.
- "Generate in world": the model writes a full character (stats, bars, actions, clothing and gear) for a world and place from a short direction.

**Chats**
- New chat dialog: pick the world, starting place, the character you play (or a random one), companions and an opening situation. The narrator opens the scene.
- Message cards tinted with each speaker's color; your messages on the right.
- Regenerate, regenerate with direction, swipes, edit, delete and delete-from-here.
- Slash commands: `/roll`, `/narrate`, `/describe`. Quick dice buttons.
- Rename a chat by clicking its title.

**Scenes**
- Scene panel with You, Group (travels with you), Characters (present, stay behind when you travel) and Crowd.
- Play as any member of your group; optionally anyone (setting).
- Turn modes for characters: Always, Context (the DM decides who answers) and Manual.
- Travel between places; your group comes along and everyone else stays where they were.
- Places discovered during play ("Upstairs Room") are tracked per chat and can be added to the world map.
- Crowd: background figures the DM notices, shown as gray cards. They speak in their own bubbles, answer when addressed and may chime in. Once enough is known about one, they are saved as a full character of the world (automatic after a configurable number of details, or on demand).

**Game engine and DM**
- The DM model reads each message and requests mechanics as JSON; the engine validates, rolls and applies them. The language model never owns the numbers.
- Spells and actions, items, ability checks, enemy attacks against armor class, damage and healing, bar changes, conditions, gaining, losing, destroying and equipping items, rests.
- Scene changes: characters enter, leave, join or part from the group, and die at 0 HP.
- A separate DM pass tracks who appears in each message.
- Game results appear as chips under each message and can be undone individually.
- Characters only use their own spells, items and checks on their own turns.

**Look**
- LoreBard icon: an amber lyre rising from an open book. Also available as a flat color version (`public/icon-flat.svg`) and a white version for dark backgrounds (`public/icon-mono.svg`).

[Unreleased]: https://github.com/Highverve/LoreBard/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Highverve/LoreBard/releases/tag/v0.1.0
