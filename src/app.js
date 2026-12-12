import { Renderer } from './renderer.js';
import { Primitives, sculpt, vertexPaint, extrudeFace, bevelFace, subdivide, raycastMesh } from './mesh.js';
import { makeScene, makeObject, duplicateObject, insertKeyframe, sampleTransform } from './scene.js';
import { exportGLB, importGLB } from './glb.js';
import { importOBJ, exportOBJ, importSTL, exportSTL } from './objstl.js';
import { parseBlend } from './blend.js';
import { exportBlenderScript } from './bpy.js';
import { matTRS, V } from './math.js';

const $=s=>document.querySelector(s);
const canvas=$('#gl'), renderer=new Renderer(canvas);
let scene=makeScene(), selectedId=null, mode='orbit', brush='draw';
let time=0, playing=false, lastFace=null;

function status(msg){$('#status').textContent=msg;$('#hud').textContent=msg;}
function selected(){return scene.objects.find(o=>o.id===selectedId)||null;}
function touch(mesh){mesh._version=(mesh._version||0)+1;}

function addObject(obj){scene.objects.push(obj);selectedId=obj.id;refreshOutliner();refreshTransform();return obj;}
function addPrimitive(kind){
  const colors={cube:[0.85,0.55,0.3],sphere:[0.35,0.6,0.95],cylinder:[0.4,0.85,0.55],
    cone:[0.9,0.4,0.45],torus:[0.65,0.45,0.95],plane:[0.6,0.62,0.68]};
  if(kind==='camera'||kind==='light'){
    const o=makeObject(kind==='camera'?'Camera':'Light',kind);
    o.position=kind==='camera'?[6,4,8]:[5,8,4];return addObject(o);
  }
  const mesh=kind==='plane'?Primitives.plane(4,colors[kind])
    :kind==='sphere'?Primitives.sphere(1,24,16,colors[kind])
    :kind==='cylinder'?Primitives.cylinder(1,2,24,colors[kind])
    :kind==='cone'?Primitives.cone(1,2,24,colors[kind])
    :kind==='torus'?Primitives.torus(1,0.35,28,14,colors[kind])
    :Primitives.cube(2,colors[kind]);
  const o=makeObject(kind[0].toUpperCase()+kind.slice(1),'mesh',mesh);
  o.color=[1,1,1]; // vertex colors carry the primitive color; material tint stays neutral
  o.position=[0,kind==='plane'?0:1,0];
  return addObject(o);
}
function loadDemo(){
  scene=makeScene();selectedId=null;
  const ground=addPrimitive('plane');ground.name='Ground';ground.collection='Stage';
  const cube=addPrimitive('cube');cube.name='Hero Cube';cube.position=[-1.6,1,0];
  insertKeyframe(cube,0);cube.position=[-1.6,2.2,0];cube.rotation=[0,Math.PI,0];
  insertKeyframe(cube,2);cube.position=[-1.6,1,0];cube.rotation=[0,Math.PI*2,0];
  insertKeyframe(cube,4);cube.position=[-1.6,1,0];cube.rotation=[0,0,0];
  const sphere=addPrimitive('sphere');sphere.name='Sculpt Sphere';
  sphere.mesh=subdivide(subdivide(sphere.mesh));touch(sphere.mesh);
  sphere.position=[1.6,1.1,0];
  const torus=addPrimitive('torus');torus.name='Ring';torus.position=[0,2.6,-1.2];
  torus.rotation=[Math.PI/2.4,0,0];
  addPrimitive('light');addPrimitive('camera');
  selectedId=sphere.id;refreshOutliner();refreshTransform();
  status('Demo scene loaded. Sculpt the sphere, play the timeline, export GLB.');
}
function refreshOutliner(){
  const ul=$('#outliner');ul.innerHTML='';
  for(const o of scene.objects){
    const li=document.createElement('li');
    if(o.id===selectedId)li.className='sel';
    li.innerHTML=`<span>${o.name}</span><span class="col">${o.collection} · ${o.type}</span>`;
    li.onclick=()=>{selectedId=o.id;refreshOutliner();refreshTransform();};
    ul.appendChild(li);
  }
}
const AXES=['X','Y','Z'];
function refreshTransform(){
  const wrap=$('#transform');wrap.innerHTML='';
  const o=selected();if(!o){wrap.textContent='Nothing selected.';return;}
  const groups=[['Position','position',-6,6,0.05],['Rotation','rotation',-Math.PI,Math.PI,0.02],
    ['Scale','scale',0.1,3,0.02]];
  for(const [label,key,min,max,step] of groups){
    const h=document.createElement('div');h.textContent=label;h.style.color='var(--muted)';wrap.appendChild(h);
    for(let i=0;i<3;i++){
      const row=document.createElement('div');row.className='sliderRow';
      row.innerHTML=`<span>${AXES[i]}</span>`;
      const input=document.createElement('input');
      input.type='range';input.min=min;input.max=max;input.step=step;input.value=o[key][i];
      const out=document.createElement('output');out.textContent=(+o[key][i]).toFixed(2);
      input.oninput=()=>{o[key][i]=+input.value;out.textContent=(+input.value).toFixed(2);};
      row.append(input,out);wrap.appendChild(row);
    }
  }
}

