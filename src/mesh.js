// Mesh core: primitives, editing operators, sculpt brushes, vertex paint, UVs.
// Mesh = { positions, colors, indices, uvs } as typed arrays. uvs are per-vertex
// texture coordinates in [0,1] space; every operator preserves or interpolates
// them so UV work survives editing, export, and round-trips.
import { V } from './math.js';

export function makeMesh(positions, indices, color=[0.8,0.8,0.85], uvs=null){
  const n=positions.length/3, colors=new Float32Array(n*3);
  for(let i=0;i<n;i++)colors.set(color,i*3);
  const mesh={ positions:new Float32Array(positions), colors,
    indices:new Uint32Array(indices),
    uvs:uvs?new Float32Array(uvs):new Float32Array(n*2) };
  if(!uvs)unwrapBox(mesh);
  return mesh;
}
export function cloneMesh(mesh){
  return { positions:new Float32Array(mesh.positions),
    colors:new Float32Array(mesh.colors), indices:new Uint32Array(mesh.indices),
    uvs:new Float32Array(mesh.uvs||new Float32Array(mesh.positions.length/3*2)) };
}
// Box projection unwrap: each triangle projects onto its dominant axis plane,
// normalized to the mesh bounds. Fast, seam-full, good enough for game props
// and checker-texture review; stated honestly in the README.
export function unwrapBox(mesh){
  const b=meshBounds(mesh), size=b.size.map(v=>v||1), p=mesh.positions;
  if(!mesh.uvs||mesh.uvs.length!==p.length/3*2)mesh.uvs=new Float32Array(p.length/3*2);
  const axes=[[1,2],[0,2],[0,1]];
  for(let t=0;t<mesh.indices.length;t+=3){
    const tri=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    const pa=tri.map(i=>[p[i*3],p[i*3+1],p[i*3+2]]);
    const n=V.cross(V.sub(pa[1],pa[0]),V.sub(pa[2],pa[0]));
    const dom=[Math.abs(n[0]),Math.abs(n[1]),Math.abs(n[2])].indexOf(
      Math.max(Math.abs(n[0]),Math.abs(n[1]),Math.abs(n[2])));
    const [u,v]=axes[dom];
    for(const i of tri){
      mesh.uvs[i*2]=(p[i*3+u]-b.min[u])/size[u];
      mesh.uvs[i*2+1]=(p[i*3+v]-b.min[v])/size[v];
    }
  }
  return mesh;
}
// Planar unwrap along one axis (0=X,1=Y,2=Z view direction).
export function unwrapPlanar(mesh,axis=2){
  const b=meshBounds(mesh), size=b.size.map(v=>v||1), p=mesh.positions;
  if(!mesh.uvs||mesh.uvs.length!==p.length/3*2)mesh.uvs=new Float32Array(p.length/3*2);
  const [u,v]=[[1,2],[0,2],[0,1]][axis];
  for(let i=0;i<p.length/3;i++){
    mesh.uvs[i*2]=(p[i*3+u]-b.min[u])/size[u];
    mesh.uvs[i*2+1]=(p[i*3+v]-b.min[v])/size[v];
  }
  return mesh;
}
export function transformUVs(mesh,{scale=1,rotate=0,offset=[0,0]}={}){
  const c=Math.cos(rotate),s=Math.sin(rotate);
  for(let i=0;i<mesh.uvs.length;i+=2){
    const x=(mesh.uvs[i]-0.5)*scale,y=(mesh.uvs[i+1]-0.5)*scale;
    mesh.uvs[i]=x*c-y*s+0.5+offset[0];
    mesh.uvs[i+1]=x*s+y*c+0.5+offset[1];
  }
  return mesh;
}
export function uvStats(mesh){
  let mn=[1e9,1e9],mx=[-1e9,-1e9],area=0;
  for(let i=0;i<mesh.uvs.length;i+=2)for(let k=0;k<2;k++){
    mn[k]=Math.min(mn[k],mesh.uvs[i+k]);mx[k]=Math.max(mx[k],mesh.uvs[i+k]);}
  for(let t=0;t<mesh.indices.length;t+=3){
    const [a,b,c]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    area+=Math.abs((mesh.uvs[b*2]-mesh.uvs[a*2])*(mesh.uvs[c*2+1]-mesh.uvs[a*2+1])-
      (mesh.uvs[c*2]-mesh.uvs[a*2])*(mesh.uvs[b*2+1]-mesh.uvs[a*2+1]))/2;
  }
  return {min:mn,max:mx,uvArea:area};
}
// Merge transformed, recolored copies of meshes into one mesh (asset library).
export function mergeMeshes(parts){
  let vcount=0,icount=0;
  for(const part of parts){vcount+=part.mesh.positions.length/3;icount+=part.mesh.indices.length;}
  const positions=new Float32Array(vcount*3),colors=new Float32Array(vcount*3),
    uvs=new Float32Array(vcount*2),indices=new Uint32Array(icount);
  let vo=0,io=0;
  for(const {mesh,offset=[0,0,0],scale=1,scaleXYZ=null,color=null,rotateY=0} of parts){
    const c=Math.cos(rotateY),s=Math.sin(rotateY),p=mesh.positions;
    for(let i=0;i<p.length/3;i++){
      const sx=scaleXYZ?scaleXYZ[0]:scale,sy=scaleXYZ?scaleXYZ[1]:scale,
        sz=scaleXYZ?scaleXYZ[2]:scale;
      const x=p[i*3]*sx,z=p[i*3+2]*sz;
      positions[(vo+i)*3]=x*c+z*s+offset[0];
      positions[(vo+i)*3+1]=p[i*3+1]*sy+offset[1];
      positions[(vo+i)*3+2]=-x*s+z*c+offset[2];
      const col=color||[mesh.colors[i*3],mesh.colors[i*3+1],mesh.colors[i*3+2]];
      colors.set(col,(vo+i)*3);
      if(mesh.uvs)uvs.set([mesh.uvs[i*2],mesh.uvs[i*2+1]],(vo+i)*2);
    }
    for(let i=0;i<mesh.indices.length;i++)indices[io+i]=mesh.indices[i]+vo;
    vo+=p.length/3;io+=mesh.indices.length;
  }
  return {positions,colors,uvs,indices};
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

function quadMesh(corners, quads, color){ // flat verts per quad, full 0..1 UV per face
  const pos=[],idx=[],uvs=[];
  for(const q of quads){const base=pos.length/3;
    for(const ci of q)pos.push(...corners[ci]);
    uvs.push(0,0, 1,0, 1,1, 0,1);
    idx.push(base,base+1,base+2, base,base+2,base+3);}
  return makeMesh(pos,idx,color,uvs);
}
export const Primitives = {
  cube(size=2,color){const s=size/2;
    const c=[[-s,-s,-s],[s,-s,-s],[s,s,-s],[-s,s,-s],[-s,-s,s],[s,-s,s],[s,s,s],[-s,s,s]];
    return quadMesh(c,[[4,5,6,7],[1,0,3,2],[0,4,7,3],[5,1,2,6],[7,6,2,3],[0,1,5,4]],color);},
  plane(size=2,color){const s=size/2;
    return quadMesh([[-s,0,-s],[s,0,-s],[s,0,s],[-s,0,s]],[[0,2,1,3].length?[3,2,1,0]:[]],color);},
  sphere(radius=1,widthSeg=24,heightSeg=16,color){
    const pos=[],idx=[],uvs=[];
    for(let y=0;y<=heightSeg;y++){const phi=y/heightSeg*Math.PI;
      for(let x=0;x<=widthSeg;x++){const th=x/widthSeg*Math.PI*2;
        pos.push(radius*Math.sin(phi)*Math.cos(th),radius*Math.cos(phi),radius*Math.sin(phi)*Math.sin(th));
        uvs.push(x/widthSeg,1-y/heightSeg);}}
    for(let y=0;y<heightSeg;y++)for(let x=0;x<widthSeg;x++){
      const a=y*(widthSeg+1)+x,b=a+widthSeg+1;idx.push(a,b,a+1, b,b+1,a+1);}
    return makeMesh(pos,idx,color,uvs);},
  cylinder(radius=1,height=2,seg=24,color){return lathe([[radius,-height/2],[radius,height/2]],seg,true,color);},
  cone(radius=1,height=2,seg=24,color){return lathe([[radius,-height/2],[0.0001,height/2]],seg,true,color);},
  torus(radius=1,tube=0.35,radial=28,tubular=14,color){
    const pos=[],idx=[],uvs=[];
    for(let i=0;i<=radial;i++){const u=i/radial*Math.PI*2;
      for(let j=0;j<=tubular;j++){const v=j/tubular*Math.PI*2;
        const r=radius+tube*Math.cos(v);
        pos.push(r*Math.cos(u),tube*Math.sin(v),r*Math.sin(u));
        uvs.push(i/radial,j/tubular);}}
    for(let i=0;i<radial;i++)for(let j=0;j<tubular;j++){
      const a=i*(tubular+1)+j,b=a+tubular+1;idx.push(a,b,a+1, b,b+1,a+1);}
    return makeMesh(pos,idx,color,uvs);},
};
function lathe(profile,seg,caps,color){
  const pos=[],idx=[],uvs=[];
  profile.forEach(([r,y],ring)=>{for(let i=0;i<=seg;i++){const t=i/seg*Math.PI*2;
    pos.push(r*Math.cos(t),y,r*Math.sin(t));
    uvs.push(i/seg,profile.length>1?ring/(profile.length-1):0);}});
  for(let ring=0;ring<profile.length-1;ring++)for(let i=0;i<seg;i++){
    const a=ring*(seg+1)+i,b=a+seg+1;idx.push(a,a+1,b, a+1,b+1,b);}
  if(caps){ // bottom and top fans
    const bc=pos.length/3;pos.push(0,profile[0][1],0);uvs.push(0.5,0);
    for(let i=0;i<seg;i++)idx.push(bc,i+1,i);
    const tc=pos.length/3,off=(profile.length-1)*(seg+1);pos.push(0,profile[profile.length-1][1],0);uvs.push(0.5,1);
    for(let i=0;i<seg;i++)idx.push(tc,off+i,off+i+1);}
  return makeMesh(pos,idx,color,uvs);
}

// Midpoint subdivision (each triangle -> 4). Raises sculpt resolution.
export function subdivide(mesh){
  const p=mesh.positions,c=mesh.colors,uv=mesh.uvs||new Float32Array(p.length/3*2);
  const pos=Array.from(p),col=Array.from(c),uvs=Array.from(uv),idx=[],cache=new Map();
  const mid=(a,b)=>{const key=a<b?a+'_'+b:b+'_'+a;
    if(cache.has(key))return cache.get(key);
    const i=pos.length/3;
    for(let k=0;k<3;k++){pos.push((p[a*3+k]+p[b*3+k])/2);col.push((c[a*3+k]+c[b*3+k])/2);}
    uvs.push((uv[a*2]+uv[b*2])/2,(uv[a*2+1]+uv[b*2+1])/2);
    cache.set(key,i);return i;};
  for(let t=0;t<mesh.indices.length;t+=3){
    const [a,b,cc]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
    const ab=mid(a,b),bc=mid(b,cc),ca=mid(cc,a);
    idx.push(a,ab,ca, ab,b,bc, ca,bc,cc, ab,bc,ca);}
  return {positions:new Float32Array(pos),colors:new Float32Array(col),uvs:new Float32Array(uvs),indices:new Uint32Array(idx)};
}

// Extrude one triangle face along its normal. Returns new mesh.
export function extrudeFace(mesh,faceIndex,distance){
  const p=Array.from(mesh.positions),c=Array.from(mesh.colors),idx=Array.from(mesh.indices);
  const uvs=Array.from(mesh.uvs||new Float32Array(mesh.positions.length/3*2));
  const tri=[idx[faceIndex*3],idx[faceIndex*3+1],idx[faceIndex*3+2]];
  const pa=tri.map(i=>[p[i*3],p[i*3+1],p[i*3+2]]);
  const n=V.norm(V.cross(V.sub(pa[1],pa[0]),V.sub(pa[2],pa[0])));
  const top=tri.map((vi,k)=>{const ni=p.length/3;
    p.push(pa[k][0]+n[0]*distance,pa[k][1]+n[1]*distance,pa[k][2]+n[2]*distance);
    c.push(c[vi*3],c[vi*3+1],c[vi*3+2]);uvs.push(uvs[vi*2],uvs[vi*2+1]);return ni;});
  idx[faceIndex*3]=top[0];idx[faceIndex*3+1]=top[1];idx[faceIndex*3+2]=top[2];
  for(let e=0;e<3;e++){const a=tri[e],b=tri[(e+1)%3],ta=top[e],tb=top[(e+1)%3];
    idx.push(a,b,tb, a,tb,ta);}
  return {positions:new Float32Array(p),colors:new Float32Array(c),uvs:new Float32Array(uvs),indices:new Uint32Array(idx)};
}

// Face bevel subset: inset the face toward its centroid, then raise it.
// Produces a chamfered plateau. Not a general edge bevel; stated in README.
export function bevelFace(mesh,faceIndex,inset=0.25,height=0.15){
  const p=Array.from(mesh.positions),c=Array.from(mesh.colors),idx=Array.from(mesh.indices);
  const uvs=Array.from(mesh.uvs||new Float32Array(mesh.positions.length/3*2));
  const tri=[idx[faceIndex*3],idx[faceIndex*3+1],idx[faceIndex*3+2]];
  const pa=tri.map(i=>[p[i*3],p[i*3+1],p[i*3+2]]);
  const cen=V.scale(V.add(V.add(pa[0],pa[1]),pa[2]),1/3);
  const n=V.norm(V.cross(V.sub(pa[1],pa[0]),V.sub(pa[2],pa[0])));
  const top=tri.map((vi,k)=>{const ni=p.length/3;
    const q=V.lerp(pa[k],cen,inset);
    p.push(q[0]+n[0]*height,q[1]+n[1]*height,q[2]+n[2]*height);
    c.push(c[vi*3],c[vi*3+1],c[vi*3+2]);uvs.push(uvs[vi*2],uvs[vi*2+1]);return ni;});
  idx[faceIndex*3]=top[0];idx[faceIndex*3+1]=top[1];idx[faceIndex*3+2]=top[2];
  for(let e=0;e<3;e++){const a=tri[e],b=tri[(e+1)%3],ta=top[e],tb=top[(e+1)%3];
    idx.push(a,b,tb, a,tb,ta);}
  return {positions:new Float32Array(p),colors:new Float32Array(c),uvs:new Float32Array(uvs),indices:new Uint32Array(idx)};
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
  if(mesh.indices.length/3>4000)return raycastBVH(mesh,origin,dir);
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

// Bounding volume hierarchy over triangles for fast picking on large meshes.
// Built lazily and cached on the mesh, keyed by mesh._version so edits rebuild.
export function buildBVH(mesh){
  const p=mesh.positions,idx=mesh.indices,tris=idx.length/3;
  const centroids=new Float32Array(tris*3),order=new Uint32Array(tris);
  const triMin=new Float32Array(tris*3),triMax=new Float32Array(tris*3);
  for(let t=0;t<tris;t++){order[t]=t;
    for(let k=0;k<3;k++){
      const a=p[idx[t*3]*3+k],b=p[idx[t*3+1]*3+k],c=p[idx[t*3+2]*3+k];
      centroids[t*3+k]=(a+b+c)/3;
      triMin[t*3+k]=Math.min(a,b,c);triMax[t*3+k]=Math.max(a,b,c);}}
  const nodes=[];
  // Median partition by centroid axis (quickselect), no full sorts.
  const partition=(start,end,axis)=>{
    const mid=(start+end)>>1;
    let lo=start,hi=end-1;
    while(lo<hi){
      const pivot=centroids[order[(lo+hi)>>1]*3+axis];
      let i=lo,j=hi;
      while(i<=j){
        while(centroids[order[i]*3+axis]<pivot)i++;
        while(centroids[order[j]*3+axis]>pivot)j--;
        if(i<=j){const tmp=order[i];order[i]=order[j];order[j]=tmp;i++;j--;}
      }
      if(mid<=j)hi=j;else if(mid>=i)lo=i;else break;
    }
    return mid;
  };
  const build=(start,end)=>{
    const node={min:[1e30,1e30,1e30],max:[-1e30,-1e30,-1e30],start,end,left:-1,right:-1};
    for(let i=start;i<end;i++){const t=order[i];
      for(let k=0;k<3;k++){
        if(triMin[t*3+k]<node.min[k])node.min[k]=triMin[t*3+k];
        if(triMax[t*3+k]>node.max[k])node.max[k]=triMax[t*3+k];}}
    const id=nodes.length;nodes.push(node);
    if(end-start<=16)return id;
    const ext=[0,1,2].map(k=>node.max[k]-node.min[k]);
    const axis=ext.indexOf(Math.max(...ext));
    const mid=partition(start,end,axis);
    if(mid<=start||mid>=end)return id;
    node.left=build(start,mid);node.right=build(mid,end);
    return id;
  };
  if(tris)build(0,tris);
  return {nodes,order,tris};
}
function rayBox(node,origin,invDir){
  let tmin=0,tmax=Infinity;
  for(let k=0;k<3;k++){
    const t1=(node.min[k]-origin[k])*invDir[k],t2=(node.max[k]-origin[k])*invDir[k];
    tmin=Math.max(tmin,Math.min(t1,t2));tmax=Math.min(tmax,Math.max(t1,t2));
    if(tmax<tmin)return false;
  }
  return true;
}
export function raycastBVH(mesh,origin,dir){
  if(!mesh._bvh||mesh._bvhVersion!==mesh._version){
    mesh._bvh=buildBVH(mesh);mesh._bvhVersion=mesh._version;}
  const {nodes,order}=mesh._bvh,p=mesh.positions,idx=mesh.indices;
  if(!nodes.length)return null;
  const invDir=dir.map(d=>1/(d||1e-12));
  let best=null;const stack=[0];
  while(stack.length){
    const node=nodes[stack.pop()];
    if(!rayBox(node,origin,invDir))continue;
    if(node.left>=0){stack.push(node.left,node.right);continue;}
    for(let i=node.start;i<node.end;i++){
      const t=order[i];
      const hit=rayTriangle(p,idx[t*3],idx[t*3+1],idx[t*3+2],origin,dir);
      if(hit&&(!best||hit.distance<best.distance))
        best={faceIndex:t,point:hit.point,distance:hit.distance};
    }
  }
  return best;
}
function rayTriangle(p,a,b,c,origin,dir){
  const pa=[p[a*3],p[a*3+1],p[a*3+2]],pb=[p[b*3],p[b*3+1],p[b*3+2]],pc=[p[c*3],p[c*3+1],p[c*3+2]];
  const e1=V.sub(pb,pa),e2=V.sub(pc,pa),h=V.cross(dir,e2),det=V.dot(e1,h);
  if(Math.abs(det)<1e-9)return null;
  const inv=1/det,s=V.sub(origin,pa),u=inv*V.dot(s,h);
  if(u<0||u>1)return null;
  const q=V.cross(s,e1),v=inv*V.dot(dir,q);
  if(v<0||u+v>1)return null;
  const dist=inv*V.dot(e2,q);
  if(dist<=1e-6)return null;
  return {point:V.add(origin,V.scale(dir,dist)),distance:dist};
}
