# Browser Mobile 3D Scene Editor

A touch-first 3D scene editor that runs in the browser and installs on a phone
as a PWA, with round-trip interoperability with desktop Blender workflows.

Live demo: https://frozen-in-flames.github.io/browser-mobile-3d-scene-editor/

![Desktop demo](proof/desktop-demo.png)
![Phone demo](proof/phone-demo.png)

Proof video: [proof/proof-video.mp4](proof/proof-video.mp4) (30 s, recorded in
headless Chromium driving the real UI: orbit, add, extrude, subdivide, sculpt,
animation playback, shading modes, character GLB import, GLB export).

## Problem

Blender is open source under the GPL, but there is no official Blender web app
and no Blender mobile app. The full desktop application assumes a workstation:
keyboard, mouse, large display, native GPU drivers. Work that starts on a
phone, in a browser, or in a headset browser has no first-class path into a
Blender scene, and scenes cannot be reviewed or adjusted on those devices.

## Solution

This project is a clean-room web and mobile 3D creation application that
interoperates with Blender files and workflows instead of forking the desktop
codebase:

- Runs in any modern browser, including phone and Quest browsers. Installable
  PWA with offline service worker. Touch-first controls: one-finger orbit,
  pinch zoom, two-finger pan, tap to select, drag to sculpt and paint.
- Imports GLB/glTF, OBJ, and STL. Parses `.blend` files including real mesh
  geometry and UVs (coverage table below).
- Exports GLB, OBJ, STL, and a Blender Python script that reconstructs the
  scene, including vertex colors, materials, cameras, lights, and keyframes,
  inside desktop Blender. Work round-trips in both directions.

No Blender trademark is used in the product name and no affiliation with the
Blender Foundation is claimed. The implementation is clean-room: no Blender
source code is included, so the project is Apache-2.0. The exported Python
script uses only the public `bpy` API.

## Features

Viewport
- WebGL2 renderer written for this project, no engine dependency.
- Orbit, pan, zoom by touch and mouse. Grid, axis gizmo, selection outline.
- Solid, rendered (specular, rim light, dark backdrop), and wireframe shading.

Modeling
- Primitives: cube, sphere, cylinder, cone, torus, plane, camera, light.
- Transform sliders and drag-move mode.
- Mesh editing: face extrude, face bevel (inset and raise; a chamfered
  plateau, not a general edge bevel), midpoint subdivision.
- Sculpt brushes: draw, smooth, inflate, flatten, with radius and strength.
- Vertex paint with falloff.

Scene
- Outliner with collections, duplicate, delete.
- Cameras and lights as scene objects; the first light drives viewport shading.
- Keyframe animation: insert keyframes at the playhead, timeline playback,
  linear interpolation of position, rotation, and scale.

Interoperability
- GLB export and import: nodes, TRS transforms, POSITION, NORMAL, COLOR_0,
  TEXCOORD_0, base color materials. Round-trip tested.
- OBJ import and export with vt UVs, STL import (ASCII and binary) and
  binary export.
- `.blend` parser with geometry, see coverage below.
- Blender Python reconstruction script export, including UV layers,
  armatures, and vertex groups.
- Game-engine export presets with an auditable conversion report:
  Godot 4 (standard glTF, meters, Y-up, -Z forward), Unity (standard glTF;
  the Unity importer converts handedness, so no pre-flip), and Unreal
  (baked Z-up centimeters, (x, -z, y) * 100, winding corrected).

Game-developer workflow (v1.2.0)
- UV editing: every primitive ships UVs, operators preserve them, box and
  planar unwrap, UV view with drag-to-move and scale, UV checker shading
  mode that makes distortion and seams visible at a glance.
- Asset library: eight procedural game props (crate, barrel, low-poly tree,
  rock, character capsule, ramp, coin, lantern) generated offline, plus
  save-selected-as-asset persisted in the browser.
- Armature and pose basics: bone chain, automatic weights by distance to
  bone segments, pose sliders with linear-blend skinning preview, bone
  lines in the viewport. Single chain, bend rotation, no IK yet.
- Shared-link scenes: the whole scene serializes into the URL hash (gzip,
  base64url). No server and no account. Dense scenes make long links; the
  UI reports the exact length.
- Keyboard shortcuts with Blender conventions: G grab, R rotate, S scale
  with X/Y/Z axis lock, Enter confirm, Esc cancel, Shift+D duplicate,
  X delete, H hide, Alt+H unhide, F focus, 1/3/7 views, Tab sculpt
  toggle, Ctrl+Z undo (30 scene snapshots).
- Large-mesh picking uses a bounding volume hierarchy above 4,000
  triangles. Measured with `node tools/bench.mjs` on this VM: 98,304
  triangles build the BVH in about 140 ms, cached raycasts run about
  0.005 ms per ray, normals about 40 ms, a sculpt brush stroke about
  13 ms, GLB export about 73 ms.

Mobile
- PWA manifest, icons, offline cache of the full app shell.
- Responsive layout tested at a 390x844 phone viewport.
- Performance budget: the whole app is about 70 KB of JavaScript with no
  framework and no CDN dependency; the demo scene renders interactively on
  software GL in headless Chromium, and imported meshes of tens of thousands
  of vertices are handled in the proof run.

