// Mesh core: primitives, editing operators, sculpt brushes, vertex paint.
// Mesh = { positions: Float32Array, colors: Float32Array, indices: Uint32Array }
import { V } from './math.js';

export function makeMesh(positions, indices, color=[0.8,0.8,0.85]){
  const n=positions.length/3, colors=new Float32Array(n*3);
  for(let i=0;i<n;i++)colors.set(color,i*3);
  return { positions:new Float32Array(positions), colors, indices:new Uint32Array(indices) };
}
export function computeNormals(mesh){
  const n=mesh.positions.length/3, normals=new Float32Array(n*3), p=mesh.positions;
  for(let t=0;t<mesh.indices.length;t+=3){
    const [a,b,c]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    const pa=[p[a*3],p[a*3+1],p[a*3+2]],pb=[p[b*3],p[b*3+1],p[b*3+2]],pc=[p[c*3],p[c*3+1],p[c*3+2]];
    const fn=V.cross(V.sub(pb,pa),V.sub(pc,pa));
    for(const i of [a,b,c]){normals[i*3]+=fn[0];normals[i*3+1]+=fn[1];normals[i*3+2]+=fn[2];}
  }
  for(let i=0;i<n;i++){const l=Math.hypot(normals[i*3],normals[i*3+1],normals[i*3+2]);
    if(l<1e-9){normals[i*3]=0;normals[i*3+1]=1;normals[i*3+2]=0;continue;}
    normals[i*3]/=l;normals[i*3+1]/=l;normals[i*3+2]/=l;}
  return normals;
}
export function meshBounds(mesh){const p=mesh.positions;let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
  for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k]);}
  return {min:mn,max:mx,center:V.scale(V.add(mn,mx),0.5),size:V.sub(mx,mn)};}

function quadMesh(corners, quads, color){ // corners: [x,y,z][], quads: index quads, split to tris, flat verts per quad
  const pos=[],idx=[];
  for(const q of quads){const base=pos.length/3;
    for(const ci of q)pos.push(...corners[ci]);
    idx.push(base,base+1,base+2, base,base+2,base+3);}
  return makeMesh(pos,idx,color);
}
export const Primitives = {
  cube(size=2,color){const s=size/2;
    const c=[[-s,-s,-s],[s,-s,-s],[s,s,-s],[-s,s,-s],[-s,-s,s],[s,-s,s],[s,s,s],[-s,s,s]];
    return quadMesh(c,[[4,5,6,7],[1,0,3,2],[0,4,7,3],[5,1,2,6],[7,6,2,3],[0,1,5,4]],color);},
  plane(size=2,color){const s=size/2;
    return quadMesh([[-s,0,-s],[s,0,-s],[s,0,s],[-s,0,s]],[[0,2,1,3].length?[3,2,1,0]:[]],color);},
  sphere(radius=1,widthSeg=24,heightSeg=16,color){
    const pos=[],idx=[];
    for(let y=0;y<=heightSeg;y++){const phi=y/heightSeg*Math.PI;
      for(let x=0;x<=widthSeg;x++){const th=x/widthSeg*Math.PI*2;
        pos.push(radius*Math.sin(phi)*Math.cos(th),radius*Math.cos(phi),radius*Math.sin(phi)*Math.sin(th));}}
    for(let y=0;y<heightSeg;y++)for(let x=0;x<widthSeg;x++){
      const a=y*(widthSeg+1)+x,b=a+widthSeg+1;idx.push(a,b,a+1, b,b+1,a+1);}
    return makeMesh(pos,idx,color);},
  cylinder(radius=1,height=2,seg=24,color){return lathe([[radius,-height/2],[radius,height/2]],seg,true,color);},
  cone(radius=1,height=2,seg=24,color){return lathe([[radius,-height/2],[0.0001,height/2]],seg,true,color);},
  torus(radius=1,tube=0.35,radial=28,tubular=14,color){
    const pos=[],idx=[];
    for(let i=0;i<=radial;i++){const u=i/radial*Math.PI*2;
      for(let j=0;j<=tubular;j++){const v=j/tubular*Math.PI*2;
        const r=radius+tube*Math.cos(v);
        pos.push(r*Math.cos(u),tube*Math.sin(v),r*Math.sin(u));}}
    for(let i=0;i<radial;i++)for(let j=0;j<tubular;j++){
      const a=i*(tubular+1)+j,b=a+tubular+1;idx.push(a,b,a+1, b,b+1,a+1);}
    return makeMesh(pos,idx,color);},
};
function lathe(profile,seg,caps,color){
  const pos=[],idx=[];
  for(const [r,y] of profile)for(let i=0;i<=seg;i++){const t=i/seg*Math.PI*2;
    pos.push(r*Math.cos(t),y,r*Math.sin(t));}
  for(let ring=0;ring<profile.length-1;ring++)for(let i=0;i<seg;i++){
    const a=ring*(seg+1)+i,b=a+seg+1;idx.push(a,a+1,b, a+1,b+1,b);}
  if(caps){ // bottom and top fans
    const bc=pos.length/3;pos.push(0,profile[0][1],0);
    for(let i=0;i<seg;i++)idx.push(bc,i+1,i);
    const tc=pos.length/3,off=(profile.length-1)*(seg+1);pos.push(0,profile[profile.length-1][1],0);
    for(let i=0;i<seg;i++)idx.push(tc,off+i,off+i+1);}
  return makeMesh(pos,idx,color);
}

