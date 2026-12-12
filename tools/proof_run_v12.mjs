// Headless Chromium proof for v1.2: asset library, UV checker, armature pose,
// share link, engine preset, .blend geometry import, keyboard modal grab.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const ROOT=process.env.EDITOR_ROOT||new URL('..',import.meta.url).pathname;
const MIME={'.html':'text/html','.js':'text/javascript','.json':'application/json',
  '.webmanifest':'application/manifest+json','.png':'image/png',
  '.glb':'model/gltf-binary','.blend':'application/octet-stream'};
const server=createServer((req,res)=>{
  let path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(path==='/')path='/index.html';
  const file=normalize(join(ROOT,path));
  if(!file.startsWith(ROOT)||!existsSync(file)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':MIME[extname(file)]||'application/octet-stream'});
  res.end(readFileSync(file));
});
await new Promise(r=>server.listen(8735,r));
mkdirSync(join(ROOT,'proof/v12'),{recursive:true});
const browser=await chromium.launch({
  executablePath:join(process.env.HOME,'.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const results={};
try{
  const ctx=await browser.newContext({viewport:{width:1280,height:800},
    recordVideo:{dir:'/tmp/proof-video-v12',size:{width:1280,height:800}}});
  const page=await ctx.newPage();
  page.on('pageerror',e=>{results.pageError=String(e);});
  await page.goto('http://localhost:8735/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.__editor);
  await page.waitForTimeout(900);
  // Asset library: add tree, barrel, lantern via UI buttons
  for(const label of ['Low-poly tree','Barrel','Lantern']){
    await page.getByRole('button',{name:label}).click();
    await page.waitForTimeout(350);
  }
  results.objects=await page.evaluate(()=>
    window.__editor.scene.objects.map(o=>o.name));
  await page.screenshot({path:join(ROOT,'proof/v12/assets.png')});
  // UV checker shading on hero cube
  await page.selectOption('#shading','uvcheck');
  await page.waitForTimeout(500);
  await page.screenshot({path:join(ROOT,'proof/v12/uv-checker.png')});
  await page.selectOption('#shading','solid');
  // Armature bind + pose on capsule asset
  results.pose=await page.evaluate(async()=>{
    const ed=window.__editor;
    const cap=ed.addAsset('capsule');
    ed.select(cap.id);
    const topY=()=>Math.max(...Array.from(
      {length:cap.mesh.positions.length/3},(_,i)=>cap.mesh.positions[i*3+1]));
    const before=topY();
    ed.bindSelected();
    ed.pose(1,0.9);
    return {before,after:topY()};
  });
  await page.waitForTimeout(600);
  await page.screenshot({path:join(ROOT,'proof/v12/armature-pose.png')});
  // Keyboard modal grab with axis lock
  await page.evaluate(()=>{const ed=window.__editor;
    const cube=ed.scene.objects.find(o=>o.name==='Hero Cube');
    ed.select(cube.id);});
  const posBefore=await page.evaluate(()=>
    [...window.__editor.scene.objects.find(o=>o.name==='Hero Cube').position]);
  await page.keyboard.press('g');
  await page.keyboard.press('x');
  await page.mouse.move(400,400);await page.mouse.move(560,400,{steps:12});
  await page.keyboard.press('Enter');
  const posAfter=await page.evaluate(()=>
    [...window.__editor.scene.objects.find(o=>o.name==='Hero Cube').position]);
  results.grab={posBefore,posAfter};
  await page.screenshot({path:join(ROOT,'proof/v12/keyboard-grab.png')});
  // Engine presets
  results.presets=await page.evaluate(()=>{
    const ed=window.__editor,out={};
    for(const p of ['godot','unity','unreal']){
      const {bytes,report}=ed.exportPreset(p);
      out[p]={bytes:bytes.length,units:report.units,up:report.up,
        baked:report.baked,objects:report.objects.length};
    }
    return out;
  });
  // Share link round-trip in page
  results.share=await page.evaluate(async()=>{
    const ed=window.__editor;
    const hash=await ed.shareHash();
    const count=await ed.loadHash(hash);
    return {hashLength:hash.length,objectsAfterLoad:count};
  });
  await page.waitForTimeout(500);
  await page.screenshot({path:join(ROOT,'proof/v12/share-loaded.png')});
  // .blend geometry import through the real file input
  await page.setInputFiles('#fileInput',join(ROOT,'proof/fixture.blend'));
  await page.waitForTimeout(900);
  results.blendStatus=await page.evaluate(()=>
    document.querySelector('#status').textContent);
  results.blendObjects=await page.evaluate(()=>
    window.__editor.scene.objects.slice(-4).map(o=>({
      name:o.name,verts:o.mesh?o.mesh.positions.length/3:0,
      uvs:o.mesh?o.mesh.uvs.length/2:0})));
  await page.screenshot({path:join(ROOT,'proof/v12/blend-import.png')});
  // Phone viewport
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(700);
  await page.screenshot({path:join(ROOT,'proof/v12/phone.png')});
  await ctx.close();
}catch(e){
  results.fatal=String(e&&e.stack||e);
}
await browser.close();server.close();
writeFileSync(join(ROOT,'proof/v12/results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
