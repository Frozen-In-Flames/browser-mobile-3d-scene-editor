// glTF 2.0 binary (GLB) import/export, clean-room implementation.
// Export: one node per scene object, POSITION/NORMAL/COLOR_0/TEXCOORD_0, base color, TRS.
// Import: meshes with POSITION/NORMAL/COLOR_0, node TRS (or matrix), base color.
import { computeNormals, meshBounds } from './mesh.js';
import { quatToEuler } from './math.js';
import { makeObject } from './scene.js';

export function exportGLB(scene){
  const chunks=[];let byteOffset=0;
  const bufferViews=[],accessors=[],meshes=[],nodes=[],materials=[];
  const push=(arr,target)=>{ // arr: TypedArray
    const bytes=new Uint8Array(arr.buffer,arr.byteOffset,arr.byteLength);
    const padded=new Uint8Array(Math.ceil(bytes.length/4)*4);padded.set(bytes);
    bufferViews.push({buffer:0,byteOffset,byteLength:bytes.length,...(target?{target}:{})});
    chunks.push(padded);byteOffset+=padded.length;
    return bufferViews.length-1;};
  const acc=(view,compType,count,type,min,max)=>{accessors.push({bufferView:view,componentType:compType,count,type,
    ...(min?{min,max}:{})});return accessors.length-1;};
  for(const obj of scene.objects){
    if(obj.type!=='mesh'||!obj.mesh)continue;
    const mesh=obj.mesh,normals=computeNormals(mesh),b=meshBounds(mesh);
    const posAcc=acc(push(mesh.positions,34962),5126,mesh.positions.length/3,'VEC3',b.min,b.max);
    const norAcc=acc(push(normals,34962),5126,normals.length/3,'VEC3');
    const colAcc=acc(push(mesh.colors,34962),5126,mesh.colors.length/3,'VEC3');
    const uvArr=mesh.uvs&&mesh.uvs.length===mesh.positions.length/3*2
      ? mesh.uvs : new Float32Array(mesh.positions.length/3*2);
    const uvAcc=acc(push(uvArr,34962),5126,uvArr.length/2,'VEC2');
    const idxAcc=acc(push(mesh.indices,34963),5125,mesh.indices.length,'SCALAR');
    materials.push({name:obj.name+' material',pbrMetallicRoughness:{
      baseColorFactor:[obj.color[0],obj.color[1],obj.color[2],1],metallicFactor:0,roughnessFactor:0.85},
      doubleSided:true});
    meshes.push({name:obj.name,primitives:[{attributes:{POSITION:posAcc,NORMAL:norAcc,COLOR_0:colAcc,TEXCOORD_0:uvAcc},
      indices:idxAcc,material:materials.length-1}]});
    nodes.push({name:obj.name,mesh:meshes.length-1,translation:obj.position,
      rotation:eulerToQuat(obj.rotation),scale:obj.scale});
  }
  const binLen=byteOffset;
  const gltf={asset:{version:'2.0',generator:'browser-mobile-3d-scene-editor'},
    scene:0,scenes:[{name:'Scene',nodes:nodes.map((_,i)=>i)}],
    nodes,meshes,materials,accessors,bufferViews,buffers:[{byteLength:binLen}]};
  const jsonBytes=new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPadded=new Uint8Array(Math.ceil(jsonBytes.length/4)*4).fill(0x20);jsonPadded.set(jsonBytes);
  const total=12+8+jsonPadded.length+8+binLen;
  const out=new Uint8Array(total),dv=new DataView(out.buffer);
  dv.setUint32(0,0x46546C67,true);dv.setUint32(4,2,true);dv.setUint32(8,total,true);
  dv.setUint32(12,jsonPadded.length,true);dv.setUint32(16,0x4E4F534A,true);
  out.set(jsonPadded,20);
  const binStart=20+jsonPadded.length;
  dv.setUint32(binStart,binLen,true);dv.setUint32(binStart+4,0x004E4942,true);
  let off=binStart+8;for(const c of chunks){out.set(c,off);off+=c.length;}
  return out;
}
export function eulerToQuat([x,y,z]){ // XYZ euler -> quaternion [x,y,z,w]
  const cx=Math.cos(x/2),sx=Math.sin(x/2),cy=Math.cos(y/2),sy=Math.sin(y/2),cz=Math.cos(z/2),sz=Math.sin(z/2);
  return [sx*cy*cz+cx*sy*sz, cx*sy*cz-sx*cy*sz, cx*cy*sz+sx*sy*cz, cx*cy*cz-sx*sy*sz];
}

