# Changelog

All notable changes to LoreBard are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- `launch.bat`: one double-click to start LoreBard. It starts LM Studio's server with CORS enabled, loads the chat model if it isn't loaded yet, installs dependencies on first run, starts the dev server and opens the app in your browser.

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
