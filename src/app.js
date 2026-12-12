import { Renderer } from './renderer.js';
import { Primitives, sculpt, vertexPaint, extrudeFace, bevelFace, subdivide,
  raycastMesh, unwrapBox, unwrapPlanar, transformUVs, uvStats, cloneMesh } from './mesh.js';
import { ASSET_LIBRARY, loadUserAssets, saveUserAsset, userAssetMesh } from './assets.js';
import { exportPresetGLB } from './presets.js';
import { sceneToHash, sceneFromHash, serializeScene, deserializeScene } from './share.js';
import { makeArmature, armatureFromBlend, bindArmature, applyPose, resetPose } from './armature.js';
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
let drawUVSoon=()=>{}; // assigned after UV panel exists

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
function refreshOutliner(){drawUVSoon();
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
      const meshByName=new Map(info.meshes.map(m=>[m.name,m]));
      const armByName=new Map(info.armatures.map(a=>[a.name,a]));
      let withGeometry=0;
      for(const bo of info.objects){
        if(bo.type==='mesh'){
          const src=meshByName.get(bo.dataName);
          let o;
          if(src&&src.geometry){o=makeObject(bo.name,'mesh',cloneMesh(src.geometry));
            withGeometry++;}
          else{o=addPrimitive('cube');o.name=bo.name;}
          if(bo.editorLocation)o.position=bo.editorLocation;
          if(bo.editorRotation)o.rotation=bo.editorRotation;
          if(bo.editorScale)o.scale=bo.editorScale;
          o.collection='From .blend';
          if(src&&src.geometry)addObject(o);
        }
        else if(bo.type==='armature'){
          const src=armByName.get(bo.dataName);
          const o=makeObject(bo.name,'armature');
          o.armature=src?armatureFromBlend(src.bones):makeArmature();
          if(bo.editorLocation)o.position=bo.editorLocation;
          o.collection='From .blend';addObject(o);
        }
        else if(bo.type==='camera'||bo.type==='light'){
          const o=makeObject(bo.name,bo.type);
          if(bo.editorLocation)o.position=bo.editorLocation;addObject(o);}
      }
      status(`.blend v${info.version}: ${info.objects.length} objects, `+
        `${withGeometry} meshes with real geometry and UVs, `+
        `${info.armatures.length} armatures, ${info.materials.length} materials. `+
        `Modifiers and nodes are not reconstructed.`);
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
  else if(kind.startsWith('preset:')){
    const preset=kind.slice(7);
    try{
      const {bytes,report}=exportPresetGLB(scene,preset);
      download('scene-'+preset+'.glb',new Blob([bytes],{type:'model/gltf-binary'}));
      download('scene-'+preset+'-report.json',JSON.stringify(report,null,2),'application/json');
      status(report.label+': '+report.units+', up '+report.up+', baked '+
        report.baked+'. '+report.note);
    }catch(err){status('Preset export failed: '+err.message);}
    return;
  }
  status('Exported '+kind.toUpperCase()+'.');
};

drawUVSoon=()=>{try{drawUV();refreshPose();}catch(e){}};
// Asset library
function refreshAssets(){
  const row=$('#assetRow');row.innerHTML='';
  for(const [key,asset] of Object.entries(ASSET_LIBRARY)){
    const b=document.createElement('button');b.textContent=asset.label;
    b.onclick=()=>{pushUndo();
      const o=makeObject(asset.label,'mesh',asset.build());
      o.position=[0,0.6,0];o.color=[1,1,1];o.collection='Assets';
      addObject(o);status('Added asset '+asset.label+'.');};
    row.appendChild(b);
  }
  const urow=$('#userAssetRow');urow.innerHTML='';
  for(const asset of loadUserAssets(localStorage)){
    const b=document.createElement('button');b.textContent=asset.name;
    b.onclick=()=>{pushUndo();
      const o=makeObject(asset.name,'mesh',userAssetMesh(asset));
      o.position=[0,0.6,0];o.color=[1,1,1];o.collection='My assets';
      addObject(o);status('Added saved asset '+asset.name+'.');};
    urow.appendChild(b);
  }
}
$('#saveAssetBtn').onclick=()=>{
  const o=selected();
  if(!o||!o.mesh){status('Select a mesh to save as an asset.');return;}
  saveUserAsset(localStorage,o.name,o.mesh);refreshAssets();
  status('Saved '+o.name+' to your asset library (this browser).');
};

