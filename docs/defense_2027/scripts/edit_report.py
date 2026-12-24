# -*- coding: utf-8 -*-
"""Revise the UAV opening report: fill/clean cover, fix list numbering,
align methods & experiment claims with the actual prototype, expand the
reference list to 30 items (23 foreign), and add a study-plan paragraph."""
from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.shared import Cm, Pt
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph

WS = Path(r"C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace")
SRC = WS / "低空无人机智能避障路径规划决策系统_开题报告.docx"
OUT_DIR = WS / "defense_2027"
OUT = OUT_DIR / "低空无人机智能避障路径规划决策系统_开题报告_修订版.docx"
OUT_DIR.mkdir(exist_ok=True)


def set_text(para, text):
    """Replace paragraph text while keeping the first run's formatting."""
    if not para.runs:
        para.add_run(text)
        return
    para.runs[0].text = text
    for r in para.runs[1:]:
        r._r.getparent().remove(r._r)


def set_east_asia(run, name):
    rPr = run._r.get_or_add_rPr()
    ea = rPr.find(qn("w:ea"))
    if ea is None:
        ea = rPr.makeelement(qn("w:ea"), {})
        rPr.append(ea)
    ea.set(qn("w:typeface"), name)


def insert_after(anchor, template, text):
    """Insert a paragraph after anchor, copying template's paragraph/run format."""
    new_el = deepcopy(template._p)
    anchor._p.addnext(new_el)
    new_p = Paragraph(new_el, template._parent)
    set_text(new_p, text)
    return new_p


def strip_num(para):
    pPr = para._p.pPr
    if pPr is not None and pPr.numPr is not None:
        pPr.remove(pPr.numPr)


doc = Document(SRC)

# ---------------------------------------------------------------- cover
p = doc.paragraphs
p[7].runs[2].text = "低空无人机智能避障路径规划决策系统（山区环境仿真）"
p[7].runs[2].font.size = Pt(12.5)
p[7].runs[2].font.name = "宋体"
set_east_asia(p[7].runs[2], "宋体")
p[7].runs[1].text = "\t"
p[7].runs[3].text = ""
p[15].runs[0].text = "2027 年 1 月"

# ---------------------------------------------------------------- literature review
tb = doc.tables[0]
cell0 = tb.rows[0].cells[0]
c0 = cell0.paragraphs

c0[11].text = (
    "从求解方法看，现有技术大致可分为四类。第一类是基于图搜索的方法，将环境离散为栅格或图结构，"
    "通过 Dijkstra、A*、D* 等算法求解最短路径，其中 A* 借助启发函数在最优性与搜索效率之间取得平衡，"
    "是工程上应用最广的全局规划算法[8]。第二类是基于采样的方法，以快速扩展随机树（RRT）及其改进算法 RRT* 为代表，"
    "通过在连续空间中随机采样逐步构建可行路径，在高维空间中具有良好的适应性，且 RRT* 具备渐近最优性[11,16]。"
    "第三类是基于人工势场的方法，通过为目标点构造引力场、为障碍物构造斥力场，使无人机沿合力方向运动，"
    "计算量小、响应快，但存在局部极小值与目标不可达等固有缺陷[9]。第四类是基于智能计算与学习的方法，"
    "包括遗传算法、蚁群算法、粒子群算法以及深度强化学习，前者擅长处理多约束组合优化，后者则尝试直接从感知输入映射到控制指令。"
    "上述方法的系统分类与理论基础可进一步参考规划算法专著[30]。"
)

c0[14].text = (
    "在全局规划方向，围绕 A* 算法的改进是研究热点。研究者通过扩展搜索邻域、设计多目标代价函数、引入双向搜索与跳点搜索等手段，"
    "在保持最优性的同时提升搜索效率[2,3]。部分工作将路径长度、爬升代价、地形坡度与威胁程度统一纳入代价函数，使航迹更符合山区飞行的实际需求。"
    "与之并行，RRT* 及其变体通过渐近最优的采样策略，在复杂三维空间中展现出较强的适应性，但其求解时间对场景规模较为敏感，难以直接用于在线重规划。"
    "围绕上述方法，已有综述从算法分类、约束建模与工程指标等角度进行了系统比较[22,26]；面向多机协同的编队轨迹规划综述亦指出层次化架构与可解释约束的重要性[27]。"
)

