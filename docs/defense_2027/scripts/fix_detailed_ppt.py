# -*- coding: utf-8 -*-
"""Repair the original 15-slide opening-defense deck (backup/detailed version):
fix title-slide overlap, layout bugs on slides 11/12, align methods & schedule
with the task book, and remove unimplemented-stack claims from the system slide.
"""
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

WS = Path(r"C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace")
SRC = WS / "开题答辩_低空无人机智能避障路径规划决策系统.pptx"
OUT = WS / "defense_2027" / "开题答辩_低空无人机智能避障路径规划决策系统_详细版_修订.pptx"

prs = Presentation(SRC)


def shape_map(slide):
    return {sh.name: sh for sh in slide.shapes}


def set_para(para, text):
    if not para.runs:
        para.add_run().text = text
        return
    para.runs[0].text = text
    for r in para.runs[1:]:
        r._r.getparent().remove(r._r)


def set_textbox(sh, lines, align=None, anchor=None, size=None, bold=None, color=None,
                font="楷体", margins=None):
    tf = sh.text_frame
    tf.word_wrap = True
    if anchor is not None:
        tf.vertical_anchor = anchor
    if margins is not None:
        tf.margin_left, tf.margin_right, tf.margin_top, tf.margin_bottom = [Inches(v) for v in margins]
    paras = list(tf.paragraphs)
    while len(paras) > len(lines):
        p = paras.pop()
        p._p.getparent().remove(p._p)
    while len(paras) < len(lines):
        new_p = tf.add_paragraph()
        paras.append(new_p)
    for p, line in zip(paras, lines):
        if align is not None:
            p.alignment = align
        set_para(p, line)
        for run in p.runs:
            if font is not None:
                run.font.name = font
            if size is not None:
                run.font.size = Pt(size)
            if bold is not None:
                run.font.bold = bold
            if color is not None:
                run.font.color.rgb = color


def remove_shape(sh):
    sh._element.getparent().remove(sh._element)


def set_pos(sh, x=None, y=None, w=None, h=None):
    if x is not None:
        sh.left = Inches(x)
    if y is not None:
        sh.top = Inches(y)
    if w is not None:
        sh.width = Inches(w)
    if h is not None:
        sh.height = Inches(h)


# ---------------------------------------------------------------- slide 1 (title)
s1 = shape_map(prs.slides[0])
set_pos(s1["TextBox 7"], y=3.90, h=0.44)
set_pos(s1["TextBox 8"], y=4.34, h=0.46)
set_textbox(s1["TextBox 8"], ["开  题  答  辩"], align=PP_ALIGN.CENTER, size=20)

set_pos(s1["TextBox 9"], x=2.85, y=5.35, w=7.60, h=0.42)
set_textbox(s1["TextBox 9"], ["答辩人：＿＿＿＿＿＿　专业：计算机科学与技术"],
            align=PP_ALIGN.CENTER, size=17, color=RGBColor(0x0F, 0x14, 0x23))
set_pos(s1["TextBox 10"], x=4.10, y=5.86, w=5.10, h=0.42)
set_textbox(s1["TextBox 10"], ["指导教师：＿＿＿＿＿＿"],
            align=PP_ALIGN.CENTER, size=17, color=RGBColor(0x0F, 0x14, 0x23))
set_pos(s1["TextBox 11"], x=4.10, y=6.36, w=5.10, h=0.42)
set_textbox(s1["TextBox 11"], ["2027 年 1 月 11 日"],
            align=PP_ALIGN.CENTER, size=17, color=RGBColor(0x5A, 0x63, 0x72))
set_pos(s1["TextBox 12"], x=0.90, y=6.72, w=11.50, h=0.36)
set_textbox(s1["TextBox 12"], ["南京航空航天大学 · 计算机科学与技术学院"],
            align=PP_ALIGN.CENTER, size=13, color=RGBColor(0x5A, 0x63, 0x72))

# ---------------------------------------------------------------- slide 10 (methods)
s10 = shape_map(prs.slides[9])
set_textbox(s10["TextBox 7"], [
    "代价函数 F = G + H：2.5D 五项目标加权（长度 / 爬升 / 坡度 / 威胁 / 能耗）；",
    "3D 以长度 / 爬升 / 坡度 / 威胁为主，加权启发（w_h=1.6）降低搜索规模；",
    "后处理平滑，满足最小转弯半径、爬升率与加速度约束。",
], align=PP_ALIGN.LEFT)
set_textbox(s10["TextBox 12"], [
    "逃逸力抑制局部极小；修正斥力函数解决目标不可达；",
    "动态障碍以短时预测 + CPA/TTC 评估风险，必要时悬停等待；",
    "滚动时域限定局部窗口，单周期计算量保持常数级。",
], align=PP_ALIGN.LEFT)
set_textbox(s10["TextBox 17"], [
    "五个原子行为：直飞 / 绕行 / 爬升 / 减速悬停 / 返航；",
    "行为选择由风险等级、净空与代价排序共同决定；",
    "显式无解判据触发悬停或返航；低电 / 强风 / 感知受限同样兜底。",
], align=PP_ALIGN.LEFT)

# ---------------------------------------------------------------- slide 11 (tech route)
s11 = prs.slides[10]
m11 = shape_map(s11)
for name in ("Connector 28", "Connector 29", "TextBox 30"):
    if name in m11:
        remove_shape(m11[name])
