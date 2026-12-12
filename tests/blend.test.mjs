import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { parseBlend } from '../src/blend.js';

const fixture=new URL('../proof/fixture.blend',import.meta.url);
test('.blend parser reads scene data from a real Blender 4.2 file',()=>{
  assert.ok(existsSync(fixture),'fixture.blend exists (tools/make_blend_fixture.py)');
  const info=parseBlend(new Uint8Array(readFileSync(fixture)));
  console.log('blend coverage:',JSON.stringify(info,null,1));
  assert.equal(info.version,'402');
  const byName=Object.fromEntries(info.objects.map(o=>[o.name,o]));
  assert.equal(byName['Hero Cube'].type,'mesh');
  assert.equal(byName['Sculpt Sphere'].type,'mesh');
  assert.equal(byName['Camera'].type,'camera');
  assert.equal(byName['Light'].type,'light');
  assert.ok(Math.abs(byName['Hero Cube'].location[0]+1.6)<1e-5);
  assert.ok(Math.abs(byName['Hero Cube'].location[2]-1)<1e-5);
  assert.ok(info.materials.some(m=>m.name==='HeroMaterial'));
  assert.ok(info.cameras.length>=1);
  assert.ok(info.lights.length>=1);
  assert.ok(info.meshes.length>=2);
});
test('.blend parser rejects non-blend data',()=>{
  assert.throws(()=>parseBlend(new Uint8Array(64)),/Not a .blend/);
});
