const CACHE='scene-editor-v12';
const ASSETS=['.','index.html','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png',
  'src/app.js','src/renderer.js','src/mesh.js','src/scene.js','src/math.js',
  'src/glb.js','src/objstl.js','src/blend.js','src/bpy.js','src/assets.js',
  'src/presets.js','src/share.js','src/armature.js'];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));
});
