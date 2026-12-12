// Generates proof artifacts: exported GLB, Blender Python script, and a
// .blend fixture is created separately by tools/make_blend_fixture.py.
import { writeFileSync } from 'node:fs';
import { Primitives, subdivide, sculpt } from '../src/mesh.js';
import { makeScene, makeObject, insertKeyframe } from '../src/scene.js';
import { exportGLB } from '../src/glb.js';
import { exportBlenderScript } from '../src/bpy.js';

const scene=makeScene();
const cube=makeObject('Hero Cube','mesh',Primitives.cube(2,[0.9,0.5,0.2]));
cube.position=[-1.6,1,0];cube.color=[0.9,0.5,0.2];
insertKeyframe(cube,0);cube.position=[-1.6,2.2,0];insertKeyframe(cube,2);
cube.position=[-1.6,1,0];scene.objects.push(cube);
const sphere=makeObject('Sculpt Sphere','mesh',subdivide(subdivide(Primitives.sphere(1,20,14,[0.3,0.55,0.95]))));
sculpt(sphere.mesh,'draw',[0,1,0],0.6,0.25);
sphere.position=[1.6,1.1,0];sphere.color=[0.3,0.55,0.95];scene.objects.push(sphere);
const cam=makeObject('Camera','camera');cam.position=[6,4,8];scene.objects.push(cam);
const light=makeObject('Light','light');light.position=[5,8,4];scene.objects.push(light);

writeFileSync(new URL('../proof/scene.glb',import.meta.url),exportGLB(scene));
writeFileSync(new URL('../proof/reconstruct_scene.py',import.meta.url),exportBlenderScript(scene));
console.log('wrote proof/scene.glb and proof/reconstruct_scene.py');