// UV panel
function drawUV(){
  const cv=$('#uvCanvas'),ctx=cv.getContext('2d');
  ctx.fillStyle='#14161b';ctx.fillRect(0,0,cv.width,cv.height);
  ctx.strokeStyle='#333947';ctx.strokeRect(8.5,8.5,cv.width-17,cv.height-17);
  const o=selected();
  if(!o||!o.mesh||!o.mesh.uvs)return;
  ctx.strokeStyle='rgba(232,125,46,0.55)';ctx.lineWidth=1;
  const X=u=>8+u*(cv.width-16),Y=v=>cv.height-8-v*(cv.height-16);
  ctx.beginPath();
  const idx=o.mesh.indices,uv=o.mesh.uvs;
  const step=idx.length>30000?3:1;
  for(let t=0;t<idx.length;t+=3*step){
    ctx.moveTo(X(uv[idx[t]*2]),Y(uv[idx[t]*2+1]));
    ctx.lineTo(X(uv[idx[t+1]*2]),Y(uv[idx[t+1]*2+1]));
    ctx.lineTo(X(uv[idx[t+2]*2]),Y(uv[idx[t+2]*2+1]));
    ctx.closePath();
  }
  ctx.stroke();
}
let uvDrag=null;
$('#uvCanvas').addEventListener('pointerdown',e=>{
  uvDrag={x:e.clientX,y:e.clientY};pushUndo();});
$('#uvCanvas').addEventListener('pointermove',e=>{
  if(!uvDrag)return;const o=selected();if(!o||!o.mesh)return;
  transformUVs(o.mesh,{offset:[(e.clientX-uvDrag.x)/200,-(e.clientY-uvDrag.y)/200]});
  uvDrag={x:e.clientX,y:e.clientY};touch(o.mesh);drawUV();});
$('#uvCanvas').addEventListener('pointerup',()=>{uvDrag=null;
  const o=selected();if(o&&o.mesh)status('UVs moved. Coverage '+
    uvStats(o.mesh).uvArea.toFixed(3)+' of UV space.');});
$('#unwrapBoxBtn').onclick=()=>{const o=selected();if(!o||!o.mesh)return;
  pushUndo();unwrapBox(o.mesh);touch(o.mesh);drawUV();
  status('Box unwrap applied to '+o.name+'. Try UV checker shading.');};
$('#unwrapPlanarBtn').onclick=()=>{const o=selected();if(!o||!o.mesh)return;
  pushUndo();unwrapPlanar(o.mesh,2);touch(o.mesh);drawUV();
  status('Planar unwrap applied to '+o.name+'.');};
let uvScalePrev=1;
$('#uvScale').oninput=e=>{
  const o=selected();if(!o||!o.mesh)return;
  const v=+e.target.value;
  transformUVs(o.mesh,{scale:v/uvScalePrev});uvScalePrev=v;
  $('#uvScaleOut').textContent=v.toFixed(2);touch(o.mesh);drawUV();};

// Armature and pose
let pendingArmature=null;
$('#addArmBtn').onclick=()=>{pushUndo();
  const o=makeObject('Armature','armature');
  o.armature=makeArmature(3,0.7,0);o.position=[0,0,0];
  pendingArmature=o.armature;addObject(o);refreshPose();
  status('Armature added: 3 bones. Select a mesh and Bind.');};
$('#bindArmBtn').onclick=()=>{
  const o=selected();
  if(!o||!o.mesh){status('Select the mesh to bind first.');return;}
  const arm=pendingArmature||o.armature||
    scene.objects.find(x=>x.armature)?.armature;
  if(!arm){status('Add an armature first.');return;}
  pushUndo();bindArmature(o,arm);refreshPose();
  status('Bound '+o.name+' to armature with automatic weights. Pose with the sliders.');};
