# LoreBard

A local roleplay chat with light RPG mechanics, powered by a model you run yourself.

- **Characters and worlds**: characters with portraits, stats, custom bars (HP, Mana, Stamina, anything) and actions; worlds with nested locations.
- **Living scenes**: play as any character in your group; others come and go, travel with you, or stay behind. Background figures appear as the story mentions them and can be promoted to full characters.
- **A DM that keeps the books**: after each message, the DM model spots spells, items, damage, checks and scene changes; the game engine rolls the dice and applies the results. The language model never owns the numbers.
- **Message tools**: regenerate, regenerate with direction, swipes, edit, delete, delete-from-here.

## Stack

Tauri 2, React + TypeScript + Vite, Tailwind CSS v4, Motion, Zustand. Data is stored as JSON files in the app-data folder (`%APPDATA%\com.lorebard.app` on Windows).

## Running

**Quick start (Windows):** double-click `launch.bat`. It starts LM Studio's server with CORS enabled, loads the chat model, starts LoreBard and opens it in your browser. The model it loads is set at the top of the file.

**By hand:**

1. Start [LM Studio](https://lmstudio.ai/), load a chat model, and start its local server with CORS enabled (`lms server start --cors`).
2. `npm install`
3. Desktop app: `npm run tauri dev` (needs [Rust](https://rustup.rs/)). Browser only: `npm run dev`, then open http://localhost:1420 (data is kept in the browser's localStorage).

Point LoreBard at your model under Settings.

### Pictures (optional)

LoreBard draws portraits, item icons, places and scenes through a local [ComfyUI](https://github.com/Comfy-Org/ComfyUI) server.

1. Install ComfyUI (the Windows portable build for your GPU) and put an SDXL checkpoint in `ComfyUI/models/checkpoints`. The defaults are tuned for DreamShaper XL Lightning (6 steps, CFG 2, dpmpp_sde / karras).
2. Start it with CORS open: `python main.py --enable-cors-header "*"`. `launch.bat` does this for you if ComfyUI is in the folder set at its top.
3. In LoreBard, open Settings → Pictures, press Test and pick the checkpoint, then open the Image library and make the starter set.

If your GPU can't hold the chat model and the image model at once, leave "Swap the chat model out while drawing" on.
