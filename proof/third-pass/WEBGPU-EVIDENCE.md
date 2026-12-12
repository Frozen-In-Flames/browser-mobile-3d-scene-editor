# Hardware WebGPU boot attempt evidence for WASM Blender

Date: 2026-12-12 (America/Chicago). Scope: browser-mobile-3d-scene-editor v1.2 evidence.
Artifact: HeyPuter blender-wasm dist previously at /tmp/blender-wasm/dist (65 MB).
Browser used everywhere: Google Chrome for Testing 159.0.8154.6 (Playwright chromium-1255 build).
The scene editor repo was not edited.

## Conclusion first

No real hardware WebGPU route exists in the estate today. Every adapter obtained on
this VM and on Azure fif-host was the SwiftShader software fallback
(vendor "google", architecture "swiftshader", isFallbackAdapter true), or null.
The only Vulkan physical device anywhere in the estate is Mesa llvmpipe, a CPU
device, and Chromium Dawn refuses to expose it as a WebGPU adapter: with the
SwiftShader ICD removed from the copied Chromium tree, requestAdapter returned
null for high-performance, low-power, and default. A Blender boot attempt on
fif-host (headed under Xvfb, native Vulkan flags, Lavapipe ICD forced) therefore
still ran on SwiftShader and quit during startup shader compilation.

## Inventory

| Item | This VM (sandbox) | Azure fif-host (ssh aries@172.212.105.101) |
|---|---|---|
| CPU | AMD EPYC 9D25, 4 vCPU visible | Intel Xeon Platinum 8272CL @ 2.60 GHz, 4 vCPU |
| RAM | about 8 GiB total | 15 GiB total, 11 GiB available at check |
| /dev/dri | does not exist | card1 only, root:video mode 660, no renderD128 node |
| DRM device | /sys/class/drm has only a version file, no card | card1 vendor 0x1414 device 0x6, driver hyperv_drm, connector card1-Virtual-1 |
| /dev/dxg, /dev/nvidia* | absent | absent, no nvidia-smi in PATH |
| PCI display device | no lspci installed | no lspci installed, sysfs shows a VMBus synthetic device (MODALIAS vmbus:02780ada77e3ac4a8e770558eb1073f8), not a PCI GPU |
| Vulkan loader | libvulkan.so.1 1.3.275 present, no system ICD directory (/usr/share/vulkan absent) | libvulkan.so.1 1.3.275 plus Mesa ICDs in /usr/share/vulkan/icd.d |
| Vulkan ICDs | only Chromium bundled vk_swiftshader_icd.json (libvk_swiftshader.so, api_version 1.0.5) | asahi, gfxstream (api 1.1.318), intel, intel_hasvk, lvp, nouveau, radeon, virtio (api 1.4.318 unless noted) |
| Mesa DRI drivers | none found | present, including d3d12_dri.so, virtio_gpu_dri.so, kms_swrast_dri.so, swrast_dri.so (no matching hardware or /dev/dxg to drive them) |
| Tools | Xvfb present, no vulkaninfo, no glxinfo, no lspci | Xvfb and xvfb-run present, python3 3.12.3, no vulkaninfo, glxinfo, blender, chromium, or node in PATH |
| Disk | /tmp is a 512 MB tmpfs, was 100 percent full at start; freed a regenerable node compile cache to write evidence | root 123 GB, 97 percent full, 4.0 GB free before and after this work |

Windows VM ue5-proof was not retried over SSH, per instructions. No GPU SKU is
known for it, so it is not counted as a hardware route either way.

### Vulkan physical device enumeration on fif-host

No vulkaninfo exists on fif-host, so devices were enumerated with a small Python
ctypes probe calling vkCreateInstance and vkEnumeratePhysicalDevices against the
system loader, once per ICD via VK_ICD_FILENAMES:

- lvp_icd.json: 1 device, name "llvmpipe (LLVM 20.1.2, 256 bits)", type CPU,
  vendorID 0x10005, deviceID 0x0000, Vulkan api 1.4.318.
- virtio_icd.json: 0 devices (no virtio-gpu device exists on this VM).
- gfxstream_vk_icd.json: 0 devices (no gfxstream host channel).
- intel_icd.json, radeon_icd.json, nouveau_icd.json: 0 devices each.
- Default (all ICDs): exactly 1 device, the same llvmpipe CPU device.

So the Hyper-V synthetic display (hyperv_drm) is a framebuffer only. It exposes
no render node and no Vulkan device. Mesa d3d12 cannot help without /dev/dxg.

