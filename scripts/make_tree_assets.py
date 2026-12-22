# -*- coding: utf-8 -*-
"""Generate dense fir-bough alpha cards and bark texture for the 3D forest.

Outputs:
  frontend/public/models/tree_foliage/bough_a.png  (512x256)
  frontend/public/models/tree_foliage/bough_b.png
  frontend/public/models/tree_foliage/bough_c.png
  frontend/public/models/tree_foliage/bark.png     (128x512)

The bough cards are drawn at 2x and downsampled: a main axis runs left->right
(trunk -> tip), with drooping side twigs and thousands of short needle strokes
in several greens. In the scene they are arranged in 3-D whorls around a trunk,
so each tree has real volume instead of three crossed whole-tree billboards.
"""

from __future__ import annotations

import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = r"C:\Users\zhou.yubing\Desktop\drone-avoidance"
OUT = os.path.join(ROOT, "frontend", "public", "models", "tree_foliage")
os.makedirs(OUT, exist_ok=True)

SS = 2
OUT_W, OUT_H = 1024, 512
W, H = OUT_W * SS, OUT_H * SS
# a scale factor relative to the original 512x256 card so stroke widths keep
# the same visual weight at the higher texture resolution
K = H / 512.0

# main, mid, light, highlight, warm tip
GREENS = [
    (30, 56, 33),
    (42, 76, 40),
    (58, 98, 48),
    (78, 122, 58),
    (100, 140, 68),
    (126, 156, 82),
]


def pick_green(rng: random.Random, bias: int = 2) -> tuple[int, int, int]:
    """Pick a needle colour; bias 0=dark, 4=light."""
    r = rng.random()
    idx = int(max(0, min(len(GREENS) - 1, round(bias + (r - 0.5) * 3.2))))
    c = GREENS[idx]
    f = rng.uniform(0.86, 1.14)
    return (
        max(0, min(255, int(c[0] * f))),
        max(0, min(255, int(c[1] * f))),
        max(0, min(255, int(c[2] * f))),
    )


