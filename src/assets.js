// Procedural asset library: game-ready props generated from primitives, plus
// user assets saved to localStorage. No downloads, works offline on a phone.
import { Primitives, mergeMeshes, subdivide, sculpt } from './mesh.js';

function seededRock(){
  let m=subdivide(subdivide(Primitives.sphere(0.8,14,10,[0.45,0.46,0.5])));
  let seed=1234567;
  const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
  const p=m.positions;
  for(let i=0;i<p.length;i+=3){
    const s=0.82+rand()*0.36;
    p[i]*=s;p[i+1]*=s*0.78;p[i+2]*=s;
  }
  sculpt(m,'flatten',[0,-0.55,0],1.4,1);
  return m;
}

export const ASSET_LIBRARY = {
  crate:{label:'Crate',build:()=>mergeMeshes([
    {mesh:Primitives.cube(1,[0.62,0.45,0.28])},
    {mesh:Primitives.cube(1),color:[0.5,0.36,0.22],
      scaleXYZ:[1.06,0.14,1.06],offset:[0,0.44,0]},
    {mesh:Primitives.cube(1),color:[0.5,0.36,0.22],
      scaleXYZ:[1.06,0.14,1.06],offset:[0,-0.44,0]},
    {mesh:Primitives.cube(1),color:[0.46,0.33,0.2],
      scaleXYZ:[0.14,1.06,0.14],offset:[0.44,0,0.44]},
    {mesh:Primitives.cube(1),color:[0.46,0.33,0.2],
      scaleXYZ:[0.14,1.06,0.14],offset:[-0.44,0,0.44]},
    {mesh:Primitives.cube(1),color:[0.46,0.33,0.2],
      scaleXYZ:[0.14,1.06,0.14],offset:[0.44,0,-0.44]},
    {mesh:Primitives.cube(1),color:[0.46,0.33,0.2],
      scaleXYZ:[0.14,1.06,0.14],offset:[-0.44,0,-0.44]},
  ])},
  barrel:{label:'Barrel',build:()=>mergeMeshes([
    {mesh:Primitives.cylinder(0.42,1.1,18,[0.45,0.3,0.18])},
    {mesh:Primitives.torus(0.43,0.035,20,8),color:[0.25,0.25,0.28],offset:[0,0.38,0]},
    {mesh:Primitives.torus(0.43,0.035,20,8),color:[0.25,0.25,0.28],offset:[0,-0.38,0]},
    {mesh:Primitives.torus(0.44,0.03,20,8),color:[0.25,0.25,0.28],offset:[0,0,0]},
  ])},
  tree:{label:'Low-poly tree',build:()=>mergeMeshes([
    {mesh:Primitives.cylinder(0.14,0.9,8,[0.4,0.28,0.16]),offset:[0,-0.55,0]},
    {mesh:Primitives.cone(0.85,1.5,9,[0.16,0.45,0.22]),offset:[0,0.35,0]},
    {mesh:Primitives.cone(0.62,1.2,9,[0.2,0.52,0.26]),offset:[0,1.05,0]},
    {mesh:Primitives.cone(0.4,0.9,9,[0.24,0.58,0.3]),offset:[0,1.65,0]},
  ])},
  rock:{label:'Rock',build:seededRock},
  capsule:{label:'Character capsule',build:()=>mergeMeshes([
    {mesh:Primitives.cylinder(0.35,1.0,16,[0.35,0.6,0.95])},
    {mesh:Primitives.sphere(0.35,16,10,[0.35,0.6,0.95]),offset:[0,0.5,0]},
    {mesh:Primitives.sphere(0.35,16,10,[0.3,0.52,0.85]),offset:[0,-0.5,0]},
    {mesh:Primitives.sphere(0.22,14,10,[0.9,0.72,0.58]),offset:[0,1.12,0]},
  ])},
  ramp:{label:'Ramp',build:()=>{
    const c=[[-0.5,0,-0.5],[0.5,0,-0.5],[0.5,0,0.5],[-0.5,0,0.5],
      [-0.5,1,0.5],[0.5,1,0.5]];
    const quads=[[0,1,2,3],[3,2,5,4],[0,3,4,0],[1,5,2,1],[0,4,5,1]];
    const pos=[],idx=[],uvs=[];
    for(const q of quads){const base=pos.length/3;
      for(const ci of q)pos.push(...c[ci]);
      uvs.push(0,0,1,0,1,1,0,1);
      idx.push(base,base+1,base+2,base,base+2,base+3);}
    const colors=new Float32Array(pos.length);
    for(let i=0;i<pos.length/3;i++)colors.set([0.55,0.57,0.62],i*3);
    return {positions:new Float32Array(pos),colors,
      uvs:new Float32Array(uvs),indices:new Uint32Array(idx)};
  }},
  coin:{label:'Coin',build:()=>mergeMeshes([
    {mesh:Primitives.cylinder(0.4,0.09,24,[0.95,0.75,0.2])},
    {mesh:Primitives.torus(0.32,0.045,24,8),color:[0.85,0.62,0.12]},
  ])},
  lantern:{label:'Lantern',build:()=>mergeMeshes([
    {mesh:Primitives.cylinder(0.3,0.08,6,[0.2,0.2,0.24]),offset:[0,-0.42,0]},
    {mesh:Primitives.cylinder(0.26,0.62,6,[1.0,0.72,0.3]),offset:[0,0,0]},
    {mesh:Primitives.cone(0.42,0.3,6,[0.2,0.2,0.24]),offset:[0,0.46,0]},
    {mesh:Primitives.torus(0.12,0.03,14,6),color:[0.2,0.2,0.24],offset:[0,0.72,0]},
  ])},
};

const STORAGE_KEY='b3d-user-assets-v1';
export function loadUserAssets(storage){
  try{
    const raw=storage.getItem(STORAGE_KEY);
    return raw?JSON.parse(raw):[];
  }catch(e){return [];}
}
export function saveUserAsset(storage,name,mesh){
  const assets=loadUserAssets(storage).filter(a=>a.name!==name);
  const round=(arr)=>Array.from(arr,v=>Math.round(v*10000)/10000);
  assets.push({name,positions:round(mesh.positions),colors:round(mesh.colors),
    uvs:round(mesh.uvs||[]),indices:Array.from(mesh.indices)});
  storage.setItem(STORAGE_KEY,JSON.stringify(assets));
  return assets;
}
export function userAssetMesh(asset){
  return {positions:new Float32Array(asset.positions),
    colors:new Float32Array(asset.colors),
    uvs:new Float32Array(asset.uvs||[]),
    indices:new Uint32Array(asset.indices)};
}
