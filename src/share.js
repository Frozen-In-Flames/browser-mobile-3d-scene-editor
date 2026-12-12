// Shared-link scene state: the whole scene serializes into the URL hash
// (gzip via CompressionStream when available, base64url otherwise marked),
// so a link carries the scene itself. No server, no account. Large scenes
// produce long links; the UI reports the link length honestly.
import { makeObject } from './scene.js';

const round=(arr)=>Array.from(arr,v=>Math.round(v*10000)/10000);

export function serializeScene(scene){
  return {
    v:1,duration:scene.duration,
    objects:scene.objects.map(o=>({
      name:o.name,type:o.type,collection:o.collection,visible:o.visible,
      position:o.position,rotation:o.rotation,scale:o.scale,color:o.color,
      lightIntensity:o.lightIntensity,fov:o.fov,
      keyframes:o.keyframes,
      armature:o.armature||null,
      mesh:o.mesh?{positions:round(o.mesh.positions),
        colors:round(o.mesh.colors),uvs:round(o.mesh.uvs||[]),
        indices:Array.from(o.mesh.indices)}:null,
    })),
  };
}
export function deserializeScene(data){
  if(!data||data.v!==1||!Array.isArray(data.objects))
    throw new Error('Not a shared scene payload');
  const objects=data.objects.map(spec=>{
    const mesh=spec.mesh?{positions:new Float32Array(spec.mesh.positions),
      colors:new Float32Array(spec.mesh.colors),
      uvs:new Float32Array(spec.mesh.uvs||[]),
      indices:new Uint32Array(spec.mesh.indices)}:null;
    const o=makeObject(spec.name,spec.type,mesh);
    Object.assign(o,{collection:spec.collection||'Scene',
      visible:spec.visible!==false,position:spec.position,
      rotation:spec.rotation,scale:spec.scale,color:spec.color,
      lightIntensity:spec.lightIntensity??1,fov:spec.fov??50,
      keyframes:spec.keyframes||[],armature:spec.armature||null});
    return o;
  });
  return {objects,duration:data.duration||4};
}

function bytesToB64url(bytes){
  let bin='';
  for(let i=0;i<bytes.length;i+=8192)
    bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function b64urlToBytes(text){
  const b64=text.replace(/-/g,'+').replace(/_/g,'/');
  const bin=atob(b64+'='.repeat((4-b64.length%4)%4));
  return Uint8Array.from(bin,c=>c.charCodeAt(0));
}
async function pipeThrough(bytes,stream){
  const writer=stream.writable.getWriter();
  writer.write(bytes);writer.close();
  const chunks=[];const reader=stream.readable.getReader();
  for(;;){const {done,value}=await reader.read();
    if(done)break;chunks.push(value);}
  const total=chunks.reduce((n,c)=>n+c.length,0);
  const out=new Uint8Array(total);let off=0;
  for(const c of chunks){out.set(c,off);off+=c.length;}
  return out;
}
// Returns '#s=...' hash fragment. Prefix g = gzip, r = raw JSON.
export async function sceneToHash(scene){
  const json=new TextEncoder().encode(JSON.stringify(serializeScene(scene)));
  if(typeof CompressionStream!=='undefined'){
    const gz=await pipeThrough(json,new CompressionStream('gzip'));
    return '#s=g'+bytesToB64url(gz);
  }
  return '#s=r'+bytesToB64url(json);
}
export async function sceneFromHash(hash){
  const m=/^#s=([gr])([A-Za-z0-9_-]+)$/.exec(hash||'');
  if(!m)throw new Error('No shared scene in link');
  let bytes=b64urlToBytes(m[2]);
  if(m[1]==='g'){
    if(typeof DecompressionStream==='undefined')
      throw new Error('This browser cannot decompress shared scenes');
    bytes=await pipeThrough(bytes,new DecompressionStream('gzip'));
  }
  return deserializeScene(JSON.parse(new TextDecoder().decode(bytes)));
}
