// Large-mesh performance benchmark. Run: node tools/bench.mjs
// Measures the operations a game developer hits on dense meshes: normals,
// sculpt brush, BVH picking versus brute force, subdivision, GLB export.
import { Primitives, subdivide, computeNormals, sculpt, raycastMesh,
  buildBVH } from '../src/mesh.js';
import { makeScene, makeObject } from '../src/scene.js';
import { exportGLB } from '../src/glb.js';

function time(label,fn,reps=3){
  let best=Infinity;
  for(let i=0;i<reps;i++){
    const t=performance.now();fn();best=Math.min(best,performance.now()-t);}
  console.log(label.padEnd(44),best.toFixed(1).padStart(8),'ms');
  return best;
}
for(const [label,mesh] of [
  ['sphere 64x48',Primitives.sphere(1,64,48)],
  ['sphere 128x96',Primitives.sphere(1,128,96)],
  ['sphere 256x192',Primitives.sphere(1,256,192)],
]){
  const verts=mesh.positions.length/3,tris=mesh.indices.length/3;
  console.log(`\n${label}: ${verts.toLocaleString()} verts, ${tris.toLocaleString()} tris`);
  time('computeNormals',()=>computeNormals(mesh));
  time('sculpt draw brush r=0.5',()=>{
    const copy={...mesh,positions:new Float32Array(mesh.positions)};
    sculpt(copy,'draw',[0,1,0],0.5,0.05);});
  time('BVH build',()=>buildBVH(mesh),1);
  mesh._version=1;mesh._bvh=null;
  raycastMesh(mesh,[0.01,0.02,5],[0,0,-1]); // build cache
  time('BVH raycast (cached)',()=>{
    for(let i=0;i<100;i++)raycastMesh(mesh,[0.01+i*0.001,0.02,5],[0,0,-1]);
  });
  
  const scene=makeScene();
  scene.objects.push(makeObject('Bench','mesh',mesh));
  time('GLB export',()=>exportGLB(scene),1);
}
const base=Primitives.sphere(1,32,24);
time('\nsubdivide 1.5k tris -> 6k',()=>subdivide(base));
