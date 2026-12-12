import bpy, sys, os
# Verifies the exported reconstruction script and GLB inside real Blender.
script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "proof", "reconstruct_scene.py")
exec(compile(open(os.path.normpath(script)).read(), script, 'exec'))
names = sorted(o.name for o in bpy.data.objects)
print("RECONSTRUCTED_OBJECTS", names)
cube = bpy.data.objects.get("Hero Cube")
assert cube is not None, "Hero Cube missing"
assert len(cube.data.vertices) == 24, len(cube.data.vertices)
assert cube.animation_data and cube.animation_data.action, "keyframes missing"
sphere = bpy.data.objects.get("Sculpt Sphere")
assert sphere is not None and len(sphere.data.vertices) > 500
print("BPY_VERIFY_OK cube_verts", len(cube.data.vertices),
      "sphere_verts", len(sphere.data.vertices),
      "action", cube.animation_data.action.name)
# GLB import check
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
glb = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "proof", "scene.glb"))
bpy.ops.import_scene.gltf(filepath=glb)
print("GLB_IMPORTED", sorted(o.name for o in bpy.data.objects))
assert bpy.data.objects.get("Hero Cube") is not None
print("GLB_VERIFY_OK")
