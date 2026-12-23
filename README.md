# LoreBard

A local roleplay chat with light RPG mechanics, powered by a model you run yourself.

- **Characters and worlds**: characters with portraits, stats, custom bars (HP, Mana, Stamina, anything) and actions; worlds with nested locations.
- **Living scenes**: play as any character in your group; others come and go, travel with you, or stay behind. Background figures appear as the story mentions them, and become full characters once you have dealt with them a few times.
- **A DM that keeps the books**: after each message, the DM model spots spells, items, damage, checks and scene changes; the game engine rolls the dice and applies the results. The language model never owns the numbers.
- **Message tools**: regenerate, regenerate with direction, swipes, edit, delete, delete-from-here.

## Stack

Tauri 2, React + TypeScript + Vite, Tailwind CSS v4, Motion, Zustand. Data is stored as JSON files in the app-data folder (`%APPDATA%\com.lorebard.app` on Windows).

## Running

**Download (Windows):** get `LoreBard-<version>.exe` from the [releases](https://github.com/Highverve/LoreBard/releases) and run it; nothing to install. You still need LM Studio (and ComfyUI for pictures), below.

**From the source (Windows):**

- `launch.bat` opens LoreBard in your browser.
- `launch-desktop.bat` opens it in its own window, as the desktop app (needs [Rust](https://rustup.rs/); the first run compiles for a few minutes).

Both start LM Studio's server with CORS enabled, load the chat model and start ComfyUI first. The model, its context size and ComfyUI's folder are set at the top of `tools\start-services.bat`. Both use the same data folder, so you can switch between them.

`package.bat` builds the single `.exe` for a release, into `release\`.

LoreBard also starts LM Studio's server, loads the chat model back and starts ComfyUI on its own when it finds them down (it remembers which model was loaded, with its context size and how many requests it serves at once). If something's still off, the model status in the sidebar has a **Fix it** button.

**By hand:**

1. Start [LM Studio](https://lmstudio.ai/), load a chat model, and start its local server with CORS enabled (`lms server start --cors`).
2. `npm install`
3. Desktop app: `npm run tauri dev` (needs [Rust](https://rustup.rs/)). Browser: `npm run dev`, then open http://localhost:1420.

Point LoreBard at your model under Settings.

### Pictures (optional)

LoreBard draws portraits, item icons, places and scenes through a local [ComfyUI](https://github.com/Comfy-Org/ComfyUI) server.

1. Install ComfyUI (the Windows portable build for your GPU) and put an SDXL checkpoint in `ComfyUI/models/checkpoints`. The defaults are tuned for DreamShaper XL Lightning (6 steps, CFG 2, dpmpp_sde / karras).
2. Start it with CORS open: `python main.py --enable-cors-header "*"`. The launchers do this for you, and so does LoreBard when a picture needs it, if ComfyUI is in the folder set in Settings → Pictures (blank = `%USERPROFILE%\Applications\AI\Software\ComfyUI\ComfyUI_windows_portable`). Its output goes to `logs\comfyui.log` in the data folder.
3. In LoreBard, open Settings → Pictures, press Test and pick the checkpoint, then open the Image library and make the starter set.

If your GPU can't hold the chat model and the image model at once, leave "Swap the chat model out while drawing" on.
