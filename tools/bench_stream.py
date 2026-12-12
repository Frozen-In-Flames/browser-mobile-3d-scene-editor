#!/usr/bin/env python3
"""Measure streamed-frame latency: persistent worker versus cold starts.

Usage: BLENDER_BIN=/path/to/blender python3 tools/bench_stream.py
Starts the stream server on a scratch port in each mode, requests frames at
fresh azimuths (cache misses), and prints timings as JSON.
"""
import json, os, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run_mode(mode, port, azimuths):
    env = dict(os.environ)
    cmd = [sys.executable, os.path.join(ROOT, "tools/blender_stream_server.py")]
    if mode == "cold":
        cmd.append("--cold")
    cmd.append(str(port))
    t0 = time.time()
    proc = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True)
    try:
        # Wait for health (persistent mode includes worker startup).
        deadline = time.time() + 240
        health = None
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(
                        f"http://127.0.0.1:{port}/health", timeout=5) as r:
                    health = json.load(r)
                break
            except OSError:
                if proc.poll() is not None:
                    raise RuntimeError("server exited: " + proc.stdout.read())
                time.sleep(0.5)
        ready_seconds = time.time() - t0
        frames = []
        for az in azimuths:
            t = time.time()
            with urllib.request.urlopen(
                    f"http://127.0.0.1:{port}/frame.png?azimuth={az}",
                    timeout=300) as r:
                data = r.read()
                server_seconds = float(r.headers.get("X-Frame-Seconds", "nan"))
            frames.append({"azimuth": az, "bytes": len(data),
                           "client_seconds": round(time.time() - t, 3),
                           "server_seconds": server_seconds})
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health") as r:
            health = json.load(r)
        return {"mode": mode, "ready_seconds": round(ready_seconds, 2),
                "worker_start_seconds": health.get("worker_start_seconds"),
                "samples": health.get("samples"),
                "width": health.get("width"), "height": health.get("height"),
                "frames": frames}
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    results = [
        run_mode("persistent", 8751, [0, 30, 60, 90, 120, 150, 180, 210]),
        run_mode("cold", 8752, [30, 60]),
    ]
    print(json.dumps(results, indent=2))
