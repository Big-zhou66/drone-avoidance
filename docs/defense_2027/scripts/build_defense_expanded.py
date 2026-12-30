# -*- coding: utf-8 -*-
"""Build the expanded opening-defense deck (v4.13, 14 slides) for the UAV project.

Design language follows the approved 5-page deck: white background, navy title
band, blue/cyan/green accents, NUAA logo. Expanded pages add background,
literature synthesis, key techniques with formulas / status-vs-plan, separated
pre-experiment pages, prototype, experiment design + schedule, and a backup page.
"""
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

WS = Path(r"C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace")
DEF = WS / "defense_2027"
REPO = Path(r"C:\Users\zhou.yubing\Desktop\drone-avoidance")
OUT = DEF / "开题答辩_低空无人机智能避障路径规划决策系统_答辩版.pptx"
SCRIPT_MD = DEF / "答辩版_逐页讲稿.md"
LOGO = DEF / "nuaa_logo.png"
ASSETS = DEF / "_build_assets"
ASSETS.mkdir(exist_ok=True)
TOTAL = 14

# palette
NAVY = RGBColor(0x16, 0x1E, 0x30)
BLUE = RGBColor(0x60, 0x96, 0xE6)
DEEP_BLUE = RGBColor(0x2F, 0x5E, 0x9E)
CYAN = RGBColor(0x58, 0xB6, 0xE5)
MID_CYAN = RGBColor(0x2F, 0x9E, 0xCB)
GREEN = RGBColor(0x56, 0xCA, 0x95)
DEEP_GREEN = RGBColor(0x1F, 0x8A, 0x62)
ORANGE = RGBColor(0xF0, 0xA4, 0x3A)
DEEP_ORANGE = RGBColor(0xB5, 0x6A, 0x12)
INK = RGBColor(0x0F, 0x14, 0x23)
BODY = RGBColor(0x26, 0x2F, 0x3D)
MUTED = RGBColor(0x55, 0x60, 0x70)
FAINT = RGBColor(0x82, 0x8F, 0xA1)
CARD = RGBColor(0xF2, 0xF5, 0xF9)
BORDER = RGBColor(0xDC, 0xE4, 0xEE)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
PALE_BLUE = RGBColor(0xEA, 0xF2, 0xFC)
PALE_GREEN = RGBColor(0xEA, 0xF7, 0xF1)
PALE_RED = RGBColor(0xFD, 0xF1, 0xEF)
PALE_ORANGE = RGBColor(0xFE, 0xF6, 0xE9)

FONT = "微软雅黑"
REF_FONT = "微软雅黑"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
prs.core_properties.title = "低空无人机智能避障路径规划决策系统（山区环境仿真）开题答辩"
prs.core_properties.author = "开题答辩"
prs.core_properties.subject = "开题答辩（扩展版）"

NOTES = {}


def set_font(run, name=FONT, size=12, bold=False, color=INK):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    ea = rPr.find(qn("a:ea"))
    if ea is None:
        ea = rPr.makeelement(qn("a:ea"), {})
        rPr.append(ea)
    ea.set("typeface", name)


