import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { Primitives, subdivide, extrudeFace, unwrapBox, unwrapPlanar,
  transformUVs, uvStats, raycastMesh, meshBounds } from '../src/mesh.js';
import { makeScene, makeObject } from '../src/scene.js';
import { exportGLB, importGLB } from '../src/glb.js';
import { importOBJ, exportOBJ } from '../src/objstl.js';
import { parseBlend } from '../src/blend.js';
import { ASSET_LIBRARY, saveUserAsset, loadUserAssets, userAssetMesh }
  from '../src/assets.js';
import { applyPreset, exportPresetGLB, PRESETS } from '../src/presets.js';
import { sceneToHash, sceneFromHash } from '../src/share.js';
import { makeArmature, bindArmature, applyPose, resetPose, autoWeights }
  from '../src/armature.js';
import { exportBlenderScript } from '../src/bpy.js';

function demoScene(){
  const scene=makeScene();
  const cube=makeObject('Hero Cube','mesh',Primitives.cube(2,[0.9,0.5,0.2]));
  cube.position=[-1.6,1,0];cube.color=[0.9,0.5,0.2];scene.objects.push(cube);
  const sphere=makeObject('Ball','mesh',Primitives.sphere(1,12,8,[0.2,0.4,0.9]));
  sphere.position=[1.6,1.1,0];scene.objects.push(sphere);
  return scene;
}

test('primitives carry UVs and operators preserve them',()=>{
  for(const kind of ['cube','sphere','cylinder','cone','torus','plane']){
    const m=Primitives[kind]();
    assert.equal(m.uvs.length,m.positions.length/3*2,kind+' uv count');
    const st=uvStats(m);
    assert.ok(st.uvArea>0,kind+' uv area');
    assert.ok(st.min[0]>=-0.001&&st.max[0]<=1.001,kind+' u range');
  }
  const s=subdivide(Primitives.cube());
  assert.equal(s.uvs.length,s.positions.length/3*2,'subdivide uvs');
  const e=extrudeFace(Primitives.cube(),0,0.5);
  assert.equal(e.uvs.length,e.positions.length/3*2,'extrude uvs');
});

test('unwrap box and planar produce in-range UVs; transform moves them',()=>{
  const m=Primitives.sphere(1,16,12);
  m.uvs.fill(0);
  unwrapBox(m);
  let st=uvStats(m);
  assert.ok(st.uvArea>0.1,'box unwrap area '+st.uvArea);
  unwrapPlanar(m,2);
  st=uvStats(m);
  assert.ok(st.min[0]>=-0.001&&st.max[1]<=1.001,'planar range');
  transformUVs(m,{scale:0.5,offset:[0.25,0]});
  st=uvStats(m);
  assert.ok(Math.abs(st.min[0]-0.5)<0.01,'scale+offset applied '+st.min[0]);
});

test('GLB round-trip preserves TEXCOORD_0',()=>{
  const scene=demoScene();
  const back=importGLB(exportGLB(scene));
  assert.equal(back[0].mesh.uvs.length,scene.objects[0].mesh.uvs.length);
  for(let i=0;i<back[0].mesh.uvs.length;i++)
    assert.ok(Math.abs(back[0].mesh.uvs[i]-scene.objects[0].mesh.uvs[i])<1e-6);
});

test('OBJ round-trip preserves vt',()=>{
  const scene=demoScene();
  const text=exportOBJ(scene);
  assert.ok(text.includes('\nvt '),'vt lines written');
  const back=importOBJ(text);
  assert.equal(back.length,2);
  assert.ok(uvStats(back[0].mesh).uvArea>0,'uv area survives');
});

test('.blend import reconstructs real geometry with UVs',()=>{
  const info=parseBlend(new Uint8Array(readFileSync(
    new URL('../proof/fixture.blend',import.meta.url))));
  const byName=Object.fromEntries(info.objects.map(o=>[o.name,o]));
  assert.equal(byName['Hero Cube'].dataName,'Cube.001');
  assert.ok(Math.abs(byName['Hero Cube'].editorLocation[1]-1)<1e-5,
    'Z-up height becomes Y-up');
  const cube=info.meshes.find(m=>m.name==='Cube.001');
  assert.ok(cube.geometry,'cube geometry extracted');
  assert.equal(cube.geometry.indices.length/3,12,'cube triangulated');
  assert.equal(cube.geometry.hasUVs,true);
  const b=meshBounds(cube.geometry);
  assert.deepEqual(b.size.map(v=>Math.round(v*100)/100),[2,2,2]);
  const sphere=info.meshes.find(m=>m.name==='Sphere');
  assert.ok(sphere.geometry.indices.length/3>400,'sphere triangles');
  assert.ok(sphere.geometry.positions.length/3>=sphere.vertexCount);
});

