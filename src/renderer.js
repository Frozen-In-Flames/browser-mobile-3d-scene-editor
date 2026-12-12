// WebGL2 renderer: lambert shading, vertex colors, grid, wireframe/solid/rendered.
import { matPerspective, matLookAt, matMul, matTRS, matNormal, V } from './math.js';
import { computeNormals } from './mesh.js';
import { sampleTransform } from './scene.js';

const VS=`#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor; layout(location=3) in vec2 aUv;
uniform mat4 uMVP; uniform mat4 uModel; uniform mat4 uNormalMat;
out vec3 vNormal; out vec3 vColor; out vec3 vWorld; out vec2 vUv;
void main(){ vec4 w=uModel*vec4(aPos,1.0); vWorld=w.xyz;
  vNormal=normalize(mat3(uNormalMat)*aNormal); vColor=aColor; vUv=aUv;
  gl_Position=uMVP*vec4(aPos,1.0); }`;
const FS=`#version 300 es
precision highp float;
in vec3 vNormal; in vec3 vColor; in vec3 vWorld; in vec2 vUv;
uniform vec3 uBaseColor; uniform vec3 uCamPos; uniform vec3 uLightPos;
uniform float uLightIntensity; uniform int uMode; // 0 solid 1 rendered 2 flat 3 uv-checker
out vec4 frag;
void main(){
  vec3 base=vColor*uBaseColor*1.25;
  if(uMode==3){ // UV checker: distortion and seams read at a glance
    vec2 g=floor(vUv*8.0);
    float chk=mod(g.x+g.y,2.0);
    vec3 c=mix(vec3(0.92,0.92,0.95),vec3(0.15,0.35,0.85),chk);
    vec2 f=abs(fract(vUv*8.0)-0.5);
    if(max(f.x,f.y)>0.46)c=vec3(0.9,0.25,0.2);
    frag=vec4(c,1.0); return; }
  if(uMode==2){ frag=vec4(base,1.0); return; }
  vec3 N=normalize(vNormal); if(!gl_FrontFacing) N=-N;
  vec3 L=normalize(uLightPos-vWorld);
  float diff=max(dot(N,L),0.0);
  vec3 Vv=normalize(uCamPos-vWorld);
  float spec=pow(max(dot(reflect(-L,N),Vv),0.0),48.0)*(uMode==1?0.55:0.18);
  float amb=uMode==1?0.22:0.38;
  float rim=uMode==1?pow(1.0-max(dot(N,Vv),0.0),3.0)*0.35:0.0;
  vec3 col=base*(amb+diff*uLightIntensity)+spec+rim*vec3(0.7,0.85,1.0);
  frag=vec4(col,1.0); }`;
const LINE_VS=`#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uMVP;
void main(){ gl_Position=uMVP*vec4(aPos,1.0); }`;
const LINE_FS=`#version 300 es
precision highp float; uniform vec4 uColor; out vec4 frag;
void main(){ frag=uColor; }`;