## .blend parsing coverage

The parser reads the documented block and SDNA structure of `.blend` files and
derives field offsets from the file's own SDNA definitions, so it adapts
across Blender versions. Verified against a fixture generated by Blender
4.2.3 LTS (`proof/fixture.blend`, created by `tools/make_blend_fixture.py`).

| Data | Covered |
| --- | --- |
| File version, pointer size, endianness, block inventory | Yes |
| Object names and types (mesh, camera, light, curve, etc.) | Yes |
| Object location, rotation, scale | Yes |
| Mesh names, vertex, face, loop counts | Yes |
| Object to data-block links (mesh, armature, camera, light) | Yes |
| Mesh geometry: positions, triangulated faces | Yes. Modern CustomData attribute layers (position, .corner_vert, poly_offset_indices) and legacy MVert/MLoop/MPoly arrays |
| UV layer (first named corner UV layer) | Yes, seams preserved by per-corner vertex splitting |
| Armature bone chains (names, head, tail, parents) | Yes |
| Material, camera, light data names | Yes |
| Modifiers, geometry nodes, shader nodes | No |
| Animation, shape keys, vertex groups and weights | No |
| Packed textures and other embedded data | No |

On `.blend` import the app recreates objects with real geometry and UVs,
converted from Blender Z-up to editor Y-up coordinates, and reports exactly
what was read. Verified against `proof/fixture.blend`: Hero Cube imports as
24 vertices, 12 triangles, UVs present; Sculpt Sphere as 1,984 vertices with
UVs. Modifiers are not evaluated, so a subdivided or booleaned mesh imports
as its base cage.

## Verification

- 24 Node tests (`npm test`): the v1.0.0 set (primitives, subdivision,
  extrude, bevel, sculpt brushes, vertex paint, raycasting, keyframe
  sampling, GLB/OBJ/STL round-trips, Blender script generation, `.blend`
  parser, negative controls) plus v1.2.0 coverage: UV preservation and
  unwrap, TEXCOORD_0 and vt round-trips, `.blend` geometry reconstruction,
  asset library and persistence, engine presets, share-link round-trip,
  armature weights and pose, BVH raycast agreement.
- Real Blender verification (`tools/verify_in_blender.py`, run headless in
  Blender 4.2.3): the exported Python script reconstructs 4 objects with
  vertex colors and a keyframe action; the exported GLB imports through
  Blender's own glTF importer.
- Browser proof (`tools/proof_run.mjs`): headless Chromium drives the UI at
  desktop and phone viewports, imports a 12,466-vertex character GLB from a
  Blender character project, exports GLB, and checks PWA manifest and service
  worker registration. Screenshots and video in `proof/`.

## Honest limits versus desktop Blender

This is not a replacement for desktop Blender. It has no Cycles or Eevee
rendering, no geometry nodes, no shader editor, no physics, no video
editing, and a small subset of mesh operators. UV editing is box/planar
unwrap plus transform, not seam-based unwrapping. Rigging is a single bone
chain with bend pose and CPU skinning preview, no IK, no GLB skin export
yet; the bpy export hands armatures to desktop Blender. The rendered
shading mode is a viewport approximation, not a path tracer. Sculpting works
on subdivided triangle meshes without dynamic topology or multiresolution.
What it does is cover the gap that motivated it: create, review, sculpt,
animate, and exchange scenes on devices where desktop Blender does not run.

## Roadmap: the ambitious passes

Two routes to Blender itself in the browser were evaluated with evidence.
Second pass report: proof/second-pass/REPORT.md. Third pass report:
proof/third-pass/REPORT.md.

1. Blender compiled to WebAssembly. Community builds now exist: a full
   Emscripten build with a WebGPU backend has been demonstrated running
   Blender's complete interface in the browser, and the HeyPuter
   blender-wasm project publishes release builds. The release artifact
   (65 MB compressed, 160 MB WASM) was booted in headless Chromium: assets
   indexed, WebGPU adapter acquired, launch accepted, then the GPU backend
   crashed under the SwiftShader software renderer before reaching a usable
   interface. Screenshot and stack in the report. Next step is a
   hardware-WebGPU browser. Download weight and the WebGPU requirement are
   the adoption costs.
2. Streamed headless Blender. Implemented in tools/blender_stream_server.py:
   a host running desktop Blender renders frames on demand, browser and
   phone clients send camera intent. Measured with Blender 4.2.3, Cycles
   CPU, 16 samples, 640x400: first frame 39.6 s including startup, cached
   frame 0.11 s. Interactive rates need a GPU host or a persistent Blender
   process; the route works end to end today.

The interoperable app in this repository is the touch-native front end either
way: scenes created here export to both routes.

## Run locally

```sh
npm run serve   # http://localhost:8734
npm test
```

## License

Apache-2.0. Clean-room implementation; no Blender source code included.
Blender is a trademark of the Blender Foundation. This project is not
affiliated with or endorsed by the Blender Foundation.
