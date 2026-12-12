# Third pass evidence: persistent streaming and hardware WebGPU inventory

Date: December 12, 2026. Two next steps from the second pass, each with
measured evidence.

## Route B upgraded: persistent Blender worker

`tools/blender_stream_server.py` now keeps one Blender process alive. The
scene is built once inside a worker script listening on a localhost socket;
each frame request moves the camera and renders. The v1.1.0 cold-start mode
remains available with `--cold` for comparison. Benchmark:
`BLENDER_BIN=/path/to/blender python3 tools/bench_stream.py`, raw output in
`proof/v12/stream-bench.json`.

Measured on this VM with Blender 4.2.3 LTS, Cycles CPU:

| Mode | Settings | Worker start | Frame times |
| --- | --- | --- | --- |
| Persistent | 480x300, 4 samples | 8.0 s once | 1.39 to 2.44 s over 8 fresh azimuths, median about 1.8 s |
| Cold (per frame process) | 480x300, 4 samples | none | 3.53 s, 4.07 s |
| Persistent | 640x400, 16 samples | 5.9 s once | 8.1 s, 12.7 s |
| Cold (v1.1.0 measurement) | 640x400, 16 samples | none | 39.6 s first frame |

Conclusion: latency is now render-bound, not startup-bound. At interactive
preview settings (480x300, 4 samples) a fresh frame lands in about 2 s on
CPU; cached azimuths return instantly. True interactive rates still need a
GPU host (Eevee or Cycles GPU) or viewport-render streaming instead of
Cycles stills. Frames: `proof/v12/streamed-az30.png`,
`proof/v12/streamed-az75.png`.

## Route A: hardware WebGPU does not exist in this estate today

Full evidence: `WEBGPU-EVIDENCE.md` in this directory, with probe results
and boot screenshot. Summary:

- This VM: no /dev/dri, no system Vulkan ICDs. Six Chromium flag
  configurations all returned the google/swiftshader fallback adapter.
- Azure fif-host: Hyper-V synthetic framebuffer only (vendor 0x1414,
  device 0x6, no render node). A Vulkan enumeration probe found exactly one
  physical device in the estate: llvmpipe, type CPU. virtio, gfxstream,
  intel, radeon, and nouveau ICDs enumerate zero devices.
- Ten Chromium probe configurations on fif-host (Lavapipe, virtio,
  gfxstream, Dawn toggles, headed Xvfb) returned SwiftShader fallback or
  null. Decisive control: with the SwiftShader ICD removed, requestAdapter
  returned null for all preferences, proving Dawn refuses the llvmpipe CPU
  device as a WebGPU adapter.
- A full WASM Blender boot attempt on fif-host reached the software adapter
  warning, initialized GHOST at GL core 3.2, then quit on GLSL 4.30 shader
  rejection about 1.8 s into startup. Different symptom from the v1.1.0
  gpu_backend crash, same root condition: a reduced-limit software adapter.
- The Windows VM ue5-proof is a 4 vCPU general-purpose SKU with no GPU.

Unlock paths, in order of cost: desktop or phone Chrome on real GPU
hardware (zero infrastructure), or an Azure GPU SKU (NC/ND/NV class) with
the vendor driver so a discrete Vulkan device enumerates. Success
criterion: adapter vendor not google, architecture not swiftshader,
isFallbackAdapter false, no software renderer warning. The same WASM
artifact and boot script then re-run unchanged.

## Decision

Ship order held again: useful editor increments first (v1.2.0), ambitious
routes with evidence second (v1.3.0). Persistent streaming is the working
route to full desktop capability on a phone today. WASM Blender waits on
hardware, with the exact unlock criterion recorded instead of a guess.