c0[15].text = (
    "在局部避障方向，人工势场法与动态窗口法是两类代表性方法。针对人工势场法的局部极小值问题，研究者提出了增设逃逸力、引入速度势场、修正斥力函数等多种改进；"
    "针对目标不可达问题，通过将斥力函数中的绝对距离改为相对位置关系，有效缓解了目标点附近斥力过大的现象[4,5]。动态窗口法[10]则在速度空间中枚举满足动力学约束的可行速度，"
    "通过评价函数选取最优速度指令，能够显式处理加速度与转向约束，但对短时预测的依赖较强。向量场直方图（VFH）等反应式方法将局部感知压缩为可通行方向，"
    "计算量小但存在短视问题[23]；面向多旋翼的动态环境实时规划则需要在轨迹预测、重规划与安全约束之间取得平衡[24]。"
    "近年来，基于梯度的局部规划器通过构建欧氏符号距离场，在保证平滑性的同时显著提升了计算效率[12]。"
)

c0[16].text = (
    "在动态障碍方向，研究重点由“已知轨迹”转向“在线预测”。典型做法是采用匀速模型或卡尔曼滤波对障碍物的短时运动进行估计，进而计算最近接近距离与碰撞时间等风险指标，"
    "并据此触发局部重规划。部分工作将时间维度引入栅格，构建时空搜索空间，使规划器能够在四维空间中同时考虑位置与时间[14]。"
    "基于事件相机的高速避障研究则表明，通过提升感知频率可以显著缩短反应时延，为小型动态障碍的规避提供了新的思路[13]。"
    "基于学习的端到端高速飞行与野外集群飞行验证了“感知—规划—执行”闭环在复杂环境中的可行性[28,29]，但安全性与可解释性仍需显式约束兜底[26]。"
)

c0[17].text = (
    "在行为决策方向，有限状态机与行为树是工程上最常用的两种结构，其优点是逻辑清晰、可解释性强、便于嵌入领域先验。模糊规则方法通过将距离、相对速度、净空等连续量模糊化，"
    "能够在定性层面刻画风险等级，适合处理山区这类边界模糊的场景。深度强化学习则尝试以端到端的方式学习决策策略，在仿真环境中取得了不少进展，"
    "但其样本效率低、策略不可解释、安全性缺乏保证，距实际部署仍有距离[26]。"
)

c0[18].text = (
    "在系统与可视化方向，工业界已推出面向三维航线编辑与安全校验的成熟平台，支持在三维模型上直接编辑航点、自动判断飞行安全性、并对限飞区域进行绕行。"
    "学术界则多依托仿真平台验证算法，通过三维场景重建、航迹回放与指标统计辅助分析。这些工作[15]以及野外集群飞行系统[29]为本文的系统实现提供了重要参考。"
)

# Reference [1] page range corrected to the journal's actual pagination.
c0[30].text = "[1] 陈谋, 甄子涵, 姜斌. 低空无人机智能避障决策与安全控制技术综述[J]. 航空学报, 2026, 47(9): 1-32."
# Reference [15] corrected to the 2022 issue (vol. 23, no. 12).
c0[44].text = (
    "[15] Chen J, Du C, Zhang Y, et al. A clustering-based coverage path planning method for autonomous heterogeneous UAVs[J]. "
    "IEEE Transactions on Intelligent Transportation Systems, 2022, 23(12): 25546-25556."
)

# Insert trajectory-optimisation + energy paragraph after the "engineering properties" paragraph.
new_after_12 = insert_after(
    c0[12],
    c0[12],
    "在轨迹生成与优化方向，基于多项式/样条的最优轨迹生成方法（如 minimum-snap 与多项式轨迹规划）[17,18]以及基于安全走廊的在线轨迹规划[19-21]"
    "可将离散航点转化为满足动力学约束的平滑轨迹；Fast-Planner、EGO-Planner 等工作进一步将前端搜索、B 样条优化与距离场梯度结合，"
    "在复杂三维环境中实现高速自主飞行[20,12]。此外，旋翼无人机能耗与速度、加速度及场风条件密切相关[25]，能耗项已成为长航时任务路径代价的重要组成部分。"
)

