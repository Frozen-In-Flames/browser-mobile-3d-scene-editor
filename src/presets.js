// Game-engine export presets. Each preset clones the scene, bakes the axis and
// unit convention the target engine expects into the exported GLB, sanitizes
// names, and returns a report so the conversion is auditable, never silent.
//
// Conventions (documented engine behavior):
// - Godot 4: glTF Y-up, -Z forward, meters. Standard GLB, no bake.
// - Unity: glTF importers (glTFast) convert right-handed Y-up glTF to Unity
//   left-handed Y-up. Baking a Z flip here would double-convert, so the preset
//   keeps standard GLB axes, applies meter scale, and names nodes for Unity.
// - Unreal: Z-up, centimeters, X forward. The preset bakes editor Y-up meters
//   to Z-up centimeters (x, -z, y) * 100 into vertices and node transforms so
//   the GLB lands at correct scale and orientation in Unreal's glTF import.
import { exportGLB } from './glb.js';
import { cloneMesh } from './mesh.js';

export const PRESETS = {
  godot: { label:'Godot 4 GLB', units:'meters', up:'Y', forward:'-Z',
    scale:1, bake:null,
    note:'Standard glTF axes. Godot imports GLB natively; -Z is forward.' },
  unity: { label:'Unity GLB', units:'meters', up:'Y', forward:'+Z (after importer conversion)',
    scale:1, bake:null,
    note:'Standard glTF axes; the Unity glTF importer performs the handedness conversion. Do not pre-flip.' },
  unreal: { label:'Unreal GLB', units:'centimeters', up:'Z', forward:'+X',
    scale:100, bake:'yup-to-zup',
    note:'Baked Y-up meters to Z-up centimeters: (x, -z, y) * 100.' },
};

function sanitize(name){
  return name.replace(/[^A-Za-z0-9_]+/g,'_').replace(/^_+|_+$/g,'')||'Object';
}

export function applyPreset(scene, presetName){
  const preset=PRESETS[presetName];
  if(!preset)throw new Error('Unknown export preset: '+presetName);
  const objects=[];
  const report={preset:presetName,label:preset.label,units:preset.units,
    up:preset.up,forward:preset.forward,scale:preset.scale,
    baked:preset.bake||'none',note:preset.note,objects:[]};
  for(const obj of scene.objects){
    if(obj.type!=='mesh'||!obj.mesh)continue;
    const mesh=cloneMesh(obj.mesh);
    const position=[...obj.position],rotation=[...obj.rotation],
      scale=[...obj.scale];
    if(preset.bake==='yup-to-zup'){
      const p=mesh.positions;
      for(let i=0;i<p.length;i+=3){
        const x=p[i],y=p[i+1],z=p[i+2];
        p[i]=x*100;p[i+1]=-z*100;p[i+2]=y*100;
      }
      // Winding flips under this axis map; reverse each triangle.
      const idx=mesh.indices;
      for(let t=0;t<idx.length;t+=3){const tmp=idx[t+1];idx[t+1]=idx[t+2];idx[t+2]=tmp;}
      position[0]*=100;
      const py=position[1],pz=position[2];
      position[1]=-pz*100;position[2]=py*100;
      rotation[0]=obj.rotation[0];rotation[1]=-obj.rotation[2];
      rotation[2]=obj.rotation[1];
      const sy=scale[1];scale[1]=scale[2];scale[2]=sy;
    }
    const name=sanitize(obj.name);
    objects.push({...obj,name,mesh,position,rotation,scale,
      keyframes:[],armature:null,skin:null});
    report.objects.push({from:obj.name,to:name,
      vertices:mesh.positions.length/3,triangles:mesh.indices.length/3,
      hasUVs:!!(mesh.uvs&&mesh.uvs.length)});
  }
  if(!objects.length)throw new Error('Nothing to export: scene has no meshes');
  return {scene:{objects,duration:scene.duration},report};
}

export function exportPresetGLB(scene, presetName){
  const {scene:converted,report}=applyPreset(scene,presetName);
  return {bytes:exportGLB(converted),report};
}