def curve_points(p0, p1, bend, n=16):
    """Quadratic-ish arc from p0 to p1 with a perpendicular bend."""
    mx = (p0[0] + p1[0]) / 2
    my = (p0[1] + p1[1]) / 2
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    ln = math.hypot(dx, dy) or 1.0
    cx = mx - dy / ln * bend
    cy = my + dx / ln * bend
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * cx + t**2 * p1[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * cy + t**2 * p1[1]
        pts.append((x, y, t))
    return pts


def draw_twig_stem(draw: ImageDraw.ImageDraw, pts, width0, width1, color):
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        f = i / max(1, len(pts) - 2)
        w = max(1, int(round(width0 + (width1 - width0) * f)))
        draw.line([(a[0], a[1]), (b[0], b[1])], fill=color + (255,), width=w)


def needles_along(draw, pts, rng, base_len, density=2.0, bias=2, spread=78, droop=0.22):
    """Draw dense needles along a twig polyline."""
    total_t = pts[-1][2]
    acc = 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        seg_len = math.hypot(b[0] - a[0], b[1] - a[1])
        ang = math.atan2(b[1] - a[1], b[0] - a[0])
        steps = max(1, int(seg_len / (5.0 * SS) * density))
        for s in range(steps):
            f = (s + 0.5) / steps
            px = a[0] + (b[0] - a[0]) * f
            py = a[1] + (b[1] - a[1]) * f
            for side in (-1, 1):
                for k in range(2):
                    local_bias = bias + rng.uniform(-0.8, 0.8)
                    if not (0 <= local_bias <= 5):
                        local_bias = max(0, min(5, local_bias))
                    # angle away from twig direction, sweeping back toward the base
                    off = math.radians(spread - 30 * rng.random()) * side
                    ang2 = ang + off + rng.uniform(-0.14, 0.14)
                    ln = base_len * rng.uniform(0.65, 1.15) * (0.75 + 0.45 * (1 - f))
                    # slight droop/curve via two segments
                    x1 = px + math.cos(ang2) * ln
                    y1 = py + math.sin(ang2) * ln
                    x2 = x1 + math.cos(ang2 + droop * side) * ln * 0.35
                    y2 = y1 + math.sin(ang2 + droop * side) * ln * 0.35
                    col = pick_green(rng, local_bias)
                    draw.line([(px, py), (x1, y1), (x2, y2)], fill=col + (245,), width=max(1, int(SS * K * rng.uniform(0.8, 1.6))), joint="curve")
                    acc += 1
    return acc


def make_bough(seed: int, name: str, droop: float = 0.25, density: float = 1.0, wide: float = 1.0):
    rng = random.Random(seed)
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, "RGBA")

    # Main axis: trunk at left, tip near right; slight upward then drooping tip.
    y0 = H * (0.52 + rng.uniform(-0.04, 0.04))
    y1 = H * (0.50 + rng.uniform(-0.06, 0.06))
    main = curve_points(
        (W * 0.025, y0),
        (W * 0.975, y1 + H * 0.05 * droop),
        bend=H * 0.06,
        n=26,
    )
    draw_twig_stem(draw, main, 7 * SS * K, 1.2 * SS * K, (62, 48, 34))

    # Side twigs: increasingly shorter toward the tip, sweeping outward and back.
    n_side = 17
    for i in range(n_side):
        t = 0.06 + 0.88 * i / (n_side - 1)
        idx = min(len(main) - 2, int(t * (len(main) - 1)))
        px, py, _ = main[idx]
        # envelope: longest near the first third, shrinking to the tip
        env = (0.45 + 0.75 * math.sin(math.pi * min(1.0, t * 1.35))) * (1 - 0.72 * t**1.8)
        for side in (-1, 1):
            if rng.random() < 0.08:
                continue
            ln = H * (0.34 + 0.26 * rng.random()) * env * wide
            ang = math.radians(58 + rng.uniform(-14, 12)) * side
            # sweep toward the tip: twig angle combines backward component
            base_ang = math.radians(18 * -side)  # forward bias
            tx = px + math.cos(ang + base_ang) * ln
            ty = py + math.sin(ang + base_ang) * ln + H * 0.06 * droop * side
            # keep inside the card
            ty = max(H * 0.06, min(H * 0.94, ty))
            tw = curve_points((px, py), (tx, ty), bend=-H * 0.10 * side * env, n=10)
            draw_twig_stem(draw, tw, 4.2 * SS * K, 1.0 * SS * K, (66, 56, 38))
            needles_along(draw, tw, rng, base_len=H * 0.17 * (0.8 + 0.3 * env), density=density * 2.2, bias=2, spread=82)
            # secondary twigs
            for k in range(3 + int(3 * env)):
                f = 0.22 + 0.68 * rng.random()
                si = min(len(tw) - 2, int(f * (len(tw) - 1)))
                sx, sy, _ = tw[si]
                a2 = math.atan2(tw[min(len(tw) - 1, si + 2)][1] - sy, tw[min(len(tw) - 1, si + 2)][0] - sx)
                a3 = a2 + rng.choice((-1, 1)) * rng.uniform(0.45, 0.9)
                l2 = ln * rng.uniform(0.22, 0.45)
                ex = max(W * 0.02, min(W * 0.98, sx + math.cos(a3) * l2))
                ey = max(H * 0.05, min(H * 0.95, sy + math.sin(a3) * l2))
                tw2 = curve_points((sx, sy), (ex, ey), bend=H * 0.04 * rng.choice((-1, 1)), n=6)
                draw_twig_stem(draw, tw2, 2.4 * SS * K, 0.8 * SS * K, (70, 60, 40))
                needles_along(draw, tw2, rng, base_len=H * 0.16, density=density * 2.4, bias=2.4, spread=86)

    # Needles directly on the main axis (keeps the stem hidden and adds body)
    needles_along(draw, main, rng, base_len=H * 0.16, density=density * 1.4, bias=1.8, spread=84)

    # Tip sprays
    for side in (-1, 1):
        tx, ty, _ = main[-1]
        for k in range(5):
            a = rng.uniform(-0.7, 0.7) + (0.35 if side > 0 else -0.35)
            ln = H * rng.uniform(0.10, 0.20)
            ex, ey = tx + math.cos(a) * ln, ty + math.sin(a) * ln
            tw = curve_points((tx, ty), (ex, ey), bend=H * 0.02 * side, n=5)
            draw_twig_stem(draw, tw, 2.0 * SS * K, 0.7 * SS * K, (70, 60, 40))
            needles_along(draw, tw, rng, base_len=H * 0.14, density=density * 2.2, bias=3.0, spread=86)

    # draw the main stem once more above the needles so the branch structure stays readable
    draw_twig_stem(draw, main, 3.0 * SS * K, 0.7 * SS * K, (78, 58, 38))

    # subtle soft blur at 2x for anti-aliasing, then downsample
    canvas = canvas.filter(ImageFilter.GaussianBlur(0.8 * K))
    out = canvas.resize((OUT_W, OUT_H), Image.LANCZOS)

    # Shape alpha at the left edge so cards tuck cleanly into the trunk
    px = out.load()
    for x in range(int(16 * K)):
        f = x / (16.0 * K)
        for y in range(out.height):
            r, g, b, a = px[x, y]
            if a:
                px[x, y] = (r, g, b, int(a * f))
    out.save(os.path.join(OUT, name))
    print("saved", name, out.size)


def make_bark():
    rng = random.Random(77)
    bw, bh = 512, 1024
    W2, H2 = bw * 2, bh * 2
    img = Image.new("RGBA", (W2, H2), (84, 62, 42, 255))
    draw = ImageDraw.Draw(img, "RGBA")
    # vertical bark ridges, a little wavy; denser + finer for the 512x1024 map
    for i in range(150):
        x = rng.uniform(0, W2)
        col = rng.choice([(52, 37, 25), (64, 46, 30), (96, 70, 45), (112, 84, 54), (42, 32, 22), (128, 96, 62)])
        w = rng.uniform(10, 46)
        pts = []
        for k in range(0, H2 + 60, 42):
            pts.append((x + rng.uniform(-18, 18), k))
        draw.line(pts, fill=col + (255,), width=int(w))
    # knots and dark cracks
    for i in range(90):
        x = rng.uniform(0, W2)
        y = rng.uniform(0, H2)
        w = rng.uniform(16, 58)
        h = rng.uniform(26, 96)
        draw.ellipse([x, y, x + w, y + h], fill=(38, 28, 20, 165))
    # a little green moss/lichens on one side
    for i in range(140):
        x = rng.uniform(0, W2)
        y = rng.uniform(0, H2)
        r = rng.uniform(6, 26)
        draw.ellipse([x, y, x + r, y + r * 1.6], fill=(64, 84, 48, rng.randint(35, 95)))
    img = img.filter(ImageFilter.GaussianBlur(2.2)).resize((bw, bh), Image.LANCZOS)
    img.save(os.path.join(OUT, "bark.png"))
    print("saved bark.png", img.size)


if __name__ == "__main__":
    make_bough(11, "bough_a.png", droop=0.22, density=1.0, wide=1.0)
    make_bough(29, "bough_b.png", droop=0.34, density=1.05, wide=0.95)
    make_bough(53, "bough_c.png", droop=0.16, density=0.95, wide=1.06)
    make_bark()