## Adapter probe method

Each configuration launched Chromium via playwright-core, served a probe page on
localhost with Cross-Origin-Opener-Policy same-origin and Cross-Origin-Embedder-
Policy require-corp, then evaluated navigator.gpu.requestAdapter() for
high-performance, low-power, and default, recorded adapter.info, feature count,
limits, and ran requestDevice plus a trivial compute dispatch where an adapter
existed. Raw results: /tmp/webgpu-evidence/probe-results.json (local) and
/tmp/webgpu-evidence/fif-lvp-headed-boot.json (fif-host boot, includes probe).

## Attempts on this VM

Base executable: ~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome.

| # | Flags (beyond --no-sandbox --enable-unsafe-webgpu) | Mode | Adapter result |
|---|---|---|---|
| 1 | --use-angle=swiftshader --enable-unsafe-swiftshader --use-vulkan=swiftshader --disable-vulkan-surface (v1.1.0 control) | headless | google/swiftshader, fallback true, all 3 preferences, device and compute OK |
| 2 | --use-vulkan=native --enable-features=Vulkan,WebGPU | headless | google/swiftshader, fallback true, all 3 preferences |
| 3 | --use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan,WebGPU | headless | high-performance null, low-power and default google/swiftshader fallback |
| 4 | --use-vulkan=native --enable-features=Vulkan,WebGPU | headed under Xvfb | google/swiftshader, fallback true, all 3 preferences |
| 5 | (no GPU flags) | headless | google/swiftshader, fallback true, all 3 preferences |
| 6 | --use-vulkan=native --enable-features=Vulkan,WebGPU --ignore-gpu-blocklist | headless | google/swiftshader, fallback true |

Adapter limits in all SwiftShader cases: maxBufferSize 1073741824,
maxStorageBufferBindingSize 1073741824, 21 adapter features. There is no system
Vulkan ICD on this VM for native Vulkan to find, so Dawn falls back to its bundled
SwiftShader every time. Screenshot: /tmp/webgpu-evidence/local-native-vulkan-probe.png.

## Attempts on fif-host

A slim staging copy (Chromium tree minus Widevine and non-English locales, Node
v24.22.1 binary, playwright-core, blender-wasm dist, boot script; 544 MB total)
was rsynced to ~/webgpu-evidence-tmp on fif-host in 4m53s, used, then deleted.
Disk returned to 4.0 GB free, verified after cleanup. Chromium system libraries
(libnss3, libgbm, libatk, libcups, libasound, and the rest) were already present,
and the copied chrome reported version 159.0.8154.6 on fif-host.

Common flags: --no-sandbox --enable-unsafe-webgpu --use-vulkan=native
--enable-features=Vulkan,WebGPU --disable-dev-shm-usage. ICD selection via
VK_ICD_FILENAMES and VK_DRIVER_FILES environment passed to the browser process.

| # | ICD forced | Extra flags / mode | Adapter result |
|---|---|---|---|
| 7 | lvp_icd.json (Lavapipe) | headless | google/swiftshader, fallback true, all 3 preferences, device and compute OK |
| 8 | virtio_icd.json | headless | null for all 3 preferences |
| 9 | gfxstream_vk_icd.json | headless | null for all 3 preferences |
| 10 | none (all system ICDs) | headless | google/swiftshader, fallback true |
| 11 | lvp_icd.json | --enable-dawn-features=allow_unsafe_apis | google/swiftshader, fallback true |
| 12 | lvp_icd.json | --enable-features=Vulkan,WebGPU,WebGPUDeveloperFeatures --enable-dawn-features=allow_unsafe_apis,disable_robustness | google/swiftshader, fallback true |
| 13 | lvp_icd.json | --use-webgpu-adapter=llvmpipe | google/swiftshader, fallback true |
| 14 | lvp_icd.json | headed under Xvfb (xvfb-run, 1280x800x24) | google/swiftshader, fallback true |
| 15 | lvp_icd.json, SwiftShader ICD files renamed out of the copied Chromium tree | headless | null for all 3 preferences |
| 16 | none, SwiftShader ICD removed as in 15 | headless | null for all 3 preferences |

Attempts 15 and 16 are the decisive control: llvmpipe is a working Vulkan 1.4
device (enumeration above), yet Dawn will not expose this CPU-type device as a
WebGPU adapter under any flag combination tried. Without SwiftShader there is no
adapter at all. Screenshots: fif-lvp-probe.png, fif-virtio-probe.png,
fif-lvp-noswift-probe.png in /tmp/webgpu-evidence/.