def add_text(slide, x, y, w, h, paragraphs, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP,
             margins=(0.02, 0.02, 0.02, 0.02), line_spacing=1.10, space_after=0):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = Inches(margins[0])
    tf.margin_right = Inches(margins[1])
    tf.margin_top = Inches(margins[2])
    tf.margin_bottom = Inches(margins[3])
    for i, spec in enumerate(paragraphs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = spec.get("align", align)
        p.line_spacing = spec.get("line_spacing", line_spacing)
        p.space_after = Pt(spec.get("space_after", space_after))
        p.space_before = Pt(spec.get("space_before", 0))
        for (text, font, size, bold, color) in spec["runs"]:
            r = p.add_run()
            r.text = text
            set_font(r, font, size, bold, color)
    return tb


def add_rect(slide, x, y, w, h, fill=None, line=None, line_w=0.75, shape=MSO_SHAPE.RECTANGLE, radius=None):
    shp = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.shadow.inherit = False
    if fill is None:
        shp.fill.background()
    else:
        shp.fill.solid()
        shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(line_w)
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        try:
            shp.adjustments[0] = radius
        except Exception:
            pass
    if shp.has_text_frame:
        shp.text_frame.text = ""
    return shp


def add_round_rect(slide, x, y, w, h, fill, radius=0.5, line=None, line_w=0.75):
    return add_rect(slide, x, y, w, h, fill=fill, line=line, line_w=line_w,
                    shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=radius)


def add_pill_text(slide, x, y, w, h, text, fill, color=WHITE, size=14, bold=False, radius=0.5):
    shp = add_round_rect(slide, x, y, w, h, fill, radius=radius)
    tf = shp.text_frame
    tf.word_wrap = False
    tf.margin_left = Inches(0.06)
    tf.margin_right = Inches(0.06)
    tf.margin_top = Inches(0.01)
    tf.margin_bottom = Inches(0.01)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = text
    set_font(r, FONT, size, bold, color)
    return shp


def add_title_pill(slide, text, width):
    x = (13.333 - width) / 2
    add_round_rect(slide, x, 0.40, width, 0.64, BLUE, radius=0.5)
    add_text(slide, x, 0.40, width, 0.64,
             [{"runs": [(text, FONT, 21, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0.02, 0.02, 0, 0))


def add_frame(slide, page_no, kicker="", hint="开题答辩 · 2027.01.11"):
    add_rect(slide, 0.29, 0.29, 12.75, 6.82, fill=None, line=BORDER, line_w=0.75)
    if kicker:
        add_text(slide, 0.55, 0.52, 2.85, 0.30,
                 [{"runs": [(kicker, FONT, 10, True, BLUE)]}], margins=(0, 0, 0, 0))
    if hint:
        add_text(slide, 9.9, 0.53, 2.85, 0.28,
                 [{"runs": [(hint, FONT, 8.5, False, FAINT)], "align": PP_ALIGN.RIGHT}],
                 margins=(0, 0, 0, 0))
    add_text(slide, 0.55, 7.16, 8.0, 0.24,
             [{"runs": [("低空无人机智能避障路径规划决策系统（山区环境仿真）· 开题答辩", FONT, 9.5, False, FAINT)]}],
             margins=(0, 0, 0, 0))
    add_text(slide, 11.35, 7.16, 1.43, 0.24,
             [{"runs": [(f"{page_no:02d} / {TOTAL:02d}", FONT, 9.5, True, FAINT)], "align": PP_ALIGN.RIGHT}],
             margins=(0, 0, 0, 0))


def add_bullets(slide, x, y, w, h, items, accent=BLUE, size=11.5, line_spacing=1.08, space_after=5, color=BODY):
    """items: list of (lead, rest) / str / list of runs-dicts."""
    paragraphs = []
    for item in items:
        if isinstance(item, dict):
            paragraphs.append(item)
            continue
        if isinstance(item, tuple):
            lead, rest = item
            runs = [("▪ ", FONT, size, True, accent), (lead, FONT, size, True, INK), (rest, FONT, size, False, color)]
        else:
            runs = [("▪ ", FONT, size, True, accent), (item, FONT, size, False, color)]
        paragraphs.append({"runs": runs, "space_after": space_after, "line_spacing": line_spacing})
    return add_text(slide, x, y, w, h, paragraphs, margins=(0.02, 0.02, 0.02, 0.02))


def add_card(slide, x, y, w, h, fill=WHITE, border=BORDER, accent=None, accent_h=0.09):
    add_round_rect(slide, x, y, w, h, fill=fill, radius=0.035, line=border)
    if accent:
        add_rect(slide, x, y, w, accent_h, fill=accent)


def add_header_bar(slide, x, y, w, h, title, color, sub=None, title_size=14, sub_size=9.5, radius=0.08):
    add_round_rect(slide, x, y, w, h, fill=color, radius=radius)
    add_rect(slide, x, y + h * 0.5, w, h * 0.5, fill=color)
    add_text(slide, x + 0.14, y + 0.03, w - 0.28, h * 0.56,
             [{"runs": [(title, FONT, title_size, True, WHITE)]}], margins=(0, 0, 0, 0), anchor=MSO_ANCHOR.MIDDLE)
    if sub:
        add_text(slide, x + 0.14, y + h * 0.54, w - 0.28, h * 0.40,
                 [{"runs": [(sub, FONT, sub_size, False, RGBColor(0xE6, 0xEF, 0xF8))]}],
                 margins=(0, 0, 0, 0), anchor=MSO_ANCHOR.MIDDLE)


def add_notes(slide, page_no, text):
    slide.notes_slide.notes_text_frame.text = text
    NOTES[page_no] = text


def set_table_cell(cell, text, size=10.5, bold=False, color=INK, fill=None, align=PP_ALIGN.CENTER, font=FONT):
    cell.text_frame.word_wrap = True
    cell.margin_left = Inches(0.05)
    cell.margin_right = Inches(0.05)
    cell.margin_top = Inches(0.015)
    cell.margin_bottom = Inches(0.015)
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    if fill is not None:
        cell.fill.solid()
        cell.fill.fore_color.rgb = fill
    p = cell.text_frame.paragraphs[0]
    p.alignment = align
    p.line_spacing = 1.0
    r = p.add_run()
    r.text = text
    set_font(r, font, size, bold, color)


def add_picture_card(slide, path, x, y, w, caption=None, border=True):
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), width=Inches(w))
    try:
        if border:
            pic.line.color.rgb = BORDER
            pic.line.width = Pt(0.75)
    except Exception:
        pass
    h = pic.height / 914400
    if caption:
        add_text(slide, x, y + h + 0.05, w, 0.26,
                 [{"runs": [(caption, FONT, 9.5, False, MUTED)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    return y + h + (0.32 if caption else 0.02)


def crop_image(src, dst, box):
    im = Image.open(src).convert("RGB")
    im.crop(box).save(dst, optimize=True)
    return dst


# prepare cropped stage screenshot for slide 9
CROP_HOVER = crop_image(REPO / "replay_bird_hover.png", ASSETS / "hover_stage.png", (24, 76, 1226, 900))

# reference list (corrected [1][4][5]; verified 2026-12-30)
REFS = [
    "[1] 陈谋, 甄子涵, 姜斌. 低空无人机智能避障决策与安全控制技术综述[J]. 航空学报, 2026, 47(9): 1-32. DOI: 10.7527/S1000-6893.2025.33388.",
    "[2] 李晓辉, 苗苗, 冉保健, 等. 基于改进 A* 算法的无人机避障路径规划[J]. 计算机系统应用, 2021, 30(2): 255-259.",
    "[3] 高九州, 徐威峰, 张立辉, 等. 基于改进 A* 算法的无人机避障航线规划[J]. 现代电子技术, 2023, 46(8): 181-186.",
    "[4] 谢春丽, 陶天艺, 李佳浩. 基于改进人工势场法的路径规划研究[J]. 吉林大学学报(信息科学版), 2023, 41(6): 998-1006.",
    "[5] 王敏. 无人机自主避障飞行避障算法优化[J]. 网络新媒体技术, 2019, 8(4): 36-39+51.",
    "[6] 徐华东. 无人机电力巡线智能避障方法研究[D]. 南京: 南京航空航天大学, 2014.",
    "[7] 张鹏. 基于改进 A* 算法的全局动态路径规划研究[D]. 太原: 中北大学, 2021.",
    "[8] Hart P E, Nilsson N J, Raphael B. A formal basis for the heuristic determination of minimum cost paths[J]. IEEE Transactions on Systems Science and Cybernetics, 1968, 4(2): 100-107.",
    "[9] Khatib O. Real-time obstacle avoidance for manipulators and mobile robots[J]. The International Journal of Robotics Research, 1986, 5(1): 90-98.",
    "[10] Fox D, Burgard W, Thrun S. The dynamic window approach to collision avoidance[J]. IEEE Robotics & Automation Magazine, 1997, 4(1): 23-33.",
    "[11] Karaman S, Frazzoli E. Sampling-based algorithms for optimal motion planning[J]. The International Journal of Robotics Research, 2011, 30(7): 846-894.",
    "[12] Zhou X, Wang Z, Xu C, et al. EGO-Planner: An ESDF-free gradient-based local planner for quadrotors[J]. IEEE Robotics and Automation Letters, 2021, 6(2): 478-485.",
    "[13] Falanga D, Kleber K, Scaramuzza D. Dynamic obstacle avoidance for quadrotors with event cameras[J]. Science Robotics, 2020, 5(40): eaaz9712.",
    "[14] Yang M, Bi W, Zhang A, et al. A distributed task reassignment method in dynamic environment for multi-UAV system[J]. Applied Intelligence, 2022, 52(2): 1582-1601.",
    "[15] Chen J, Du C, Zhang Y, et al. A clustering-based coverage path planning method for autonomous heterogeneous UAVs[J]. IEEE Transactions on Intelligent Transportation Systems, 2022, 23(12): 25546-25556.",
    "[16] LaValle S M. Rapidly-exploring random trees: A new tool for path planning[R]. Ames: Iowa State University, 1998.",
    "[17] Mellinger D, Kumar V. Minimum snap trajectory generation and control for quadrotors[C]//IEEE ICRA 2011. Shanghai: IEEE, 2011: 2520-2525.",
    "[18] Richter C, Bry A, Roy N. Polynomial trajectory planning for aggressive quadrotor flight in dense indoor environments[C]//ISRR 2013. Cham: Springer, 2016: 649-666.",
    "[19] Gao F, Wu W, Lin Y, et al. Online safe trajectory generation for quadrotors using fast marching method and Bernstein basis polynomial[C]//IEEE ICRA 2018. Brisbane: IEEE, 2018: 344-351.",
    "[20] Zhou B, Pan J, Gao F, et al. Robust and efficient quadrotor trajectory generation for fast autonomous flight[J]. IEEE Robotics and Automation Letters, 2019, 4(4): 3529-3536.",
    "[21] Tordesillas J, Lopez B T, How J P. FASTER: Fast and safe trajectory planner for flights in unknown environments[C]//IEEE/RSJ IROS 2019. Macau: IEEE, 2019: 1934-1940.",
    "[22] Aggarwal S, Kumar N. Path planning techniques for unmanned aerial vehicles: A review, solutions, and challenges[J]. Computer Communications, 2020, 149: 270-299.",
    "[23] Borenstein J, Koren Y. The vector field histogram—fast obstacle avoidance for mobile robots[J]. IEEE Transactions on Robotics and Automation, 1991, 7(3): 278-288.",
    "[24] Sánchez-López J L, Wang M, Olivares-Méndez M A, et al. A real-time 3D path planning solution for collision-free navigation of multirotor aerial robots in dynamic environments[J]. Journal of Intelligent & Robotic Systems, 2019, 93(1-2): 33-53.",
    "[25] Zeng Y, Xu J, Zhang R. Energy minimization for wireless communication with rotary-wing UAV[J]. IEEE Transactions on Wireless Communications, 2019, 18(4): 2329-2345.",
    "[26] Sai S, Garg A, Jhawar K, et al. A comprehensive survey on artificial intelligence for unmanned aerial vehicles[J]. IEEE Open Journal of Vehicular Technology, 2023, 4: 713-738.",
    "[27] Yang Y, Xiong X, Yan Y. UAV formation trajectory planning algorithms: A review[J]. Drones, 2023, 7(1): 62.",
    "[28] Loquercio A, Kaufmann E, Ranftl R, et al. Learning high-speed flight in the wild[J]. Science Robotics, 2021, 6(59): eabg5810.",
    "[29] Zhou X, Wen X, Wang Z, et al. Swarm of micro flying robots in the wild[J]. Science Robotics, 2022, 7(66): eabm5954.",
    "[30] LaValle S M. Planning algorithms[M]. Cambridge: Cambridge University Press, 2006.",
]

# ===================================================================== 1 TITLE
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
s.shapes.add_picture(str(LOGO), Inches(6.08), Inches(0.46), Inches(1.17), Inches(1.15))
add_text(s, 0.7, 1.68, 11.93, 0.34,
         [{"runs": [("本科毕业设计（论文）· 开题答辩", FONT, 13, False, FAINT)], "align": PP_ALIGN.CENTER}],
         margins=(0, 0, 0, 0))
add_rect(s, 0, 2.24, 13.333, 2.66, fill=NAVY)
add_rect(s, 0, 2.24, 13.333, 0.055, fill=BLUE)
add_rect(s, 0, 4.845, 13.333, 0.055, fill=BLUE)
add_text(s, 0.7, 2.72, 11.93, 0.86,
         [{"runs": [("低空无人机智能避障路径规划决策系统", FONT, 42, True, WHITE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 0.7, 3.60, 11.93, 0.44,
         [{"runs": [("—— 山区环境下的静态 / 动态障碍避障与行为决策 ——", FONT, 18, False, RGBColor(0xB8, 0xC8, 0xE0))],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_text(s, 0.7, 4.12, 11.93, 0.46,
         [{"runs": [("开  题  答  辩", FONT, 20, False, CYAN)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))


def pill_row(slide, y, items, gap=0.20, h=0.48):
    total = sum(w for _, w in items) + gap * (len(items) - 1)
    x = (13.333 - total) / 2
    for text, w in items:
        add_pill_text(slide, x, y, w, h, text, NAVY, WHITE, size=14.5)
        x += w + gap


pill_row(s, 5.36, [("答辩人：＿＿＿＿＿＿", 3.02), ("专业：计算机科学与技术", 3.36)])
pill_row(s, 5.96, [("学号：＿＿＿＿＿＿", 3.02), ("指导教师：＿＿＿＿＿＿", 3.36)])
add_text(s, 0.7, 6.60, 11.93, 0.34,
         [{"runs": [("南京航空航天大学 · 计算机科学与技术学院　｜　2027 年 1 月 11 日", FONT, 13, False, MUTED)],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_text(s, 0.7, 6.98, 11.93, 0.28,
         [{"runs": [("提交前请填写答辩人 / 学号 / 指导教师，并确认答辩日期", FONT, 9.5, False, FAINT)],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_notes(s, 1, "【约 20 秒】各位老师好，我是计算机科学与技术专业的×××，指导教师×××。我的开题题目是《低空无人机智能避障路径规划决策系统（山区环境仿真）》。"
              "下面按“背景与问题 → 现状与切入点 → 方法与关键技术 → 预实验 → 实验设计与进度 → 文献”汇报。"
              "（标准汇报约 7 分钟；若限 5 分钟，可略过第 10 页原型展示，并压缩第 2、6、7、11 页；第 14 页为问答备份。）")

# ===================================================================== 2 BACKGROUND
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 2, kicker="01 · 研究背景")
add_title_pill(s, "研究背景：山区低空飞行的四个挑战", 5.75)

add_round_rect(s, 0.83, 1.14, 11.67, 0.50, CARD, radius=0.22)
add_text(s, 1.04, 1.14, 9.2, 0.50,
         [{"runs": [("山区低空不是平原的放大版：", FONT, 13, True, NAVY),
                    ("地形高差、树冠净空、动态飞鸟与兜底决策共同压缩安全飞行空间", FONT, 13, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 10.25, 1.14, 2.10, 0.50,
         [{"runs": [("400 m × 400 m 仿真场景", FONT, 10.5, True, DEEP_BLUE)], "align": PP_ALIGN.RIGHT}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

cards = [
    ("地形高差", "5 座山峰（0–266 m）＋ NW–SE 山脊与 2 个垭口", "低空可用走廊被压成窄带；2D 平面航迹会撞山或鞍部，必须在 3D 求高度层（AGL 8–60 m）", "3D 地形模型", CYAN),
    ("树障密集", "260 棵针叶树（高 28–48 m，冠幅 5–7 m）＋ 8 栋建筑", "树冠与建筑把三维净空压缩到十几米；逐障碍半径与三维安全裕度不能省", "3D 净空 + 逐障碍半径", BLUE),
    ("动态飞鸟", "2–4 只、2–8 m/s 匀速直线穿越航线；不确定性 0.5 m", "冲突窗口只有数秒；需要预测—风险评估—局部重规划/避让，而不是“看到了再躲”", "预测 + 行为决策", MID_CYAN),
    ("无解兜底", "低电、强风、感知受限、无解、动态未消解", "绕行空间不足时必须显式判定并输出悬停/返航；程序不能“卡死”或被动相撞", "显式无解判据 + RETURN/HOVER", ORANGE),
]
for i, (title, fact, why, tag, color) in enumerate(cards):
    x = 0.83 + i * 2.96
    add_card(s, x, 1.82, 2.80, 3.40, WHITE, accent=color)
    add_text(s, x + 0.16, 1.97, 2.48, 0.26,
             [{"runs": [(f"0{i+1}", FONT, 10, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.16, 2.23, 2.48, 0.36,
             [{"runs": [(title, FONT, 15.5, True, INK)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.16, 2.66, 2.48, 0.62,
             [{"runs": [(fact, FONT, 11.5, True, BODY)], "line_spacing": 1.12}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.16, 3.34, 2.48, 1.20,
             [{"runs": [(why, FONT, 11, False, MUTED)], "line_spacing": 1.22}], margins=(0, 0, 0, 0))
    add_round_rect(s, x + 0.16, 4.64, 2.48, 0.40, fill=CARD, radius=0.5)
    add_text(s, x + 0.16, 4.64, 2.48, 0.40,
             [{"runs": [(tag, FONT, 9.8, True, color)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 5.42, 11.67, 1.34, PALE_BLUE, radius=0.05)
add_rect(s, 0.83, 5.42, 0.09, 1.34, fill=DEEP_BLUE)
add_text(s, 1.08, 5.52, 1.25, 0.34,
         [{"runs": [("本课题定位", FONT, 12.5, True, NAVY)]}], margins=(0, 0, 0, 0))
add_text(s, 1.08, 5.90, 11.15, 0.76,
         [{"runs": [("在静态障碍（山峰、树木、建筑、禁飞区）与动态障碍（飞鸟）共存的山区低空中，构建 ", FONT, 12.5, False, BODY),
                    ("环境建模 → 全局规划 → 局部避障 → 行为决策 → 评估输出", FONT, 12.5, True, DEEP_BLUE),
                    (" 的分层闭环；把“为什么这样绕/这样等”变成可解释、可量化、可复现的结果。", FONT, 12.5, False, BODY)],
           "line_spacing": 1.35}], margins=(0, 0, 0, 0))
add_text(s, 0.83, 6.84, 11.67, 0.28,
         [{"runs": [("研究方式：仿真模拟（不涉实机）　｜　目标：可复现 · 可解释 · 可兜底　｜　固定随机种子、参数与数据留存", FONT, 10, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 2, "【约 35 秒】山区低空不是平原的放大版，有四个挑战：①地形高差大、山脊和垭口把低空走廊压成窄带，必须三维求高度层；"
              "②260 棵树、8 栋建筑，树冠净空只有十几米，安全裕度必须按逐障碍半径算三维距离；③飞鸟 2–4 只、2–8 m/s，只有数秒决策窗口；"
              "④低电、强风、感知受限、无解时必须显式输出悬停/返航。本课题把问题定位为分层闭环，并强调可复现、可解释、可兜底。")

# ===================================================================== 3 LITERATURE / GAP
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 3, kicker="02 · 研究现状")
add_title_pill(s, "研究现状与不足：从已有方法到本课题切入点", 6.35)

add_round_rect(s, 0.83, 1.12, 11.67, 0.48, CARD, radius=0.22)
add_text(s, 1.04, 1.12, 11.25, 0.48,
         [{"runs": [("现有工作：", FONT, 11.5, True, NAVY),
                    ("图搜索强全局、APF/DWA 强实时、学习类强泛化；但在山区三维动态闭环、无解兜底与可复现评测上仍有缺口（30 篇见第 12 页）", FONT, 11.5, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

cols = [
    ("已有方法谱系（代表性文献）", BLUE, 0.83),
    ("现有不足 / 研究空白", MID_CYAN, 4.73),
    ("本课题切入点（拟贡献）", GREEN, 8.63),
]
for title, color, x in cols:
    add_card(s, x, 1.74, 3.68, 3.98, WHITE)
    add_header_bar(s, x, 1.74, 3.68, 0.50, title, color, title_size=12.5)

# col 1: method families
methods = [
    ("图搜索类（A* / D* / RRT*）", "[2,3,8,11,16,17,20,21,30]", "全局最优、可解释；但重规划慢，动态适应性弱，高维状态空间开销大。"),
    ("局部反应类（APF / DWA / VFH）", "[4,5,9,10,23,24]", "实时、结构简单；但存在局部极小/目标不可达、短视，且无解不可判。"),
    ("学习/端到端类（DRL / 高速飞行）", "[26,28,29]", "泛化与高速飞行潜力大；但可解释性、安全保证与样本需求是短板。"),
]
yy = 2.36
for name, refs, desc in methods:
    add_text(s, 0.97, yy, 3.40, 0.26, [{"runs": [(name, FONT, 11.5, True, NAVY)]}], margins=(0, 0, 0, 0))
    add_text(s, 0.97, yy + 0.25, 3.40, 0.22, [{"runs": [(refs, FONT, 9, False, FAINT)]}], margins=(0, 0, 0, 0))
    add_text(s, 0.97, yy + 0.47, 3.40, 0.52, [{"runs": [(desc, FONT, 10.8, False, MUTED)], "line_spacing": 1.18}], margins=(0, 0, 0, 0))
    yy += 1.10

# col 2: gaps
gaps = [
    ("分层割裂：", "全局/局部/决策各自为政，缺少一致的安全裕度、代价与运动可行性约束"),
    ("动态假设过强：", "多数工作假设轨迹已知或匀速预测；缺“感知—预测—滚动重规划—行为”的完整在线闭环"),
    ("无解缺显式判据：", "程序卡死或被动避让，没有可判定、可解释、可回放的悬停/返航兜底"),
    ("山区三维约束：", "树冠 3D 净空、风场/电池/动力学与逐障碍半径同时耦合，现有 2D 方法难覆盖"),
    ("评测不统一：", "样本偏小、指标口径/基线不一致、复现困难，结论难横向比较"),
]
yy = 2.38
for i, (lead, text) in enumerate(gaps):
    add_text(s, 4.90, yy, 3.36, 0.70,
             [{"runs": [(f"{i+1}. ", FONT, 11.5, True, MID_CYAN), (lead, FONT, 11.5, True, INK), (text, FONT, 11, False, BODY)],
               "line_spacing": 1.16}], margins=(0, 0, 0, 0))
    yy += 0.66

# col 3: contributions
contrib = [
    ("统一 3D 环境与安全裕度", "逐障碍 3D 净空 + 禁飞区 + 风/电/动力学 + 动态不确定性；安全阈值 5.0+机体 0.5=5.5 m"),
    ("多目标 3D 规划 + 运动可行轨迹", "3D A* 26 邻域 + 逐障碍膨胀 + 速度剖面；明确路径/爬升/威胁/能耗权衡与 1.2× 基准口径"),
    ("预测—滚动重规划—行为—兜底闭环", "短时预测、滚动局部重规划、五原子行为与显式无解判据；比较等待/减速/侧向/抬升策略并做消融"),
    ("可复现评测 + 可解释复盘", "3 类场景 ×≥50 seeds、消融、密度 +50%、参数敏感；X-Ray/回放/对比支撑“为什么”"),
]
yy = 2.36
for i, (lead, text) in enumerate(contrib):
    add_round_rect(s, 8.78, yy, 0.34, 0.34, fill=GREEN, radius=0.5)
    add_text(s, 8.78, yy, 0.34, 0.34,
             [{"runs": [(str(i + 1), FONT, 11, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    add_text(s, 9.20, yy - 0.02, 3.00, 0.92,
             [{"runs": [(lead, FONT, 11.5, True, INK)]},
              {"runs": [(text, FONT, 10.2, False, BODY)], "space_before": 2, "line_spacing": 1.14}],
             margins=(0, 0, 0, 0))
    yy += 0.84

add_round_rect(s, 0.83, 5.86, 11.67, 0.86, PALE_ORANGE, radius=0.05)
add_rect(s, 0.83, 5.86, 0.09, 0.86, fill=ORANGE)
add_text(s, 1.08, 5.94, 11.20, 0.70,
         [{"runs": [("一句话定位：", FONT, 12.5, True, NAVY),
                    ("不做又一个 A*/APF 变体，而是面向山区低空做“可预测、可决策、可兜底、可复现”的分层避障系统；", FONT, 12.5, False, BODY)],
           "line_spacing": 1.25},
          {"runs": [("研究空白 → 本文：① 统一 3D 安全裕度　② 多目标 3D 规划与运动可行　③ 预测—滚动重规划—兜底闭环　④ 可复现实验与可解释复盘", FONT, 10.8, True, DEEP_ORANGE)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 3, "【约 50 秒】文献覆盖四条线：图搜索（A*/D*/RRT*）全局性好但重规划慢；APF/DWA/VFH 实时但会局部极小、无解不可判；学习类泛化强但可解释性与安全难保证；"
              "再结合低空/系统类综述。现有不足归纳为五点：分层割裂、动态障碍多假设轨迹已知、无解缺显式判据、山区三维约束耦合、评测不统一。"
              "本课题的切入点因此不是“再改一个 A*”，而是：统一 3D 安全裕度、多目标 3D 规划与运动可行、预测—滚动重规划—行为决策—兜底闭环、以及可复现实验与可解释复盘。")

# ===================================================================== 4 RESEARCH CONTENT
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 4, kicker="03 · 研究内容")
add_title_pill(s, "研究内容：四个关键问题与五项研究内容", 6.05)

add_round_rect(s, 0.83, 1.12, 11.67, 0.46, CARD, radius=0.22)
add_text(s, 1.04, 1.12, 8.8, 0.46,
         [{"runs": [("山区低空：", FONT, 12.5, True, NAVY),
                    ("三维地形 + 密集树障 + 动态飞鸟 + 安全兜底", FONT, 12.5, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 8.7, 1.12, 3.6, 0.46,
         [{"runs": [("目标：可复现 · 可解释 · 可兜底", FONT, 11.5, True, DEEP_BLUE)], "align": PP_ALIGN.RIGHT}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

rows = [
    ("问题一", CYAN, "山区三维环境的统一表征与安全裕度建模",
     "如何把山峰、树冠、建筑、禁飞区、飞鸟统一为可计算模型，并把安全裕度合理膨胀？", "① 环境建模", None),
    ("问题二", BLUE, "多目标全局规划与运动约束的兼容",
     "如何在长度、爬升、坡度、威胁、能耗之间权衡，同时满足转弯/爬升/加减速约束与基准 A* 的 1.2× 路径要求？", "② 全局规划", None),
    ("问题三", MID_CYAN, "动态障碍的实时“感知—预测—决策”闭环",
     "如何面向 ≤100 ms / ≥10 Hz 的约束，完成飞鸟短时预测、风险评估与滚动局部重规划？", "③ 局部避障", "开题后重点"),
    ("问题四", ORANGE, "无解场景的显式判据与安全兜底",
     "如何把“无解”从异常变成可判定状态，并自主输出悬停/返航？", "④ 行为决策", None),
]
ys = [1.70, 2.58, 3.46, 4.34]
for i, (tag, color, title, desc, link, badge) in enumerate(rows):
    y = ys[i]
    add_rect(s, 0.83, y, 11.67, 0.80, fill=CARD)
    add_rect(s, 0.83, y, 0.09, 0.80, fill=color)
    add_text(s, 1.05, y + 0.12, 0.85, 0.32,
             [{"runs": [(tag, FONT, 12, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.84, y + 0.06, 8.9, 0.34,
             [{"runs": [(title, FONT, 16, True, INK)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.84, y + 0.42, 8.9, 0.32,
             [{"runs": [(desc, FONT, 11.8, False, MUTED)]}], margins=(0, 0, 0, 0))
    if badge:
        add_round_rect(s, 9.98, y + 0.26, 0.96, 0.34, fill=PALE_ORANGE, radius=0.5, line=RGBColor(0xE8, 0xC9, 0x8A))
        add_text(s, 9.98, y + 0.26, 0.96, 0.34,
                 [{"runs": [(badge, FONT, 8.8, True, DEEP_ORANGE)], "align": PP_ALIGN.CENTER}],
                 anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    add_round_rect(s, 10.96, y + 0.22, 1.34, 0.36, fill=WHITE, radius=0.5, line=BORDER)
    add_text(s, 10.96, y + 0.22, 1.34, 0.36,
             [{"runs": [(link, FONT, 9.8, True, color)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

chips = [("① 环境建模", CYAN), ("② 全局规划", BLUE), ("③ 局部避障", MID_CYAN), ("④ 行为决策", GREEN), ("⑤ 仿真验证", RGBColor(0x78, 0x88, 0x9A))]
cx = 0.83
for label, color in chips:
    add_round_rect(s, cx, 5.28, 2.18, 0.34, fill=color, radius=0.5)
    add_text(s, cx, 5.28, 2.18, 0.34,
             [{"runs": [(label, FONT, 10.5, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    cx += 2.18 + 0.14

add_round_rect(s, 0.83, 5.74, 11.67, 0.52, PALE_BLUE, radius=0.10)
add_text(s, 0.99, 5.74, 11.38, 0.52,
         [{"runs": [("任务书硬指标：", FONT, 10.6, True, NAVY),
                    ("严格成功率 ≥90% ｜ 最小净空 ≥5 m（系统按 5.0+0.5=5.5 m 判定） ｜ 碰撞 0 ｜ 全局规划 ≤2 s ｜ 局部规划 ≤100 ms（≥10 Hz）", FONT, 10.6, False, BODY)],
           "align": PP_ALIGN.CENTER, "line_spacing": 1.18},
          {"runs": [("路径 ≤基准 A* 1.2× ｜ 密度 +50% 成功率降幅 ≤10 pp ｜ 动态鸟 2–4 只、2–8 m/s（匀速直线） ｜ 文献 ≥30 篇（外文 ≥10）", FONT, 10.6, False, BODY)],
           "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

add_text(s, 0.83, 6.36, 11.67, 0.30,
         [{"runs": [("预期成果：", FONT, 11, True, NAVY),
                    ("论文 1 篇 · 仿真平台 1 套 · 可复现数据集 1 套", FONT, 11, False, BODY),
                    ("　｜　研究方式：仿真模拟（不涉实机）", FONT, 11, False, MUTED)]}], margins=(0, 0, 0, 0))
add_text(s, 0.83, 6.68, 11.67, 0.30,
         [{"runs": [("注：局部 ≤100 ms 与基准 A* 1.2× 是开题后重点验证项——当前原型前几次感知重规划约 0.1–0.4 s；1.2× 需以标准 A* 对照实验报告比值。", FONT, 9.5, False, FAINT)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 4, "【约 45 秒】研究内容收敛为四个问题、五项内容：①统一三维表征与安全裕度；②多目标全局规划与运动约束（并回应任务书 1.2× 基准路径）；"
              "③动态障碍的感知—预测—决策闭环，目标 ≤100 ms / ≥10 Hz——这里要诚实：当前原型前几次感知重规划约 0.1–0.4 s，尚未保证每次达标，是开题后重点；"
              "④无解与失效的显式判据和悬停/返航兜底。底部列出任务书硬指标：严格成功率≥90%、净空≥5 m（系统按 5.5 m）、碰撞 0、全局≤2 s、局部≤100 ms、路径≤基准 A* 1.2×、密度+50% 降幅≤10 pp、鸟 2–4 只 2–8 m/s。")

# ===================================================================== 5 TECH ROADMAP
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 5, kicker="04 · 技术路线")
add_title_pill(s, "研究方法与技术路线：分层解耦 + 闭环反馈", 6.10)

flow = [
    ("环境建模层", "2.5D 地形 · 参数化障碍 · 动态模型", NAVY),
    ("全局规划层", "3D A* · 多目标代价 · 平滑", BLUE),
    ("局部避障层", "APF · 滚动重规划 · 冲突消解", RGBColor(0x3E, 0xA6, 0xCF)),
    ("行为决策层", "风险分级 · 五原子行为 · 兜底", RGBColor(0x3F, 0xB5, 0x87)),
    ("评估输出层", "指标 · 回放 · 数据留存", NAVY),
]
fx = 0.83
fw = 2.17
for i, (title, sub, color) in enumerate(flow):
    add_round_rect(s, fx, 1.18, fw, 0.82, fill=color, radius=0.12)
    add_text(s, fx + 0.04, 1.23, fw - 0.08, 0.34,
             [{"runs": [(title, FONT, 13, True, WHITE)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    add_text(s, fx + 0.04, 1.58, fw - 0.08, 0.32,
             [{"runs": [(sub, FONT, 9.2, False, RGBColor(0xE4, 0xEC, 0xF6))], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    if i < len(flow) - 1:
        add_text(s, fx + fw + 0.005, 1.40, 0.24, 0.36,
                 [{"runs": [("→", FONT, 13, True, FAINT)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    fx += fw + 0.22
add_text(s, 0.83, 2.08, 11.65, 0.28,
         [{"runs": [("↺ 闭环反馈：动态预测 / 风险与失效信息回流局部重规划与行为层；评估结果回流至代价权重与阈值整定", FONT, 10.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))

cards = [
    ("全局规划与轨迹", "3D A* · 多目标代价 · 运动约束", BLUE,
     [("搜索：", "3D A* 26 邻域；逐障碍半径三维膨胀；加权启发 w_h=1.6"),
      ("代价：", "3D：长度 + 0.6 爬升 + 0.10 坡度 + 0.20 威胁；2.5D 对照含能耗五项"),
      ("后处理：", "Chaikin 平滑 + 速度剖面（曲率/爬升/加减速、逆风空速补偿）"),
      ("对照：", "2.5D A*+APF、纯 APF；RRT*/学习类仅作扩展")],
     "输出：满足运动约束的三维航迹 + 速度剖面"),
    ("局部避障与动态决策", "改进 APF · 滚动时域 · 预测/风险 · 兜底", RGBColor(0x3E, 0xA6, 0xCF),
     [("改进 APF：", "引力 + 斥力 + 逃逸项（escape 9 m）+ 走廊约束（14 m）"),
      ("动态层：", "现状：匀速 + 最小距离 + 提前约 4 s 插入 6 s 悬停"),
      ("开题后：", "短时预测（Kalman/CPA-TTC）+ 滚动局部重规划 + 候选机动比较"),
      ("行为：", "风险分级（净空/TTC）→ CRUISE/DETOUR/CLIMB/HOVER/RETURN")],
     "输出：局部修正 / 悬停消解指令 + 行为序列"),
    ("评估、复盘与复现", "指标 · 原型 · 可解释", RGBColor(0x3F, 0xB5, 0x87),
     [("指标：", "安全（净空/碰撞）、最优（路径/时间/能耗）、实时（规划耗时）、鲁棒"),
      ("可复现：", "固定种子、参数与轨迹留存；JSON/CSV 导出"),
      ("可解释：", "规划过程回放、X-Ray 为什么、对比/消融实验"),
      ("原型：", "v4.12：5 关卡 / 连续回放 / 避鸟态势（见第 10 页）")],
     "输出：可复现指标 + 可解释复盘 + 数据集"),
]
for i, (title, sub, color, bullets, output) in enumerate(cards):
    x = 0.83 + i * 3.94
    add_card(s, x, 2.48, 3.74, 3.16, WHITE)
    add_header_bar(s, x, 2.48, 3.74, 0.58, title, color, sub=sub, title_size=14, sub_size=9)
    add_bullets(s, x + 0.14, 3.16, 3.46, 1.94, bullets, accent=color, size=10.3, line_spacing=1.05, space_after=3)
    add_rect(s, x + 0.14, 5.16, 3.46, 0.013, fill=BORDER)
    add_text(s, x + 0.14, 5.23, 3.46, 0.34,
             [{"runs": [(output, FONT, 9.6, True, color)]}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 5.78, 11.67, 0.88, CARD, radius=0.06)
add_text(s, 1.02, 5.84, 11.30, 0.76,
         [{"runs": [("三条主线：", FONT, 10.5, True, NAVY),
                    ("① 规划（3D 多目标 + 运动可行）　② 避障与决策（预测 + 滚动重规划 + 显式兜底）　③ 评估（安全/最优/实时/鲁棒 + 可复现）", FONT, 10.5, False, BODY)],
           "line_spacing": 1.18},
          {"runs": [("研究方式：", FONT, 10.5, True, NAVY),
                    ("仿真模拟（不涉实机）　｜　当前原型用于可行性/可解释验证　｜　开题后重点：在线预测、滚动重规划、正式 ≥50 seeds 实验", FONT, 10.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 5, "【约 30 秒】总体采用五层架构：环境建模—全局规划—局部避障—行为决策—评估输出，并有两个反馈环：动态预测/风险回流局部规划，评估结果回流权重与阈值。"
              "三条主线：规划用 3D 多目标 A* 加运动可行速度剖面；避障/决策用改进 APF、滚动时域、预测与五原子行为并配显式兜底；"
              "评估用安全/最优/实时/鲁棒四维指标与可复现实验。下面两页分别展开关键技术和现状/计划边界。")

# ===================================================================== 6 KEY TECH 1
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 6, kicker="05 · 关键技术 I")
add_title_pill(s, "关键技术一：三维环境建模与全局规划", 5.85)

add_card(s, 0.83, 1.16, 5.78, 5.02, WHITE)
add_header_bar(s, 0.83, 1.16, 5.78, 0.58, "环境模型与安全裕度（3D）", BLUE, sub="逐障碍半径 · 三维净空 · 风/电/动力学约束", title_size=14, sub_size=9)
left_items = [
    ("地形：", "200×200 栅格 / 400 m 见方 / 2 m 分辨率；5 座山峰 0–266 m，NW–SE 山脊 + 2 个垭口。"),
    ("障碍：", "260 树（冠幅 5–7 m、高 28–48 m）、8 建筑（r 8–14 m）、2 禁飞区、2–4 飞鸟；逐障碍半径，不用统一半径。"),
    ("净空：", "min_clearance = 机体中心到障碍表面的 3D 距离；安全阈值 = 5.0（安全距离）+ 0.5（机体半径）= 5.5 m。"),
    ("膨胀：", "规划按水平 r + safety + 4.5 m、垂直 top + safety + 2.5 m 膨胀；3D 搜索高度 AGL 8–60 m（xy 4 m / y 6 m / 50 层）。"),
    ("约束：", "风场（3 m/s @315°，地形增益/剪切）、电池（111 Wh，可用 88.8 Wh，返航余量 25%）、动力学（巡航 8 / 最大 15 m/s；加/减速 2.5；爬升 4 / 下降 5 m/s）。"),
    ("动态：", "鸟 2–8 m/s 匀速直线；判定扣鸟半径 0.5 m + 位置不确定性 0.5 m（保守）；动态最小距离单独统计。"),
]
add_bullets(s, 0.99, 1.86, 5.46, 4.20, left_items, accent=BLUE, size=10.9, line_spacing=1.10, space_after=5)

add_card(s, 6.72, 1.16, 5.78, 5.02, WHITE)
add_header_bar(s, 6.72, 1.16, 5.78, 0.58, "多目标 3D A* 与运动可行后处理", BLUE, sub="26 邻域 · 加权启发 · 速度剖面", title_size=14, sub_size=9)

add_round_rect(s, 6.88, 1.88, 5.46, 1.64, PALE_BLUE, radius=0.04)
add_text(s, 7.02, 1.94, 5.20, 1.54,
         [{"runs": [("3D A*（主方法）：", FONT, 10.3, True, DEEP_BLUE),
                    ("g = L + 0.6|Δy| + 0.10·slope·L + 0.20·max(0, 20−d_threat)；", FONT, 10.0, False, INK),
                    ("f = g + 1.6·h", FONT, 10.0, True, DEEP_BLUE)], "line_spacing": 1.12},
          {"runs": [("2.5D 对照（五项）：", FONT, 10.3, True, DEEP_BLUE),
                    ("L + 0.5Δh + 0.15·slope·L + 0.20(16−d_threat) + 0.05·E", FONT, 9.9, False, INK)], "space_before": 2, "line_spacing": 1.12},
          {"runs": [("L 步长｜Δy 高度变化｜d_threat 距最近障碍水平距离；3D 的能耗为后验指标，不进搜索代价。", FONT, 9.1, False, MUTED)], "space_before": 2, "line_spacing": 1.12}],
         margins=(0.02, 0.02, 0.02, 0.02))

right_items = [
    ("搜索：", "26 邻域；xy 4 m / y 6 m / 50 层；AGL 8–60 m；加权启发 w_h=1.6 用少量最优性换搜索规模。"),
    ("后处理：", "Chaikin 平滑 + 速度剖面：曲率 v²κ ≤ 2.5、爬升/下降率、加减速约束、逆风空速补偿（空速 ≤15 m/s）。"),
    ("输出：", "满足运动约束的三维航迹 + 速度剖面 + 行为段（绕行/爬升/悬停）；代价与指标同源。"),
    ("对照：", "2.5D A*+APF、纯 APF 为固定对照；RRT*/学习类只作扩展，不列入硬性实验承诺。"),
]
add_bullets(s, 6.88, 3.64, 5.46, 1.92, right_items, accent=BLUE, size=10.6, line_spacing=1.07, space_after=4)
add_text(s, 6.88, 5.64, 5.46, 0.40,
         [{"runs": [("输出：可执行的 3D 航迹 + 速度剖面（供仿真、回放与指标计算）", FONT, 10.3, True, DEEP_BLUE)]}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.28, 11.67, 0.66, PALE_ORANGE, radius=0.05)
add_rect(s, 0.83, 6.28, 0.09, 0.66, fill=ORANGE)
add_text(s, 1.04, 6.32, 11.30, 0.58,
         [{"runs": [("回应“路径 ≤ 基准 A* 1.2×”：", FONT, 10.5, True, DEEP_ORANGE),
                    ("加权启发 w_h=1.6 以及“绕行系数 1.73（相对直飞）”都不是 1.2× 口径；开题后以标准 A*（w_h=1.0）为基准对照，报告长度比与 1.2× 符合率；必要时做权重/重启与敏感性分析。", FONT, 10.5, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 6, "【约 60 秒】关键技术一：先把环境和安全裕度说准。地形 400 m 见方、2 m 栅格、5 座山峰；障碍 260 树、8 建筑、2 禁飞区、2–4 鸟，全部按各自半径；安全阈值是 5.0 加机体 0.5 等于 5.5 m；"
              "规划膨胀水平 r+safety+4.5、垂直 top+safety+2.5；高度层 AGL 8–60 m；同时受风、电、动力学约束。"
              "全局用 3D A* 26 邻域，代价按公式是长度 + 0.6 倍高度变化 + 0.10 坡度 + 0.20 威胁，加权启发 1.6；注意能耗在 3D 中是后验指标，2.5D 对照才是五项加权，这里纠正旧版说法。"
              "后处理做 Chaikin 平滑和速度剖面。最后主动说明：绕行系数 1.73 是相对直飞，任务书 1.2× 是相对基准 A*，两个口径不同；正式实验以标准 A* 为对照报告长度比，这是开题后要做的验证。")

# ===================================================================== 7 KEY TECH 2
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 7, kicker="06 · 关键技术 II")
add_title_pill(s, "关键技术二：动态避障、行为决策与安全兜底", 6.55)

add_card(s, 0.83, 1.14, 5.76, 2.08, WHITE)
add_header_bar(s, 0.83, 1.14, 5.76, 0.42, "当前原型已实现（v4.12 · 预实验）", DEEP_GREEN, title_size=12.5)
add_bullets(s, 0.99, 1.64, 5.46, 1.52, [
    ("鸟模型：", "匀速直线 + 偏移 20–45 m；判定按 3D 距离，扣鸟半径 0.5 m + 不确定性 0.5 m。"),
    ("冲突消解：", "低于 safety_eff（5.5 m）时，在冲突前约 10 点（≈4 s）插入 6 s 悬停；默认 3 次全消解，动态最小 9.08 m。"),
    ("已有：", "静态 3D A*、风/电/NZF、失效保护、感知受限滚动重规划（5 seeds）。"),
    ("尚未：", "在线 Kalman/CPA-TTC、空间机动、滚动局部重规划实验（见右栏）。"),
], accent=DEEP_GREEN, size=10.4, line_spacing=1.03, space_after=3)

add_card(s, 6.74, 1.14, 5.76, 2.08, WHITE)
add_header_bar(s, 6.74, 1.14, 5.76, 0.42, "开题后拟开展（研究重点）", ORANGE, title_size=12.5)
add_bullets(s, 6.90, 1.64, 5.46, 1.52, [
    ("预测：", "匀速基线 vs Kalman/CPA-TTC；不确定性包络；可选速度障碍（VO）对照。"),
    ("滚动重规划：", "目标 p95 ≤100 ms / ≥10 Hz；事件触发（TTC/净空/新鸟入感知圈）+ 局部固定窗口 + 缓存/增量/向量化；必要时分层降级。"),
    ("冲突消解：", "等待 / 减速 / 侧向 / 抬升候选，按时间、能耗、净空、动力学代价排序。"),
    ("感知受限：", "对比 0/40/80/150 m 下成功率、重规划次数、耗时与安全。"),
], accent=ORANGE, size=10.2, line_spacing=1.03, space_after=3)

add_card(s, 0.83, 3.38, 6.86, 3.12, WHITE)
add_header_bar(s, 0.83, 3.38, 6.86, 0.42, "风险分级 → 五原子行为（当前配置）", RGBColor(0x3F, 0xB5, 0x87), title_size=12.5)
behavior_rows = [
    ("安全：净空 ≥10 m 且 TTC ≥4 s", "CRUISE 直飞", DEEP_GREEN, PALE_GREEN),
    ("警告：净空 <10 m 或 TTC <4 s", "DETOUR 绕行", DEEP_BLUE, PALE_BLUE),
    ("危险：净空 <5.5 m", "HOVER 悬停等待（当前）", DEEP_ORANGE, PALE_ORANGE),
    ("危险：TTC <2 s 但净空足", "DETOUR 绕行", DEEP_BLUE, PALE_BLUE),
    ("高度机动（3D 高度层承载）", "CLIMB 爬升（标签待完善）", MUTED, CARD),
    ("失效保护（低电/强风/感知受限/无解/动态未解）", "RETURN 返航；动态未解→HOVER", RGBColor(0xB8, 0x3C, 0x36), PALE_RED),
]
yy = 3.88
for cond, beh, color, fill in behavior_rows:
    add_round_rect(s, 0.99, yy, 6.54, 0.32, fill=fill, radius=0.2, line=BORDER)
    add_text(s, 1.08, yy, 4.12, 0.32,
             [{"runs": [(cond, FONT, 9.2, False, BODY)]}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    add_text(s, 5.12, yy, 2.34, 0.32,
             [{"runs": [(beh, FONT, 9.0, True, color)], "align": PP_ALIGN.RIGHT}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    yy += 0.355
add_text(s, 0.99, 6.00, 6.54, 0.42,
         [{"runs": [("注：五原子行为 = CRUISE/DETOUR/CLIMB/HOVER/RETURN；当前决策器输出 CRUISE/DETOUR/HOVER，RETURN 由失效保护触发，CLIMB 由 3D 高度层承载；显式候选与代价排序为开题后完善。", FONT, 8.5, False, FAINT)], "line_spacing": 1.08}],
         margins=(0, 0, 0, 0))

add_card(s, 7.84, 3.38, 4.66, 3.12, WHITE)
add_header_bar(s, 7.84, 3.38, 4.66, 0.42, "无解判据与失效保护", ORANGE, title_size=12.5)
add_bullets(s, 8.00, 3.90, 4.36, 1.60, [
    ("无解判据：", "候选为空 / 全部不满足安全阈值 / 规划失败 → 显式进入兜底，不静默卡死。"),
    ("失效保护：", "低电（剩余 < 返航余量）、风场不可行、感知受限、无解 → RETURN；动态未消解 → HOVER（决策级保护）。"),
    ("预实验回归：", "默认场景 0 碰撞、3 次悬停、动态最小 9.08 m；5 类构造用例 5/5 给出正确动作（小样本 smoke）。"),
], accent=ORANGE, size=10.1, line_spacing=1.04, space_after=3)
add_round_rect(s, 8.00, 5.62, 4.34, 0.62, PALE_ORANGE, radius=0.04)
add_text(s, 8.10, 5.64, 4.14, 0.58,
         [{"runs": [("100 ms 路线：", FONT, 9.5, True, DEEP_ORANGE), ("事件触发 + 固定局部窗口 + 缓存/增量 + 并行/向量化；高频 APF、低频局部搜索分层降级；按 p95 与失败率报告。", FONT, 9.5, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 7, "【约 65 秒】关键技术二是动态避障与兜底，我特别把“现在做到哪”和“开题后做什么”分开讲。"
              "当前原型：鸟按匀速直线 + 0.5 m 不确定性，若预测 3D 最小距离低于 5.5 m，就在冲突前约 4 s 插入 6 s 悬停；默认场景 3 次悬停、0 碰撞、动态最小 9.08 m。"
              "但这只是时间维等待：还没有在线 Kalman/CPA-TTC、空间机动和滚动局部重规划实验，这是开题后重点。"
              "开题后：预测升级、滚动重规划目标 p95 ≤100 ms / ≥10 Hz（事件触发、固定局部窗口、缓存/增量/向量化、分层降级）；冲突消解扩展为等待/减速/侧向/抬升候选比较；感知半径 0/40/80/150 m 做权衡。"
              "行为上：当前配置安全/警告/危险按净空 10/5.5 m 与 TTC 4/2 s 分级，映射到 CRUISE/DETOUR/HOVER，RETURN 由低电/强风/感知受限/无解触发，动态未解兜底 HOVER；CLIMB 由 3D 高度层承载，显式行为标签后续完善。")

# ===================================================================== 8 PRETEST 1 STATIC
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 8, kicker="07 · 预实验 I")
add_title_pill(s, "预实验一：静态基准对比（30 seeds）", 5.75)

add_text(s, 0.83, 1.14, 8.6, 0.32,
         [{"runs": [("预实验（无鸟静态基准）：", FONT, 11.8, True, NAVY),
                    ("30 seeds × 260 树 / 8 建筑 / 2 禁飞区", FONT, 11.8, False, MUTED)]}], margins=(0, 0, 0, 0))
add_round_rect(s, 9.55, 1.10, 2.95, 0.36, fill=PALE_BLUE, radius=0.5)
add_text(s, 9.55, 1.10, 2.95, 0.36,
         [{"runs": [("正式实验：3 类场景 × ≥50 seeds", FONT, 10, True, DEEP_BLUE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

tbl_shape = s.shapes.add_table(4, 7, Inches(0.83), Inches(1.56), Inches(11.67), Inches(1.92))
tbl = tbl_shape.table
tbl.first_row = False
tbl.horz_banding = False
widths = [2.27, 1.33, 1.33, 1.67, 1.67, 1.67, 1.73]
for i, w in enumerate(widths):
    tbl.columns[i].width = Inches(w)
tbl.rows[0].height = Inches(0.50)
for i in range(1, 4):
    tbl.rows[i].height = Inches(0.47)
headers = ["方法", "严格成功率", "任务可行率", "平均最小净空", "平均路径长度", "平均飞行时间", "平均能耗"]
for j, h in enumerate(headers):
    set_table_cell(tbl.cell(0, j), h, size=11.2, bold=True, color=WHITE, fill=NAVY)
rows_data = [
    ("3D A*（主方法）", "100%", "100%", "8.48 m", "512.6 m", "95.6 s", "10.48 Wh", PALE_GREEN, DEEP_GREEN),
    ("2.5D A*+APF", "73.3%", "30.0%", "8.17 m", "3141.8 m", "534.2 s", "78.19 Wh", WHITE, INK),
    ("纯 APF（无全局引导）", "0%", "0%", "—", "发散 / 多数超时", "—", "—", PALE_RED, RGBColor(0xB8, 0x3C, 0x36)),
]
for i, row in enumerate(rows_data, start=1):
    fill, c = row[-2], row[-1]
    for j in range(7):
        txt = row[j]
        color = NAVY if j == 0 else c
        bold = j == 0 or (i == 1 and j in (1, 2)) or (i == 3 and j in (1, 2))
        set_table_cell(tbl.cell(i, j), txt, size=11.2 if j else 11.0, bold=bold, color=color, fill=fill,
                       align=PP_ALIGN.LEFT if j == 0 else PP_ALIGN.CENTER)

add_text(s, 0.83, 3.56, 11.67, 0.54,
         [{"runs": [("口径：", FONT, 9.3, True, NAVY),
                    ("严格成功率 = 到达且 3D 最小净空 ≥ 安全阈值（5.5 m = 安全 5.0 + 机体 0.5）；任务可行率 = 严格成功 + 动态避障、电量、风场、动力学可行。预实验为无鸟静态基准，正式实验扩展到 3 类场景 × ≥50 seeds。", FONT, 9.3, False, MUTED)]},
          {"runs": [("† 纯 APF 多数超时：原均值路径 6263.8 m / 飞行 1044.0 s / 能耗 12111.9 Wh 为含超时任务的累计均值，只作反面参照，不参与能效比较；预实验全程 0 碰撞（按安全阈值检查）。", FONT, 9.0, False, FAINT)]}],
         margins=(0, 0, 0, 0))

insights = [
    ("3D A*（主方法）：静态可行", "严格 100%、可行 100%；平均净空 8.48 m、路径 512.6 m、95.6 s、10.48 Wh。作为后续动态/消融实验的共同基线。", DEEP_GREEN, PALE_GREEN),
    ("2.5D A*+APF：到达但常不可行", "严格 73.3%、任务可行率仅 30.0%；路径 3141.8 m、时间 534.2 s 显著劣化。说明密集三维场景必须做全局 3D 规划；正式实验补“失败类型分解”。", DEEP_BLUE, PALE_BLUE),
    ("纯 APF：局部极小/超时", "严格与可行均 0%，多数任务发散或超时；仅作无全局引导的反面参照，不用于能效比较。", RGBColor(0xB8, 0x3C, 0x36), PALE_RED),
]
for i, (title, desc, color, fill) in enumerate(insights):
    x = 0.83 + i * 3.94
    add_round_rect(s, x, 4.30, 3.74, 1.50, fill=fill, radius=0.05, line=BORDER)
    add_rect(s, x, 4.30, 0.07, 1.50, fill=color)
    add_text(s, x + 0.18, 4.38, 3.42, 0.30,
             [{"runs": [(title, FONT, 11.8, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.18, 4.72, 3.42, 0.96,
             [{"runs": [(desc, FONT, 10.4, False, BODY)], "line_spacing": 1.18}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.00, 11.67, 0.72, CARD, radius=0.06)
add_text(s, 1.02, 6.00, 11.30, 0.72,
         [{"runs": [("初步结论：", FONT, 11, True, NAVY),
                    ("在 260 树密集三维场景中，3D A* 静态可行且显著优于 2.5D+APF/纯 APF；动态/感知/兜底目前只是小样本可行性验证，正式 50-seed 实验与消融是开题后核心工作。", FONT, 11, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 8, "【约 45 秒】预实验第一页只讲无鸟静态基准：30 seeds、260 树、8 建筑、2 禁飞区。3D A* 严格成功率 100%、任务可行率 100%，平均净空 8.48 m、路径 512.6 m、95.6 s、10.48 Wh；"
              "2.5D+APF 严格 73.3% 但可行率只有 30%，路径 3.1 km、时间 534 s，说明它很多是“到了但以悬停/不可行结束”，也说明山区密集三维必须做 3D 全局规划；"
              "纯 APF 为 0%，多数超时，原均值 6263.8 m / 1044 s / 12111.9 Wh 是含超时的累计均值，只作反面参照，不作为能效比较。"
              "口径提前说清：严格成功率、任务可行率、5.5 m 阈值；正式实验按 3 类场景 ×≥50 seeds 重跑。")

# ===================================================================== 9 PRETEST 2 DYNAMIC
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 9, kicker="08 · 预实验 II")
add_title_pill(s, "预实验二：含鸟动态场景、感知受限与失效保护", 6.70)

add_text(s, 0.83, 1.14, 8.1, 0.32,
         [{"runs": [("默认含鸟场景实跑：", FONT, 11.5, True, NAVY),
                    ("seed 20261210 · 4 只飞鸟 · 3 次 × 6 s 悬停 · 0 碰撞", FONT, 11.5, False, MUTED)]}], margins=(0, 0, 0, 0))
add_round_rect(s, 8.46, 1.10, 4.04, 0.36, fill=PALE_ORANGE, radius=0.5)
add_text(s, 8.46, 1.10, 4.04, 0.36,
         [{"runs": [("单次实跑 vs 30-seed 静态基准：不可直接比", FONT, 9.5, True, DEEP_ORANGE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

metrics = [("9.19 m", "最小三维净空"), ("588.35 m", "路径长度"), ("121.78 s", "飞行时间"),
           ("12.68 Wh", "能耗"), ("85.72%", "剩余可用电量"), ("0.98 s", "全局 3D A* 规划耗时")]
for i, (val, lab) in enumerate(metrics):
    col, row = i % 3, i // 3
    x = 0.83 + col * 2.45
    y = 1.62 + row * 0.86
    add_round_rect(s, x, y, 2.30, 0.76, fill=CARD, radius=0.12)
    add_rect(s, x, y, 0.06, 0.76, fill=BLUE if i < 3 else GREEN)
    add_text(s, x + 0.14, y + 0.05, 2.08, 0.36,
             [{"runs": [(val, FONT, 14.5, True, NAVY)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.14, y + 0.42, 2.08, 0.26,
             [{"runs": [(lab, FONT, 9.2, False, MUTED)]}], margins=(0, 0, 0, 0))

add_text(s, 0.83, 3.36, 7.35, 0.28,
         [{"runs": [("扩展 12,358 节点 ｜ 航点 107 个 ｜ 路径代价 661.39 ｜ 直飞约 339 m ｜ 绕行系数 1.73（相对直飞，非 1.2× 口径）", FONT, 9.6, False, MUTED)]}],
         margins=(0, 0, 0, 0))

info_rows = [
    ("动态避鸟：", "4 只鸟、3 次 6 s 悬停（共 18 s，默认实窗 33.2–39.2 / 45.2–51.2 / 76.2–82.2 s）；动态最小间距 9.08 m（阈值 5.5 m）；全部冲突消解、0 碰撞。"),
    ("感知受限（80 m，5 seeds）：", "5/5 到达、7–9 次滚动重规划；累计规划 0.09–1.06 s，前几次单次约 0.1–0.43 s —— 尚不能保证每次 ≤100 ms，是开题后重点。"),
    ("失效保护（5 类构造用例）：", "低电 / 强风 / 感知受限 / 无解 → RETURN；动态未消解 → HOVER；5/5 回归通过（小样本 smoke，不是统计结论）。"),
]
yy = 3.68
for lead, text in info_rows:
    add_text(s, 0.83, yy, 7.35, 0.46,
             [{"runs": [("▪ ", FONT, 10.8, True, DEEP_GREEN), (lead, FONT, 10.8, True, INK), (text, FONT, 10.6, False, BODY)], "line_spacing": 1.08}],
             margins=(0, 0, 0, 0))
    yy += 0.44

add_round_rect(s, 0.83, 5.14, 3.56, 0.44, fill=PALE_GREEN, radius=0.06, line=BORDER)
add_text(s, 0.93, 5.14, 3.38, 0.44,
         [{"runs": [("已有：静态/含鸟/感知/兜底验证", FONT, 9.8, True, DEEP_GREEN)]}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_round_rect(s, 4.52, 5.14, 3.66, 0.44, fill=PALE_ORANGE, radius=0.06, line=BORDER)
add_text(s, 4.62, 5.14, 3.48, 0.44,
         [{"runs": [("待完成：在线预测/滚动重规划/正式 50 seeds", FONT, 9.8, True, DEEP_ORANGE)]}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

img_y = 1.62
yy = add_picture_card(s, CROP_HOVER, 8.46, img_y, 4.04, "连续 3D 回放：悬停让行 6 s（原型表现层）")
add_round_rect(s, 8.46, yy + 0.08, 4.04, 1.46, fill=CARD, radius=0.05)
add_text(s, 8.60, yy + 0.14, 3.78, 1.34,
         [{"runs": [("读图：", FONT, 9.8, True, NAVY), ("无人机悬停等鸟先过，飞鸟近距掠过；HUD 显示倒计时与实时距离（视觉口径）。", FONT, 9.8, False, BODY)], "line_spacing": 1.18},
          {"runs": [("注意：", FONT, 9.8, True, DEEP_ORANGE), ("回放避鸟层用视觉航迹（birdMotion）对齐画面；判定仍用后端匀速预测 + 0.5 m 不确定性，二者不混用。", FONT, 9.8, False, BODY)], "line_spacing": 1.18, "space_before": 4}],
         margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.18, 11.67, 0.62, PALE_BLUE, radius=0.06)
add_text(s, 0.99, 6.18, 11.38, 0.62,
         [{"runs": [("口径提醒：", FONT, 9.8, True, NAVY),
                    ("静态基准（8.48 m / 512.6 m）与默认含鸟场景（9.19 m / 588.35 m）的布局、动态、风场与悬停不同，不可直接比较；正式实验将在 3 类场景 ×≥50 seeds 下同口径对照。", FONT, 9.8, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 9, "【约 60 秒】第二页预实验是默认含鸟场景的单次实跑，注意它和上一页静态 30-seed 基准不可直接比较：这个场景有 4 只鸟、3 次悬停、风场/布局也不同。"
              "数字：最小三维净空 9.19 m、路径 588.35 m、飞行 121.78 s、能耗 12.68 Wh、剩余可用电量 85.72%、全局 3D A* 规划 0.98 s；3 次 6 s 悬停全部消解，动态最小间距 9.08 m，0 碰撞。"
              "感知受限 80 m 只有 5 个种子：5/5 到达、7–9 次重规划，累计 0.09–1.06 s，前几次单次 0.1–0.43 s，尚不能保证每次 ≤100 ms；5 类失效保护构造用例 5/5 给对动作，这只是小样本回归。"
              "右侧是原型回放：连续 3D 悬停让行；注意视觉鸟轨迹与后端判定口径不同，避免把演示当算法数据。")

# ===================================================================== 10 SYSTEM PROTOTYPE
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 10, kicker="09 · 系统原型", hint="可选展示（约 30 秒）· 限时 5 分钟可略过")
add_title_pill(s, "系统原型：从“能算”到“可复盘”", 5.35)

add_round_rect(s, 0.83, 1.14, 11.67, 0.46, CARD, radius=0.22)
add_text(s, 1.04, 1.14, 11.25, 0.46,
         [{"runs": [("已实现 v4.12 原型：", FONT, 11.5, True, NAVY),
                    ("FastAPI 纯函数引擎 + Vue3/Three.js；用于可行性与可解释验证，不是最终结论；开题后作为实验平台，不再扩散功能。", FONT, 11.5, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

feat = [
    ("规划过程与三维场景", "planning_xray.png", "搜索 → 回溯 → 平滑：以墙钟约 7.7 s 回放；HUD 实时显示扩展节点、采样、开放集峰值；地形/树障/禁飞区/风场同屏。"),
    ("算法复盘 X-Ray", "xray_overview.png", "回答“为什么这样绕/这样等”：直飞冲突、净空剖面、决策分段 why、事件与悬停让行；默认简洁图层，可切算法/环境。"),
    ("同场景对比与消融", "compare_planners.png", "3D A* / 2.5D+APF / 纯 APF + 去飞鸟/去禁飞区/去风场/无起降；未到达/部分如实标注，避免把 APF 回环误读为路径。"),
]
for i, (title, img, desc) in enumerate(feat):
    x = 0.83 + i * 3.94
    add_card(s, x, 1.74, 3.74, 4.28, WHITE)
    add_text(s, x + 0.16, 1.84, 3.42, 0.30,
             [{"runs": [(f"0{i+1}  ", FONT, 10.5, True, BLUE), (title, FONT, 12.5, True, INK)]}], margins=(0, 0, 0, 0))
    add_picture_card(s, REPO / img, x + 0.15, 2.20, 3.44, None)
    add_text(s, x + 0.16, 4.62, 3.42, 1.20,
             [{"runs": [(desc, FONT, 10.2, False, BODY)], "line_spacing": 1.18}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.14, 11.67, 0.66, CARD, radius=0.06)
add_text(s, 1.00, 6.14, 11.36, 0.28,
         [{"runs": [("5 个演示关卡：", FONT, 10.2, True, NAVY),
                    ("垭口 / 密林走廊 / 村落禁飞区 / 飞鸟走廊 / 低电压力返航　｜　自动化：后端 42 tests · 前端 explain 26 + playback 11 + birdMotion 10 · 关键交互/响应式 smoke", FONT, 10.2, False, BODY)]}],
         margins=(0, 0, 0, 0))
add_text(s, 1.00, 6.50, 11.36, 0.26,
         [{"runs": [("说明：规划过程为采样回放（非逐帧真实耗时）；2.5D 的 APF 力矢量未逐帧动画；建筑视觉模型贴合碰撞圆柱、不参与后端几何。", FONT, 9.2, False, FAINT)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 10, "【约 30 秒，可选】这页展示原型，支撑“可解释/可复盘”，不是最终实验结论：规划过程回放、X-Ray 复盘、对比/消融三块；另有 5 个关卡与自动化测试。"
              "注意三点边界：规划过程是采样回放不是逐帧真实耗时；2.5D APF 力矢量未逐帧动画；建筑只是贴合碰撞圆柱的视觉模型。开题后把原型作为实验平台，不再扩散功能。")

# ===================================================================== 11 EXPERIMENT + SCHEDULE
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 11, kicker="10 · 实验与进度")
add_title_pill(s, "实验设计与进度安排：把问题变成可验证的证据", 6.95)

add_text(s, 0.83, 1.12, 7.65, 0.30,
         [{"runs": [("正式实验矩阵（目标：3 类场景 × ≥50 seeds）", FONT, 12.2, True, NAVY)]}], margins=(0, 0, 0, 0))
exp_rows = [
    ("基线对比", "3D A*（主）/ 2.5D A*+APF / 纯 APF；3 场景 × ≥50 seeds", "严格成功率、任务可行率、净空、路径、时间、能耗、碰撞", "主方法有效性"),
    ("动态/预测消融", "去动态预测、去悬停；匀速 vs Kalman/CPA-TTC（拟）", "动态最小间距、悬停次数/时长、成功率、任务时间", "动态层贡献"),
    ("决策/走廊消融", "去威胁项、去走廊约束、去动态预测、去兜底（逐步）", "成功率、无解正确率、路径/时间", "各模块必要性"),
    ("密度鲁棒性", "200 → 300 树（+50%）", "成功率降幅 ≤10 pp、路径/时间", "任务书要求"),
    ("参数敏感", "safety 3–12 m；感知 0/40/80/150 m；鸟数 0/2/4；不确定性 0/0.5/1.0", "重规划次数/耗时、净空、能耗、成功率", "边界与权重整定"),
]
tbl_shape = s.shapes.add_table(6, 4, Inches(0.83), Inches(1.48), Inches(7.65), Inches(3.42))
tbl = tbl_shape.table
tbl.first_row = False
tbl.horz_banding = False
for i, w in enumerate([1.36, 2.50, 2.20, 1.59]):
    tbl.columns[i].width = Inches(w)
tbl.rows[0].height = Inches(0.40)
for i in range(1, 6):
    tbl.rows[i].height = Inches(0.60)
for j, h in enumerate(["实验组", "设置 / 变量", "主要指标", "目的"]):
    set_table_cell(tbl.cell(0, j), h, size=9.8, bold=True, color=WHITE, fill=NAVY)
for i, row in enumerate(exp_rows, start=1):
    fill = WHITE if i % 2 else CARD
    for j, txt in enumerate(row):
        set_table_cell(tbl.cell(i, j), txt, size=9.3, bold=(j == 0), color=NAVY if j == 0 else BODY,
                       fill=fill, align=PP_ALIGN.LEFT if j in (0, 1) else PP_ALIGN.CENTER)

add_round_rect(s, 0.83, 5.04, 7.65, 1.22, PALE_BLUE, radius=0.05)
add_text(s, 1.00, 5.10, 7.34, 1.10,
         [{"runs": [("评价口径：", FONT, 10.2, True, DEEP_BLUE),
                    ("严格成功率 = 到达且 3D 净空 ≥5.5 m；可行率另加动态/电量/风场/动力学；未到达/超时单列，不用累计均值混算；报告均值 + 中位数/p95 + 失败分类。", FONT, 10.2, False, BODY)], "line_spacing": 1.15},
          {"runs": [("达标线：", FONT, 10.2, True, DEEP_BLUE),
                    ("严格成功率 ≥90% · 最小净空 ≥5 m · 碰撞 0 · 全局 ≤2 s · 局部 ≤100 ms（≥10 Hz）· 路径 ≤基准 A* 1.2× · 密度 +50% 降幅 ≤10 pp。", FONT, 10.2, False, BODY)], "space_before": 3, "line_spacing": 1.15}],
         margins=(0, 0, 0, 0))

add_text(s, 8.72, 1.12, 3.80, 0.30,
         [{"runs": [("进度安排（2026.12–2027.05）", FONT, 12.2, True, NAVY)]}], margins=(0, 0, 0, 0))
steps = [
    ("2027.01", "开题（1.11）；预测/滚动重规划原型；局部 ≤100 ms 优化起步", BLUE),
    ("2027.02", "正式 3 场景 ×≥50 seeds 基线复测；中期准备", CYAN),
    ("2027.03", "消融 / 密度 +50% / 感知 / 参数敏感；中期检查", MID_CYAN),
    ("2027.04", "数据分析、论文实验章与初稿", GREEN),
    ("2027.05", "修改 / 查重 / 定稿 / 答辩", RGBColor(0x3F, 0xB5, 0x87)),
]
yy = 1.50
for date, text, color in steps:
    add_round_rect(s, 8.72, yy, 3.80, 0.86, fill=CARD, radius=0.08)
    add_rect(s, 8.72, yy, 0.07, 0.86, fill=color)
    add_text(s, 8.88, yy + 0.06, 1.10, 0.28,
             [{"runs": [(date, FONT, 10.2, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, 8.88, yy + 0.32, 3.48, 0.50,
             [{"runs": [(text, FONT, 9.7, False, BODY)], "line_spacing": 1.12}], margins=(0, 0, 0, 0))
    yy += 0.94

add_round_rect(s, 0.83, 6.40, 11.67, 0.56, PALE_ORANGE, radius=0.05)
add_rect(s, 0.83, 6.40, 0.08, 0.56, fill=ORANGE)
add_text(s, 1.02, 6.40, 11.32, 0.56,
         [{"runs": [("关键风险与应对：", FONT, 9.6, True, DEEP_ORANGE),
                    ("局部 ≤100 ms → 事件触发 + 固定局部窗口 + 缓存/增量 + 加速 + 分层降级并报 p95；1.2× 基准 → 标准 A* 对照 + 权重/重启 + 敏感性；样本/复现 → 固定种子 + 自动脚本；范围 → 固定三基线，RRT*/学习类仅作扩展。", FONT, 9.6, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 11, "【约 40 秒】开题后把工作收敛成五组实验：基线对比、动态/预测消融、决策/走廊消融、密度 +50% 鲁棒性、参数敏感（safety、感知半径、鸟数、不确定性）；"
              "评价口径按严格成功率、可行率、净空/路径/时间/能耗，报告均值+中位数/p95+失败分类，不能拿含超时的累计均值混算。"
              "进度：1 月开题并优化局部 ≤100 ms；2 月正式 50 seeds 基线复测；3 月消融/密度/感知/参数 + 中期检查；4 月数据分析与论文初稿；5 月修改查重答辩。"
              "风险：100 ms 用事件触发/固定局部窗口/缓存/加速/分层降级；1.2× 基准用标准 A* 对照+权重/重启；样本问题用固定种子+自动脚本；范围上固定三基线，RRT*/学习类只作扩展。")

# ===================================================================== 12 REFERENCES
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 12, kicker="11 · 文献")
add_title_pill(s, "已阅读文献（30 篇）与研究支撑", 5.55)

add_round_rect(s, 0.83, 1.12, 11.67, 0.64, CARD, radius=0.06)
add_text(s, 1.00, 1.14, 11.35, 0.60,
         [{"runs": [("共 30 篇：", FONT, 10.3, True, NAVY),
                    ("中文 7 / 外文 23（期刊 / 顶会为主）　｜　检索：知网、IEEE Xplore、Web of Science　｜　研究现状、不足与切入点见第 3 页", FONT, 10.3, False, MUTED)],
           "line_spacing": 1.12},
          {"runs": [("代表性支撑：", FONT, 9.6, True, DEEP_BLUE),
                    ("图搜索 [2,3,8,11,16,17,20,21,30] · 局部 [4,5,9,10,23,24] · 动态/学习 [6,7,12,13,14,15,25,28,29] · 综述 [1,22,26,27]（[1][4][5] 已核对；格式见报告）", FONT, 9.6, False, BODY)]}],
         margins=(0, 0, 0, 0))

col1 = REFS[:15]
col2 = REFS[15:]
for col, items in enumerate((col1, col2)):
    x = 0.72 + col * 6.08
    paras = []
    for r in items:
        size = 9.1 if r.startswith("[1]") else 9.3
        paras.append({"runs": [(r, REF_FONT, size, False, INK)], "space_after": 2.2, "line_spacing": 0.98})
    add_text(s, x, 1.88, 5.95, 4.98, paras, margins=(0.02, 0.02, 0, 0))
add_notes(s, 12, "【约 15 秒】已阅读文献 30 篇，中文 7、外文 23，覆盖图搜索与轨迹优化、APF/DWA、动态预测/学习、系统与综述；与第 3 页的现状与不足对应。"
              "我核对并修正了 [1][4][5] 的卷期页码：[1] 是 2026 年航空学报 47(9): 1-32（DOI 10.7527/S1000-6893.2025.33388），[4] 998-1006，[5] 36-39+51。")

# ===================================================================== 13 CLOSING
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
s.shapes.add_picture(str(LOGO), Inches(6.08), Inches(0.52), Inches(1.17), Inches(1.15))
add_rect(s, 0, 2.18, 13.333, 2.78, fill=NAVY)
add_rect(s, 0, 2.18, 13.333, 0.055, fill=BLUE)
add_rect(s, 0, 4.905, 13.333, 0.055, fill=BLUE)
add_text(s, 0.7, 2.74, 11.93, 0.86,
         [{"runs": [("恳请各位老师批评指正", FONT, 40, True, WHITE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 0.7, 3.72, 11.93, 0.42,
         [{"runs": [("THANK  YOU  FOR  YOUR  GUIDANCE", FONT, 17, False, RGBColor(0xB8, 0xC8, 0xE0))], "align": PP_ALIGN.CENTER}],
         margins=(0, 0, 0, 0))
add_text(s, 0.7, 5.46, 11.9, 0.36,
         [{"runs": [("答辩人：＿＿＿＿＿＿　　　指导教师：＿＿＿＿＿＿", FONT, 14, False, MUTED)], "align": PP_ALIGN.CENTER}],
         margins=(0, 0, 0, 0))
add_text(s, 0.7, 5.98, 11.9, 0.34,
         [{"runs": [("南京航空航天大学 · 计算机科学与技术学院 · 计算机科学与技术专业　｜　2027 年 1 月 11 日", FONT, 12.5, False, MUTED)], "align": PP_ALIGN.CENTER}],
         margins=(0, 0, 0, 0))
add_text(s, 0.7, 6.62, 11.9, 0.30,
         [{"runs": [("Q&A 速查见下页备份（参数 / 假设 / 口径 / 追问）", FONT, 9.5, False, FAINT)], "align": PP_ALIGN.CENTER}],
         margins=(0, 0, 0, 0))
add_notes(s, 13, "【约 5 秒】我的汇报到此结束，请各位老师批评指正。")

# ===================================================================== 14 BACKUP
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 14, kicker="附录 · 备份", hint="不计入正式汇报时间 · Q&A 速查")
add_title_pill(s, "备份：关键参数、仿真假设与口径速查", 6.15)

add_card(s, 0.83, 1.16, 5.82, 5.62, WHITE)
add_header_bar(s, 0.83, 1.16, 5.82, 0.50, "关键参数（当前代码默认值）", NAVY, title_size=12.5)
param_items = [
    ("场景：", "200×200 栅格 / 400 m 见方 / 2 m 分辨率；5 峰 0–266 m；260 树 / 8 建筑 / 2 禁飞区 / 2–4 鸟。"),
    ("3D A*：", "26 邻域；xy 4 m / y 6 m / 50 层；AGL 8–60 m；w_h=1.6；w_climb=0.6、w_slope=0.10、w_threat=0.20（威胁范围 20 m）。"),
    ("2.5D 权重：", "length 1.0 / climb 0.5 / slope 0.15 / threat 0.20（16 m）/ energy 0.05。"),
    ("安全阈值：", "安全 5.0 + 机体 0.5 = 5.5 m；规划膨胀 r+safety+4.5、top+safety+2.5；min_clearance 为三维距离。"),
    ("机体：", "巡航 8 / 最大 15 m/s；加/减速 2.5 m/s²；爬升 4 / 下降 5 m/s；电池 111 Wh（可用 88.8 Wh、返航余量 25%）；风 3 m/s@315°。"),
    ("动态：", "鸟 2–8 m/s 匀速直线；判定扣鸟半径 0.5 + 不确定性 0.5；冲突前 ~10 点（≈4 s）插入 6 s 悬停（当前原型）。"),
    ("感知/失效：", "感知 0=全知，80 m 为预实验；局部 APF escape_radius 9 m / corridor 14 m；失效保护为决策级（不模拟返航航迹）。"),
    ("指标口径：", "严格成功率 vs 可行率；3D 净空（中心→障碍表面）不与 2D 投影混用；battery_pct 相对可用电量（100% = 88.8 Wh）；动态最小距离扣鸟半径 0.5 + 不确定性 0.5。"),
]
add_bullets(s, 0.99, 1.78, 5.50, 4.90, param_items, accent=BLUE, size=9.8, line_spacing=1.06, space_after=4)

add_card(s, 6.76, 1.16, 5.74, 2.62, WHITE)
add_header_bar(s, 6.76, 1.16, 5.74, 0.50, "仿真假设与边界（答辩时主动说明）", ORANGE, title_size=12.5)
assumption_items = [
    ("环境：", "2.5D 高程栅格 + 参数化障碍（树冠/建筑圆柱）；400 m 见方；建筑仅贴合碰撞圆柱的视觉模型。"),
    ("动态：", "鸟匀速直线 + 0.5 m 不确定性；未建 GNSS/通信/传感器噪声、未建鸟群交互；回放视觉鸟轨迹 birdMotion 仅用于表现。"),
    ("运动/保护：", "速度剖面 + 动力学可行性，不是全六自由度姿态控制；RTH 为决策级（未模拟返航航迹）；动态未消解兜底 HOVER。"),
    ("结论边界：", "全部为仿真结果，不宣称实机可用；正式 50 seeds 与消融尚未完成。"),
]
add_bullets(s, 6.92, 1.74, 5.42, 1.98, assumption_items, accent=ORANGE, size=9.7, line_spacing=1.04, space_after=3)

add_card(s, 6.76, 3.92, 5.74, 2.92, WHITE)
add_header_bar(s, 6.76, 3.92, 5.74, 0.50, "口径与追问速答", DEEP_GREEN, title_size=12.5)
qa_items = [
    ("100 ms？", "当前未保证：前几次 0.1–0.4 s；开题后事件触发 + 局部固定窗口 + 缓存/增量 + 加速 + 分层降级，按 p95 报告。"),
    ("1.2× 基准？", "页面 1.73 是相对直飞系数；1.2× 是相对基准 A*；正式实验以标准 A* 对照报告比值，并调权/重启。"),
    ("2.5D / APF？", "2.5D 严格 73.3%、可行 30%（多到达但不可行）；纯 APF 均值含超时，只作反面参照，不参与能效比较。"),
    ("鸟半径 / 不确定性？", "当前保守 0.5 + 0.5 m（任务书最低 0.3 m）；正式做 0.3/0.5 与 0/0.5/1.0 敏感性。"),
    ("样本量？", "30 seeds 预实验；感知 5 / 保护 5 类为回归 smoke；正式 3 场景 ×≥50 seeds。"),
]
add_bullets(s, 6.92, 4.52, 5.42, 2.24, qa_items, accent=DEEP_GREEN, size=8.9, line_spacing=1.0, space_after=2.5)
add_notes(s, 14, "【备份页，不计入汇报时间】这一页用于问答：左栏是当前代码默认参数；右上主动说明仿真假设与结论边界（鸟匀速+不确定性、无 GNSS/通信噪声、速度剖面而非完整 6DOF、RTH 仅决策级、视觉鸟轨迹仅表现）；"
              "右下是高频追问的速答：100 ms 现状与路线、1.2× 与 1.73 口径、2.5D 严格 73.3%/可行 30%、纯 APF 均值不可比、鸟半径与不确定性、样本量。")

prs.save(OUT)

# companion speaker-notes markdown
md = ["# 开题答辩（扩展版）逐页讲稿与备注\n",
      "> 对应 `开题答辩_低空无人机智能避障路径规划决策系统_答辩版.pptx`（14 页，含 1 页备份）。",
      "> 演讲备注已写入 PPT 备注栏；本文件便于打印/演练。标准汇报约 7 分钟；限时 5 分钟可略过第 10 页并压缩第 2/6/7/11 页。\n"]
titles = {
    1: "封面", 2: "研究背景：山区低空飞行的四个挑战", 3: "研究现状与不足：从已有方法到本课题切入点",
    4: "研究内容：四个关键问题与五项研究内容", 5: "研究方法与技术路线：分层解耦 + 闭环反馈",
    6: "关键技术一：三维环境建模与全局规划", 7: "关键技术二：动态避障、行为决策与安全兜底",
    8: "预实验一：静态基准对比（30 seeds）", 9: "预实验二：含鸟动态场景、感知受限与失效保护",
    10: "系统原型：从“能算”到“可复盘”（可选）", 11: "实验设计与进度安排：把问题变成可验证的证据",
    12: "已阅读文献（30 篇）与研究支撑", 13: "结束页", 14: "备份：关键参数、仿真假设与口径速查（问答用）",
}
for i in range(1, TOTAL + 1):
    md.append(f"\n## 第 {i} 页 · {titles[i]}\n\n{NOTES.get(i, '')}\n")
md.append("\n---\n\n## 5 分钟压缩路线\n\n"
          "- 必讲：1 → 3（只讲空白与四条切入点）→ 4（四问 + 任务指标）→ 6（安全裕度与 3D A* 公式；顺带说明 1.2× 口径）→ 7（现状 vs 计划 + 100 ms 路线）→ 8（静态基准）→ 9（含鸟/感知/兜底）→ 11（实验矩阵与进度）→ 12（文献）→ 13。\n"
          "- 可略：2（背景压缩进第 3 页一句话）、5（技术路线一页带过）、10（原型展示，问答需要时再调出）。\n"
          "- 问答备选：第 14 页（参数 / 假设 / 口径 / 高频追问速答）。\n")
SCRIPT_MD.write_text("\n".join(md), encoding="utf-8")
print("saved", OUT, "slides", len(prs.slides))
print("saved", SCRIPT_MD)