// Midpoint subdivision (each triangle -> 4). Raises sculpt resolution.
export function subdivide(mesh){
  const p=mesh.positions,c=mesh.colors,pos=Array.from(p),col=Array.from(c),idx=[],cache=new Map();
  const mid=(a,b)=>{const key=a<b?a+'_'+b:b+'_'+a;
    if(cache.has(key))return cache.get(key);
    const i=pos.length/3;
    for(let k=0;k<3;k++){pos.push((p[a*3+k]+p[b*3+k])/2);col.push((c[a*3+k]+c[b*3+k])/2);}
    cache.set(key,i);return i;};
  for(let t=0;t<mesh.indices.length;t+=3){
    const [a,b,cc]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    const ab=mid(a,b),bc=mid(b,cc),ca=mid(cc,a);
    idx.push(a,ab,ca, ab,b,bc, ca,bc,cc, ab,bc,ca);}
  return {positions:new Float32Array(pos),colors:new Float32Array(col),indices:new Uint32Array(idx)};
}

// Extrude one triangle face along its normal. Returns new mesh.
export function extrudeFace(mesh,faceIndex,distance){
  const p=Array.from(mesh.positions),c=Array.from(mesh.colors),idx=Array.from(mesh.indices);
  const tri=[idx[faceIndex*3],idx[faceIndex*3+1],idx[faceIndex*3+2]];
  const pa=tri.map(i=>[p[i*3],p[i*3+1],p[i*3+2]]);
  const n=V.norm(V.cross(V.sub(pa[1],pa[0]),V.sub(pa[2],pa[0])));
  const top=tri.map((vi,k)=>{const ni=p.length/3;
    p.push(pa[k][0]+n[0]*distance,pa[k][1]+n[1]*distance,pa[k][2]+n[2]*distance);
    c.push(c[vi*3],c[vi*3+1],c[vi*3+2]);return ni;});
  idx[faceIndex*3]=top[0];idx[faceIndex*3+1]=top[1];idx[faceIndex*3+2]=top[2];
  for(let e=0;e<3;e++){const a=tri[e],b=tri[(e+1)%3],ta=top[e],tb=top[(e+1)%3];
    idx.push(a,b,tb, a,tb,ta);}
  return {positions:new Float32Array(p),colors:new Float32Array(c),indices:new Uint32Array(idx)};
}

// Face bevel subset: inset the face toward its centroid, then raise it.
// Produces a chamfered plateau. Not a general edge bevel; stated in README.
export function bevelFace(mesh,faceIndex,inset=0.25,height=0.15){
  const p=Array.from(mesh.positions),c=Array.from(mesh.colors),idx=Array.from(mesh.indices);
  const tri=[idx[faceIndex*3],idx[faceIndex*3+1],idx[faceIndex*3+2]];
  const pa=tri.map(i=>[p[i*3],p[i*3+1],p[i*3+2]]);
  const cen=V.scale(V.add(V.add(pa[0],pa[1]),pa[2]),1/3);
  const n=V.norm(V.cross(V.sub(pa[1],pa[0]),V.sub(pa[2],pa[0])));
  const top=tri.map((vi,k)=>{const ni=p.length/3;
    const q=V.lerp(pa[k],cen,inset);
    p.push(q[0]+n[0]*height,q[1]+n[1]*height,q[2]+n[2]*height);
    c.push(c[vi*3],c[vi*3+1],c[vi*3+2]);return ni;});
  idx[faceIndex*3]=top[0];idx[faceIndex*3+1]=top[1];idx[faceIndex*3+2]=top[2];
  for(let e=0;e<3;e++){const a=tri[e],b=tri[(e+1)%3],ta=top[e],tb=top[(e+1)%3];
    idx.push(a,b,tb, a,tb,ta);}
  return {positions:new Float32Array(p),colors:new Float32Array(c),indices:new Uint32Array(idx)};
}

