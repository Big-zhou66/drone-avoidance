# -*- coding: utf-8 -*-
"""Sync the defense decks with the v4.9 bright screenshots.

- The 5-page deck is rebuilt by build_ppt.py (reads replay_chase.png at build time).
- The detailed deck still embeds four old dark-theme console shots; replace its
  media parts with 16:9 (2000x1125, letterboxed) versions of the new screenshots,
  in both the workspace source and the _详细版_修订 output, then copy both decks
  into the repo docs/defense_2027 folder.
"""
from __future__ import annotations

import io
import os
import shutil
import zipfile
from pathlib import Path

from PIL import Image

REPO = Path(r"C:\Users\zhou.yubing\Desktop\drone-avoidance")
WS = Path(r"C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace")
DEF = WS / "defense_2027"
DOCS = REPO / "docs" / "defense_2027"
TMP = Path(os.environ.get("TEMP", str(WS / "tmp")))
TMP.mkdir(exist_ok=True)
PREVIEW = TMP / "defense_v49_media"
PREVIEW.mkdir(exist_ok=True)

DECK_5 = "开题答辩_低空无人机智能避障路径规划决策系统_5页版.pptx"
DECK_D = "开题答辩_低空无人机智能避障路径规划决策系统_详细版_修订.pptx"
DECK_SRC = "开题答辩_低空无人机智能避障路径规划决策系统.pptx"

MEDIA_MAP = {
    "ppt/media/image2.png": "console_check.png",
    "ppt/media/image3.png": "replay_chase.png",
    "ppt/media/image4.png": "replay_hover_chase.png",
    "ppt/media/image5.png": "replay_profile.png",
}
W, H = 2000, 1125


def letterbox(src: Path, dst: Path) -> None:
    im = Image.open(src).convert("RGB")
    k = min(W / im.width, H / im.height)
    nw, nh = round(im.width * k), round(im.height * k)
    canvas = Image.new("RGB", (W, H), (243, 247, 250))
    canvas.paste(im.resize((nw, nh), Image.LANCZOS), ((W - nw) // 2, (H - nh) // 2))
    # The detailed deck uses these as full-bleed section-divider backgrounds
    # with white section titles: keep the new v4.9 screenshot content but put a
    # dark navy veil over it so white/blue text stays readable (the original
    # dark-theme screenshots served the same purpose).
    veil = Image.new("RGB", (W, H), (7, 12, 21))
    canvas = Image.blend(canvas, veil, 0.74)
    canvas.save(dst, optimize=True)


def replace_media(pptx: Path) -> None:
    if not pptx.exists():
        print("missing", pptx)
        return
    tmp = pptx.with_suffix(".tmp.pptx")
    with zipfile.ZipFile(pptx, "r") as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        replaced = []
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in MEDIA_MAP:
                target = PREVIEW / MEDIA_MAP[item.filename]
                if not target.exists():
                    letterbox(REPO / MEDIA_MAP[item.filename], target)
                data = target.read_bytes()
                replaced.append((item.filename, MEDIA_MAP[item.filename], len(data)))
            zout.writestr(item, data)
    tmp.replace(pptx)
    print("media replaced:", pptx.name, replaced)


def main() -> None:
    # 1) detailed deck media (source + output in workspace, output in repo)
    for p in [WS / DECK_SRC, DEF / DECK_D, DOCS / DECK_D]:
        replace_media(p)
    # 2) copy 5-page + detailed decks to repo docs
    for name in (DECK_5, DECK_D):
        src = DEF / name
        dst = DOCS / name
        shutil.copy2(src, dst)
        print("copied", name, dst.stat().st_size)


if __name__ == "__main__":
    main()