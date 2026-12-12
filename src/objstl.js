// OBJ and STL import, OBJ/STL export. Clean-room parsers.
import { makeMesh, computeNormals } from './mesh.js';
import { makeObject } from './scene.js';

export function importOBJ(text){
  const verts=[],tex=[],objects=[];let pos=[],uvs=[],idx=[],name='Imported OBJ',vmap=new Map();
  const flush=()=>{if(idx.length){const o=makeObject(name,'mesh',
      makeMesh(pos,idx,[0.8,0.8,0.85],uvs));objects.push(o);}
    pos=[];uvs=[];idx=[];vmap=new Map();};
  const vertIndex=(token)=>{
    if(vmap.has(token))return vmap.get(token);
    const [vPart,vtPart]=token.split('/');
    const vi=parseInt(vPart,10),vIdx=vi>0?vi-1:verts.length/3+vi;
    const i=pos.length/3;
    pos.push(verts[vIdx*3],verts[vIdx*3+1],verts[vIdx*3+2]);
    const ti=vtPart?parseInt(vtPart,10):0;
    const tIdx=ti>0?ti-1:tex.length/2+ti;
    uvs.push(ti?tex[tIdx*2]:0,ti?tex[tIdx*2+1]:0);
    vmap.set(token,i);return i;};
  for(const line of text.split(/\r?\n/)){
    const parts=line.trim().split(/\s+/);
    if(parts[0]==='v')verts.push(+parts[1],+parts[2],+parts[3]);
    else if(parts[0]==='vt')tex.push(+parts[1],+parts[2]);
    else if(parts[0]==='o'||parts[0]==='g'){flush();name=parts.slice(1).join(' ')||name;}
    else if(parts[0]==='f'){
      const face=parts.slice(1).map(vertIndex);
      for(let i=1;i<face.length-1;i++)idx.push(face[0],face[i],face[i+1]);
    }
  }
  flush();
  if(!objects.length)throw new Error('OBJ contains no faces');
  return objects;
}
export function exportOBJ(scene){
  let out='# Exported by browser-mobile-3d-scene-editor\n',offset=1;
  for(const obj of scene.objects){
    if(obj.type!=='mesh'||!obj.mesh)continue;
    out+=`o ${obj.name}\n`;
    const p=obj.mesh.positions,uv=obj.mesh.uvs;
    for(let i=0;i<p.length;i+=3)out+=`v ${p[i]} ${p[i+1]} ${p[i+2]}\n`;
    if(uv)for(let i=0;i<uv.length;i+=2)out+=`vt ${uv[i]} ${uv[i+1]}\n`;
    const idx=obj.mesh.indices;
    for(let i=0;i<idx.length;i+=3)
      out+=uv?`f ${idx[i]+offset}/${idx[i]+offset} ${idx[i+1]+offset}/${idx[i+1]+offset} ${idx[i+2]+offset}/${idx[i+2]+offset}\n`
        :`f ${idx[i]+offset} ${idx[i+1]+offset} ${idx[i+2]+offset}\n`;
    offset+=p.length/3;
  }
  return out;
}
export function importSTL(bytes){
  const text=new TextDecoder().decode(bytes.subarray(0,Math.min(bytes.length,512)));
  let pos=[],idx=[];
  if(text.trimStart().startsWith('solid')&&text.includes('facet')){
    const full=new TextDecoder().decode(bytes);
    const verts=[...full.matchAll(/vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g)];
    verts.forEach((m,i)=>{pos.push(+m[1],+m[2],+m[3]);idx.push(i);});
  }else{
    const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const count=dv.getUint32(80,true);let off=84;
    for(let t=0;t<count;t++){
      off+=12; // normal
      for(let v=0;v<3;v++){pos.push(dv.getFloat32(off,true),dv.getFloat32(off+4,true),dv.getFloat32(off+8,true));
        idx.push(t*3+v);off+=12;}
      off+=2;
    }
  }
  if(!idx.length)throw new Error('STL contains no triangles');
  return [makeObject('Imported STL','mesh',makeMesh(pos,idx))];
}
export function exportSTL(scene){
  const tris=[];
  for(const obj of scene.objects){
    if(obj.type!=='mesh'||!obj.mesh)continue;
    const p=obj.mesh.positions,idx=obj.mesh.indices;
    for(let i=0;i<idx.length;i+=3)tris.push([obj,idx[i],idx[i+1],idx[i+2]]);
  }
  const out=new Uint8Array(84+tris.length*50),dv=new DataView(out.buffer);
  dv.setUint32(80,tris.length,true);let off=84;
  for(const [obj,a,b,c] of tris){
    const p=obj.mesh.positions;
    const pa=[p[a*3],p[a*3+1],p[a*3+2]],pb=[p[b*3],p[b*3+1],p[b*3+2]],pc=[p[c*3],p[c*3+1],p[c*3+2]];
    const u=[pb[0]-pa[0],pb[1]-pa[1],pb[2]-pa[2]],v=[pc[0]-pa[0],pc[1]-pa[1],pc[2]-pa[2]];
    let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const l=Math.hypot(...n)||1;n=n.map(x=>x/l);
    for(const x of n){dv.setFloat32(off,x,true);off+=4;}
    for(const pt of [pa,pb,pc])for(const x of pt){dv.setFloat32(off,x,true);off+=4;}
    off+=2;
  }
  return out;
}
export { computeNormals };
