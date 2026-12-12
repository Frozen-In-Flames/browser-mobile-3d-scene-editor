#!/usr/bin/env python3
"""Streamed headless Blender route: renders frames on demand from a host
running desktop Blender and serves them to browser/phone clients.

Usage:
  BLENDER_BIN=/path/to/blender python3 tools/blender_stream_server.py [port]

Endpoints:
  /            viewer page (drag to orbit, frames render on the host)
  /frame.png?azimuth=DEGREES   one Cycles CPU frame of the demo scene
  /health      JSON status

This is the thin-client route: full desktop Blender capability stays on the
host; the phone or browser only sends camera intent and receives frames.
Frame latency is dominated by render time; see proof/second-pass report.
"""
import json, os, subprocess, sys, tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs

BLENDER = os.environ.get("BLENDER_BIN", "blender")
CACHE = {}

RENDER_SCRIPT = """
import bpy, math, sys
azimuth = float(sys.argv[sys.argv.index("--") + 1])
out = sys.argv[sys.argv.index("--") + 2]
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
r = 9.0
a = math.radians(azimuth)
bpy.ops.object.camera_add(location=(r * math.sin(a), -r * math.cos(a), 4.5))
cam = bpy.context.active_object
cam.rotation_euler = (math.radians(68), 0, a)
bpy.context.scene.camera = cam
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.device = 'CPU'
scene.render.resolution_x = 640
scene.render.resolution_y = 400
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print("FRAME_RENDERED", out)
"""

VIEWER = """<!DOCTYPE html><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>Streamed headless Blender</title>
<body style="margin:0;background:#16181d;color:#e8eaef;font-family:system-ui">
<h1 style="font-size:16px;padding:10px">Streamed headless Blender (host-rendered frames)</h1>
<img id=f style="width:100%;touch-action:none" alt="Blender frame">
<p id=s style="padding:0 10px;color:#9aa3b2">Drag to orbit. Each frame renders on the host.</p>
<script>
let az=30,drag=null;
async function frame(){const t=performance.now();
  const r=await fetch('/frame.png?azimuth='+az);
  document.getElementById('f').src=URL.createObjectURL(await r.blob());
  document.getElementById('s').textContent='azimuth '+az.toFixed(0)+' frame '+
    ((performance.now()-t)/1000).toFixed(1)+'s';}
const img=document.getElementById('f');
img.addEventListener('pointerdown',e=>drag=e.clientX);
img.addEventListener('pointermove',e=>{if(drag===null)return;
  az+=(e.clientX-drag)*0.5;drag=e.clientX;});
img.addEventListener('pointerup',()=>{drag=null;frame();});
frame();
</script></body>"""

def render_frame(azimuth):
    key = round(azimuth) % 360
    if key in CACHE:
        return CACHE[key]
    with tempfile.TemporaryDirectory() as td:
        script = os.path.join(td, "render.py")
        out = os.path.join(td, "frame.png")
        open(script, "w").write(RENDER_SCRIPT)
        subprocess.run([BLENDER, "--background", "--python", script, "--",
                        str(key), out], check=True, capture_output=True, timeout=300)
        data = open(out, "rb").read()
    CACHE[key] = data
    return data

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
            self.end_headers(); self.wfile.write(body)
        elif u.path == "/health":
            body = json.dumps({"ok": True, "blender": BLENDER,
                               "cached_frames": len(CACHE)}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body)
        elif u.path == "/frame.png":
            az = float(parse_qs(u.query).get("azimuth", ["30"])[0])
            try:
                data = render_frame(az)
            except Exception as e:
                self.send_response(500); self.end_headers()
                self.wfile.write(str(e).encode()); return
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers(); self.wfile.write(data)
        else:
            self.send_response(404); self.end_headers()

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8740
    print(f"stream server on :{port}, blender={BLENDER}")
    HTTPServer(("0.0.0.0", port), Handler).serve_forever()