export function importGLB(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(dv.getUint32(0,true)!==0x46546C67)throw new Error('Not a GLB file (bad magic)');
  let off=12,json=null,bin=null;
  while(off<bytes.length){
    const len=dv.getUint32(off,true),type=dv.getUint32(off+4,true);
    const data=bytes.subarray(off+8,off+8+len);
    if(type===0x4E4F534A)json=JSON.parse(new TextDecoder().decode(data));
    else if(type===0x004E4942)bin=data;
    off+=8+len;
  }
  if(!json)throw new Error('GLB has no JSON chunk');
  const readAccessor=(idx)=>{
    const a=json.accessors[idx],bv=json.bufferViews[a.bufferView];
    const comp={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array}[a.componentType];
    const ncomp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
    const start=(bv.byteOffset||0)+(a.byteOffset||0);
    if(bv.byteStride&&bv.byteStride!==comp.BYTES_PER_ELEMENT*ncomp){
      const out=new comp(a.count*ncomp);
      const src=new comp(bin.buffer,bin.byteOffset+start);
      const stride=bv.byteStride/comp.BYTES_PER_ELEMENT;
      for(let i=0;i<a.count;i++)for(let k=0;k<ncomp;k++)out[i*ncomp+k]=src[i*stride+k];
      return out;
    }
    return new comp(bin.buffer,bin.byteOffset+start,a.count*ncomp);
  };
  const objects=[];
  const nodeList=json.nodes||[];
  const visit=(nodeIdx,parent)=>{
    const node=nodeList[nodeIdx];
    const t=node.translation||[0,0,0],r=node.rotation||[0,0,0,1],s=node.scale||[1,1,1];
    const world={t:[parent.t[0]+t[0]*parent.s[0],parent.t[1]+t[1]*parent.s[1],parent.t[2]+t[2]*parent.s[2]],
      s:[parent.s[0]*s[0],parent.s[1]*s[1],parent.s[2]*s[2]],r};
    if(node.mesh!==undefined){
      const gltfMesh=json.meshes[node.mesh];
      for(const prim of gltfMesh.primitives){
        const positions=new Float32Array(readAccessor(prim.attributes.POSITION));
        let indices;
        if(prim.indices!==undefined)indices=new Uint32Array(readAccessor(prim.indices));
        else{indices=new Uint32Array(positions.length/3);for(let i=0;i<indices.length;i++)indices[i]=i;}
        let colors;
        if(prim.attributes.COLOR_0!==undefined){
          const raw=readAccessor(prim.attributes.COLOR_0);
          const n=positions.length/3;colors=new Float32Array(n*3);
          const comp=json.accessors[prim.attributes.COLOR_0].type==='VEC4'?4:3;
          const isFloat=json.accessors[prim.attributes.COLOR_0].componentType===5126;
          for(let i=0;i<n;i++)for(let k=0;k<3;k++)
            colors[i*3+k]=isFloat?raw[i*comp+k]:raw[i*comp+k]/65535;
        }else{
          colors=new Float32Array(positions.length).fill(0.85);
        }
        let uvs;
        if(prim.attributes.TEXCOORD_0!==undefined)
          uvs=new Float32Array(readAccessor(prim.attributes.TEXCOORD_0));
        else uvs=new Float32Array(positions.length/3*2);
        const obj=makeObject(node.name||gltfMesh.name||'Imported','mesh',{positions,colors,indices,uvs});
        obj.position=world.t;obj.scale=world.s;obj.rotation=quatToEuler(r);
        const mat=prim.material!==undefined?json.materials?.[prim.material]:null;
        const bc=mat?.pbrMetallicRoughness?.baseColorFactor;
        if(bc)obj.color=[bc[0],bc[1],bc[2]];
        objects.push(obj);
      }
    }
    for(const child of node.children||[])visit(child,world);
  };
  const roots=json.scenes?.[json.scene||0]?.nodes||nodeList.map((_,i)=>i);
  for(const r of roots)visit(r,{t:[0,0,0],s:[1,1,1],r:[0,0,0,1]});
  if(!objects.length)throw new Error('GLB contains no mesh nodes');
  return objects;
}
