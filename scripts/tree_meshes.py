# -*- coding: utf-8 -*-
import json
import sys

d = json.load(open(sys.argv[1], encoding="utf-8"))
acc = d["accessors"]
for i, mesh in enumerate(d.get("meshes", [])):
    mins = [1e9, 1e9, 1e9]
    maxs = [-1e9, -1e9, -1e9]
    for p in mesh.get("primitives", []):
        a = acc[p["attributes"]["POSITION"]]
        for k in range(3):
            mins[k] = min(mins[k], a["min"][k])
            maxs[k] = max(maxs[k], a["max"][k])
    print(f"mesh{i} {mesh.get('name')}  h={maxs[1]-mins[1]:.2f}  w={maxs[0]-mins[0]:.2f}  z={maxs[2]-mins[2]:.2f}  y=[{mins[1]:.2f},{maxs[1]:.2f}]")