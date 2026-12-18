# -*- coding: utf-8 -*-
"""Headless Blender decimation.

Usage:
    blender -b -P decimate.py -- <input.gltf> <output.glb> <ratio>
"""

import sys

import bpy

argv = sys.argv
args = argv[argv.index("--") + 1:] if "--" in argv else []
if len(args) < 3:
    raise SystemExit("usage: blender -b -P decimate.py -- in.gltf out.glb ratio")
src, dst, ratio = args[0], args[1], float(args[2])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

for obj in list(bpy.data.objects):
    if obj.type != "MESH":
        continue
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)

bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB")
print("decimated ->", dst)