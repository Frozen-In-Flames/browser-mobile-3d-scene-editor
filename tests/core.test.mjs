import { test } from 'node:test';
import assert from 'node:assert';
import { Primitives, subdivide, extrudeFace, bevelFace, sculpt, vertexPaint,
  computeNormals, raycastMesh, meshBounds } from '../src/mesh.js';
import { makeScene, makeObject, insertKeyframe, sampleTransform, duplicateObject } from '../src/scene.js';
import { exportGLB, importGLB } from '../src/glb.js';
import { importOBJ, exportOBJ, importSTL, exportSTL } from '../src/objstl.js';
import { exportBlenderScript } from '../src/bpy.js';

test('primitives have sane geometry',()=>{
  for(const kind of ['cube','sphere','cylinder','cone','torus','plane']){
    const m=Primitives[kind]();
    assert.ok(m.positions.length>0,kind);
    assert.equal(m.indices.length%3,0,kind);
    const n=computeNormals(m);
    for(let i=0;i<n.length;i+=3)
      assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<0.01,kind+' normal');
  }
  const b=meshBounds(Primitives.cube(2));
  assert.deepEqual(b.size,[2,2,2]);
});
test('subdivide quadruples triangles',()=>{
  const m=Primitives.cube(),s=subdivide(m);
  assert.equal(s.indices.length,m.indices.length*4);
});
test('extrude and bevel add geometry outward',()=>{
  const m=Primitives.cube(2);
  const e=extrudeFace(m,0,0.5);
  assert.equal(e.positions.length/3,m.positions.length/3+3);
  assert.ok(meshBounds(e).max[2]>1.4); // front face pushed +z
  const bv=bevelFace(m,0,0.3,0.2);
  assert.equal(bv.indices.length,m.indices.length+18);
});
test('sculpt brushes deform, smooth relaxes, paint colors',()=>{
  let m=subdivide(subdivide(Primitives.sphere(1,16,12)));
  const before=Float32Array.from(m.positions);
  sculpt(m,'draw',[0,1,0],0.6,0.2);
  let moved=0;for(let i=0;i<m.positions.length;i++)moved+=Math.abs(m.positions[i]-before[i]);
  assert.ok(moved>0.01,'draw moved vertices');
  const peak=Math.max(...Array.from({length:m.positions.length/3},(_,i)=>m.positions[i*3+1]));
  sculpt(m,'smooth',[0,peak,0],0.8,1);
  const peak2=Math.max(...Array.from({length:m.positions.length/3},(_,i)=>m.positions[i*3+1]));
  assert.ok(peak2<peak,'smooth lowered peak');
  sculpt(m,'inflate',[1,0,0],0.5,0.1);
  sculpt(m,'flatten',[0,1,0],0.7,1);
  vertexPaint(m,[0,1,0],0.8,[1,0,0],1);
  let red=0;for(let i=0;i<m.colors.length;i+=3)if(m.colors[i]>0.9&&m.colors[i+1]<0.2)red++;
  assert.ok(red>0,'paint applied');
});
test('raycast hits cube front face',()=>{
  const hit=raycastMesh(Primitives.cube(2),[0,0,5],[0,0,-1]);
  assert.ok(hit);assert.ok(Math.abs(hit.point[2]-1)<1e-6);
  assert.equal(raycastMesh(Primitives.cube(2),[5,5,5],[0,1,0]),null);
});
test('keyframe sampling interpolates',()=>{
  const o=makeObject('A','mesh',Primitives.cube());
  o.position=[0,0,0];insertKeyframe(o,0);
  o.position=[0,4,0];insertKeyframe(o,2);
  assert.equal(sampleTransform(o,1).position[1],2);
  assert.equal(sampleTransform(o,9).position[1],4);
});
test('duplicate copies mesh independently',()=>{
  const scene=makeScene();
  const o=makeObject('A','mesh',Primitives.cube());scene.objects.push(o);
  const c=duplicateObject(scene,o);
  c.mesh.positions[0]=99;
  assert.notEqual(o.mesh.positions[0],99);
});
function demoScene(){
  const scene=makeScene();
  const cube=makeObject('Hero Cube','mesh',Primitives.cube(2,[0.9,0.5,0.2]));
  cube.position=[-1.6,1,0];cube.color=[0.9,0.5,0.2];scene.objects.push(cube);
  const sphere=makeObject('Ball','mesh',Primitives.sphere(1,12,8,[0.2,0.4,0.9]));
  sphere.position=[1.6,1.1,0];sphere.rotation=[0,0.5,0];scene.objects.push(sphere);
  return scene;
}
test('GLB round-trip preserves objects, transforms, geometry',()=>{
  const scene=demoScene();
  const bytes=exportGLB(scene);
  assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x46546C67);
  const back=importGLB(bytes);
  assert.equal(back.length,2);
  assert.equal(back[0].name,'Hero Cube');
  assert.deepEqual(back[0].position,[-1.6,1,0]);
  assert.equal(back[0].mesh.positions.length,scene.objects[0].mesh.positions.length);
  assert.equal(back[1].mesh.indices.length,scene.objects[1].mesh.indices.length);
  assert.ok(Math.abs(back[1].rotation[1]-0.5)<1e-5);
});
test('GLB import rejects garbage',()=>{
  assert.throws(()=>importGLB(new Uint8Array([1,2,3,4,5,6,7,8,9,10,11,12])),/Not a GLB/);
});
test('OBJ and STL round-trip',()=>{
  const scene=demoScene();
  const objBack=importOBJ(exportOBJ(scene));
  assert.equal(objBack.length,2);
  const stlBack=importSTL(exportSTL(scene));
  const tris=(scene.objects[0].mesh.indices.length+scene.objects[1].mesh.indices.length)/3;
  assert.equal(stlBack[0].mesh.indices.length/3,tris);
  const ascii=importSTL(new TextEncoder().encode(
    'solid t\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 1 0 0\n   vertex 0 1 0\n  endloop\n endfacet\nendsolid t'));
  assert.equal(ascii[0].mesh.indices.length,3);
});
test('Blender Python script contains scene data and bpy calls',()=>{
  const scene=demoScene();
  insertKeyframe(scene.objects[0],0);
  const script=exportBlenderScript(scene);
  assert.ok(script.includes('import bpy'));
  assert.ok(script.includes('Hero Cube'));
  assert.ok(script.includes('from_pydata'));
  assert.ok(script.includes('keyframe_insert'));
});