function refreshPose(){
  const wrap=$('#poseSliders');wrap.innerHTML='';
  const o=selected();
  const target=o&&o.armature&&o.mesh?o:
    scene.objects.find(x=>x.armature&&x.mesh);
  if(!target){wrap.innerHTML='<p style="color:var(--muted);font-size:12px">Bind a mesh to pose it.</p>';return;}
  target.armature.bones.forEach((bone,i)=>{
    const row=document.createElement('div');row.className='sliderRow';
    row.innerHTML=`<span>${bone.name}</span>`;
    const input=document.createElement('input');
    input.type='range';input.min=-1.2;input.max=1.2;input.step=0.02;
    input.value=bone.poseAngle||0;
    const out=document.createElement('output');
    out.textContent=(bone.poseAngle||0).toFixed(2);
    input.oninput=()=>{bone.poseAngle=+input.value;
      out.textContent=(+input.value).toFixed(2);applyPose(target);};
    row.append(input,out);wrap.appendChild(row);
  });
}
$('#resetPoseBtn').onclick=()=>{
  const target=scene.objects.find(x=>x.armature&&x.mesh);
  if(target){resetPose(target);refreshPose();status('Pose reset.');}};

// Share link
$('#shareBtn').onclick=async()=>{
  try{
    const hash=await sceneToHash(scene);
    const url=location.origin+location.pathname+hash;
    history.replaceState(null,'',hash);
    try{await navigator.clipboard.writeText(url);}catch(e){}
    $('#shareInfo').textContent='Share link ready ('+url.length+
      ' characters, scene carried in the hash). Copied if clipboard allowed.';
    status('Share link created: '+url.length+' characters.');
  }catch(err){status('Share failed: '+err.message);}
};

// Undo (scene snapshots, capped)
const undoStack=[];
function pushUndo(){
  try{
    undoStack.push(JSON.stringify(serializeScene(scene)));
    if(undoStack.length>30)undoStack.shift();
  }catch(e){}
}
function undo(){
  const prev=undoStack.pop();
  if(!prev){status('Nothing to undo.');return;}
  scene=deserializeScene(JSON.parse(prev));
  selectedId=scene.objects[0]?.id??null;
  refreshOutliner();refreshTransform();refreshPose();drawUV();
  status('Undone.');
}

// Keyboard shortcuts, Blender conventions where they transfer
let modal=null; // {kind:'grab'|'rotate'|'scale', axis:null|0|1|2, start, orig}
function endModal(commit){
  if(!modal)return;
  const o=selected();
  if(o&&!commit){
    o.position=[...modal.orig.position];o.rotation=[...modal.orig.rotation];
    o.scale=[...modal.orig.scale];refreshTransform();
  }
  status(commit?modal.kind+' confirmed.':modal.kind+' cancelled.');
  modal=null;
}
window.addEventListener('keydown',e=>{
  const tag=document.activeElement?.tagName;
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA')return;
  const key=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&key==='z'){e.preventDefault();undo();return;}
  const o=selected();
  if(modal){
    if(key==='escape'){endModal(false);return;}
    if(key==='enter'){endModal(true);return;}
    if(['x','y','z'].includes(key)){modal.axis='xyz'.indexOf(key);
      status(modal.kind+' locked to '+key.toUpperCase()+' axis. Move mouse, Enter confirms.');return;}
    return;
  }
  if(e.shiftKey&&key==='d'){if(o){pushUndo();duplicateObject(scene,o);
    refreshOutliner();status('Duplicated '+o.name+'.');}return;}
  if(e.altKey&&key==='h'){for(const x of scene.objects)x.visible=true;
    status('All objects unhidden.');return;}
  switch(key){
    case 'g':case 'r':case 's':
      if(!o)return;pushUndo();
      modal={kind:{g:'grab',r:'rotate',s:'scale'}[key],axis:null,
        startX:null,orig:{position:[...o.position],rotation:[...o.rotation],
          scale:[...o.scale]}};
      status(modal.kind+': move mouse, X/Y/Z locks axis, Enter confirms, Esc cancels.');
      break;
    case 'x':case 'delete':
      if(o){pushUndo();scene.objects=scene.objects.filter(x=>x!==o);
        selectedId=null;refreshOutliner();refreshTransform();
        status('Deleted '+o.name+'. Ctrl+Z undoes.');}
      break;
    case 'h':if(o){o.visible=false;status(o.name+' hidden. Alt+H unhides.');}break;
    case 'f':if(o){renderer.camera.target=[...o.position];
      status('Focused '+o.name+'.');}break;
    case '1':renderer.camera.azimuth=0;renderer.camera.elevation=0;
      status('Front view.');break;
    case '3':renderer.camera.azimuth=Math.PI/2;renderer.camera.elevation=0;
      status('Right view.');break;
    case '7':renderer.camera.elevation=1.45;status('Top view.');break;
    case 'tab':e.preventDefault();
      document.querySelector('button.mode[data-mode="'+
        (mode==='sculpt'?'orbit':'sculpt')+'"]').click();break;
    case 'a':status(scene.objects.length+' objects in scene.');break;
  }
});
canvas.addEventListener('pointermove',e=>{
  if(!modal)return;const o=selected();if(!o)return;
  if(modal.startX===null){modal.startX=e.clientX;modal.startY=e.clientY;return;}
  const dx=(e.clientX-modal.startX)/120,dy=(e.clientY-modal.startY)/120;
  const axes=modal.axis===null?[0,1,2]:[modal.axis];
  if(modal.kind==='grab'){
    o.position=[...modal.orig.position];
    if(modal.axis===null){o.position[0]+=dx;o.position[1]-=dy;}
    else o.position[modal.axis]+=modal.axis===1?-dy:dx;
  }else if(modal.kind==='rotate'){
    o.rotation=[...modal.orig.rotation];
    for(const a of axes)o.rotation[a]+=dx;
    if(modal.axis===null)o.rotation=[modal.orig.rotation[0],
      modal.orig.rotation[1]+dx,modal.orig.rotation[2]];
  }else{
    const f=Math.max(0.05,1+dx);
    o.scale=modal.orig.scale.map((v,i)=>axes.includes(i)?v*f:v);
  }
  refreshTransform();
});
canvas.addEventListener('pointerdown',e=>{
  if(modal&&e.button===0)endModal(true);
});

