// Armature and pose basics: a bone chain, automatic weights by distance to
// bone segments, and linear-blend skinning on the CPU for pose preview.
// Scope, stated honestly: single chain, rotation about the X axis per bone
// (bend), no IK, no constraints, no GLB skin export yet. The bpy export
// writes the armature and vertex groups so desktop Blender can take over.
import { V } from './math.js';

export function makeArmature(boneCount=3,boneLength=0.7,baseY=0){
  const bones=[];
  for(let i=0;i<boneCount;i++)
    bones.push({name:'Bone'+(i?'.'+String(i).padStart(3,'0'):''),
      head:[0,baseY+i*boneLength,0],tail:[0,baseY+(i+1)*boneLength,0],
      parent:i?i-1:null,poseAngle:0});
  return {bones};
}
export function armatureFromBlend(bones){
  // bones: [{name, head, tail, parent}] from the .blend parser.
  const index=new Map(bones.map((b,i)=>[b.name,i]));
  return {bones:bones.map(b=>({name:b.name,head:b.head,tail:b.tail,
    parent:b.parent&&index.has(b.parent)?index.get(b.parent):null,
    poseAngle:0}))};
}
function distToSegment(p,a,b){
  const ab=V.sub(b,a),t=Math.max(0,Math.min(1,
    V.dot(V.sub(p,a),ab)/(V.dot(ab,ab)||1)));
  return V.len(V.sub(p,V.add(a,V.scale(ab,t))));
}
// Weights: inverse-distance to each bone segment, top 2 kept, normalized.
export function autoWeights(mesh,armature){
  const p=mesh.positions,n=p.length/3,bones=armature.bones;
  const weights=new Float32Array(n*bones.length);
  for(let i=0;i<n;i++){
    const pt=[p[i*3],p[i*3+1],p[i*3+2]];
    const raw=bones.map(b=>1/Math.pow(distToSegment(pt,b.head,b.tail)+0.05,2));
    const order=raw.map((w,j)=>[w,j]).sort((a,b)=>b[0]-a[0]);
    let sum=0;
    for(let k=0;k<Math.min(2,order.length);k++)sum+=order[k][0];
    for(let k=0;k<Math.min(2,order.length);k++)
      weights[i*bones.length+order[k][1]]=order[k][0]/sum;
  }
  return weights;
}
// Per-bone world transform under pose: cumulative X rotation about each
// ancestor head, applied root to leaf. Returns function point -> posed point
// for a single bone influence.
function boneTransforms(armature){
  const bones=armature.bones;
  return bones.map((bone,i)=>{
    const chain=[];
    let cur=i;
    while(cur!==null&&cur!==undefined){chain.unshift(cur);cur=bones[cur].parent;}
    return (pt)=>{
      let q=[...pt];
      for(const j of chain){
        const b=bones[j],a=b.poseAngle||0;
        if(!a)continue;
        const dy=q[1]-b.head[1],dz=q[2]-b.head[2];
        const c=Math.cos(a),s=Math.sin(a);
        q=[q[0],b.head[1]+dy*c-dz*s,b.head[2]+dy*s+dz*c];
      }
      return q;
    };
  });
}
// Apply pose to a copy of rest positions. Returns new Float32Array.
export function skinPositions(mesh,armature,weights){
  const rest=mesh._restPositions||mesh.positions;
  const transforms=boneTransforms(armature);
  const out=new Float32Array(rest.length),bones=armature.bones;
  for(let i=0;i<rest.length/3;i++){
    const pt=[rest[i*3],rest[i*3+1],rest[i*3+2]];
    let acc=[0,0,0];
    for(let j=0;j<bones.length;j++){
      const w=weights[i*bones.length+j];
      if(!w)continue;
      const q=transforms[j](pt);
      acc=[acc[0]+q[0]*w,acc[1]+q[1]*w,acc[2]+q[2]*w];
    }
    out.set(acc,i*3);
  }
  return out;
}
export function bindArmature(obj,armature){
  obj.armature=armature;
  obj.mesh._restPositions=new Float32Array(obj.mesh.positions);
  obj.skin={weights:autoWeights(obj.mesh,armature)};
  return obj;
}
export function applyPose(obj){
  if(!obj.armature||!obj.skin||!obj.mesh)return false;
  obj.mesh.positions=skinPositions(obj.mesh,obj.armature,obj.skin.weights);
  obj.mesh._version=(obj.mesh._version||0)+1;
  return true;
}
export function resetPose(obj){
  if(!obj.armature)return false;
  for(const b of obj.armature.bones)b.poseAngle=0;
  return applyPose(obj);
}
