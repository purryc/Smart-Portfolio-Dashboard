# 量化研究学习路线 (Phase 2.5)

## 背景
2026-05-05 用户指出当前 BFI 引擎缺乏科学理论依据，希望深入学习真正的量化金融框架，对照评估自己的投资策略。

## 目标
- 用学术界/业界公认的量化模型评估当前引擎
- 找出组合盲点（板块、因子、资产类别）
- 设计可实施的第二代金融引擎方案

## A线 — InfoTip UI（进行中）
在每个面板 header 加 `?` 按钮，hover 显示教育性说明
- InfoTip.tsx 复用组件（dark theme MUI Tooltip）
- 内容：中文、平实、每个面板对应金融概念解释
- 范围：BfiPanel / MacroPanel / DividendWindowPanel / AllocationPanel / ButterflyAnalysisPanel / SpendingDashboard / WealthsimplePanel / TradeScheduleManager

## B线 — Codex 分析量化项目代码（待启动）
从 BigQuant 12 项目清单中，选最相关的：

| 项目 | 星级 | 关键学习点 |
|:--|:--|:--|
| **Qlib (微软)** | 15.8k | Alpha 158因子体系、ML pipeline、cross-sectional ranking（最核心） |
| **vnpy** | 40k | 模块化架构（gateway/engine/strategy/alpha 分层）、CTA策略框架 |
| **QuantConnect/Lean** | 15.5k | Alpha Streams架构、多资产回测、组合优化 |
| **Backtrader** | 14.3k | 回测框架设计模式 |
| **Abu** | 10.8k | 简化版量化系统设计 |
| **Qbot** | 11.4k | 全流程闭环（选股→回测→模拟→实盘→消息通知） |

分析方法：
- Codex exec --full-auto + 3-5个项目/次
- 提取：因子模型设计、回测架构、组合优化算法
- 输出：代码设计模式分析报告

## C线 — 第二代金融引擎设计（后续）

### 评估当前 BFI 引擎 vs 真实量化框架

当前BFI = Sum(概率 × 手动系数) / Sum(|手动系数|) × 10

真实量化的做法：
- **Fama-French 5因子回归**: Rᵢ - Rf = β₁(Rm-Rf) + β₂SMB + β₃HML + β₄RMW + β₅CMA + ε
  - 系数通过 OLS 回归从历史收益率中拟合，不是人标的
  - 每月滚动窗口更新，非一次性
  
- **宏观因子模型 (BlackRock/GSAM)**: 
  - 增长因子、通胀因子、利率因子、信用因子
  - 把 ETF 收益率投影到宏观因子上
  
- **Black-Litterman 优化**:
  - 从市场均衡出发 + 用户观点（Polymarket 概率）
  - 输出最优权重配置
  - 解决了"不讲道理的最优权重"问题

### 用户组合覆盖分析

已有 ✓: 
- 北美权益（Direct Indexing ~280只 + XEQT）
- 科技（HHIS/TEC/HXQ/QQC）
- 医疗call（HHL/LMAX/LIFE）
- 能源（ENCC/XEG）
- 黄金（CEF/CGL.C/ECHI）
- 债券（ZAG/XBB）
- REIT（ZRE）
- 优先股（ZPR）
- 公用事业（XUT）
- covered call（EIT.UN/ZWC/ETHY/BTCY）
- 加密（BTCC.B/BTCY/ETHY/BLOX）
- 现金（CASH/CBIL/PSA）
- 中国（CHQQ）
- 加拿大高股息（XDIV/XEI/VDY）
- AAA CLO（JAAA）
- 私人信贷（WSE200/WSE300）

覆盖盲区 ✗:
- 基础设施/实物资产（通胀对冲好，加拿大有 XIF/ZIN）
- 小盘价值股（历史超额最高因子之一，加拿大有 XCS）
- 动量因子 ETF
- 新兴市场（除中国外）
- 商品期货（农产品/工业金属）
- TIPS/抗通胀债券（加拿大有 XRB/ZRR）

### 美林时钟映射到组合

| 时钟阶段 | GDP | CPI | 最优资产 | 用户覆盖 | 盲点 |
|:--|:--|:--|:--|:--|:--|
| 复苏 Recovery | ↑ | ↓ | 股票、周期股 | ✅ 科技+Direct Indexing | - |
| 过热 Overheat | ↑ | ↑ | 商品、能源、通胀债券 | ✅ 部分（能源/黄金） | ✗ 商品/基建/TIPS |
| 滞涨 Stagflation | ↓ | ↑ | 现金、黄金、做空债券 | ✅ 部分（CASH/CEF） | - |
| 衰退 Reflation | ↓ | ↓ | 债券、防御股 | ✅ ZAG/XBB + 公用事业 | - |

## 后续行动

1. InfoTip 完成后 → 用户确认 UI 效果
2. Codex 分析 Qlib + Backtrader + Lean 代码
3. 出分析报告，设计第二代引擎方案
4. 实现引擎重构（用历史回归替代手动系数）