// Sculpt brushes. center/radius in mesh-local space. Mutates mesh in place.
export function sculpt(mesh,brush,center,radius,strength){
  const p=mesh.positions,n=computeNormals(mesh);
  const falloff=d=>{const t=Math.max(0,1-d/radius);return t*t*(3-2*t);};
  if(brush==='smooth'){
    const adj=new Map();
    for(let t=0;t<mesh.indices.length;t+=3){const tri=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
      for(let e=0;e<3;e++){const a=tri[e],b=tri[(e+1)%3];
        if(!adj.has(a))adj.set(a,new Set());adj.get(a).add(b);}}
    const orig=new Float32Array(p);
    for(let i=0;i<p.length/3;i++){
      const d=V.len(V.sub([orig[i*3],orig[i*3+1],orig[i*3+2]],center));
      if(d>radius||!adj.has(i))continue;
      const nb=[...adj.get(i)];let avg=[0,0,0];
      for(const j of nb)avg=V.add(avg,[orig[j*3],orig[j*3+1],orig[j*3+2]]);
      avg=V.scale(avg,1/nb.length);
      const w=falloff(d)*Math.min(1,strength);
      for(let k=0;k<3;k++)p[i*3+k]+=(avg[k]-orig[i*3+k])*w;}
    return mesh;
  }
  // flatten plane: through center, normal = average normal near center
  let planeN=[0,1,0];
  if(brush==='flatten'){let acc=[0,0,0];
    for(let i=0;i<p.length/3;i++){const d=V.len(V.sub([p[i*3],p[i*3+1],p[i*3+2]],center));
      if(d<radius)acc=V.add(acc,[n[i*3],n[i*3+1],n[i*3+2]]);}
    if(V.len(acc)>0)planeN=V.norm(acc);}
  for(let i=0;i<p.length/3;i++){
    const v=[p[i*3],p[i*3+1],p[i*3+2]],d=V.len(V.sub(v,center));
    if(d>radius)continue;
    const w=falloff(d)*strength,nv=[n[i*3],n[i*3+1],n[i*3+2]];
    if(brush==='draw'||brush==='inflate'){
      for(let k=0;k<3;k++)p[i*3+k]+=nv[k]*w;
    }else if(brush==='flatten'){
      const dist=V.dot(V.sub(v,center),planeN);
      for(let k=0;k<3;k++)p[i*3+k]-=planeN[k]*dist*Math.min(1,w);
    }
  }
  return mesh;
}

export function vertexPaint(mesh,center,radius,color,strength=1){
  const p=mesh.positions,c=mesh.colors;
  for(let i=0;i<p.length/3;i++){
    const d=V.len(V.sub([p[i*3],p[i*3+1],p[i*3+2]],center));
    if(d>radius)continue;
    const t=Math.max(0,1-d/radius),w=t*t*(3-2*t)*Math.min(1,strength);
    for(let k=0;k<3;k++)c[i*3+k]+=(color[k]-c[i*3+k])*w;}
  return mesh;
}

// Ray vs mesh (Moller-Trumbore). Returns {faceIndex, point, distance} or null.
export function raycastMesh(mesh,origin,dir){
  const p=mesh.positions;let best=null;
  for(let t=0;t<mesh.indices.length;t+=3){
    const [a,b,c]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    const pa=[p[a*3],p[a*3+1],p[a*3+2]],pb=[p[b*3],p[b*3+1],p[b*3+2]],pc=[p[c*3],p[c*3+1],p[c*3+2]];
    const e1=V.sub(pb,pa),e2=V.sub(pc,pa),h=V.cross(dir,e2),det=V.dot(e1,h);
    if(Math.abs(det)<1e-9)continue;
    const inv=1/det,s=V.sub(origin,pa),u=inv*V.dot(s,h);
    if(u<0||u>1)continue;
    const q=V.cross(s,e1),v=inv*V.dot(dir,q);
    if(v<0||u+v>1)continue;
    const dist=inv*V.dot(e2,q);
    if(dist>1e-6&&(!best||dist<best.distance))
      best={faceIndex:t/3,point:V.add(origin,V.scale(dir,dist)),distance:dist};
  }
  return best;
}