// Pointer interaction: orbit / pan / pinch / move / sculpt / paint / pick
const pointers=new Map();let lastPinch=0,downAt=0,downPos=null,moved=false;
function ndc(e){const r=canvas.getBoundingClientRect();
  return [((e.clientX-r.left)/r.width)*2-1,-(((e.clientY-r.top)/r.height)*2-1)];}
function pick(e){
  const [x,y]=ndc(e),ray=renderer.ray(x,y);let best=null;
  for(const o of scene.objects){
    if(o.type!=='mesh'||!o.mesh)continue;
    // transform ray into object local space (uniform-ish: inverse TRS via sampling axes)
    const tr=sampleTransform(o,time);
    const inv=inverseTRS(tr);
    const lo=applyMat(inv,ray.origin),ld=applyDir(inv,ray.dir);
    const hit=raycastMesh(o.mesh,lo,ld);
    if(hit&&(!best||hit.distance<best.hit.distance))best={obj:o,hit,localPoint:hit.point};
  }
  return best;
}
function inverseTRS({position,rotation,scale}){
  // Build inverse by composing inverse rotations in reverse order
  const [rx,ry,rz]=rotation;
  const rot=(axis,a)=>{const c=Math.cos(a),s=Math.sin(a);
    if(axis===0)return[1,0,0, 0,c,s, 0,-s,c];
    if(axis===1)return[c,0,-s, 0,1,0, s,0,c];
    return[c,s,0, -s,c,0, 0,0,1];};
  const mul=(A,B)=>{const o=new Array(9).fill(0);
    for(let r=0;r<3;r++)for(let c=0;c<3;c++)for(let k=0;k<3;k++)o[r*3+c]+=A[r*3+k]*B[k*3+c];return o;};
  // forward R = Rz*Ry*Rx (column-major matTRS equivalent); inverse = Rx^-1*Ry^-1*Rz^-1 in row form
  let R=mul(rot(0,-rx),mul(rot(1,-ry),rot(2,-rz)));
  // transpose to match row-vector application below
  const Rt=[R[0],R[3],R[6],R[1],R[4],R[7],R[2],R[5],R[8]];
  return {R:Rt,position,scale};
}
function applyMat(inv,p){
  const d=[(p[0]-inv.position[0])/inv.scale[0],(p[1]-inv.position[1])/inv.scale[1],(p[2]-inv.position[2])/inv.scale[2]];
  const R=inv.R;
  return [R[0]*d[0]+R[1]*d[1]+R[2]*d[2],R[3]*d[0]+R[4]*d[1]+R[5]*d[2],R[6]*d[0]+R[7]*d[1]+R[8]*d[2]];
}
function applyDir(inv,d){
  const s=[d[0]/inv.scale[0],d[1]/inv.scale[1],d[2]/inv.scale[2]],R=inv.R;
  return V.norm([R[0]*s[0]+R[1]*s[1]+R[2]*s[2],R[3]*s[0]+R[4]*s[1]+R[5]*s[2],R[6]*s[0]+R[7]*s[1]+R[8]*s[2]]);
}
canvas.addEventListener('pointerdown',e=>{
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  downAt=performance.now();downPos=[e.clientX,e.clientY];moved=false;
  if(mode==='sculpt'||mode==='paint')applyBrush(e);
});
canvas.addEventListener('pointermove',e=>{
  const prev=pointers.get(e.pointerId);if(!prev)return;
  const dx=e.clientX-prev.x,dy=e.clientY-prev.y;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(Math.hypot(e.clientX-downPos[0],e.clientY-downPos[1])>6)moved=true;
  const cam=renderer.camera;
  if(pointers.size===2){
    const pts=[...pointers.values()];
    const d=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    if(lastPinch)cam.distance=Math.max(2,Math.min(60,cam.distance*lastPinch/d));
    lastPinch=d;
    cam.target[0]-=dx*0.01;cam.target[1]+=dy*0.01;
    return;
  }
  if(mode==='orbit'){
    if(e.shiftKey||e.button===2){cam.target[0]-=dx*0.02;cam.target[1]+=dy*0.02;}
    else{cam.azimuth-=dx*0.008;cam.elevation=Math.max(-1.45,Math.min(1.45,cam.elevation+dy*0.008));}
  }else if(mode==='move'){
    const o=selected();if(!o)return;
    const right=[Math.cos(cam.azimuth),0,-Math.sin(cam.azimuth)];
    o.position=V.add(o.position,V.add(V.scale(right,dx*0.02),[0,-dy*0.02,0]));
    refreshTransform();
  }else if(mode==='sculpt'||mode==='paint'){
    applyBrush(e);
  }
});
canvas.addEventListener('pointerup',e=>{
  pointers.delete(e.pointerId);lastPinch=0;
  if(!moved&&performance.now()-downAt<400&&(mode==='orbit'||mode==='move')){
    const hit=pick(e);
    if(hit){selectedId=hit.obj.id;lastFace={objId:hit.obj.id,faceIndex:hit.hit.faceIndex};
      status(`Selected ${hit.obj.name}, face ${hit.hit.faceIndex}.`);}
    refreshOutliner();refreshTransform();
  }
});
canvas.addEventListener('wheel',e=>{e.preventDefault();
  renderer.camera.distance=Math.max(2,Math.min(60,renderer.camera.distance*(e.deltaY>0?1.1:0.9)));
},{passive:false});
canvas.addEventListener('contextmenu',e=>e.preventDefault());