# Append references [16]-[30] after the last reference.
refs = [
    "[16] LaValle S M. Rapidly-exploring random trees: A new tool for path planning[R]. Ames: Iowa State University, 1998.",
    "[17] Mellinger D, Kumar V. Minimum snap trajectory generation and control for quadrotors[C]//2011 IEEE International Conference on Robotics and Automation. Shanghai: IEEE, 2011: 2520-2525.",
    "[18] Richter C, Bry A, Roy N. Polynomial trajectory planning for aggressive quadrotor flight in dense indoor environments[C]//International Symposium on Robotics Research. Cham: Springer, 2016: 649-666.",
    "[19] Gao F, Wu W, Lin Y, et al. Online safe trajectory generation for quadrotors using fast marching method and Bernstein basis polynomial[C]//2018 IEEE International Conference on Robotics and Automation. Brisbane: IEEE, 2018: 344-351.",
    "[20] Zhou B, Pan J, Gao F, et al. Robust and efficient quadrotor trajectory generation for fast autonomous flight[J]. IEEE Robotics and Automation Letters, 2019, 4(4): 3529-3536.",
    "[21] Tordesillas J, Lopez B T, How J P. FASTER: Fast and safe trajectory planner for flights in unknown environments[C]//2019 IEEE/RSJ International Conference on Intelligent Robots and Systems. Macau: IEEE, 2019: 1934-1940.",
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
anchor = c0[44]
for r in refs:
    anchor = insert_after(anchor, c0[44], r)

# Hanging indent for every reference paragraph [1]-[30].
for para in cell0.paragraphs:
    if para.text.strip().startswith("["):
        para.paragraph_format.left_indent = Cm(0.74)
        para.paragraph_format.first_line_indent = Cm(-0.74)

# ---------------------------------------------------------------- research & methods cell
cell1 = tb.rows[1].cells[0]
c1 = cell1.paragraphs

# Remove the auto-number prefixes that duplicated the manual （1）…（5） labels.
for idx in (9, 11, 13, 15, 17):
    strip_num(c1[idx])

c1[10].text = (
    "地形拟采用 2.5D 高程栅格表示，通过多八度噪声叠加与山脊变换程序化生成山峰、山脊与垭口，并支持固定随机种子复现；"
    "树木、建筑、禁飞区等静态要素以参数化几何体表示，按障碍物自身尺寸、机体半径与安全裕度膨胀后统一映射为三维占据栅格与距离场，"
    "避免统一半径带来的过度保守或漏检。动态障碍拟以飞鸟为对象，建立包含出生位置、时序、速度与等效半径的运动模型接口，"
    "以匀速直线作为基准工况，并预留随机游走与群体运动模型，便于后续扩展。场景规模与参数均可通过配置调整，以支持不同密度、不同地形主导类型的实验。"
)

c1[12].text = (
    "全局规划拟以三维 A* 为主体：在三维占据栅格中采用 26 邻域扩展，对障碍物按水平与垂直方向分别膨胀，并以离地高度与安全距离约束搜索空间。"
    "代价函数取 F=G+H 的形式，G 由路径长度、爬升代价、地形坡度、障碍威胁与能量消耗等分项加权构成，各项权重通过预实验与敏感性分析确定；"
    "H 取当前节点到目标点的三维欧氏距离，并结合加权/启发修正以降低搜索规模。规划所得栅格航迹拟经平滑与运动约束校验"
    "（最大曲率 0.2 m⁻¹、航向角变化率 30 °/s、爬升/下降率、加速度与离地高度），并生成满足动力学约束的速度剖面。对比方案拟包括三维 A*、2.5D A*+APF 与纯 APF，"
    "并可根据研究进展扩展 RRT* 等采样方法或学习类方法作为补充对照。"
)

c1[14].text = (
    "局部避障拟以改进人工势场法为主：在传统引力/斥力基础上引入与目标方向相关的逃逸项，缓解局部极小值；"
    "通过修正斥力函数缓解目标点附近斥力过大导致的目标不可达问题；在滚动时域内仅对局部窗口进行规划与跟踪，控制单周期计算量。"
    "对飞鸟等动态障碍，拟采用匀速模型或卡尔曼滤波进行短时轨迹预测，结合最近接近距离与碰撞时间评估风险，并通过局部重规划或悬停等待消解冲突；"
    "对感知受限场景，拟采用滚动感知与重规划机制，在感知半径不足时触发安全降级。具体预测模型、窗口尺度与触发阈值将在实验中比较确定。"
)

c1[16].text = (
    "拟建立包含直飞、绕行、爬升、减速悬停与返航五类原子行为的行为库，为每个行为定义前置条件、可行域约束与代价函数；"
    "行为选择以风险等级（安全/警告/危险）与空域净空度为依据，按优先级与代价排序决定当前行为。碰撞风险拟由最近接近距离（CPA）与碰撞时间（TTC）共同刻画，"
    "并根据风险等级切换候选行为集与权重。当候选行为集为空或全部候选行为均不满足安全阈值时，判定为无解，并按优先级输出悬停或返航；"
    "决策过程完整记录，用于事后分析与回放展示。"
)

c1[18].text = (
    "拟采用模块化的仿真平台实现环境建模、规划、决策与可视化模块解耦：算法核心以独立纯函数模块实现，不依赖数据库与网络，便于单元测试与复现；"
    "前端提供三维场景、场景参数配置、仿真控制、俯视/剖面联动与飞行过程回放。持久化、异步任务与多用户支持将按实验规模需要逐步接入，"
    "不作为开题阶段的核心约束。"
)

c1[19].text = (
    "实验拟采用固定随机种子与批量重复的方式，覆盖山峰主导、树木密集与混合三类场景，单场景重复不少于 50 次；"
    "评价指标包括严格避障成功率、最小安全距离、碰撞次数、路径长度相对同场景基准 A* 的比值、飞行时间、能耗、最大曲率与航向角变化率、"
    "规划耗时（全局与局部，均值与高分位）及决策正确率。对比实验拟比较 3D A*、2.5D A*+APF 与纯 APF，并视进展补充 RRT* 等采样方法作为对照；"
    "消融实验拟逐一移除威胁项、坡度项、能耗项、决策层/失效保护与动态预测模块，分析各组成部分的贡献；"
    "同时考察树木密度提升 50%（如 200 增至 300）时的成功率变化。开题前的小规模预实验仅用于验证流程可行性与参数区间，正式实验按上述规模执行。"
)

c1[21].text = (
    "全局规划中的代价函数定义为 F(n)=G(n)+H(n)。G(n) 为起点到节点 n 的累计代价，可展开为 G(n)=w1·L(n)+w2·C(n)+w3·S(n)+w4·T(n)+w5·E(n)，"
    "L、C、S、T、E 分别表示路径长度、累计爬升、地形坡度、障碍威胁度与能量消耗，w1～w5 为待标定权重；障碍威胁度取节点到最近障碍物距离的倒数或分段惩罚。"
    "H(n) 取节点到目标点的三维欧氏距离，并结合加权系数/启发修正，以在最优性与搜索耗时之间取得平衡。"
)

c1[22].text = (
    "局部避障中，改进人工势场法的合力由引力、斥力与逃逸力叠加而成：引力沿目标方向，大小与相对距离成正比；斥力在障碍物影响范围内生效，方向由障碍物指向本机，"
    "大小随距离减小而增大；当合力接近零或出现反复震荡时触发逃逸项，使本机脱离局部极小区域；针对目标不可达问题，将斥力函数中的绝对距离修正为相对位置关系。"
    "滚动时域内仅处理局部窗口内的障碍，以控制单周期计算量。"
)

c1[23].text = (
    "行为决策中的碰撞风险拟由最近接近距离（CPA）与碰撞时间（TTC）共同刻画。设本机与障碍物的相对位置为 p、相对速度为 v，"
    "则 TTC 可表示为接近方向上的投影距离与相对速度之比；根据 TTC 与净空阈值划分安全、警告、危险三级，并据此选择候选行为与代价权重。"
    "对动态障碍，预测轨迹与不确定性将纳入 CPA/TTC 计算；对无解情形，采用显式判据触发悬停或返航兜底。"
)

# Insert "研究计划与进度安排" after the decision explanation.
plan_head = insert_after(c1[23], c1[20], "研究计划与进度安排：")
plan_head.runs[0].bold = True
plan_text = insert_after(
    plan_head,
    c1[19],
    "前期已完成文献调研、任务分析与总体方案设计；后续拟按任务书节点推进：2026.12.10—2027.01.10 完成文献调研、开题报告与答辩准备；"
    "2027.01.11—02.20 完成山区环境建模、无人机运动学模型与三维仿真平台；02.21—03.20 完成全局静态避障规划与路径平滑，通过静态场景测试并参加中期检查；"
    "03.21—04.15 完成动态障碍预测、局部重规划与行为决策模块，实现闭环仿真；04.16—05.05 完成多场景对比与消融实验、数据分析与论文初稿；"
    "05.06—05.25 完成论文修改、查重与定稿，制作答辩 PPT 与演示视频并准备答辩。"
    "各阶段保留参数、数据与代码版本，便于后续迭代调整。"
)

# Save & verify.
doc.save(OUT)
print("saved", OUT)

# quick verification dump
chk = Document(OUT)
print("cover date:", chk.paragraphs[15].text)
print("cover title:", chk.paragraphs[7].text)
t = chk.tables[0]
print("literature refs:", sum(1 for p in t.rows[0].cells[0].paragraphs if p.text.strip().startswith("[")))
print("research headings:")
for p in t.rows[1].cells[0].paragraphs:
    if p.runs and p.runs[0].bold and p.text.strip():
        print("  ", repr(p.text.strip()[:40]), "numPr=", p._p.pPr is not None and p._p.pPr.numPr is not None)