tb = s11.shapes.add_textbox(Inches(0.90), Inches(6.58), Inches(11.50), Inches(0.36))
tf = tb.text_frame
tf.word_wrap = True
tf.margin_left = Inches(0.02)
tf.margin_right = Inches(0.02)
tf.margin_top = Inches(0)
tf.margin_bottom = Inches(0)
p = tf.paragraphs[0]
p.alignment = PP_ALIGN.CENTER
r = p.add_run()
r.text = "↺ 动态障碍预测结果回注局部规划层；评估指标回流至代价权重与阈值整定"
r.font.name = "楷体"
r.font.size = Pt(12)
r.font.color.rgb = RGBColor(0xB5, 0x65, 0x4F)

# ---------------------------------------------------------------- slide 12 (system)
s12 = shape_map(prs.slides[11])
xs = [0.85, 3.77, 6.69, 9.61]
card_w = 2.72
card_titles = [
    ("前端展示", "Vue3 + Three.js", "三维场景 / 俯视放大 / 高程剖面 / 规划过程与飞行回放"),
    ("后端服务", "FastAPI", "纯函数引擎封装 / 场景与任务接口 / 规划、仿真与指标"),
    ("数据与复现", "固定种子", "本地历史留存 / 参数、轨迹与指标 / JSON·CSV 导出"),
    ("后续扩展", "按需接入", "MySQL / Redis / Celery 仅作后续扩展（非开题核心）"),
]
groups = [
    ("Rectangle 3", "Rectangle 4", "TextBox 5", "TextBox 6", "TextBox 7"),
    ("Rectangle 8", "Rectangle 9", "TextBox 10", "TextBox 11", "TextBox 12"),
    ("Rectangle 13", "Rectangle 14", "TextBox 15", "TextBox 16", "TextBox 17"),
    ("Rectangle 18", "Rectangle 19", "TextBox 20", "TextBox 21", "TextBox 22"),
]
for g, x in zip(groups, xs):
    rect, stripe, t_title, t_main, t_body = [s12[n] for n in g]
    set_pos(rect, x=x, y=2.05, w=card_w, h=2.35)
    set_pos(stripe, x=x, y=2.05, w=card_w, h=0.10)
    set_pos(t_title, x=x + 0.16, y=2.29, w=card_w - 0.32, h=0.38)
    set_pos(t_main, x=x + 0.16, y=2.73, w=card_w - 0.32, h=0.40)
    set_pos(t_body, x=x + 0.16, y=3.22, w=card_w - 0.30, h=1.05)

for (title, main, body), g, x in zip(card_titles, groups, xs):
    rect, stripe, t_title, t_main, t_body = [s12[n] for n in g]
    set_textbox(t_title, [title], align=PP_ALIGN.LEFT, size=14.5, bold=True,
                color=RGBColor(0x0F, 0x14, 0x23), font="黑体")
    set_textbox(t_main, [main], align=PP_ALIGN.LEFT, size=14.5, bold=True,
                color=RGBColor(0x2F, 0x68, 0xB8), font="黑体")
    # keep the original accent colour of each main line
    if title == "后端服务":
        t_main.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(0x2F, 0x8F, 0xC0)
    elif title == "数据与复现":
        t_main.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(0x1F, 0x8A, 0x62)
    elif title == "后续扩展":
        t_main.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(0xB5, 0x65, 0x4F)
    set_textbox(t_body, [body], align=PP_ALIGN.LEFT, size=11,
                color=RGBColor(0x5A, 0x63, 0x72), font="楷体")

set_textbox(s12["TextBox 24"], [
    "参数配置 → 场景生成 → 纯函数引擎（规划 / 决策 / 仿真）→ 指标与轨迹 → 前端渲染与回放"
], align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, size=14, bold=True,
    color=RGBColor(0x0F, 0x14, 0x23), font="黑体")
set_textbox(s12["TextBox 25"], [
    "关键约束：算法引擎与 Web 层解耦为纯函数模块，可单元测试、可脱离系统独立运行"
], align=PP_ALIGN.LEFT, size=12, color=RGBColor(0x5A, 0x63, 0x72), font="楷体")

# ---------------------------------------------------------------- slide 13 (schedule)
s13 = prs.slides[12]
tbl = None
for sh in s13.shapes:
    if sh.has_table:
        tbl = sh.table
        break
rows = [
    ("2026.12.10—2027.01.10", "文献调研与开题", "文献综述、开题报告与开题答辩"),
    ("2027.01.11—02.20", "环境建模与平台搭建", "地形 / 障碍物 / 运动学模型 / 三维仿真平台"),
    ("2027.02.21—03.20", "全局静态避障", "多目标代价、路径平滑、静态场景测试与中期检查"),
    ("2027.03.21—04.15", "动态避障与决策", "轨迹预测、滚动重规划、行为决策、闭环仿真"),
    ("2027.04.16—05.05", "实验与论文撰写", "≥50 seeds 对比 / 消融实验、数据分析、论文初稿"),
    ("2027.05.06—05.25", "论文修改、查重与答辩", "修改、查重与定稿、答辩 PPT 与演示视频、答辩准备"),
]
for ri, row in enumerate(rows, start=1):
    for ci, val in enumerate(row):
        cell = tbl.cell(ri, ci)
        para = cell.text_frame.paragraphs[0]
        set_para(para, val)

prs.save(OUT)
print("saved", OUT, "slides", len(prs.slides))