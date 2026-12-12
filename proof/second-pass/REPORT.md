# Second pass evidence: Blender itself in the browser

Date: December 12, 2026. Two routes evaluated with evidence, following the
sequence: interoperable app first (v1.0.0), ambitious routes second.

## Route A: Blender compiled to WebAssembly (community build)

Artifact tested: HeyPuter/blender-wasm release 1.0.0, blender8-1.tar.gz
(65,287,308 bytes compressed). Unpacked: blender.wasm.zst, assets.tar.zst,
wgsl-cache; manifest declares 168,639,686 bytes of WASM and 70,830,080 bytes
of assets before decompression. GPL-2.0 project. It is a full Emscripten build
of Blender with a WebGPU backend, not a viewer.

Boot attempt in headless Chromium (Playwright, SwiftShader WebGPU adapter,
COOP/COEP headers served locally):

- Loader indexed assets zero-copy: 67 MB assets, 160 MB WASM.
- WebGPU adapter present: google SwiftShader (software renderer). The loader
  warned Blender would be extremely slow and gated launch behind an
  acknowledgement checkbox, which was accepted for the test.
- After launch, startup proceeded into the WASM module and then crashed:
  stack through gpu_backend_delete_resources, GPU_exit, WM_exit, followed by
  a pthread error and "Uncaught RuntimeError: table index is out of bounds".
  Screenshot: wasm-blender-boot-attempt.png in this directory.

Conclusion: the WASM route is real and current, and the build boots far
enough to load 160 MB of WASM and start GPU backend initialization. It did
not reach a usable interface under a software WebGPU renderer in this
environment. The next step is a hardware-WebGPU browser (desktop Chrome or
Edge with GPU acceleration, or a GPU host), where the same artifact is
expected to run the full interface. Download weight (about 65 MB compressed,
over 240 MB unpacked) and WebGPU requirement remain the adoption costs.
No quantum acceleration was used or claimed in this evaluation.

## Route B: streamed headless Blender

Implemented: tools/blender_stream_server.py. A host running desktop Blender
renders frames on demand; browser and phone clients send camera intent and
receive frames. Viewer page included, drag to orbit.

Measured on this VM with Blender 4.2.3 LTS, Cycles CPU, 16 samples, 640x400:

- First frame (Blender startup plus render): 39.6 s.
- Cached frame: 0.11 s.
- Frame: streamed-frame-az30.png in this directory.

Conclusion: the route works end to end today. Latency is render-bound:
interactive rates need a GPU host (Eevee or Cycles GPU), lower samples, or a
persistent Blender process rendering viewport frames instead of cold starts
per frame. Those are engineering steps, not unknowns. The interoperable
editor remains the touch-native front end; scenes export to the host through
GLB or the Blender Python script.

## Decision

Ship order held: v1.0.0 interoperable app first. This second-pass evidence
ships as v1.1.0 with the stream server and the WASM boot report. Next
ambitious step: hardware-WebGPU boot of the WASM build, then a persistent
GPU-host stream, each posted with proof when it lands.
