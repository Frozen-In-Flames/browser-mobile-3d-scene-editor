// Headless Chromium proof: serves the app, drives the real UI, records video,
// captures phone and desktop screenshots, imports the character GLB, checks PWA.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const ROOT=process.env.EDITOR_ROOT||new URL('..',import.meta.url).pathname;
const MIME={'.html':'text/html','.js':'text/javascript','.json':'application/json',
  '.webmanifest':'application/manifest+json','.png':'image/png','.glb':'model/gltf-binary'};
const server=createServer((req,res)=>{
  let path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(path==='/')path='/index.html';
  if(path==='/character.glb'){ // Aries's Blender character asset, proof only
    const f=join(process.env.HOME,'workspace/blender-twin/assets/head_gnm_fitted.glb');
    res.writeHead(200,{'Content-Type':'model/gltf-binary'});res.end(readFileSync(f));return;
  }
  const file=normalize(join(ROOT,path));
  if(!file.startsWith(ROOT)||!existsSync(file)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':MIME[extname(file)]||'application/octet-stream'});
  res.end(readFileSync(file));
});
await new Promise(r=>server.listen(8734,r));
mkdirSync(join(ROOT,'proof'),{recursive:true});
const browser=await chromium.launch({
  executablePath:join(process.env.HOME,'.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const results={};
try{
  const ctx=await browser.newContext({viewport:{width:1280,height:800},
    recordVideo:{dir:'/tmp/proof-video',size:{width:1280,height:800}}});
  const page=await ctx.newPage();
  page.on('pageerror',e=>{results.pageError=String(e);});
  await page.goto('http://localhost:8734/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.__editor);
  await page.waitForTimeout(1200);
  results.objects=await page.evaluate(()=>window.__editor.scene.objects.map(o=>o.name));
  await page.screenshot({path:join(ROOT,'proof/desktop-demo.png')});
  // Orbit drag
  await page.mouse.move(500,400);await page.mouse.down();
  await page.mouse.move(700,330,{steps:20});await page.mouse.up();
  await page.waitForTimeout(400);
  // Add torus, extrude, subdivide via UI
  await page.click('[data-add="torus"]');await page.waitForTimeout(300);
  await page.click('#extrudeBtn');await page.waitForTimeout(300);
  await page.click('#subdivBtn');await page.waitForTimeout(300);
  // Sculpt on demo sphere: select it, sculpt mode, drag center
  await page.evaluate(()=>{const s=window.__editor.scene.objects.find(o=>o.name==='Sculpt Sphere');
    window.__editor.select(s.id);window.__editor.setMode('sculpt');});
  await page.click('button.mode[data-mode="sculpt"]');
  const box=await page.locator('#gl').boundingBox();
  await page.mouse.move(box.x+box.width*0.58,box.y+box.height*0.45);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.62,box.y+box.height*0.38,{steps:16});
  await page.mouse.up();await page.waitForTimeout(400);
  await page.screenshot({path:join(ROOT,'proof/desktop-sculpt.png')});
  // Animation playback
  await page.click('#playBtn');await page.waitForTimeout(2200);
  await page.screenshot({path:join(ROOT,'proof/desktop-animation.png')});
  await page.click('#playBtn');
  // Rendered + wireframe modes
  await page.selectOption('#shading','rendered');await page.waitForTimeout(600);
  await page.screenshot({path:join(ROOT,'proof/desktop-rendered.png')});
  await page.selectOption('#shading','wireframe');await page.waitForTimeout(600);
  await page.screenshot({path:join(ROOT,'proof/desktop-wireframe.png')});
  await page.selectOption('#shading','solid');
  // Import character GLB through the app import path
  results.character=await page.evaluate(async()=>{
    const buf=new Uint8Array(await (await fetch('/character.glb')).arrayBuffer());
    const before=window.__editor.scene.objects.length;
    const imported=window.__editor.importGLBBytes(buf);
    return {bytes:buf.length,imported:imported.length,
      names:imported.map(o=>o.name),
      verts:imported.reduce((s,o)=>s+o.mesh.positions.length/3,0),
      totalObjects:window.__editor.scene.objects.length,before};
  });
  await page.evaluate(()=>{const ed=window.__editor;
    const head=ed.scene.objects.find(o=>o.name==='fitted-gnm-head');
    head.rotation=[Math.PI,0,0]; // asset is Z-up authored; orient for display
    ed.select(null);
    const p=head.mesh.positions;let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
    for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){
      mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k]);}
    const c=mn.map((v,k)=>(v+mx[k])/2),size=Math.max(...mx.map((v,k)=>v-mn[k]));
    ed.renderer.camera.target=[c[0]+head.position[0],c[1]+head.position[1],c[2]+head.position[2]];
    ed.renderer.camera.distance=size*2.2;ed.renderer.camera.elevation=0.15;
    ed.renderer.camera.azimuth=0.4;});
  await page.waitForTimeout(900);
  await page.screenshot({path:join(ROOT,'proof/desktop-character.png')});
  // Export GLB from browser and verify magic
  results.exportCheck=await page.evaluate(()=>{
    const bytes=window.__editor.exportGLB();
    return {bytes:bytes.length,magic:new DataView(bytes.buffer).getUint32(0,true)===0x46546C67};
  });
  // PWA checks
  results.pwa=await page.evaluate(async()=>{
    const manifest=await (await fetch('manifest.webmanifest')).json();
    const sw=await navigator.serviceWorker.getRegistration();
    return {name:manifest.name,display:manifest.display,icons:manifest.icons.length,
      serviceWorker:!!sw};
  });
  await ctx.close();
  // Phone viewport
  const phone=await browser.newContext({viewport:{width:390,height:844},
    isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const pp=await phone.newPage();
  await pp.goto('http://localhost:8734/',{waitUntil:'networkidle'});
  await pp.waitForFunction(()=>window.__editor);
  await pp.waitForTimeout(1200);
  await pp.screenshot({path:join(ROOT,'proof/phone-demo.png')});
  results.phoneObjects=await pp.evaluate(()=>window.__editor.scene.objects.length);
  await phone.close();
}catch(e){results.fatal=String(e&&e.stack||e);}
await browser.close();server.close();
console.log(JSON.stringify(results,null,1));
