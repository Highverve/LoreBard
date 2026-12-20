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
import sys
import threading
import time

from aiohttp import web
from server import PromptServer

routes = PromptServer.instance.routes


@routes.get("/lorebard/ping")
async def ping(request):
    return web.json_response({"ok": True, "pid": os.getpid()})


def _restart():
    time.sleep(0.5)  # let the HTTP reply go out first
    argv = [a for a in sys.argv if a != "--windows-standalone-build"]  # that flag opens a browser tab
    if sys.platform.startswith("win32"):
        cmd = ['"' + sys.executable + '"', '"' + argv[0] + '"'] + argv[1:]
    else:
        cmd = [sys.executable] + argv
    print("\n[LoreBard] Restarting ComfyUI to give back its GPU memory...\n", flush=True)
    os.execv(sys.executable, cmd)


@routes.post("/lorebard/restart")
async def restart(request):
    threading.Thread(target=_restart, daemon=True).start()
    return web.json_response({"restarting": True, "pid": os.getpid()})


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