function program(gl,vs,fs){
  const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;};
  const p=gl.createProgram();
  gl.attachShader(p,compile(gl.VERTEX_SHADER,vs));gl.attachShader(p,compile(gl.FRAGMENT_SHADER,fs));
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export class Renderer{
  constructor(canvas){
    this.canvas=canvas;
    const gl=canvas.getContext('webgl2',{antialias:true});
    if(!gl)throw new Error('WebGL2 not available');
    this.gl=gl;this.prog=program(gl,VS,FS);this.lineProg=program(gl,LINE_VS,LINE_FS);
    this.cache=new WeakMap();
    this.camera={target:[0,0.8,0],azimuth:0.7,elevation:0.45,distance:9};
    this.mode='solid'; // solid | rendered | wireframe
  }
  camPos(){const c=this.camera;
    return [c.target[0]+c.distance*Math.cos(c.elevation)*Math.sin(c.azimuth),
            c.target[1]+c.distance*Math.sin(c.elevation),
            c.target[2]+c.distance*Math.cos(c.elevation)*Math.cos(c.azimuth)];}
  viewProj(){
    const aspect=this.canvas.width/Math.max(1,this.canvas.height);
    const proj=matPerspective(50*Math.PI/180,aspect,0.05,500);
    const view=matLookAt(this.camPos(),this.camera.target,[0,1,0]);
    return {proj,view,vp:matMul(proj,view)};
  }
  resize(){
    const dpr=Math.min(window.devicePixelRatio||1,2);
    const w=this.canvas.clientWidth*dpr,h=this.canvas.clientHeight*dpr;
    if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
  }
  buffers(mesh){
    let entry=this.cache.get(mesh);
    const gl=this.gl;
    if(!entry||entry.version!==mesh._version){
      if(entry)for(const b of entry.buffers)gl.deleteBuffer(b);
      const mk=(data)=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);return b;};
      const pos=mk(mesh.positions),nor=mk(computeNormals(mesh)),col=mk(mesh.colors);
      const uv=mk(mesh.uvs&&mesh.uvs.length===mesh.positions.length/3*2
        ? mesh.uvs : new Float32Array(mesh.positions.length/3*2));
      const idx=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.DYNAMIC_DRAW);
      // wireframe line indices
      const lines=new Uint32Array(mesh.indices.length*2);
      for(let t=0,i=0;t<mesh.indices.length;t+=3){
        const [a,b,c]=[mesh.indices[t],mesh.indices[t+1],mesh.indices[t+2]];
        lines.set([a,b,b,c,c,a],i);i+=6;}
      const lineIdx=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,lineIdx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,lines,gl.DYNAMIC_DRAW);
      entry={buffers:[pos,nor,col,uv,idx,lineIdx],pos,nor,col,uv,idx,lineIdx,
        count:mesh.indices.length,lineCount:lines.length,version:mesh._version};
      this.cache.set(mesh,entry);
    }
    return entry;
  }
  draw(scene,selectedId,time=0){
    this.resize();
    const gl=this.gl;
    gl.viewport(0,0,this.canvas.width,this.canvas.height);
    if(this.mode==='rendered')gl.clearColor(0.05,0.06,0.10,1);else gl.clearColor(0.13,0.14,0.16,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const {vp}=this.viewProj();
    this.drawGrid(vp);
    const light=scene.objects.find(o=>o.type==='light');
    const lightPos=light?sampleTransform(light,time).position:[5,8,4];
    const lightI=light?light.lightIntensity:1;
    gl.useProgram(this.prog);
    const u=n=>gl.getUniformLocation(this.prog,n);
    gl.uniform3fv(u('uCamPos'),this.camPos());
    gl.uniform3fv(u('uLightPos'),lightPos);
    gl.uniform1f(u('uLightIntensity'),lightI);
    gl.uniform1i(u('uMode'),this.mode==='rendered'?1:this.mode==='wireframe'?2:this.mode==='uvcheck'?3:0);
    for(const obj of scene.objects){
      if(obj.type!=='mesh'||!obj.mesh||!obj.visible)continue;
      const tr=sampleTransform(obj,time);
      const model=matTRS(tr.position,tr.rotation,tr.scale);
      gl.uniformMatrix4fv(u('uMVP'),false,matMul(vp,model));
      gl.uniformMatrix4fv(u('uModel'),false,model);
      gl.uniformMatrix4fv(u('uNormalMat'),false,matNormal(model));
      const sel=obj.id===selectedId;
      gl.uniform3fv(u('uBaseColor'),sel?[1.15,0.95,0.75]:obj.color);
      const b=this.buffers(obj.mesh);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.pos);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.nor);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.col);gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.uv);gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,2,gl.FLOAT,false,0,0);
      if(this.mode==='wireframe'){
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b.lineIdx);
        gl.drawElements(gl.LINES,b.lineCount,gl.UNSIGNED_INT,0);
      }else{
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b.idx);
        gl.drawElements(gl.TRIANGLES,b.count,gl.UNSIGNED_INT,0);
        if(sel){ // selection outline pass
          gl.uniform1i(u('uMode'),2);gl.uniform3fv(u('uBaseColor'),[1.6,1.1,0.2]);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b.lineIdx);
          gl.drawElements(gl.LINES,b.lineCount,gl.UNSIGNED_INT,0);
          gl.uniform1i(u('uMode'),this.mode==='rendered'?1:0);
        }
      }
    }
    this.drawBones(scene,vp);
    this.drawGizmo(scene,selectedId,vp,time);
  }
  drawGrid(vp){
    const gl=this.gl;
    if(!this.gridBuf){
      const pts=[];const N=10;
      for(let i=-N;i<=N;i++){pts.push(i,0,-N, i,0,N, -N,0,i, N,0,i);}
      this.gridBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.gridBuf);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(pts),gl.STATIC_DRAW);
      this.gridCount=pts.length/3;
    }
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg,'uMVP'),false,vp);
    gl.uniform4fv(gl.getUniformLocation(this.lineProg,'uColor'),[0.32,0.34,0.38,1]);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.gridBuf);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
    gl.disableVertexAttribArray(1);gl.disableVertexAttribArray(2);gl.disableVertexAttribArray(3);
    gl.drawArrays(gl.LINES,0,this.gridCount);
  }
  drawBones(scene,vp){
    const gl=this.gl;
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg,'uMVP'),false,vp);
    gl.disable(gl.DEPTH_TEST);
    for(const obj of scene.objects){
      if(!obj.armature||!obj.visible)continue;
      const pts=[];
      for(const b of obj.armature.bones){
        const h=[b.head[0]+obj.position[0],b.head[1]+obj.position[1],b.head[2]+obj.position[2]];
        const t=[b.tail[0]+obj.position[0],b.tail[1]+obj.position[1],b.tail[2]+obj.position[2]];
        pts.push(...h,...t);
      }
      const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(pts),gl.STREAM_DRAW);
      gl.uniform4fv(gl.getUniformLocation(this.lineProg,'uColor'),[1,0.85,0.3,1]);
      gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
      gl.drawArrays(gl.LINES,0,pts.length/3);gl.deleteBuffer(buf);
    }
    gl.enable(gl.DEPTH_TEST);
  }
  drawGizmo(scene,selectedId,vp,time){
    const obj=scene.objects.find(o=>o.id===selectedId);
    if(!obj)return;
    const gl=this.gl,tr=sampleTransform(obj,time),o=tr.position,L=1.4;
    const axes=[[[1,0,0],[1,0.25,0.25,1]],[[0,1,0],[0.3,1,0.3,1]],[[0,0,1],[0.3,0.5,1,1]]];
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg,'uMVP'),false,vp);
    gl.disable(gl.DEPTH_TEST);
    for(const [dir,color] of axes){
      const pts=new Float32Array([...o,o[0]+dir[0]*L,o[1]+dir[1]*L,o[2]+dir[2]*L]);
      const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.bufferData(gl.ARRAY_BUFFER,pts,gl.STREAM_DRAW);
      gl.uniform4fv(gl.getUniformLocation(this.lineProg,'uColor'),color);
      gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
      gl.lineWidth(3);gl.drawArrays(gl.LINES,0,2);gl.deleteBuffer(buf);
    }
    gl.enable(gl.DEPTH_TEST);
  }
  // Screen point -> world ray
  ray(ndcX,ndcY){
    const {proj,view}=this.viewProj();
    const invVP=invert(matMul(proj,view));
    const near=applyH(invVP,[ndcX,ndcY,-1]),far=applyH(invVP,[ndcX,ndcY,1]);
    return {origin:near,dir:V.norm(V.sub(far,near))};
  }
}
function applyH(m,p){const w=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  return [(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/w,
          (m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/w,
          (m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14])/w];}
function invert(m){
  const a=Array.from(m),inv=new Float32Array(16);
  inv[0]=a[5]*a[10]*a[15]-a[5]*a[11]*a[14]-a[9]*a[6]*a[15]+a[9]*a[7]*a[14]+a[13]*a[6]*a[11]-a[13]*a[7]*a[10];
  inv[4]=-a[4]*a[10]*a[15]+a[4]*a[11]*a[14]+a[8]*a[6]*a[15]-a[8]*a[7]*a[14]-a[12]*a[6]*a[11]+a[12]*a[7]*a[10];
  inv[8]=a[4]*a[9]*a[15]-a[4]*a[11]*a[13]-a[8]*a[5]*a[15]+a[8]*a[7]*a[13]+a[12]*a[5]*a[11]-a[12]*a[7]*a[9];
  inv[12]=-a[4]*a[9]*a[14]+a[4]*a[10]*a[13]+a[8]*a[5]*a[14]-a[8]*a[6]*a[13]-a[12]*a[5]*a[10]+a[12]*a[6]*a[9];
  inv[1]=-a[1]*a[10]*a[15]+a[1]*a[11]*a[14]+a[9]*a[2]*a[15]-a[9]*a[3]*a[14]-a[13]*a[2]*a[11]+a[13]*a[3]*a[10];
  inv[5]=a[0]*a[10]*a[15]-a[0]*a[11]*a[14]-a[8]*a[2]*a[15]+a[8]*a[3]*a[14]+a[12]*a[2]*a[11]-a[12]*a[3]*a[10];
  inv[9]=-a[0]*a[9]*a[15]+a[0]*a[11]*a[13]+a[8]*a[1]*a[15]-a[8]*a[3]*a[13]-a[12]*a[1]*a[11]+a[12]*a[3]*a[9];
  inv[13]=a[0]*a[9]*a[14]-a[0]*a[10]*a[13]-a[8]*a[1]*a[14]+a[8]*a[2]*a[13]+a[12]*a[1]*a[10]-a[12]*a[2]*a[9];
  inv[2]=a[1]*a[6]*a[15]-a[1]*a[7]*a[14]-a[5]*a[2]*a[15]+a[5]*a[3]*a[14]+a[13]*a[2]*a[7]-a[13]*a[3]*a[6];
  inv[6]=-a[0]*a[6]*a[15]+a[0]*a[7]*a[14]+a[4]*a[2]*a[15]-a[4]*a[3]*a[14]-a[12]*a[2]*a[7]+a[12]*a[3]*a[6];
  inv[10]=a[0]*a[5]*a[15]-a[0]*a[7]*a[13]-a[4]*a[1]*a[15]+a[4]*a[3]*a[13]+a[12]*a[1]*a[7]-a[12]*a[3]*a[5];
  inv[14]=-a[0]*a[5]*a[14]+a[0]*a[6]*a[13]+a[4]*a[1]*a[14]-a[4]*a[2]*a[13]-a[12]*a[1]*a[6]+a[12]*a[2]*a[5];
  inv[3]=-a[1]*a[6]*a[11]+a[1]*a[7]*a[10]+a[5]*a[2]*a[11]-a[5]*a[3]*a[10]-a[9]*a[2]*a[7]+a[9]*a[3]*a[6];
  inv[7]=a[0]*a[6]*a[11]-a[0]*a[7]*a[10]-a[4]*a[2]*a[11]+a[4]*a[3]*a[10]+a[8]*a[2]*a[7]-a[8]*a[3]*a[6];
  inv[11]=-a[0]*a[5]*a[11]+a[0]*a[7]*a[9]+a[4]*a[1]*a[11]-a[4]*a[3]*a[9]-a[8]*a[1]*a[7]+a[8]*a[3]*a[5];
  inv[15]=a[0]*a[5]*a[10]-a[0]*a[6]*a[9]-a[4]*a[1]*a[10]+a[4]*a[2]*a[9]+a[8]*a[1]*a[6]-a[8]*a[2]*a[5];
  let det=a[0]*inv[0]+a[1]*inv[4]+a[2]*inv[8]+a[3]*inv[12];
  det=det?1/det:0;
  for(let i=0;i<16;i++)inv[i]*=det;
  return inv;
}
