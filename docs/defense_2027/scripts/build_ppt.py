# -*- coding: utf-8 -*-
"""Build the 5-page opening-defense deck (v2) for the UAV project.

Visual language follows the previous deck: white background, navy title band,
blue/cyan/green accents, 黑体 headings + 楷体 body, NUAA logo.
"""
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

WS = Path(r"C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace")
OUT = WS / "defense_2027" / "开题答辩_低空无人机智能避障路径规划决策系统_5页版_精简版.pptx"
LOGO = WS / "defense_2027" / "nuaa_logo.png"
IMG_PLAN = WS.parent.parent.parent / "Desktop" / "drone-avoidance" / "planning_search.png"
# Resolve repo screenshots from the known absolute path (workspace layout is stable).
REPO = Path(r"C:\Users\zhou.yubing\Desktop\drone-avoidance")
IMG_PLAN = REPO / "planning_search.png"
IMG_REPLAY = REPO / "replay_bird_hover.png"

# palette
NAVY = RGBColor(0x16, 0x1E, 0x30)
BLUE = RGBColor(0x60, 0x96, 0xE6)
CYAN = RGBColor(0x58, 0xB6, 0xE5)
GREEN = RGBColor(0x56, 0xCA, 0x95)
DEEP_GREEN = RGBColor(0x1F, 0x8A, 0x62)
ORANGE = RGBColor(0xF0, 0xA4, 0x3A)
INK = RGBColor(0x0F, 0x14, 0x23)
MUTED = RGBColor(0x5A, 0x63, 0x72)
FAINT = RGBColor(0x8A, 0x97, 0xA8)
CARD = RGBColor(0xF2, 0xF5, 0xF9)
BORDER = RGBColor(0xDC, 0xE4, 0xEE)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
PALE_BLUE = RGBColor(0xEA, 0xF2, 0xFC)
PALE_GREEN = RGBColor(0xEA, 0xF7, 0xF1)
PALE_RED = RGBColor(0xFD, 0xF1, 0xEF)
PALE_ORANGE = RGBColor(0xFE, 0xF6, 0xE9)

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
prs.core_properties.title = "低空无人机智能避障路径规划决策系统（山区环境仿真）开题答辩"
prs.core_properties.author = "开题答辩"


def set_font(run, name="楷体", size=12, bold=False, color=INK):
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
             margins=(0.02, 0.02, 0.02, 0.02), line_spacing=1.08, space_after=0):
    """paragraphs: list of dicts {runs:[(text, font, size, bold, color)], align?, space_after?}."""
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


def add_pill_text(slide, x, y, w, h, text, fill, color=WHITE, size=15, bold=False, font="楷体", radius=0.5):
    shp = add_round_rect(slide, x, y, w, h, fill, radius=radius)
    tf = shp.text_frame
    tf.word_wrap = False
    tf.margin_left = Inches(0.08)
    tf.margin_right = Inches(0.08)
    tf.margin_top = Inches(0.02)
    tf.margin_bottom = Inches(0.02)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = text
    set_font(r, font, size, bold, color)
    return shp


