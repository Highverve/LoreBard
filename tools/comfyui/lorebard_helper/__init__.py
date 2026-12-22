"""
LoreBard helper for ComfyUI.

On some GPUs (AMD with ROCm on Windows), ComfyUI keeps several GB of video
memory even after /free, which pushes LoreBard's chat model partly out of
VRAM and makes text slow. Only ending the process gives it all back, so this
adds a way for LoreBard to restart ComfyUI in place:

    GET  /lorebard/ping     -> {"ok": true, "pid": <process id>}
    POST /lorebard/restart  -> starts a fresh ComfyUI with the same arguments,
                               then this process exits (freeing its memory)

launch.bat copies this folder into ComfyUI's custom_nodes. It adds no nodes.
"""

import os
import signal
import subprocess
import sys
import threading
import time

from aiohttp import web
from server import PromptServer

routes = PromptServer.instance.routes


@routes.get("/lorebard/ping")
async def ping(request):
    return web.json_response({"ok": True, "pid": os.getpid()})


def _settle():
    """Finishes what the GPU is doing and unloads the models. Ending the process with work still queued
    (right after an interrupted picture) can wedge it inside the GPU driver, where nothing can end it."""
    try:
        queue = PromptServer.instance.prompt_queue
        for _ in range(100):
            if not queue.get_current_queue()[0]:
                break
            time.sleep(0.1)
        import comfy.model_management as mm
        import torch

        if torch.cuda.is_available():
            torch.cuda.synchronize()
        mm.unload_all_models()
        mm.soft_empty_cache()
        if torch.cuda.is_available():
            torch.cuda.synchronize()
    except Exception as err:
        print(f"[LoreBard] Couldn't settle the GPU first ({err}).", flush=True)


def _restart():
    time.sleep(0.5)  # let the HTTP reply go out first
    settling = threading.Thread(target=_settle, daemon=True)
    settling.start()
    settling.join(12)
    argv = [a for a in sys.argv if a != "--windows-standalone-build"]  # that flag opens a browser tab
    print("\n[LoreBard] Restarting ComfyUI to give back its GPU memory...\n", flush=True)
    # A new process with the same arguments, folder and output (console or log file), then this one
    # ends. On Windows os.execv only imitates this and the new copy can die with the old one's console.
    flags = 0
    if sys.platform.startswith("win32"):
        flags = subprocess.CREATE_NEW_PROCESS_GROUP
    try:
        subprocess.Popen([sys.executable] + argv, cwd=os.getcwd(), creationflags=flags, close_fds=False)
    except Exception as err:  # keep running rather than leave no ComfyUI at all
        print(f"[LoreBard] Couldn't start a new ComfyUI ({err}); keeping this one.", flush=True)
        return
    sys.stdout.flush()
    if sys.platform.startswith("win32"):
        # Ends the process outright; os._exit would first run every DLL's shutdown code.
        os.kill(os.getpid(), signal.SIGTERM)
    os._exit(0)


@routes.post("/lorebard/restart")
async def restart(request):
    threading.Thread(target=_restart, daemon=True).start()
    return web.json_response({"restarting": True, "pid": os.getpid()})


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