function applyBrush(e){
  const hit=pick(e);if(!hit)return;
  selectedId=hit.obj.id;
  const radius=+$('#brushRadius').value,strength=+$('#brushStrength').value;
  if(mode==='sculpt')sculpt(hit.obj.mesh,brush,hit.localPoint,radius,strength);
  else{const hex=$('#paintColor').value;
    const c=[parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255];
    vertexPaint(hit.obj.mesh,hit.localPoint,radius,c,0.7);}
  touch(hit.obj.mesh);refreshOutliner();
}

// UI wiring
document.querySelectorAll('button.mode').forEach(b=>b.onclick=()=>{
  mode=b.dataset.mode;
  document.querySelectorAll('button.mode').forEach(x=>x.classList.toggle('active',x===b));
  status({orbit:'Orbit mode. Drag to orbit, tap to select.',move:'Move mode. Drag to move selected object.',
    sculpt:'Sculpt mode. Drag on a mesh to apply the brush.',paint:'Paint mode. Drag on a mesh to paint vertices.'}[mode]);
});
$('#shading').onchange=e=>{renderer.mode=e.target.value;};
$('#addRow').addEventListener('click',e=>{if(e.target.dataset.add)addPrimitive(e.target.dataset.add);});
$('#dupBtn').onclick=()=>{const o=selected();if(o){duplicateObject(scene,o);refreshOutliner();}};
$('#delBtn').onclick=()=>{const o=selected();if(o){scene.objects=scene.objects.filter(x=>x!==o);
  selectedId=null;refreshOutliner();refreshTransform();}};
$('#applyColor').onclick=()=>{const o=selected();if(!o)return;const hex=$('#matColor').value;
  o.color=[parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255];};
$('#brushRow').addEventListener('click',e=>{if(!e.target.dataset.brush)return;brush=e.target.dataset.brush;
  document.querySelectorAll('#brushRow button').forEach(x=>x.classList.toggle('active',x===e.target));});
for(const id of ['brushRadius','brushStrength'])
  $('#'+id).oninput=e=>{$('#'+id+'Out').textContent=(+e.target.value).toFixed(2);};