def add_title_pill(slide, text, width=4.35):
    x = (13.333 - width) / 2
    add_round_rect(slide, x, 0.42, width, 0.62, BLUE, radius=0.5)
    add_text(slide, x, 0.42, width, 0.62, [{"runs": [(text, "黑体", 21, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0.02, 0.02, 0, 0))


def add_frame(slide, page_no):
    add_rect(slide, 0.29, 0.29, 12.75, 6.82, fill=None, line=BORDER, line_w=0.75)
    # footer
    add_text(slide, 0.55, 7.16, 8.0, 0.24,
             [{"runs": [("低空无人机智能避障路径规划决策系统（山区环境仿真）· 开题答辩", "楷体", 9.5, False, FAINT)]}],
             margins=(0, 0, 0, 0))
    add_text(slide, 11.35, 7.16, 1.43, 0.24,
             [{"runs": [(f"{page_no:02d} / 05", "黑体", 9.5, True, FAINT)], "align": PP_ALIGN.RIGHT}],
             margins=(0, 0, 0, 0))


def add_bullets(slide, x, y, w, h, items, accent=BLUE, size=11.5, line_spacing=1.06, space_after=6):
    """items: list of (lead, text) or text strings."""
    paragraphs = []
    for item in items:
        if isinstance(item, tuple):
            lead, rest = item
            runs = [("▪ ", "黑体", size, True, accent), (lead, "楷体", size, True, INK), (rest, "楷体", size, False, INK)]
        else:
            runs = [("▪ ", "黑体", size, True, accent), (item, "楷体", size, False, INK)]
        paragraphs.append({"runs": runs, "space_after": space_after, "line_spacing": line_spacing})
    return add_text(slide, x, y, w, h, paragraphs, margins=(0.02, 0.02, 0.02, 0.02))


def add_logo_and_band(slide):
    slide.shapes.add_picture(str(LOGO), Inches(6.08), Inches(0.52), Inches(1.17), Inches(1.15))
    add_rect(slide, 0, 2.18, 13.333, 2.78, fill=NAVY)
    add_rect(slide, 0, 2.18, 13.333, 0.055, fill=BLUE)
    add_rect(slide, 0, 4.905, 13.333, 0.055, fill=BLUE)


def add_notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def set_table_cell(cell, text, font="楷体", size=9.5, bold=False, color=INK, fill=None, align=PP_ALIGN.CENTER):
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


def add_picture_card(slide, path, x, y, w, caption):
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), width=Inches(w))
    try:
        pic.line.color.rgb = BORDER
        pic.line.width = Pt(0.75)
    except Exception:
        pass
    h = pic.height / 914400
    add_text(slide, x, y + h + 0.04, w, 0.26,
             [{"runs": [(caption, "楷体", 9.5, False, MUTED)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    return y + h + 0.34


# ===================================================================== 1. TITLE
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_logo_and_band(s)

add_text(s, 0.7, 2.72, 11.93, 0.88,
         [{"runs": [("低空无人机智能避障路径规划决策系统", "黑体", 42, True, WHITE)], "align": PP_ALIGN.CENTER}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 0.7, 3.60, 11.93, 0.44,
         [{"runs": [("—— 山区环境下的静态 / 动态障碍避障与行为决策 ——", "楷体", 18, False, RGBColor(0xB8, 0xC8, 0xE0))],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_text(s, 0.7, 4.12, 11.93, 0.46,
         [{"runs": [("开  题  答  辩", "黑体", 20, False, CYAN)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))


def pill_row(slide, y, items, gap=0.20, h=0.48):
    total = sum(w for _, w in items) + gap * (len(items) - 1)
    x = (13.333 - total) / 2
    for text, w in items:
        add_pill_text(slide, x, y, w, h, text, NAVY, WHITE, size=14.5, font="楷体")
        x += w + gap


pill_row(s, 5.42, [("答辩人：＿＿＿＿＿＿", 3.02), ("专业：计算机科学与技术", 3.36)])
pill_row(s, 6.02, [("学号：＿＿＿＿＿＿", 3.02), ("指导教师：＿＿＿＿＿＿", 3.36)])
add_text(s, 0.7, 6.66, 11.93, 0.34,
         [{"runs": [("南京航空航天大学 · 计算机科学与技术学院　｜　2027 年 1 月 11 日", "楷体", 13, False, MUTED)],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_notes(s, "【约 30 秒】各位老师好，我是计算机科学与技术专业的×××，我的开题题目是《低空无人机智能避障路径规划决策系统（山区环境仿真）》，"
             "指导教师是×××老师。下面我用五页内容汇报：要解决的问题、研究方法、预实验数据以及已阅读的文献。"
             "（提交前请把姓名、学号、指导教师补上；日期按实际答辩日调整。）")

# ===================================================================== 2. CONTENT & PROBLEMS
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 2)
add_title_pill(s, "研究内容：要解决的问题", width=4.55)

# context strip
add_round_rect(s, 0.83, 1.24, 11.6, 0.48, CARD, radius=0.25)
add_text(s, 1.04, 1.24, 8.6, 0.48,
         [{"runs": [("山区低空：", "黑体", 12.5, True, NAVY),
                    ("三维地形 + 密集树障 + 动态飞鸟 + 安全兜底", "楷体", 12.5, False, INK)]}],
         anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_text(s, 8.6, 1.24, 3.6, 0.48,
         [{"runs": [("目标：可复现 · 可解释 · 可兜底", "黑体", 11, True, RGBColor(0x2F, 0x68, 0xB8))],
           "align": PP_ALIGN.RIGHT}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

rows = [
    ("问题一", RGBColor(0x58, 0xB6, 0xE5), "山区三维环境的统一表征与安全裕度建模",
     "如何把山峰、树木、建筑、飞鸟统一为可计算模型，并把安全距离合理膨胀？", "① 环境建模"),
    ("问题二", BLUE, "多目标全局规划与运动约束的兼容",
     "如何在路径长度、爬升、坡度、威胁、能耗之间权衡，同时满足转弯与爬升约束？", "② 全局规划"),
    ("问题三", RGBColor(0x2F, 0x9E, 0xCB), "动态障碍的实时“感知—预测—决策”闭环",
     "如何在面向 ≤100 ms / ≥10 Hz 约束下完成飞鸟预测、风险评估与滚动局部重规划？（开题后重点）", "③ 局部避障"),
    ("问题四", ORANGE, "无解场景的显式判据与安全兜底",
     "如何把“无解”从异常变成可判定状态，并自主输出悬停/返航？", "④ 行为决策"),
]
ys = [1.90, 2.97, 4.04, 5.11]
for i, (tag, color, title, desc, link) in enumerate(rows):
    y = ys[i]
    add_rect(s, 0.83, y, 11.6, 0.99, fill=CARD)
    add_rect(s, 0.83, y, 0.09, 0.99, fill=color)
    add_text(s, 1.06, y + 0.13, 0.85, 0.34,
             [{"runs": [(tag, "黑体", 12.5, True, color)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.86, y + 0.08, 8.9, 0.36,
             [{"runs": [(title, "黑体", 16.5, True, INK)]}], margins=(0, 0, 0, 0))
    add_text(s, 1.86, y + 0.49, 8.9, 0.40,
             [{"runs": [(desc, "楷体", 12, False, MUTED)]}], margins=(0, 0, 0, 0))
    add_round_rect(s, 10.80, y + 0.29, 1.42, 0.40, fill=WHITE, radius=0.5, line=BORDER)
    add_text(s, 10.80, y + 0.29, 1.42, 0.40,
             [{"runs": [(link, "楷体", 10, True, color)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

# five research contents chips
chips = [("① 环境建模", CYAN), ("② 全局规划", BLUE), ("③ 局部避障", RGBColor(0x2F, 0x9E, 0xCB)),
         ("④ 行为决策", GREEN), ("⑤ 仿真验证", RGBColor(0x7A, 0x8A, 0x9C))]
cx = 0.83
for label, color in chips:
    add_round_rect(s, cx, 6.24, 2.20, 0.38, fill=color, radius=0.5)
    add_text(s, cx, 6.24, 2.20, 0.38,
             [{"runs": [(label, "黑体", 11, True, WHITE)], "align": PP_ALIGN.CENTER}],
             anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
    cx += 2.20 + 0.15

add_text(s, 0.83, 6.72, 11.6, 0.30,
         [{"runs": [("预期成果：论文 1 篇 · 仿真平台 1 套 · 可复现数据集 1 套　｜　任务书指标：严格成功率 ≥90% · 最小净空 ≥5 m（按 5.5 m 判定）· 碰撞 0 · 全局 ≤2 s · 局部 ≤100 ms（≥10 Hz）· 路径 ≤基准 A* 1.2×",
                     "楷体", 10, False, MUTED)]}], margins=(0, 0, 0, 0))
add_notes(s, "【约 65 秒】山区低空不是平原的放大版：地形高差大、树冠把低空净空压到十几米到二十几米，飞鸟等动态障碍又具有不确定性。"
             "本课题把问题收敛为四个：①统一表征与安全裕度；②多目标全局规划与运动约束；③动态障碍的实时闭环，决策周期按任务书要求不超过 100 ms；"
             "④无解场景的显式判据与安全兜底。对应五项研究内容：环境建模、全局规划、局部避障、行为决策与仿真验证。"
             "预期形成论文、仿真平台和可复现数据集各一套，指标对齐任务书：成功率≥90%、最小净空≥5 m、碰撞0次、全局规划≤2 s、局部决策≤100 ms。")

# ===================================================================== 3. METHODS
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 3)
add_title_pill(s, "研究方法与技术路线", width=4.35)

# architecture flow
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
    add_round_rect(s, fx, 1.26, fw, 0.82, fill=color, radius=0.12)
    add_text(s, fx + 0.04, 1.32, fw - 0.08, 0.34,
             [{"runs": [(title, "黑体", 13, True, WHITE)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    add_text(s, fx + 0.04, 1.67, fw - 0.08, 0.32,
             [{"runs": [(sub, "楷体", 8.5, False, RGBColor(0xE4, 0xEC, 0xF6))], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    if i < len(flow) - 1:
        add_text(s, fx + fw + 0.005, 1.48, 0.24, 0.36,
                 [{"runs": [("→", "黑体", 13, True, FAINT)], "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
    fx += fw + 0.22
add_text(s, 0.83, 2.15, 11.55, 0.28,
         [{"runs": [("↺ 闭环反馈：动态预测 / 风险与失效信息回流局部重规划与行为层；评估结果回流至代价权重与阈值整定",
                     "楷体", 10.5, False, MUTED)]}], margins=(0, 0, 0, 0))

cards = [
    ("全局规划", "3D A* · 多目标代价 · 运动约束", BLUE,
     [("三维 A*：", "26 邻域扩展；离地 8～60 m；水平/垂直分别膨胀，安全距离 5.5 m"),
      ("代价 F=G+H：", "3D 为长度/爬升/坡度/威胁四项 + 能耗后验；2.5D 对照含能耗五项；权重预实验标定"),
      ("搜索与后处理：", "加权启发降低搜索规模；路径平滑 + 曲率/爬升/加速度约束的速度剖面"),
      ("对照与扩展：", "2.5D A*+APF、纯 APF；视进展补充 RRT* 等采样/学习类对照")]),
    ("局部避障", "改进 APF · 滚动时域 · 冲突消解", RGBColor(0x3E, 0xA6, 0xCF),
     [("改进 APF：", "引力 + 斥力 + 逃逸项，缓解局部极小与目标不可达"),
      ("滚动时域：", "局部窗口内跟踪/重规划，单周期计算量保持常数级"),
      ("动态障碍：", "匀速/卡尔曼短时预测 + CPA/TTC 风险度量"),
      ("感知受限：", "滚动感知与重规划；半径不足时安全降级；冲突可悬停等待")]),
    ("行为决策", "风险分级 · 五类原子行为 · 显式兜底", RGBColor(0x3F, 0xB5, 0x87),
     [("风险分级：", "按 TTC 与净空分安全 / 警告 / 危险，映射行为候选与代价权重"),
      ("五类行为：", "直飞 / 绕行 / 爬升 / 减速悬停 / 返航，定义前置条件与可行域"),
      ("无解判据：", "候选为空或全部不满足安全阈值 → 显式输出悬停或返航"),
      ("失效保护：", "低电量、强风、感知受限、动态未消解；决策日志可回放")]),
]
outputs = [
    "输出：满足运动约束的三维航迹 + 速度剖面",
    "输出：局部修正 / 悬停消解指令 + 重规划记录",
    "输出：可解释行为序列 + 失效保护动作",
]
for i, (title, sub, color, bullets) in enumerate(cards):
    x = 0.83 + i * 3.94
    add_round_rect(s, x, 2.52, 3.72, 3.70, fill=WHITE, radius=0.04, line=BORDER)
    add_round_rect(s, x, 2.52, 3.72, 0.60, fill=color, radius=0.08)
    add_rect(s, x, 2.84, 3.72, 0.28, fill=color)  # square off lower half of header
    add_text(s, x + 0.16, 2.57, 2.6, 0.32,
             [{"runs": [(title, "黑体", 15, True, WHITE)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.16, 2.86, 3.4, 0.24,
             [{"runs": [(sub, "楷体", 9, False, WHITE)]}], margins=(0, 0, 0, 0))
    add_bullets(s, x + 0.16, 3.24, 3.42, 2.25, bullets, accent=color, size=11.5, line_spacing=1.04, space_after=6)
    add_rect(s, x + 0.16, 5.60, 3.40, 0.013, fill=BORDER)
    add_text(s, x + 0.16, 5.70, 3.42, 0.42,
             [{"runs": [(outputs[i], "楷体", 10, True, color)]}], margins=(0, 0, 0, 0))

add_round_rect(s, 0.83, 6.36, 11.58, 0.50, fill=CARD, radius=0.25)
add_text(s, 0.83, 6.36, 11.58, 0.50,
         [{"runs": [("研究方式：", "黑体", 10.5, True, NAVY),
                    ("仿真模拟（不涉实机）　｜　", "楷体", 10.5, False, MUTED),
                    ("可复现：", "黑体", 10.5, True, NAVY),
                    ("固定随机种子、参数与数据留存　｜　", "楷体", 10.5, False, MUTED),
                    ("评价：", "黑体", 10.5, True, NAVY),
                    ("安全 · 最优 · 实时 · 鲁棒", "楷体", 10.5, False, MUTED)],
           "align": PP_ALIGN.CENTER}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))
add_notes(s, "【约 90 秒】方法上采用“环境建模—全局规划—局部避障—行为决策—评估输出”的分层架构。"
             "全局层用三维 A*，26 邻域，3D 代价是长度、爬升、坡度、威胁四项加加权启发，能耗在仿真后验计入（2.5D 对照才是五项目标）；权重通过预实验和敏感性分析确定；"
             "局部层用改进 APF，加入逃逸项解决局部极小，用滚动时域控制计算量，动态障碍用短时预测 + CPA/TTC 风险，必要时悬停等待；"
             "行为决策层把风险分为安全/警告/危险，映射到直飞、绕行、悬停等待等行为，候选为空或都不满足阈值时显式输出悬停/返航；CLIMB 由 3D 高度层承载、显式标签待完善。"
             "研究方式为仿真模拟，所有实验固定随机种子、留存参数与数据，保证可复现。具体权重、预测模型与窗口尺度会在后续实验中迭代确定。")

# ===================================================================== 4. EXPERIMENT DATA
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 4)
add_title_pill(s, "实验数据：预实验与可行性验证", width=5.05)

# subheader
add_text(s, 0.83, 1.14, 7.9, 0.30,
         [{"runs": [("预实验：", "黑体", 11.5, True, NAVY),
                    ("30 seeds · 260 树 / 8 建筑 / 2 禁飞区 / 无飞鸟（静态基准）", "楷体", 11.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_round_rect(s, 9.40, 1.10, 3.04, 0.36, fill=PALE_BLUE, radius=0.5)
add_text(s, 9.40, 1.10, 3.04, 0.36,
         [{"runs": [("正式实验：≥50 seeds × 3 类场景", "黑体", 9.5, True, RGBColor(0x2F, 0x5E, 0x9E))],
           "align": PP_ALIGN.CENTER}], anchor=MSO_ANCHOR.MIDDLE, margins=(0, 0, 0, 0))

# benchmark table
rows_data = [
    ("3D A*（主方法）", "100%", "100%", "8.48 m", "512.6 m", "95.6 s", "10.48 Wh", PALE_GREEN),
    ("2.5D A*+APF", "73.3%", "30.0%", "8.17 m", "3141.8 m", "534.2 s", "78.19 Wh", WHITE),
    ("纯 APF（无全局引导）", "0%", "0%", "7.12 m", "6263.8 m", "1044.0 s", "12111.9† Wh", PALE_RED),
]
tbl_shape = s.shapes.add_table(4, 7, Inches(0.83), Inches(1.52), Inches(8.35), Inches(1.92))
tbl = tbl_shape.table
tbl.first_row = False
tbl.horz_banding = False
widths = [1.67, 1.02, 0.96, 1.16, 1.14, 1.16, 1.24]
for i, w in enumerate(widths):
    tbl.columns[i].width = Inches(w)
tbl.rows[0].height = Inches(0.47)
for i in range(1, 4):
    tbl.rows[i].height = Inches(0.48)
headers = ["方法", "严格成功率", "任务可行率", "平均最小净空", "平均路径长度", "平均飞行时间", "平均能耗"]
for j, h in enumerate(headers):
    set_table_cell(tbl.cell(0, j), h, "黑体", 9.5, True, WHITE, fill=NAVY)
for i, row in enumerate(rows_data, start=1):
    fill = row[-1]
    for j in range(7):
        txt = row[j]
        color = INK
        bold = False
        if j == 0:
            bold = True
            color = NAVY
        elif i == 1:
            color = DEEP_GREEN
            bold = j in (1, 2)
        elif i == 3 and j in (1, 2):
            color = RGBColor(0xB8, 0x3C, 0x36)
            bold = True
        set_table_cell(tbl.cell(i, j), txt, "楷体", 9.5, bold, color, fill=fill)

add_text(s, 0.83, 3.48, 8.35, 0.42,
         [{"runs": [("注：严格成功率 = 到达且最小净空≥安全距离；任务可行率 = 严格成功 + 动态避障、电量与风场约束可行。"
                     "† 纯 APF 多数任务超时，能耗为含超时任务的累计均值。", "楷体", 8.5, False, FAINT)]}],
         margins=(0, 0, 0, 0))

# default scenario
add_text(s, 0.83, 3.88, 8.35, 0.30,
         [{"runs": [("默认场景实跑：", "黑体", 11.5, True, NAVY),
                    ("seed 20261210 · 4 只飞鸟 · 3 次 6 s 悬停 · 0 碰撞", "楷体", 11.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
metrics = [("9.19 m", "最小三维净空"), ("588.35 m", "路径长度"), ("121.78 s", "飞行时间"),
           ("12.68 Wh", "能耗"), ("85.72%", "剩余电量"), ("0.98 s", "规划耗时")]
mx = 0.83
for i, (val, lab) in enumerate(metrics):
    col = i % 3
    row = i // 3
    x = 0.83 + col * 2.82
    y = 4.18 + row * 0.82
    add_round_rect(s, x, y, 2.66, 0.72, fill=CARD, radius=0.14)
    add_rect(s, x, y, 0.06, 0.72, fill=BLUE if i < 3 else GREEN)
    add_text(s, x + 0.14, y + 0.05, 2.44, 0.34,
             [{"runs": [(val, "黑体", 14.5, True, NAVY)]}], margins=(0, 0, 0, 0))
    add_text(s, x + 0.14, y + 0.39, 2.44, 0.24,
             [{"runs": [(lab, "楷体", 9, False, MUTED)]}], margins=(0, 0, 0, 0))

add_text(s, 0.83, 5.88, 8.35, 0.28,
         [{"runs": [("扩展 12,358 节点 ｜ 航点 107 个 ｜ 路径代价 661.39 ｜ 直飞距离约 339 m（绕行系数 1.73）", "楷体", 9.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_text(s, 0.83, 6.18, 8.35, 0.62,
         [{"runs": [("▪ ", "黑体", 10, True, GREEN), ("感知受限 80 m（5 seeds）：", "楷体", 10, True, INK),
                    ("5/5 成功，7–9 次滚动重规划。", "楷体", 10, False, MUTED)]},
          {"runs": [("▪ ", "黑体", 10, True, GREEN), ("失效保护（5 类构造场景）：", "楷体", 10, True, INK),
                    ("低电 / 强风 / 感知受限 / 无解 → 返航，动态未消解 → 悬停；5/5 正确。", "楷体", 10, False, MUTED)],
           "space_before": 2}],
         margins=(0, 0, 0, 0))

# screenshots on the right
yy = add_picture_card(s, IMG_PLAN, 9.40, 1.54, 3.04, "规划过程回放：搜索 → 回溯 → 平滑")
yy = add_picture_card(s, IMG_REPLAY, 9.40, yy + 0.05, 3.04, "三维飞行回放：避鸟跟拍 / 悬停让行")
add_text(s, 9.40, yy + 0.02, 3.04, 0.26,
         [{"runs": [("预实验数据来自当前仿真原型；正式实验将按任务书扩展场景与规模。", "楷体", 8.5, False, FAINT)],
           "align": PP_ALIGN.CENTER}], margins=(0, 0, 0, 0))
add_notes(s, "【约 95 秒】这一页是开题前的预实验，回答“方案是否可行、数据从哪来”。"
             "静态基准 30 个种子、260 棵树、8 栋建筑、2 个禁飞区、不含飞鸟：3D A* 严格成功率 100%、任务可行率 100%，平均最小净空 8.48 m，平均路径 512.6 m；"
             "2.5D A*+APF 严格成功率 73.3%、可行率 30%；这是到达但多以悬停/不可行结束，不是同一口径；纯 APF 为 0%，路径发散到 6 km 以上、多数超时，能耗 12111.9 Wh 是含超时任务的累计均值，只作反面参照。"
             "注意基线是 30-seed 无鸟静态基准，默认场景是含 4 只鸟的单次实跑（布局/动态/风/悬停不同），两者数值不可直接比较。"
             "默认含 4 只飞鸟场景：规划 0.98 s，最小净空 9.19 m，路径 588.35 m，飞行 121.78 s，能耗 12.68 Wh，剩余电量 85.72%，发生 3 次 6 s 悬停、0 碰撞。"
             "感知受限 80 m 下 5 个种子全部成功、7–9 次重规划，累计规划 0.09–1.06 s，前几次单次约 0.1–0.4 s、后续多数降到 100 ms 内；"
             "低电、强风、感知受限、无解、动态未消解 5 类场景都给出了正确的返航/悬停保护。"
             "按任务书，正式实验将扩展到 3 类场景、单场景 ≥50 seeds，并做消融与密度鲁棒性实验；局部重规划还不能保证每次 ≤100 ms，"
             "是开题后通过局部窗口增量搜索、滚动缓存与事件触发要重点优化的指标。")
# ===================================================================== 5. REFERENCES
s = prs.slides.add_slide(prs.slide_layouts[6])
add_rect(s, 0, 0, 13.333, 7.5, fill=WHITE)
add_frame(s, 5)
add_title_pill(s, "已阅读文献列表（30 篇）", width=4.55)

add_text(s, 0.83, 1.12, 11.6, 0.30,
         [{"runs": [("共 30 篇：", "黑体", 11.5, True, NAVY),
                    ("中文 7 篇、外文 23 篇（期刊 / 顶会为主）　｜　", "楷体", 11.5, False, MUTED),
                    ("检索：", "黑体", 11.5, True, NAVY),
                    ("知网、IEEE Xplore、Web of Science", "楷体", 11.5, False, MUTED)]}],
         margins=(0, 0, 0, 0))
add_text(s, 0.83, 1.40, 11.6, 0.26,
         [{"runs": [("覆盖方向：低空应用与综述 · 图搜索与轨迹优化 · 人工势场/动态窗口 · 动态障碍预测 · 行为决策/学习 · 系统实现　｜　完整格式与引用位置见开题报告",
                     "楷体", 9, False, FAINT)]}], margins=(0, 0, 0, 0))

refs = [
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
col1 = refs[:15]
col2 = refs[15:]
for col, items in enumerate((col1, col2)):
    x = 0.72 + col * 6.08
    paras = []
    for r in items:
        paras.append({"runs": [(r, "宋体", 9, False, INK)], "space_after": 2.4, "line_spacing": 0.98})
    add_text(s, x, 1.70, 5.92, 5.25, paras, margins=(0.02, 0.02, 0, 0))
add_notes(s, "【约 30 秒】文献方面已阅读 30 篇，其中中文 7 篇、外文 23 篇，覆盖低空应用综述、图搜索与轨迹优化、人工势场与动态窗口、动态障碍预测与事件相机、"
             "行为决策与学习类方法，以及野外集群飞行系统。文献综述与引用位置已写入开题报告。我的汇报到此结束，请各位老师批评指正。")

prs.save(OUT)
print("saved", OUT, "slides", len(prs.slides))