// Render loop
let lastT=performance.now();
function frame(now){
  const dt=(now-lastT)/1000;lastT=now;
  if(playing){time=(time+dt)%scene.duration;
    $('#timeSlider').value=time;$('#timeOut').textContent=time.toFixed(2)+'s';}
  renderer.draw(scene,selectedId,time);
  requestAnimationFrame(frame);
}
refreshAssets();refreshPose();
if(location.hash.startsWith('#s=')){
  sceneFromHash(location.hash).then(shared=>{
    scene=shared;selectedId=scene.objects[0]?.id??null;
    refreshOutliner();refreshTransform();refreshPose();drawUV();
    status('Loaded shared scene: '+scene.objects.length+' objects.');
  }).catch(err=>{loadDemo();status('Shared link failed: '+err.message);});
}else loadDemo();
requestAnimationFrame(frame);
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
// Test hook for automated proof runs
window.__editor={get scene(){return scene;},renderer,addPrimitive,loadDemo,
  select:id=>{selectedId=id;},get selectedId(){return selectedId;},
  setTime:t=>{time=t;},setMode:m=>{mode=m;},setShading:m=>{renderer.mode=m;},
  importGLBBytes:b=>{const os=importGLB(b);for(const o of os)addObject(o);return os;},
  exportGLB:()=>exportGLB(scene),
  importBlendBytes:b=>{const info=parseBlend(b);return info;},
  addAsset:key=>{const a=ASSET_LIBRARY[key];
    const o=makeObject(a.label,'mesh',a.build());o.position=[0,0.6,0];
    o.color=[1,1,1];return addObject(o);},
  shareHash:()=>sceneToHash(scene),
  loadHash:async h=>{scene=await sceneFromHash(h);
    selectedId=scene.objects[0]?.id??null;refreshOutliner();refreshTransform();
    return scene.objects.length;},
  exportPreset:p=>exportPresetGLB(scene,p),
  bindSelected:()=>{const o=selected();bindArmature(o,makeArmature(3,0.7,0));
    refreshPose();return o;},
  pose:(bone,angle)=>{const o=selected();
    o.armature.bones[bone].poseAngle=angle;applyPose(o);},
  undo,drawUV,refreshPose};