## Blender boot attempt on fif-host (materially different route)

Configuration: headed Chromium under Xvfb on fif-host, native Vulkan flags,
VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json, dist served on localhost
with COOP/COEP headers, software-rendering acknowledgement checked, Launch
Blender clicked, then polled every 15 s for 180 s with screenshots.

Outcome: no usable UI. The page stayed on "Starting..." for the full 180 s.
Console log count froze at 74 lines by the first poll and never moved. Key lines,
in order:

- WEBGPU_ADAPTER google | swiftshader
- assets indexed zero-copy: 67 MB, wasm 160 MB
- WebGPU is using a SOFTWARE renderer, Blender will be extremely slow (page warning)
- loading Blender, wink wgsl cache: seed 394
- wink: adapter limits below what the driver can use (maxUniformBuffersPerShaderStage 12, and related caps)
- GHOST_ContextWink: wink ready (GL core 3.2, compat 3.2, ES 3.2)
- Repeated gpu.shader ERROR lines for gpu_shader_text, gpu_shader_2D_widget_base,
  gpu_shader_3D_uniform_color, gpu_shader_3D_polyline_uniform_color:
  "#version 430" rejected with "GLSL 4.30 is not supported. Supported versions
  are: 1.10, 1.20, 1.30, 1.40, 1.50, 1.00 ES, and 3.00 ES"
- Blender quit (internal clock about 1.8 s into startup)
- program exited (with status: -1), but keepRuntimeAlive() is set, halting execution

Exact failure point in this run: startup shader compilation, because the wink
GL layer on the SwiftShader adapter advertises GL core 3.2 and rejects Blender
shaders written for GLSL 4.30. This is a different surface symptom from the
v1.1.0 local crash (gpu_backend_delete_resources, table index out of bounds)
recorded earlier, but the root condition is the same: a software fallback adapter
with reduced limits. Screenshots fif-lvp-headed-boot-0.png and
fif-lvp-headed-boot-11.png in /tmp/webgpu-evidence/ show the stuck Starting state
and the startup log ending in Blender quit. Full log: fif-lvp-headed-boot.json.

## What would unlock hardware WebGPU

1. A GPU VM SKU for fif-host or a sibling Azure VM (for example an NC, ND, or NV
   series size with an NVIDIA GPU), with the vendor driver installed so that
   /dev/nvidia* and a DRM render node exist and the NVIDIA Vulkan ICD enumerates
   a discrete GPU device. Then the same boot script with --use-vulkan=native
   should yield a non-fallback adapter. Disk headroom also needs attention:
   fif-host has only 4.0 GB free.
2. Desktop or laptop Chrome on a machine with a real GPU, opening the served
   dist (or a hosted copy) with hardware acceleration enabled. The page itself
   suggests --enable-unsafe-webgpu --enable-features=Vulkan --ignore-gpu-blocklist
   for that case. Success criterion to record: adapter.info vendor is the GPU
   vendor (not google), architecture is not swiftshader, isFallbackAdapter false,
   and the page shows no software renderer warning.
3. A phone or headset browser with hardware WebGPU, same success criterion.
   This also matches the mobile target of the scene editor, but it is a manual
   device check, not something this estate can automate today.

Not a route: forcing Lavapipe. It is CPU rendering even where accepted, Dawn in
stock Chromium rejects it as shown above, and it would not prove hardware
behavior. Building Dawn or Chromium from source to accept CPU adapters is
theoretically possible but proves nothing about hardware and would still be
extremely slow for Blender.

## Files

- /tmp/webgpu-evidence.md (this report)
- /tmp/webgpu-evidence/local-native-vulkan-probe.png
- /tmp/webgpu-evidence/fif-lvp-probe.png
- /tmp/webgpu-evidence/fif-virtio-probe.png
- /tmp/webgpu-evidence/fif-lvp-noswift-probe.png
- /tmp/webgpu-evidence/fif-lvp-headed-boot-0.png
- /tmp/webgpu-evidence/fif-lvp-headed-boot-11.png
- /tmp/webgpu-evidence/probe-results.json
- /tmp/webgpu-evidence/fif-lvp-headed-boot.json

Cleanup state: the 544 MB staging copy on fif-host was deleted and disk verified
back at 4.0 GB free. Local scratch (probe and boot scripts, staging tree, extra
screenshots) remains under ~/workspace/.webgpu-scratch/ for reuse.