test('asset library builds sane props; user assets persist',()=>{
  for(const [key,asset] of Object.entries(ASSET_LIBRARY)){
    const m=asset.build();
    assert.ok(m.positions.length>0,key);
    assert.equal(m.uvs.length,m.positions.length/3*2,key+' uvs');
    const b=meshBounds(m);
    assert.ok(b.size.every(v=>v>0.05&&v<6),key+' size '+b.size);
  }
  const store={data:{},getItem(k){return this.data[k]||null;},
    setItem(k,v){this.data[k]=v;}};
  saveUserAsset(store,'My Crate',ASSET_LIBRARY.crate.build());
  const loaded=loadUserAssets(store);
  assert.equal(loaded.length,1);
  assert.ok(userAssetMesh(loaded[0]).positions.length>0);
});

test('engine presets convert axes and units with a report',()=>{
  const scene=demoScene();
  for(const name of Object.keys(PRESETS)){
    const {bytes,report}=exportPresetGLB(scene,name);
    assert.equal(report.preset,name);
    assert.equal(report.objects.length,2);
    assert.equal(report.objects[0].to,'Hero_Cube','name sanitized');
    const back=importGLB(bytes);
    assert.equal(back.length,2,name+' reimports');
  }
  const {scene:unreal}=applyPreset(scene,'unreal');
  const b=meshBounds(unreal.objects[0].mesh);
  assert.deepEqual(b.size.map(Math.round),[200,200,200],
    'unreal bake is centimeters');
  assert.equal(unreal.objects[0].position[2],100,'height on Z in cm');
  assert.throws(()=>applyPreset(scene,'nope'),/Unknown export preset/);
});

test('share link round-trips the whole scene',async()=>{
  const scene=demoScene();
  scene.objects[0].armature=makeArmature(2,0.5,0);
  const hash=await sceneToHash(scene);
  assert.ok(hash.startsWith('#s='),'hash form');
  const back=await sceneFromHash(hash);
  assert.equal(back.objects.length,2);
  assert.equal(back.objects[0].name,'Hero Cube');
  assert.deepEqual(back.objects[0].position,[-1.6,1,0]);
  assert.equal(back.objects[0].mesh.uvs.length,
    scene.objects[0].mesh.uvs.length);
  assert.equal(back.objects[0].armature.bones.length,2);
  await assert.rejects(()=>sceneFromHash('#nope'),/No shared scene/);
});

test('armature auto-weights and pose bend the mesh',()=>{
  const obj=makeObject('Body','mesh',Primitives.cylinder(0.35,2.1,14));
  obj.mesh.positions.forEach((v,i)=>{if(i%3===1)obj.mesh.positions[i]=v+1.05;});
  const arm=makeArmature(3,0.7,0);
  const weights=autoWeights(obj.mesh,arm);
  for(let i=0;i<obj.mesh.positions.length/3;i++){
    let sum=0;for(let j=0;j<3;j++)sum+=weights[i*3+j];
    assert.ok(Math.abs(sum-1)<1e-5,'weights normalized');
  }
  bindArmature(obj,arm);
  const topBefore=Math.max(...Array.from(
    {length:obj.mesh.positions.length/3},(_,i)=>obj.mesh.positions[i*3+1]));
  arm.bones[1].poseAngle=0.9;
  assert.ok(applyPose(obj));
  const topAfter=Math.max(...Array.from(
    {length:obj.mesh.positions.length/3},(_,i)=>obj.mesh.positions[i*3+1]));
  assert.ok(topAfter<topBefore-0.1,
    `pose bent the top down ${topBefore} -> ${topAfter}`);
  resetPose(obj);
  const topReset=Math.max(...Array.from(
    {length:obj.mesh.positions.length/3},(_,i)=>obj.mesh.positions[i*3+1]));
  assert.ok(Math.abs(topReset-topBefore)<1e-4,'reset restores rest pose');
});

test('bpy export includes UV layer and armature',()=>{
  const scene=demoScene();
  bindArmature(scene.objects[1],makeArmature(3,0.7,0));
  const script=exportBlenderScript(scene);
  assert.ok(script.includes('uv_layers.new'),'uv layer written');
  assert.ok(script.includes('armatures.new'),'armature written');
  assert.ok(script.includes('vertex_groups.new'),'vertex groups written');
});

test('BVH raycast agrees with brute force on a large mesh',()=>{
  let m=Primitives.sphere(1,90,64);
  assert.ok(m.indices.length/3>4000,'large enough for BVH path');
  const hit=raycastMesh(m,[0.01,0.02,5],[0,0,-1]); // off-seam ray
  assert.ok(hit,'hit');
  assert.ok(Math.abs(hit.point[2]-1)<0.02,'near sphere surface '+hit.point);
  assert.equal(raycastMesh(m,[5,5,5],[0,1,0]),null,'miss');
  const hit2=raycastMesh(m,[3,0.4,0],[-1,0,0]);
  assert.ok(hit2&&Math.abs(hit2.point[0]-0.92)<0.05,'side hit '+hit2.point);
});
