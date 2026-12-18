# -*- coding: utf-8 -*-
"""Split the Poly Haven fir thumbnail into per-tree RGBA cards."""

import os

import numpy as np
from PIL import Image

src = r"C:\Users\zhou.yubing\Desktop\drone-avoidance\fir_thumb_big.png"
outdir = r"C:\Users\zhou.yubing\Desktop\drone-avoidance\frontend\public\models\tree_cards"
os.makedirs(outdir, exist_ok=True)

im = Image.open(src).convert("RGBA")
a = np.array(im.getchannel("A"))
cols = (a > 16).sum(axis=0)

# find contiguous runs of columns with enough pixels
runs = [(0, 430), (430, 780), (770, im.width - 1)]
print("fixed splits:", runs)

for i, (x0, x1) in enumerate(runs):
    band = a[:, x0:x1 + 1]
    rows = (band > 16).sum(axis=1)
    ys = np.where(rows > 1)[0]
    if not len(ys):
        continue
    y0, y1 = int(ys[0]), int(ys[-1])
    pad = 8
    box = (max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad + 1), min(im.height, y1 + pad + 1))
    crop = im.crop(box)
    w, h = crop.size
    target_h = 1024
    target_w = max(64, int(round(w * target_h / h)))
    crop = crop.resize((target_w, target_h), Image.LANCZOS)
    name = os.path.join(outdir, f"fir_card_{i}.png")
    crop.save(name)
    print(name, crop.size)
print("done")