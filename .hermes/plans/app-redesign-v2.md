# Dividend Dashboard v2.0 — 内置金融专家 + 全新 UX/UI 设计

## 一、核心改动: 内置金融分析师

### 不是外挂，是内置

现在的 Dashboard 是个"记录器"——记录持仓、记录分红、记录支出。  
v2.0 要变成 "分析决策台"——读取数据+宏观信号 → 输出策略建议。

**架构变化：**

```
v1.0 (现在):  [DB] → [Panel UI] → 你看
v2.0 (目标):  [DB] → [金融专家引擎] → [信号面板] → 你决策
                ↑         ↑
            Polymarket   BFI评分
            财报数据     敏感矩阵
```

### 金融专家引擎的 4 个内置模块

**模块 1：宏观信号映射器**
```
Polymarket → 油价$110+ (79.5%) → ETF影响评分 → 加权推荐
             ↓
             加衰退 (37.5%)   → ETF影响评分 → 加权推荐
             ↓
             利率不降 (58.6%)  → ETF影响评分 → 加权推荐
             ↓
             黄金破$5000 (100%)→ ETF影响评分 → 加权推荐
```

**模块 2：BFI 综合评分**
每个 ETF 独立打分，+10（强烈看多）到 -10（强烈看空）  
基于：宏观信号 × 敏感系数 + 技术指标 × 权重

**模块 3：分红交易窗口**
自动计算每个 ETF 的除息日、买/卖窗口、最优入场时间

**模块 4：组合健康检查**
- 仓位集中度（有没有某个板块超过30%）
- Layer 1/2/3/4 配比是否合理
- 税收损失收割提醒（Direct Indexing 的残值利用）

---

## 二、UX/UI 设计 — 4 Panel 布局

