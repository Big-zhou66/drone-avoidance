# -*- coding: utf-8 -*-
import json
import sys

path = sys.argv[1]
d = json.load(open(path, encoding="utf-8"))
mats = [m.get("name") for m in d.get("materials", [])]
acc = d["accessors"]
print("materials:", mats)
for mesh in d.get("meshes", []):
    for p in mesh.get("primitives", []):
        idx = p.get("indices")
        tris = acc[idx]["count"] // 3 if idx is not None else 0
        mi = p.get("material")
        print("  material:", mats[mi] if mi is not None else None, "triangles:", format(tris, ","))