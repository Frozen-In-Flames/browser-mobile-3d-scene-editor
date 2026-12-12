// Scene model: objects, collections, keyframe animation.
let nextId=1;
export function makeObject(name,type='mesh',mesh=null){
  return { id:nextId++, name, type, mesh,
    position:[0,0,0], rotation:[0,0,0], scale:[1,1,1],
    color:[0.8,0.8,0.85], collection:'Scene', visible:true,
    keyframes:[], // {time, position, rotation, scale}
    lightIntensity:1, fov:50, armature:null, skin:null };
}
export function makeScene(){ return { objects:[], duration:4 }; }
export function duplicateObject(scene,obj){
  const copy=JSON.parse(JSON.stringify({...obj,mesh:undefined}));
  copy.id=nextId++;copy.name=obj.name+' copy';
  copy.mesh=obj.mesh?{positions:new Float32Array(obj.mesh.positions),
    colors:new Float32Array(obj.mesh.colors),indices:new Uint32Array(obj.mesh.indices),
    uvs:new Float32Array(obj.mesh.uvs||[])}:null;
  copy.position=[obj.position[0]+0.5,obj.position[1],obj.position[2]+0.5];
  scene.objects.push(copy);return copy;
}
export function insertKeyframe(obj,time){
  const kf={time,position:[...obj.position],rotation:[...obj.rotation],scale:[...obj.scale]};
  obj.keyframes=obj.keyframes.filter(k=>Math.abs(k.time-time)>1e-4);
  obj.keyframes.push(kf);obj.keyframes.sort((a,b)=>a.time-b.time);return kf;
}
// Evaluate animated transform at time t. Falls back to static transform.
export function sampleTransform(obj,t){
  const kfs=obj.keyframes;
  if(!kfs.length)return {position:obj.position,rotation:obj.rotation,scale:obj.scale};
  if(t<=kfs[0].time)return kfs[0];
  if(t>=kfs[kfs.length-1].time)return kfs[kfs.length-1];
  for(let i=0;i<kfs.length-1;i++){
    const a=kfs[i],b=kfs[i+1];
    if(t>=a.time&&t<=b.time){
      const f=(t-a.time)/((b.time-a.time)||1);
      const lerp3=(u,v)=>[u[0]+(v[0]-u[0])*f,u[1]+(v[1]-u[1])*f,u[2]+(v[2]-u[2])*f];
      return {position:lerp3(a.position,b.position),rotation:lerp3(a.rotation,b.rotation),scale:lerp3(a.scale,b.scale)};
    }
  }
  return kfs[kfs.length-1];
}
export function collections(scene){return [...new Set(scene.objects.map(o=>o.collection))];}
