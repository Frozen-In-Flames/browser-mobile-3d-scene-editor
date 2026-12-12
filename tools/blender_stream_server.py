#!/usr/bin/env python3
"""Streamed headless Blender route, persistent-worker edition.

A host running desktop Blender renders frames for browser/phone clients.
Unlike the v1.1.0 cold-start server (one Blender process per frame, 39.6 s
first frame), this version keeps ONE Blender process alive: the scene is
built once inside a worker script that listens on a localhost socket, and
each frame request only moves the camera and renders. Frame latency drops
from startup-bound to render-bound.

Usage:
  BLENDER_BIN=/path/to/blender python3 tools/blender_stream_server.py [port]
  BLENDER_BIN=/path/to/blender python3 tools/blender_stream_server.py --cold [port]

Endpoints:
  /            viewer page (drag to orbit, frames render on the host)
  /frame.png?azimuth=DEGREES   one Cycles CPU frame of the demo scene
  /health      JSON status including worker state and frame timings

Environment:
  STREAM_SAMPLES   Cycles samples per frame (default 4)
  STREAM_WIDTH     frame width (default 480)
  STREAM_HEIGHT    frame height (default 300)
"""
import json, os, socket, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

BLENDER = os.environ.get("BLENDER_BIN", "blender")
SAMPLES = int(os.environ.get("STREAM_SAMPLES", "4"))
WIDTH = int(os.environ.get("STREAM_WIDTH", "480"))
HEIGHT = int(os.environ.get("STREAM_HEIGHT", "300"))
CACHE = {}
TIMINGS = []

SCENE_SCRIPT = """
import bpy, math
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.mesh.primitive_cube_add(size=2, location=(-1.6, 0, 1))
cube = bpy.context.active_object
mat = bpy.data.materials.new("Orange"); mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.9, 0.45, 0.15, 1)
cube.data.materials.append(mat)
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(1.6, 0, 1.1))
sphere = bpy.context.active_object
mat2 = bpy.data.materials.new("Blue"); mat2.use_nodes = True
mat2.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.2, 0.45, 0.95, 1)
sphere.data.materials.append(mat2)
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))
bpy.ops.object.light_add(type='SUN', location=(5, -4, 8))
bpy.context.active_object.data.energy = 4
bpy.ops.object.camera_add(location=(0, -9, 4.5))
CAM = bpy.context.active_object
bpy.context.scene.camera = CAM
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = %d
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
scene.render.resolution_x = %d
scene.render.resolution_y = %d
scene.render.image_settings.file_format = 'PNG'
def render_frame(azimuth, out):
    a = math.radians(azimuth)
    CAM.location = (9.0 * math.sin(a), -9.0 * math.cos(a), 4.5)
    CAM.rotation_euler = (math.radians(68), 0, a)
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
""" % (SAMPLES, WIDTH, HEIGHT)

WORKER_SCRIPT = SCENE_SCRIPT + r"""
import socket, sys, json
port = int(sys.argv[sys.argv.index("--") + 1])
srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", port))
srv.listen(1)
print("WORKER_READY", port, flush=True)
while True:
    conn, _ = srv.accept()
    buf = b""
    while not buf.endswith(b"\n"):
        chunk = conn.recv(4096)
        if not chunk:
            break
        buf += chunk
    try:
        req = json.loads(buf.decode())
        if req.get("cmd") == "quit":
            conn.sendall(b'{"ok": true}\n'); conn.close(); break
        render_frame(float(req["azimuth"]), req["out"])
        conn.sendall(b'{"ok": true}\n')
    except Exception as e:
        conn.sendall((json.dumps({"ok": False, "error": str(e)}) + "\n").encode())
    conn.close()
print("WORKER_EXIT", flush=True)
"""

COLD_SCRIPT = SCENE_SCRIPT + """
import sys
azimuth = float(sys.argv[sys.argv.index("--") + 1])
out = sys.argv[sys.argv.index("--") + 2]
render_frame(azimuth, out)
print("FRAME_RENDERED", out)
"""