function faceOp(op,label){
  const o=selected();
  if(!o||!o.mesh){status('Select a mesh object first.');return;}
  const face=lastFace&&lastFace.objId===o.id?lastFace.faceIndex:0;
  o.mesh=op(o.mesh,face);touch(o.mesh);
  status(`${label} applied to ${o.name} face ${face}. Vertices: ${o.mesh.positions.length/3}.`);
}
$('#extrudeBtn').onclick=()=>faceOp((m,f)=>extrudeFace(m,f,0.5),'Extrude');
$('#bevelBtn').onclick=()=>faceOp((m,f)=>bevelFace(m,f,0.3,0.18),'Bevel');
$('#subdivBtn').onclick=()=>{const o=selected();if(o&&o.mesh){o.mesh=subdivide(o.mesh);touch(o.mesh);
  status(`Subdivided ${o.name}. Vertices: ${o.mesh.positions.length/3}.`);}};
$('#demoBtn').onclick=loadDemo;
$('#clearBtn').onclick=()=>{scene=makeScene();selectedId=null;refreshOutliner();refreshTransform();};

// Timeline
$('#playBtn').onclick=()=>{playing=!playing;$('#playBtn').textContent=playing?'Pause':'Play';};
$('#timeSlider').oninput=e=>{time=+e.target.value;$('#timeOut').textContent=time.toFixed(2)+'s';};
$('#keyBtn').onclick=()=>{const o=selected();if(o){insertKeyframe(o,time);
  status(`Keyframe inserted for ${o.name} at ${time.toFixed(2)}s (${o.keyframes.length} total).`);}};

// Import / export
$('#importBtn').onclick=()=>$('#fileInput').click();
$('#fileInput').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const bytes=new Uint8Array(await file.arrayBuffer());
    const ext=file.name.split('.').pop().toLowerCase();
    if(ext==='blend'){
      const info=parseBlend(bytes);
      status(`.blend v${info.version}: ${info.objects.length} objects (${info.objects.map(o=>o.name+':'+o.type).join(', ')}), `+
        `${info.meshes.length} meshes, ${info.materials.length} materials. Scene data read; geometry import via GLB or the Python script route.`);
      for(const bo of info.objects){
        if(bo.type==='mesh'){const o=addPrimitive('cube');o.name=bo.name;
          if(bo.location)o.position=bo.location;if(bo.rotation)o.rotation=bo.rotation;
          if(bo.scale)o.scale=bo.scale;o.collection='From .blend';}
        else if(bo.type==='camera'||bo.type==='light'){
          const o=makeObject(bo.name,bo.type);if(bo.location)o.position=bo.location;addObject(o);}
      }
      refreshOutliner();refreshTransform();
    }else{
      let objects;
      if(ext==='glb')objects=importGLB(bytes);
      else if(ext==='obj')objects=importOBJ(new TextDecoder().decode(bytes));
      else if(ext==='stl')objects=importSTL(bytes);
      else throw new Error('Unsupported file type: '+ext);
      for(const o of objects)addObject(o);
      status(`Imported ${objects.length} object(s) from ${file.name}.`);
    }
  }catch(err){status('Import failed: '+err.message);}
  e.target.value='';
};
function download(name,data,type){
  const blob=data instanceof Blob?data:new Blob([data],{type});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
$('#exportSel').onchange=e=>{
  const kind=e.target.value;e.target.value='';if(!kind)return;
  if(kind==='glb')download('scene.glb',new Blob([exportGLB(scene)],{type:'model/gltf-binary'}));
  else if(kind==='obj')download('scene.obj',exportOBJ(scene),'text/plain');
  else if(kind==='stl')download('scene.stl',new Blob([exportSTL(scene)],{type:'model/stl'}));
  else if(kind==='bpy')download('reconstruct_scene.py',exportBlenderScript(scene),'text/x-python');
  status('Exported '+kind.toUpperCase()+'.');
};

// Render loop
let lastT=performance.now();
function frame(now){
  const dt=(now-lastT)/1000;lastT=now;
  if(playing){time=(time+dt)%scene.duration;
    $('#timeSlider').value=time;$('#timeOut').textContent=time.toFixed(2)+'s';}
  renderer.draw(scene,selectedId,time);
  requestAnimationFrame(frame);
}
loadDemo();
requestAnimationFrame(frame);
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
// Test hook for automated proof runs
window.__editor={get scene(){return scene;},renderer,addPrimitive,loadDemo,
  select:id=>{selectedId=id;},get selectedId(){return selectedId;},
  setTime:t=>{time=t;},setMode:m=>{mode=m;},setShading:m=>{renderer.mode=m;},
  importGLBBytes:b=>{const os=importGLB(b);for(const o of os)addObject(o);return os;},
  exportGLB:()=>exportGLB(scene)};