### 主色调方案
考虑到你使用的是你的 Dividend Dashboard：
- 主色: 深色金融灰 (#0f172a → #1e293b) 
- 强调色: 金色 (#f59e0b) — 代表收益
- 警告色: 红色 (#ef4444) — 代表风险
- 信息色: 青色 (#06b6d4) — 代表信号

### Panel 1: 总览面板 (Dashboard)
```
┌──────────────────────────────────────────────────┐
│ 💰 总资产净值   $XXX,XXX                         │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐            │
│ │Layer1│ │Layer2│ │Layer3│ │Layer4│             │
│ │ETF   │ │Direct│ │Mgd   │ │Crypto│             │
│ │$XXK  │ │$XXK  │ │$XXK  │ │$XXK  │             │
│ └──────┘ └──────┘ └──────┘ └──────┘            │
│                                                  │
│ 📅 本月分红: $X,XXX  |  目标: $8,100/月         │
│ 进度 ████████░░░░░░░░░░░  38%                   │
└──────────────────────────────────────────────────┘
```

### Panel 2: 蝴蝶效应信号面板 (Butterfly)
```
┌──────────────────────────────────────────────────┐
│ 🦋 宏观信号 (Polymarket)                         │
│                                                  │
│ 🛢️ 油价 $110+    79.5% ▲▲▲ 利好: ENCC,UTS       │
│ 🏦 利率不降      58.6% ▲▲  利好: BANK,CANY       │
│ 🇨🇦 加衰退       37.5% ▼▼  利空: XDIV,VDY        │
│ 🌟 黄金 $5000+   100%  ▲▲▲ 利好: CGL,IAUI        │
│ 💊 医疗政策 RFK  风险  ▼   利空: HHL,LIFE        │
│                                                  │
│ 🌟 推荐持仓 (基于 BFI 评分)                       │
│  第1: UTES   +6.2  ← 公用+油价利好              │
│  第2: ENCC   +5.8  ← 能源call在油价环境          │
│  第3: CGL    +4.5  ← 黄金暴涨直接受益            │
└──────────────────────────────────────────────────┘
```

### Panel 3: 分红日历面板 (Dividend Calendar)
```
┌──────────────────────────────────────────────────┐
│ 📅 分红日历  |  本月合计: $X,XXX  下月: $Y,YYY  │
│                                                  │
│ 5月    6月    7月                                 │
│ ┌───┐  ┌───┐  ┌───┐                             │
│ │$XX│  │$XX│  │$XX│   ← 月度收入条              │
│ └───┘  └───┘  └───┘                             │
│                                                  │
│ 当前买入窗口:                                     │
│ ✅ UTES    5/15前买入 → 捕获5/16除息             │
│ ✅ ENCC    5/12最佳 → 除息后第3天                │
│ ⏳ EIT.UN  6/10窗口开 → 还有25天                 │
└──────────────────────────────────────────────────┘
```

### Panel 4: 支出分析面板 (Spending)
```
┌──────────────────────────────────────────────────┐
│ 💳 本月支出  $3,500  + 储蓄转移 $5,000           │
│                                                  │
│ 🏠 住房    $1,200  ████████░░░░  点击展开       │
│   ├ 5/1  房贷              $1,000    │           │
│   ├ 5/15 水电               $150     │           │
│   └ 5/20 维修                $50     │           │
│ ......                                         │
│ 💰 储蓄转移 $5,000                              │
│   ├ 5/2  TFSA 转入        $3,000    │   ← 不记入 │
│   ├ 5/15 分红再投资       $2,000    │   ← 不记入 │
│   └ 合计储蓄: $5,000 → 投资率 59% ✓            │
└──────────────────────────────────────────────────┘
```

---

## 三、技术实现方案

### 后端改动 (server.ts)

**新增 API 端点:**

| Method | Path | 功能 |
|:--|:--|:--|
| GET | /api/bfi/scores | 所有 ETF 的 BFI 评分 |
| GET | /api/bfi/etf/:ticker | 单个 ETF 的详细分析 |
| GET | /api/macro/polymarket | Polymarket 实时信号 |
| GET | /api/dividend/windows | 分红交易窗口 |
| GET | /api/portfolio/health | 组合健康检查 |
| POST | /api/spending/categorize | 支出重新分类（含转移标记） |
| GET | /api/spending/:cat/detail | 某个支出类别的明细 |
| POST | /api/allocations | 更新目标配置 |

**新增后端模块:**

```
src/
  ├── financial-engine/
  │   ├── bfi-calculator.ts       ← 蝴蝶效应指数计算
  │   ├── macro-matrix.ts         ← ETF 宏观敏感矩阵
  │   ├── dividend-window.ts      ← 分红交易窗口计算
  │   ├── portfolio-health.ts     ← 组合健康检查
  │   └── allocation-manager.ts   ← 目标配置管理
  ├── spending-categorizer.ts     ← 支出分类（修复+转移标记）
  └── cache-manager.ts            ← 定期刷新市场价
```

### 前端改动

**新增组件:**

| 组件 | 功能 |
|:--|:--|
| DashboardPanel.tsx | 重新设计的总览面板（4层结构） |
| BFIScorePanel.tsx | BFI 评分的信号面板 |
| MacroSignals.tsx | 宏观信号的实时看板 |
| DividendWindowPanel.tsx | 分红交易窗口 + 日历 |
| SpendingDetailModal.tsx | 支出展开弹窗 |
| TargetAllocationEditor.tsx | 目标配置编辑 |
| StrategyCard.tsx | 策略建议卡片组件 |
| PortfolioLayers.tsx | 4层组合总览 |

---

## 四、实施步骤（Codex 执行）

### Step 1: DB Schema 升级
- 加 `savings_transfer` 标记列到 `spending_transactions`
- 加 `bfi_score` 列到 `portfolio_holdings`
- 加 `macro_signals` 表
- 加 `dividend_windows` 视图

### Step 2: 后端金融引擎
- 建 `financial-engine/` 模块（bfi-calculator, macro-matrix, dividend-window, portfolio-health）
- 加 API 端点
- Polymarket 信号集成
- 支出分类修复

### Step 3: 前端全新 UX/UI
- 4 Panel 布局
- 深色金融主题
- 蝴蝶效应面板
- 分红交易窗口
- 支出点击展开
- 4层组合总览

### Step 4: 现金流引擎（Phase 2）
- 分红再投资建议
- 工资结余部署
- 现金池管理

---

## 五、你确认后我就跑

需要你确认两个设计点：

1️⃣ **4 Panel 布局** — 总览 / 蝴蝶信号 / 分红日历 / 支出分析 → 合心意？
2️⃣ **配色** — 深色金融灰 + 金色收益 + 青色信号
3️⃣ **先做什么** — 先把 Engine 和 DB 跑起来，UI 同步做？