VIEWER = """<!DOCTYPE html><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>Streamed headless Blender</title>
<body style="margin:0;background:#16181d;color:#e8eaef;font-family:system-ui">
<h1 style="font-size:16px;padding:10px">Streamed headless Blender (persistent worker)</h1>
<img id=f style="width:100%;touch-action:none" alt="Blender frame">
<p id=s style="padding:0 10px;color:#9aa3b2">Drag to orbit. Each frame renders on the host.</p>
<script>
let az=30,drag=null,busy=false;
async function frame(){if(busy)return;busy=true;const t=performance.now();
  const r=await fetch('/frame.png?azimuth='+az);
  document.getElementById('f').src=URL.createObjectURL(await r.blob());
  document.getElementById('s').textContent='azimuth '+az.toFixed(0)+' frame '+
    ((performance.now()-t)/1000).toFixed(2)+'s';busy=false;}
const img=document.getElementById('f');
img.addEventListener('pointerdown',e=>drag=e.clientX);
img.addEventListener('pointermove',e=>{if(drag===null)return;
  az+=(e.clientX-drag)*0.5;drag=e.clientX;frame();});
img.addEventListener('pointerup',()=>{drag=null;frame();});
frame();
</script></body>"""


class PersistentWorker:
    """One Blender process, scene built once, frames over a socket."""

    def __init__(self):
        self.proc = None
        self.port = None
        self.lock = threading.Lock()
        self.start_seconds = None

    def start(self):
        t0 = time.time()
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        self.port = sock.getsockname()[1]
        sock.close()
        self.tmp = tempfile.TemporaryDirectory()
        script = os.path.join(self.tmp.name, "worker.py")
        with open(script, "w") as f:
            f.write(WORKER_SCRIPT)
        self.proc = subprocess.Popen(
            [BLENDER, "--background", "--python", script, "--", str(self.port)],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        deadline = time.time() + 180
        while time.time() < deadline:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("Blender worker exited during startup")
            if "WORKER_READY" in line:
                break
        else:
            raise RuntimeError("Blender worker startup timed out")
        self.start_seconds = time.time() - t0
        return self

    def render(self, azimuth):
        with self.lock:
            out = os.path.join(self.tmp.name, "frame.png")
            with socket.create_connection(("127.0.0.1", self.port),
                                          timeout=300) as conn:
                conn.sendall((json.dumps(
                    {"azimuth": azimuth, "out": out}) + "\n").encode())
                buf = b""
                while not buf.endswith(b"\n"):
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
            reply = json.loads(buf.decode())
            if not reply.get("ok"):
                raise RuntimeError(reply.get("error", "render failed"))
            with open(out, "rb") as f:
                return f.read()

    def stop(self):
        if self.proc and self.proc.poll() is None:
            try:
                with socket.create_connection(("127.0.0.1", self.port),
                                              timeout=10) as conn:
                    conn.sendall(b'{"cmd": "quit"}\n')
                    conn.recv(4096)
            except OSError:
                self.proc.terminate()
            self.proc.wait(timeout=30)


WORKER = None
COLD = False


def render_frame(azimuth):
    key = round(azimuth) % 360
    if key in CACHE:
        return CACHE[key], 0.0
    t0 = time.time()
    if COLD:
        with tempfile.TemporaryDirectory() as td:
            script = os.path.join(td, "render.py")
            out = os.path.join(td, "frame.png")
            with open(script, "w") as f:
                f.write(COLD_SCRIPT)
            subprocess.run([BLENDER, "--background", "--python", script,
                            "--", str(key), out],
                           check=True, capture_output=True, timeout=300)
            with open(out, "rb") as f:
                data = f.read()
    else:
        data = WORKER.render(key)
    elapsed = time.time() - t0
    TIMINGS.append({"azimuth": key, "seconds": round(elapsed, 3),
                    "mode": "cold" if COLD else "persistent"})
    CACHE[key] = data
    return data, elapsed


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/":
            body = VIEWER.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif u.path == "/health":
            body = json.dumps({
                "ok": True, "blender": BLENDER,
                "mode": "cold" if COLD else "persistent",
                "worker_start_seconds": WORKER.start_seconds if WORKER else None,
                "samples": SAMPLES, "width": WIDTH, "height": HEIGHT,
                "cached_frames": len(CACHE), "timings": TIMINGS[-20:],
            }).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif u.path == "/frame.png":
            az = float(parse_qs(u.query).get("azimuth", ["30"])[0])
            try:
                data, elapsed = render_frame(az)
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                self.wfile.write(str(e).encode())
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Frame-Seconds", f"{elapsed:.3f}")
            self.end_headers()
            self.wfile.write(data)
        else:
            self.send_response(404)
            self.end_headers()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--cold"]
    COLD = "--cold" in sys.argv
    port = int(args[0]) if args else 8740
    if not COLD:
        WORKER = PersistentWorker().start()
        print(f"worker ready in {WORKER.start_seconds:.1f}s", flush=True)
    print(f"stream server on :{port}, blender={BLENDER}, "
          f"mode={'cold' if COLD else 'persistent'}", flush=True)
    try:
        ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
    finally:
        if WORKER:
            WORKER.stop()
