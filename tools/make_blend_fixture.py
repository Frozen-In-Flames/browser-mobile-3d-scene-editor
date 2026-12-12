import bpy, os
# Build a known scene and save it as the .blend parser fixture.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.mesh.primitive_cube_add(size=2, location=(-1.6, 0, 1))
cube = bpy.context.active_object
cube.name = "Hero Cube"
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(1.6, 0, 1.1))
sphere = bpy.context.active_object
sphere.name = "Sculpt Sphere"
mat = bpy.data.materials.new(name="HeroMaterial")
cube.data.materials.append(mat)
bpy.ops.object.camera_add(location=(6, -8, 4))
bpy.context.active_object.name = "Camera"
bpy.ops.object.light_add(type='POINT', location=(5, -4, 8))
bpy.context.active_object.name = "Light"
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "proof", "fixture.blend")
bpy.ops.wm.save_as_mainfile(filepath=os.path.normpath(out))
print("FIXTURE_SAVED", out)
for o in bpy.data.objects:
    print("OBJECT", o.name, o.type, tuple(round(v,3) for v in o.location))
