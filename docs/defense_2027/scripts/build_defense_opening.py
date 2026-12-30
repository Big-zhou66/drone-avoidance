# -*- coding: utf-8 -*-
"""Build a NEW 5-page concise opening-defense deck (does not modify any existing PPT).

Follows the advisor's 5-page requirement exactly:
  1 封面（题目/专业/姓名）
  2 研究内容（要解决的问题）
  3 研究方法（解决问题的方法）
  4 实验数据（预实验/可行性）
  5 已阅读文献列表（30 篇）
Aims for an "opening" tone: background/gaps → questions → method → evidence → references,
with less implementation detail and fewer numbers than the 14-page full deck.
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
OUT = DEF / "开题答辩_低空无人机智能避障路径规划决策系统_开题精简版.pptx"
SCRIPT_MD = DEF / "开题精简版_逐页讲稿.md"
LOGO = DEF / "nuaa_logo.png"
ASSETS = DEF / "_build_assets"
ASSETS.mkdir(exist_ok=True)
TOTAL = 5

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

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
prs.core_properties.title = "低空无人机智能避障路径规划决策系统（山区环境仿真）开题答辩 · 5页精简版"
prs.core_properties.author = "开题答辩"
NOTES = {}


def set_font(run, size=12, bold=False, color=INK, name=FONT):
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
            set_font(r, size, bold, color, font)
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
    set_font(r, size, bold, color)
    return shp


def add_title_pill(slide, text, width):
    x = (13.333 - width) / 2
    add_round_rect(slide, x, 0.40, width, 0.64, BLUE, radius=0.5)
    add_text(slide, x, 0.40, width, 0.64,
             [{"runs": [(text, FONT, 21, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0.02, 0.02, 0, 0))


def add_frame(slide, page_no):
    add_rect(slide, 0.29, 0.29, 12.75, 6.82, fill=None, line=BORDER, line_w=0.75)
    add_text(slide, 0.55, 7.16, 8.0, 0.24,
             [{"runs": [("低空无人机智能避障路径规划决策系统（山区环境仿真）· 开题答辩", FONT, 9.5, False, FAINT)]}],
             margins=(0, 0, 0, 0))
    add_text(slide, 11.35, 7.16, 1.43, 0.24,
             [{"runs": [(f"{page_no:02d} / {TOTAL:02d}", FONT, 9.5, True, FAINT)], "align": PP_ALIGN.RIGHT}],
             margins=(0, 0, 0, 0))
    add_text(slide, 9.9, 0.53, 2.85, 0.28,
             [{"runs": [("开题答辩 · 2027.01.11", FONT, 8.5, False, FAINT)], "align": PP_ALIGN.RIGHT}],
             margins=(0, 0, 0, 0))


def add_bullets(slide, x, y, w, h, items, accent=BLUE, size=11.5, line_spacing=1.08, space_after=5):
    paragraphs = []
    for item in items:
        if isinstance(item, dict):
            paragraphs.append(item)
            continue
        if isinstance(item, tuple):
            lead, rest = item
            runs = [("▪ ", FONT, size, True, accent), (lead, FONT, size, True, INK), (rest, FONT, size, False, BODY)]
        else:
            runs = [("▪ ", FONT, size, True, accent), (item, FONT, size, False, BODY)]
        paragraphs.append({"runs": runs, "space_after": space_after, "line_spacing": line_spacing})
    return add_text(slide, x, y, w, h, paragraphs, margins=(0.02, 0.02, 0.02, 0.02))


def add_card(slide, x, y, w, h, fill=WHITE, border=BORDER, accent=None, accent_h=0.08):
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


def set_table_cell(cell, text, size=10.5, bold=False, color=INK, fill=None, align=PP_ALIGN.CENTER):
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
    set_font(r, size, bold, color)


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
                 [{"runs": [(caption, FONT, 9.2, True, MUTED)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    return y + h + (0.33 if caption else 0.02)


def add_notes(slide, page_no, text):
    slide.notes_slide.notes_text_frame.text = text
    NOTES[page_no] = text


def crop_image(src, dst, box):
    im = Image.open(src).convert("RGB")
    im.crop(box).save(dst, optimize=True)
    return dst


# crop stage of the v4.12 bird-hover screenshot (same visual as current prototype)
CROP_HOVER = crop_image(REPO / "replay_bird_hover.png", ASSETS / "opening_hover_stage.png", (24, 76, 1226, 900))

REFS = [
    "[1] 陈谋, 甄子涵, 姜斌. 低空无人机智能避障决策与安全控制技术综述[J]. 航空学报, 2026, 47(9): 1-32.",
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

# =============================================================== 1 TITLE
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
              "下面按老师要求的 5 个部分汇报：研究内容与要解决的问题、研究方法、预实验数据、已阅读文献。")

# =============================================================== 2 CONTENT / PROBLEMS
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 2)
add_title_pill(s, "研究内容：要解决的问题", 4.65)

add_round_rect(s, 0.83, 1.16, 11.67, 0.52, CARD, radius=0.22)
add_text(s, 1.04, 1.16, 8.9, 0.52,
         [{"runs": [("山区低空：", FONT, 13, True, NAVY),
                    ("三维地形 + 密集树障 + 动态飞鸟 + 安全兜底", FONT, 13, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 8.9, 1.16, 3.4, 0.52,
         [{"runs": [("目标：可复现 · 可解释 · 可兜底", FONT, 11.5, True, DEEP_BLUE)], "align": PP_ALIGN.RIGHT}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

problems = [
    ("问题一", CYAN, "山区三维环境的统一表征与安全裕度", "如何统一表征山峰、树冠、建筑、禁飞区与飞鸟，并合理设定三维安全裕度？", "环境建模"),
    ("问题二", BLUE, "多目标全局规划与运动约束的兼容", "如何在路径、爬升、坡度、威胁与能耗之间权衡，同时满足转弯、爬升与加减速约束？", "全局规划"),
    ("问题三", MID_CYAN, "动态障碍的预测与实时重规划", "如何在有限决策周期内完成飞鸟短时预测、冲突风险评估与滚动局部重规划？", "局部避障"),
    ("问题四", ORANGE, "无解场景的显式判据与安全兜底", "如何把“无解”从异常变成可判定状态，并自主输出悬停或返航？", "行为决策"),
]
ys = [1.86, 2.74, 3.62, 4.50]
for i, (tag, color, title, desc, link) in enumerate(problems):
    y = ys[i]
    add_rect(s, 0.83, y, 11.67, 0.82, fill=CARD)
    add_rect(s, 0.83, y, 0.09, 0.82, fill=color)
    add_text(s, 1.05, y + 0.12, 0.85, 0.32,
             [{"runs": [(tag, FONT, 12, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.84, y + 0.06, 8.7, 0.36,
             [{"runs": [(title, FONT, 16, True, INK)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.84, y + 0.44, 8.7, 0.34,
             [{"runs": [(desc, FONT, 12, False, MUTED)]}], margins=(0, 0, 0, 0))
    add_round_rect(s, 10.55, y + 0.22, 1.78, 0.38, fill=WHITE, radius=0.5, line=BORDER)
    add_text(s, 10.55, y + 0.22, 1.78, 0.38,
             [{"runs": [(link, FONT, 10, True, color)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

add_text(s, 0.83, 5.48, 5.0, 0.30,
         [{"runs": [("本课题拟贡献（创新点）", FONT, 12, True, NAVY)]}], margins=(0, 0, 0, 0))
contributions = [
    ("统一 3D 环境与安全裕度模型", CYAN),
    ("多目标 3D 规划 + 运动可行轨迹", BLUE),
    ("预测—滚动重规划—行为—兜底闭环", GREEN),
]
for i, (text, color) in enumerate(contributions):
    x = 0.83 + i * 3.94
    add_round_rect(s, x, 5.80, 3.74, 0.68, fill=WHITE, radius=0.08, line=BORDER)
    add_rect(s, x, 5.80, 0.07, 0.68, fill=color)
    add_round_rect(s, x + 0.17, 5.98, 0.32, 0.32, fill=color, radius=0.5)
    add_text(s, x + 0.17, 5.98, 0.32, 0.32,
             [{"runs": [(str(i + 1), FONT, 10.5, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    add_text(s, x + 0.58, 5.80, 3.04, 0.68,
             [{"runs": [(text, FONT, 11.8, True, INK)]}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

add_text(s, 0.83, 6.64, 11.67, 0.32,
         [{"runs": [("任务书目标：", FONT, 10.5, True, NAVY),
                    ("严格成功率 ≥90% ｜ 最小净空 ≥5 m ｜ 碰撞 0 ｜ 全局规划 ≤2 s ｜ 局部规划 ≤100 ms（≥10 Hz）", FONT, 10.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 2, "【约 40 秒】本课题面向山区低空，归纳为四个要解决的问题：①如何统一表征山地、树冠、建筑、禁飞区和飞鸟，并设置合理的三维安全裕度；"
              "②如何在路径、爬升、坡度、威胁与能耗之间做多目标权衡，同时满足运动约束；③如何在有限决策周期内完成飞鸟预测、风险评估与滚动局部重规划；"
              "④当绕行空间不足、低电、强风或感知受限时，如何给出显式无解判据并安全悬停/返航。针对这四个问题，本课题拟贡献三点：统一 3D 安全裕度模型、多目标 3D 规划与运动可行轨迹、预测—滚动重规划—行为—兜底闭环。")

# =============================================================== 3 METHODS
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 3)
add_title_pill(s, "研究方法：分层解耦的技术路线", 5.25)

flow = [
    ("环境建模层", "地形 · 障碍 · 动态模型", NAVY),
    ("全局规划层", "3D A* · 多目标代价 · 平滑", BLUE),
    ("局部避障层", "APF · 预测 · 滚动重规划", RGBColor(0x3E, 0xA6, 0xCF)),
    ("行为决策层", "风险分级 · 五原子行为 · 兜底", RGBColor(0x3F, 0xB5, 0x87)),
    ("评估验证层", "指标 · 回放 · 数据留存", NAVY),
]
fx = 0.83
fw = 2.17
for i, (title, sub, color) in enumerate(flow):
    add_round_rect(s, fx, 1.16, fw, 0.80, fill=color, radius=0.12)
    add_text(s, fx + 0.04, 1.21, fw - 0.08, 0.34,
             [{"runs": [(title, FONT, 13, True, WHITE)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    add_text(s, fx + 0.04, 1.56, fw - 0.08, 0.30,
             [{"runs": [(sub, FONT, 9.2, False, RGBColor(0xE4, 0xEC, 0xF6))], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    if i < len(flow) - 1:
        add_text(s, fx + fw + 0.005, 1.37, 0.24, 0.36,
                 [{"runs": [("→", FONT, 13, True, FAINT)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    fx += fw + 0.22
add_text(s, 0.83, 2.04, 11.67, 0.30,
         [{"runs": [("↺ 闭环反馈：动态预测 / 风险与失效信息回流局部重规划与行为层；评估结果回流至代价权重与阈值整定", FONT, 10.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))

cards = [
    ("全局规划 · 3D A*", "三维搜索 + 多目标代价 + 运动约束", BLUE,
     [("三维 A*：", "26 邻域，逐障碍三维膨胀（AGL 8–60 m）"),
      ("代价函数：", "长度 / 爬升 / 坡度 / 威胁（能耗后验）"),
      ("后处理：", "路径平滑 + 速度剖面，满足转弯/爬升/加减速约束"),
      ("对照：", "2.5D A*+APF、纯 APF 作为固定基线")],
     "输出：三维航迹 + 速度剖面"),
    ("动态避障 · 预测 + 滚动重规划", "局部实时 + 冲突消解", RGBColor(0x3E, 0xA6, 0xCF),
     [("改进 APF：", "引力 + 斥力 + 逃逸项 + 走廊约束"),
      ("短时预测：", "匀速基线，拟引入 Kalman / CPA-TTC 风险评估"),
      ("滚动重规划：", "局部时域，目标 ≤100 ms / ≥10 Hz"),
      ("冲突消解：", "悬停 / 减速 / 侧向 / 抬升候选比较（开题后重点）")],
     "输出：局部修正 / 悬停指令 / 重规划记录"),
    ("行为决策 · 分级与兜底", "可解释行为序列 + 保护动作", RGBColor(0x3F, 0xB5, 0x87),
     [("风险分级：", "按净空与 TTC 划分安全 / 警告 / 危险"),
      ("五原子行为：", "直飞 / 绕行 / 爬升 / 悬停等待 / 返航"),
      ("无解判据：", "候选为空或均不满足安全阈值 → 悬停 / 返航"),
      ("失效保护：", "低电 / 强风 / 感知受限 / 动态未消解")],
     "输出：行为序列 + 失效保护动作"),
]
for i, (title, sub, color, bullets, output) in enumerate(cards):
    x = 0.83 + i * 3.94
    add_card(s, x, 2.42, 3.74, 3.26, WHITE)
    add_header_bar(s, x, 2.42, 3.74, 0.60, title, color, sub=sub, title_size=13.2, sub_size=9)
    add_bullets(s, x + 0.14, 3.14, 3.46, 2.00, bullets, accent=color, size=10.7, line_spacing=1.07, space_after=4)
    add_rect(s, x + 0.14, 5.22, 3.46, 0.013, fill=BORDER)
    add_text(s, x + 0.14, 5.29, 3.46, 0.34,
             [{"runs": [(output, FONT, 9.7, True, color)]}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 5.86, 11.67, 0.86, CARD, radius=0.06)
add_text(s, 1.02, 5.91, 11.30, 0.76,
         [{"runs": [("研究方式：", FONT, 10.5, True, NAVY),
                    ("仿真模拟（不涉实机）　｜　可复现：固定随机种子、参数与数据留存　｜　评价：安全 · 最优 · 实时 · 鲁棒", FONT, 10.5, False, BODY)],
           "line_spacing": 1.18},
          {"runs": [("当前原型已用于验证静态规划与悬停让行可行性；", FONT, 10.5, False, MUTED),
                    ("开题后重点：在线预测、滚动局部重规划、局部 ≤100 ms 与正式 50-seed 实验。", FONT, 10.5, True, DEEP_ORANGE)]}],
         margins=(0, 0, 0, 0))
add_notes(s, 3, "【约 55 秒】方法上采用五层架构：环境建模 → 全局规划 → 局部避障 → 行为决策 → 评估验证，并保留两条反馈：动态预测/风险回流局部重规划，评估结果回流权重与阈值。"
              "全局用 3D A*：26 邻域、逐障碍三维膨胀、多目标代价（长度、爬升、坡度、威胁；能耗后验评估），再做平滑与运动约束速度剖面。"
              "局部避障用改进 APF，加逃逸项和走廊约束；短时预测先以匀速为基线、开题后引入 Kalman/CPA-TTC；滚动局部重规划目标 ≤100 ms / ≥10 Hz，冲突时可比较悬停、减速、侧向、抬升。"
              "行为决策按净空/TTC 分级，映射直飞、绕行、爬升、悬停等待、返航五类原子行为，并有无解判据和低电/强风/感知受限/动态未消解的保护。"
              "当前原型只验证了静态规划与悬停让行的可行性；在线预测、滚动重规划和局部 ≤100 ms 是开题后重点，不把它说成已完成。")

# =============================================================== 4 EXPERIMENT DATA
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 4)
add_title_pill(s, "实验数据：预实验与可行性验证", 5.45)

add_text(s, 0.83, 1.14, 8.3, 0.30,
         [{"runs": [("预实验：", FONT, 11.5, True, NAVY),
                    ("30 seeds × 260 树 / 8 建筑 / 2 禁飞区（无飞鸟静态基准）", FONT, 11.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_round_rect(s, 9.35, 1.10, 3.15, 0.36, fill=PALE_BLUE, radius=0.5)
add_text(s, 9.35, 1.10, 3.15, 0.36,
         [{"runs": [("正式实验：3 类场景 × ≥50 seeds", FONT, 9.8, True, DEEP_BLUE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

tbl_shape = s.shapes.add_table(4, 6, Inches(0.83), Inches(1.56), Inches(8.25), Inches(1.98))
tbl = tbl_shape.table
tbl.first_row = False
tbl.horz_banding = False
widths = [1.68, 1.16, 1.16, 1.42, 1.42, 1.41]
for i, w in enumerate(widths):
    tbl.columns[i].width = Inches(w)
tbl.rows[0].height = Inches(0.58)
for i in range(1, 4):
    tbl.rows[i].height = Inches(0.46)
headers = ["方法", "严格成功率", "任务可行率", "平均最小净空", "平均路径长度", "平均飞行时间"]
for j, h in enumerate(headers):
    set_table_cell(tbl.cell(0, j), h, size=10.2, bold=True, color=WHITE, fill=NAVY)
rows_data = [
    ("3D A*（主方法）", "100%", "100%", "8.48 m", "512.6 m", "95.6 s", PALE_GREEN, DEEP_GREEN),
    ("2.5D A*+APF", "73.3%", "30.0%", "8.17 m", "3141.8 m", "534.2 s", WHITE, INK),
    ("纯 APF（无全局引导）", "0%", "0%", "—", "发散 / 多数超时", "—", PALE_RED, RGBColor(0xB8, 0x3C, 0x36)),
]
for i, row in enumerate(rows_data, start=1):
    fill, c = row[-2], row[-1]
    for j in range(6):
        txt = row[j]
        color = NAVY if j == 0 else c
        bold = j == 0 or (i == 1 and j in (1, 2)) or (i == 3 and j in (1, 2))
        set_table_cell(tbl.cell(i, j), txt, size=10.6 if j else 10.2, bold=bold, color=color, fill=fill,
                       align=PP_ALIGN.LEFT if j == 0 else PP_ALIGN.CENTER)

add_text(s, 0.83, 3.55, 8.25, 0.28,
         [{"runs": [("平均能耗：3D A* 10.48 Wh ｜ 2.5D 78.19 Wh ｜ 纯 APF 多数超时，均值仅作反面参照", FONT, 8.8, False, FAINT)]}],
         margins=(0, 0, 0, 0))

add_text(s, 0.83, 3.88, 8.25, 0.30,
         [{"runs": [("默认含鸟场景实跑（seed 20261210）：", FONT, 11.5, True, NAVY),
                    ("4 只飞鸟 · 3 次 × 6 s 悬停 · 0 碰撞", FONT, 11.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
metrics = [("9.19 m", "最小三维净空"), ("588.35 m", "路径长度"), ("121.78 s", "飞行时间"), ("9.08 m", "动态最小间距")]
for i, (val, lab) in enumerate(metrics):
    x = 0.83 + i * 2.07
    add_round_rect(s, x, 4.22, 1.92, 0.74, fill=CARD, radius=0.12)
    add_rect(s, x, 4.22, 0.06, 0.74, fill=BLUE if i < 3 else GREEN)
    add_text(s, x + 0.13, 4.27, 1.72, 0.34,
             [{"runs": [(val, FONT, 13.5, True, NAVY)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.13, 4.62, 1.72, 0.26,
             [{"runs": [(lab, FONT, 8.8, False, MUTED)]}], margins=(0, 0, 0, 0))

add_text(s, 0.83, 5.10, 8.25, 0.80,
         [{"runs": [("静态：", FONT, 10.3, True, INK), ("3D A* 严格 100% / 可行 100%，2.5D+APF 到达但可行率 30%，纯 APF 多数超时 → 验证 3D 规划路线可行。", FONT, 10.3, False, BODY)], "line_spacing": 1.14},
          {"runs": [("动态/边界：", FONT, 10.3, True, INK), ("含鸟场景 3 次悬停全部消解；感知受限 80 m（5 seeds）全部到达；5 类失效保护回归通过（小样本，非最终结论）。", FONT, 10.3, False, BODY)], "space_before": 3, "line_spacing": 1.14}],
         margins=(0, 0, 0, 0))

yy = add_picture_card(s, CROP_HOVER, 9.35, 1.56, 3.15, "原型实拍：悬停让行 6 s（3D 回放）")
add_round_rect(s, 9.35, yy + 0.08, 3.15, 1.48, fill=CARD, radius=0.05)
add_text(s, 9.48, yy + 0.14, 2.90, 1.36,
         [{"runs": [("数据说明", FONT, 10, True, NAVY)]},
          {"runs": [("· 预实验：30 seeds 静态基准 + 含鸟单次实跑", FONT, 9.3, False, BODY)], "space_before": 2},
          {"runs": [("· 感知 5 seeds、保护 5 类为小样本回归", FONT, 9.3, False, BODY)]},
          {"runs": [("· 正式 3 场景 × ≥50 seeds 在开题后完成", FONT, 9.3, False, BODY)]}],
         margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.10, 11.67, 0.72, PALE_BLUE, radius=0.05)
add_rect(s, 0.83, 6.10, 0.08, 0.72, fill=BLUE)
add_text(s, 1.02, 6.13, 11.32, 0.66,
         [{"runs": [("口径：", FONT, 9.3, True, NAVY),
                    ("严格成功率 = 到达且 3D 最小净空 ≥5.5 m（安全 5.0 + 机体 0.5）；可行率另加动态/电量/风场/动力学；基线为无鸟静态 30 seeds，与默认含鸟单次实跑不可直接比；纯 APF 均值含超时仅作反面参照；正式实验按 3 类场景 ×≥50 seeds。", FONT, 9.3, False, BODY)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, 4, "【约 50 秒】实验数据分两块。第一块是无鸟静态基准，30 seeds、260 树、8 建筑、2 禁飞区：3D A* 严格成功率 100%、任务可行率 100%，平均净空 8.48 m、路径 512.6 m、95.6 s；"
              "2.5D A*+APF 严格 73.3%、可行率只有 30%，说明它大量是到达但不可行；纯 APF 为 0%，多数超时，只作反面参照，能耗均值含超时不可直接比较。"
              "第二块是默认含鸟场景单次实跑：4 只鸟、3 次 6 s 悬停、0 碰撞；最小三维净空 9.19 m、路径 588.35 m、飞行 121.78 s、动态最小间距 9.08 m。"
              "注意这是预实验：基线无鸟、默认场景含鸟单次实跑，两者不可直接比；感知 80 m 的 5 个种子和 5 类失效保护是小样本回归；正式实验按任务书 3 类场景 ×≥50 seeds 完成。"
              "平均能耗：3D 10.48 Wh，2.5D 78.19 Wh，纯 APF 均值含超时仅作反面参照。")

# =============================================================== 5 REFERENCES
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 5)
add_title_pill(s, "已阅读文献列表（30 篇）", 4.55)

add_round_rect(s, 0.83, 1.12, 11.67, 0.58, CARD, radius=0.06)
add_text(s, 1.00, 1.14, 11.35, 0.54,
         [{"runs": [("共 30 篇：", FONT, 10.8, True, NAVY),
                    ("中文 7 / 外文 23（期刊 / 顶会为主）　｜　检索：知网、IEEE Xplore、Web of Science　｜　研究现状、不足与切入点见第 2–3 页", FONT, 10.8, False, MUTED)],
           "line_spacing": 1.15},
          {"runs": [("覆盖方向：", FONT, 9.8, True, DEEP_BLUE),
                    ("低空应用与综述 · 图搜索与轨迹优化 · 人工势场/动态窗口 · 动态障碍预测 · 行为决策/学习 · 系统与集群　（[1][4][5] 卷期页码已核对）", FONT, 9.8, False, BODY)]}],
         margins=(0, 0, 0, 0))

col1 = REFS[:15]
col2 = REFS[15:]
for col, items in enumerate((col1, col2)):
    x = 0.72 + col * 6.08
    paras = []
    for r in items:
        paras.append({"runs": [(r, FONT, 9.3, False, INK)], "space_after": 2.2, "line_spacing": 0.98})
    add_text(s, x, 1.86, 5.95, 5.02, paras, margins=(0.02, 0.02, 0, 0))
add_notes(s, 5, "【约 15 秒】已阅读文献 30 篇，中文 7 篇、外文 23 篇，覆盖低空应用与综述、图搜索与轨迹优化、人工势场/动态窗口、动态预测、行为决策/学习以及系统与集群；"
              "图搜索与局部规划是方法基础，动态预测与学习类工作提示了后续改进方向，综述给出低空安全背景。研究现状、不足与本课题切入点见第 2–3 页。"
              "汇报到此结束，请各位老师批评指正。")

prs.save(OUT)

md = ["# 开题精简版（5 页）逐页讲稿与备注\n",
      "> 对应 `开题答辩_低空无人机智能避障路径规划决策系统_开题精简版.pptx`（**5 页**，严格对应该教师要求的 5 项：题目/专业/姓名、研究内容（要解决的问题）、研究方法、实验数据、已阅读文献列表）。",
      "> 本版与 14 页完整版并行保存，不替代完整版/5 页旧版；讲稿已写入 PPT 备注栏。\n"]
titles = {1: "封面（题目 / 专业 / 姓名）", 2: "研究内容：要解决的问题", 3: "研究方法：分层解耦的技术路线",
          4: "实验数据：预实验与可行性验证", 5: "已阅读文献列表（30 篇）"}
for i in range(1, TOTAL + 1):
    md.append(f"\n## 第 {i} 页 · {titles[i]}\n\n{NOTES.get(i, '')}\n")
md.append("\n---\n\n## 备注\n\n"
          "- 本版遵循“开题=计划”的定位：方法只讲思路与关键难点，不展开权重/阈值/参数表；实验数据只保留预实验基线与含鸟实跑的关键数字，并明确“预实验/小样本/非最终结论”。\n"
          "- 14 页完整版可作为问答备份/中期素材库；本版用于正式 5 页答辩主讲。\n"
          "- 提交前补全封面姓名、学号、指导教师与日期。\n")
SCRIPT_MD.write_text("\n".join(md), encoding="utf-8")
print("saved", OUT, "slides", len(prs.slides))
print("saved", SCRIPT_MD)