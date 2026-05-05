# 第二代金融引擎设计文档 (Engine V2)

> **项目**: dividend-dashboard
> **目标**: 将手动系数矩阵驱动的 BFI 引擎升级为数据驱动、可插拔、可回测的量化因子引擎
> **基准分析**: Qlib / Backtrader / vn.py / QuantConnect Lean
> **适用频率**: 月频 / 季频调仓（非高频交易）
> **保留约束**: 8 个现有 UI 面板零破坏，SQLite 单机架构

---

## 1. 整体架构

### 1.1 架构分层图

```
┌─────────────────────────────────────────────────────────────────────┐
│                      UI Layer (React - 不变)                         │
│  BfiPanel │ MacroPanel │ AllocationPanel │ HealthPanel │ ...×8      │
└────────────────────────────────┬────────────────────────────────────┘
                                 │ REST API (保持兼容)
┌────────────────────────────────▼────────────────────────────────────┐
│                   Adapter Layer (兼容层 - 新增)                      │
│  BfiScoreAdapter  │  MacroSignalAdapter  │  HealthAdapter           │
│  (把 V2 Insight / Forecast 转成旧 BfiScore / LayerSummary 类型)      │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
┌────────────────────────────────▼────────────────────────────────────┐
│             Engine V2 Pipeline (借鉴 Lean 五段式管道)                │
│                                                                      │
│  ┌──────────┐   ┌────────┐   ┌──────────┐   ┌─────────┐   ┌──────┐│
│  │ Universe │──▶│ Alpha  │──▶│Portfolio │──▶│  Risk   │──▶│Exec. ││
│  │ Selector │   │ Models │   │Construct.│   │ Manager │   │ Plan ││
│  └──────────┘   └────────┘   └──────────┘   └─────────┘   └──────┘│
│        │            │             │              │            │    │
│        │       生成 Insight   生成 TargetWt   过滤/缩放    生成订单 │
│        │       (Lean风格)                                           │
│                                                                      │
│              ┌─────────────────────────────────────┐                │
│              │   Analyzer Plugins (Backtrader风格)  │                │
│              │  Attribution │ Drawdown │ Turnover  │                │
│              └─────────────────────────────────────┘                │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
┌────────────────────────────────▼────────────────────────────────────┐
│          Factor Registry + DataHandler (Qlib风格 - 核心新增)         │
│                                                                      │
│  表达式因子:  "Mean($close, 20) / $close - 1"                       │
│             "Rank(Corr($ret, $macro_rate, 60))"                     │
│                                                                      │
│  ┌────────────┐    ┌────────────┐    ┌───────────┐                  │
│  │  Raw Path  │───▶│ Infer Path │───▶│ Learn Path│                  │
│  │ (原始价格) │    │(因子+缺失填) │    │ (归一化)  │                  │
│  └────────────┘    └────────────┘    └───────────┘                  │
└────────────────────────────────┬────────────────────────────────────┘
                                 │
┌────────────────────────────────▼────────────────────────────────────┐
│                     Data Layer (SQLite 扩展)                         │
│   prices │ macro_series │ factor_values │ insights │ snapshots      │
└─────────────────────────────────────────────────────────────────────┘
```

### 1.2 数据流路径

**月频调仓流程**:
```
Cron(月初) → DataHandler.refresh()
          → FactorRegistry.compute(all_tickers, as_of)
          → AlphaModel[].generate(factors) → Insight[]
          → PortfolioConstruction.build(insights, current) → TargetWeight[]
          → RiskManager.adjust(targets, current) → AdjustedTarget[]
          → ExecutionPlanner.plan(adjusted, current) → RebalanceItem[]
          → Store snapshot + trigger UI refresh
```

---

## 2. 核心接口定义

### 2.1 统一数据切片 (借鉴 Lean.Slice)

```typescript
// src/engine/v2/core/slice.ts
export interface Slice {
  as_of: string;                      // ISO date
  frequency: 'daily' | 'monthly' | 'quarterly';
  prices: Map<string, PriceBar>;      // ticker → OHLCV
  macro: Map<string, MacroPoint>;     // factor_id → {value, trend, prob}
  fundamentals?: Map<string, Fund>;   // ticker → 基本面快照
  factors?: Map<string, Map<string, number>>; // factor_name → ticker → value
}

export interface PriceBar {
  ticker: string; date: string;
  open: number; high: number; low: number; close: number;
  volume: number; adj_close: number;
}

export interface MacroPoint {
  factor_id: MacroFactor;
  value: number;              // 原始数值（利率、CPI等）
  probability: number;        // 信号强度 0~1
  trend: Trend;
  z_score?: number;          // 相对长期均值
}
```

### 2.2 Insight（借鉴 Lean）

```typescript
// src/engine/v2/core/insight.ts
export interface Insight {
  id: string;
  generated_at: string;
  ticker: string;
  direction: 'up' | 'down' | 'flat';
  period: 'monthly' | 'quarterly' | 'annual';  // 预测周期
  magnitude: number;          // 预期收益 (decimal, e.g. 0.03 = 3%)
  confidence: number;         // 0~1
  weight?: number;            // 建议权重（可选，Alpha可给可不给）
  source_model: string;       // 'macro_regression' | 'momentum' | ...
  expiry: string;             // 失效时间
  metadata?: Record<string, unknown>;  // 归因、raw factors 等
}
```

### 2.3 目标权重与执行

```typescript
export interface TargetWeight {
  ticker: string;
  target_pct: number;         // 0~1
  min_pct?: number;
  max_pct?: number;
  layer: 1 | 2 | 3 | 4;       // 4层组合映射
  source_insights: string[];  // insight ids
  construction_model: string;
}

export interface AdjustedTarget extends TargetWeight {
  pre_risk_pct: number;       // 风险调整前
  risk_adjustments: RiskAdjustment[];
}

export interface RiskAdjustment {
  rule: string;               // 'sector_cap' | 'volatility_target' | ...
  delta_pct: number;          // 调整量
  reason: string;
}
```

### 2.4 管道组件接口

```typescript
export interface UniverseSelector {
  name: string;
  select(slice: Slice): Promise<string[]>;   // 返回 tickers
}

export interface AlphaModel {
  name: string;
  required_factors: string[];                // 声明依赖的因子
  generate(slice: Slice, universe: string[]): Promise<Insight[]>;
}

export interface PortfolioConstructionModel {
  name: string;
  build(
    insights: Insight[],
    current: PortfolioHoldingInput[],
    slice: Slice
  ): Promise<TargetWeight[]>;
}

export interface RiskManagementModel {
  name: string;
  adjust(
    targets: TargetWeight[],
    current: PortfolioHoldingInput[],
    slice: Slice
  ): Promise<AdjustedTarget[]>;
}

export interface ExecutionModel {
  name: string;
  plan(
    adjusted: AdjustedTarget[],
    current: PortfolioHoldingInput[]
  ): Promise<RebalanceItem[]>;
}
```

---

## 3. 因子注册机制（Qlib 风格表达式系统）

### 3.1 设计目标

- **声明式**: 因子用字符串表达式定义，不写函数
- **可组合**: 算子可嵌套 `Rank(Corr(Ret($close, 20), $macro_rate, 60))`
- **可回溯**: 每个因子有完整定义、作者、生效日期
- **热插拔**: 注册后立即生效，无需重启

### 3.2 表达式语法

```
基础字段:   $close, $open, $high, $low, $volume, $adj_close
            $macro_rate, $macro_cpi, $macro_vix, ... (宏观字段)
            $sector, $bucket, $layer (分类字段)

时序算子:   Mean(X, N), Std(X, N), Sum(X, N), Max(X, N), Min(X, N)
            Ref(X, N)        — N期前的值
            Delta(X, N)      — X - Ref(X, N)
            Ret(X, N)        — X / Ref(X, N) - 1
            EMA(X, N), Corr(X, Y, N), Cov(X, Y, N)
            Slope(X, N), RSquare(X, N)

横截面算子: Rank(X)          — 全市场百分位
            CSRankNorm(X)    — Qlib: 横截面排序归一化
            Neutralize(X, G) — 按组G(如sector)去均值
            ZScore(X)

逻辑算子:   If(cond, a, b), Gt, Lt, Eq, And, Or
数学算子:   Add, Sub, Mul, Div, Abs, Log, Sign, Power
```

### 3.3 注册表实现

```typescript
// src/engine/v2/factors/registry.ts
export interface FactorDefinition {
  name: string;                          // 'MACRO_RATE_BETA_60'
  expression: string;                    // 'Slope($ret, $macro_rate_change, 60)'
  category: 'macro' | 'momentum' | 'value' | 'quality' | 'technical';
  frequency: 'daily' | 'monthly';
  lookback: number;                      // 所需最小历史天数
  description: string;
  author: string;
  created_at: string;
  enabled: boolean;
}

export class FactorRegistry {
  private defs = new Map<string, FactorDefinition>();
  private parser: ExpressionParser;
  private cache: LRUCache<string, number>;

  register(def: FactorDefinition): void;
  unregister(name: string): void;
  list(filter?: Partial<FactorDefinition>): FactorDefinition[];

  // 编译表达式 → AST → 可执行函数
  compile(expression: string): CompiledFactor;

  // 批量计算：返回 ticker → factor_name → value
  async compute(
    names: string[],
    universe: string[],
    as_of: string
  ): Promise<Map<string, Map<string, number>>>;
}

export interface CompiledFactor {
  ast: AstNode;
  dependencies: string[];        // 引用到的字段 ['$close', '$macro_rate']
  evaluate(ctx: EvalContext): number | number[];
}
```

### 3.4 示例因子库（初始）

```typescript
// src/engine/v2/factors/library.ts
export const DEFAULT_FACTORS: FactorDefinition[] = [
  {
    name: 'MOM_12_1',
    expression: 'Ret($close, 252) - Ret($close, 21)',
    category: 'momentum',
    lookback: 252,
    description: '12-1月动量（跳过最近一个月反转）',
    ...
  },
  {
    name: 'MACRO_RATE_BETA',
    expression: 'Slope($ret, $macro_rate_delta, 60)',
    category: 'macro',
    lookback: 60,
    description: '对利率变动的 60 日滚动 beta',
  },
  {
    name: 'LOW_VOL',
    expression: 'CSRankNorm(-Std($ret, 60))',
    category: 'quality',
    lookback: 60,
    description: '横截面低波动因子',
  },
  {
    name: 'MACRO_CPI_SENSITIVITY',
    expression: 'Corr($ret, $macro_cpi_delta, 120)',
    category: 'macro',
    lookback: 120,
  },
  {
    name: 'YIELD_SPREAD_TO_10Y',
    expression: '$dividend_yield - $macro_10y',
    category: 'value',
    lookback: 1,
  },
];
```

### 3.5 取代 macro-matrix.ts 的路径

| 旧方式 | 新方式 |
|--------|--------|
| 手写 `{factor: 'interest_rate_hike', bucket: 'reit', coefficient: -3}` | 回归计算 `Slope(Ret(reit_etfs), macro_rate_delta, 60)` |
| 22×13 硬编码 rationale | AlphaModel 用因子 IC / t-stat 自动归因 |
| 固定权重 | 可按 IC 滚动加权 |

**过渡策略**: V2 初期提供 `LegacyMatrixAlphaModel`，内部仍读 `macro-matrix.ts`，但输出统一的 `Insight`，保证兼容。

---

## 4. 数据管道（借鉴 Qlib DataHandlerLP）

### 4.1 三层视图

```typescript
// src/engine/v2/data/handler.ts
export class DataHandler {
  // Raw: 最原始价格/宏观数据，无任何处理
  async getRaw(tickers: string[], start: string, end: string): Promise<RawFrame>;

  // Infer: 给"预测/评分"用 — 前向填充缺失、对齐交易日、加基础衍生字段
  //        不做会造成 lookahead bias 的操作
  async getInfer(tickers: string[], start: string, end: string): Promise<InferFrame>;

  // Learn: 给"回归/训练"用 — 在 Infer 基础上加目标变量、去异常值、横截面归一化
  //        可以有 future label（训练时用）
  async getLearn(tickers: string[], start: string, end: string): Promise<LearnFrame>;
}

export interface RawFrame {
  prices: PriceBar[];
  macro: MacroPoint[];
}

export interface InferFrame extends RawFrame {
  factors: Map<string, Map<string, number>>;   // 计算后的因子
  filled: boolean;
}

export interface LearnFrame extends InferFrame {
  labels: Map<string, Map<string, number>>;    // ticker → 'forward_1m_ret' → value
  normalized: boolean;                         // 是否已 CSRankNorm
}
```

### 4.2 数据处理器管道

```typescript
export interface DataProcessor {
  name: string;
  apply(frame: DataFrame): DataFrame;
}

// 内置处理器
class ForwardFillProcessor implements DataProcessor { ... }
class DropNaProcessor implements DataProcessor { ... }
class CSRankNormProcessor implements DataProcessor { ... }      // Qlib 核心
class WinsorizeProcessor implements DataProcessor { ... }
class NeutralizeProcessor implements DataProcessor { ... }      // 按 sector 中性化

// 流水线组装
const inferProcessors = [new ForwardFillProcessor(), new DropNaProcessor()];
const learnProcessors = [...inferProcessors, new WinsorizeProcessor(), new CSRankNormProcessor()];
```

### 4.3 新增 SQLite 表

```sql
-- 价格历史（已有则复用）
CREATE TABLE IF NOT EXISTS prices (
  ticker TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL,
  volume INTEGER, adj_close REAL,
  PRIMARY KEY (ticker, date)
);

-- 宏观时间序列
CREATE TABLE IF NOT EXISTS macro_series (
  factor_id TEXT, date TEXT, value REAL, source TEXT,
  PRIMARY KEY (factor_id, date)
);

-- 因子值缓存
CREATE TABLE IF NOT EXISTS factor_values (
  factor_name TEXT, ticker TEXT, date TEXT, value REAL,
  computed_at TEXT,
  PRIMARY KEY (factor_name, ticker, date)
);
CREATE INDEX idx_fv_date ON factor_values(date, factor_name);

-- 因子定义（支持运行时注册）
CREATE TABLE IF NOT EXISTS factor_definitions (
  name TEXT PRIMARY KEY, expression TEXT, category TEXT,
  frequency TEXT, lookback INTEGER, description TEXT,
  author TEXT, created_at TEXT, enabled INTEGER
);

-- Insights 历史
CREATE TABLE IF NOT EXISTS insights (
  id TEXT PRIMARY KEY, generated_at TEXT, ticker TEXT,
  direction TEXT, period TEXT, magnitude REAL, confidence REAL,
  weight REAL, source_model TEXT, expiry TEXT, metadata TEXT
);

-- 管道运行快照
CREATE TABLE IF NOT EXISTS pipeline_snapshots (
  id TEXT PRIMARY KEY, as_of TEXT, stage TEXT,
  payload_json TEXT, created_at TEXT
);
```

---

## 5. 投资组合构建器（借鉴 Lean）

### 5.1 多模型策略

```typescript
// src/engine/v2/portfolio/models.ts

// 模型 A: Insight 加权 — 最接近 Lean.InsightWeightingPortfolioConstruction
export class InsightWeightedConstruction implements PortfolioConstructionModel {
  async build(insights, current, slice) {
    // weight_i ∝ confidence_i × magnitude_i × direction_sign
    // 归一化到 Σ|w| = 1
  }
}

// 模型 B: 分层预算 — 4层组合的核心模型
export class LayeredBudgetConstruction implements PortfolioConstructionModel {
  constructor(private layerBudgets: Record<1|2|3|4, number>) {}
  // L1: 50% (自有 ETF), L2: 30% (DI), L3: 15% (managed), L4: 5% (crypto)
  // 每层内部按 insight 打分分配
}

// 模型 C: 风险平价（Layer 1 内部用）
export class RiskParityConstruction implements PortfolioConstructionModel { ... }

// 模型 D: 均值方差（用历史协方差）
export class MeanVarianceConstruction implements PortfolioConstructionModel { ... }
```

### 5.2 组合器：支持多模型合并

```typescript
export class CompositePortfolioConstruction implements PortfolioConstructionModel {
  constructor(
    private sub_models: Array<{ model: PortfolioConstructionModel; scope: 'layer1'|'layer2'|... }>
  ) {}

  async build(insights, current, slice): Promise<TargetWeight[]> {
    // 按 layer 切分 insights → 分别跑对应模型 → 合并
  }
}
```

### 5.3 与旧 `TargetAllocation` 兼容

```typescript
// Adapter: TargetWeight[] → TargetAllocation[]
export function toLegacyAllocation(targets: TargetWeight[]): TargetAllocation[] {
  return targets.map(t => ({
    ticker: t.ticker,
    target_pct: t.target_pct,
    min_pct: t.min_pct ?? null,
    max_pct: t.max_pct ?? null,
    rebalance_threshold: 0.05,
    strategy: t.construction_model,
  }));
}
```

---

## 6. 风险模型（借鉴 Lean：在 Portfolio 之后、Execution 之前）

### 6.1 风险规则链

```typescript
// src/engine/v2/risk/rules.ts
export interface RiskRule {
  name: string;
  apply(targets: TargetWeight[], ctx: RiskContext): AdjustedTarget[];
}

// 单票最大权重
class MaxPositionRule implements RiskRule {
  constructor(private cap: number) {}
}

// 行业集中度（对应现有 sector_concentrations）
class SectorCapRule implements RiskRule {
  constructor(private caps: Map<string, number>) {}
}

// 层级预算上下限
class LayerBudgetRule implements RiskRule {
  constructor(private budgets: Record<1|2|3|4, {min: number; max: number}>) {}
}

// 波动率目标（组合年化波动 ≤ X%）
class VolatilityTargetRule implements RiskRule {
  constructor(private target: number, private cov_matrix_loader: CovLoader) {}
  // 整体缩放组合权重，风险预算不足时配现金
}

// 回撤熔断
class DrawdownCircuitBreakerRule implements RiskRule {
  // 组合近 3 月回撤 > 阈值 → 强制降杠杆
}

// TLH 约束 — 迁移自现有 TLH 逻辑
class TaxLossHarvestingRule implements RiskRule {
  // Layer 2 持仓：浮亏 > 阈值时允许卖出换相似 ticker
}
```

### 6.2 风险管理器

```typescript
export class LayeredRiskManager implements RiskManagementModel {
  constructor(private rules: RiskRule[]) {}

  async adjust(targets, current, slice): Promise<AdjustedTarget[]> {
    let working: AdjustedTarget[] = targets.map(t => ({
      ...t, pre_risk_pct: t.target_pct, risk_adjustments: []
    }));
    for (const rule of this.rules) {
      working = rule.apply(working, { current, slice });
    }
    return working;
  }
}
```

---

## 7. 回测 / 分析器（借鉴 Backtrader Analyzer）

### 7.1 Analyzer 插件系统

```typescript
// src/engine/v2/analyzers/base.ts
export interface Analyzer {
  name: string;
  start(ctx: BacktestContext): void;
  onSlice(slice: Slice, state: BacktestState): void;
  onRebalance(targets: AdjustedTarget[], orders: RebalanceItem[]): void;
  onStop(ctx: BacktestContext): void;
  result(): AnalyzerResult;
}

// 内置分析器
class ReturnsAnalyzer implements Analyzer { /* 收益/年化/夏普 */ }
class DrawdownAnalyzer implements Analyzer { /* 最大回撤/恢复期 */ }
class TurnoverAnalyzer implements Analyzer { /* 换手率/交易成本 */ }
class FactorAttributionAnalyzer implements Analyzer { /* 因子归因 */ }
class LayerAttributionAnalyzer implements Analyzer { /* 4层贡献拆解 */ }
class BenchmarkAnalyzer implements Analyzer { /* vs SPY/60-40 */ }
```

### 7.2 回测引擎

```typescript
// src/engine/v2/backtest/engine.ts
export class BacktestEngine {
  constructor(
    private pipeline: Pipeline,
    private analyzers: Analyzer[],
    private initial_capital: number,
  ) {}

  async run(start: string, end: string, frequency: 'M'|'Q'): Promise<BacktestResult> {
    const rebalance_dates = generateRebalanceDates(start, end, frequency);
    const state = new BacktestState(this.initial_capital);

    for (const date of rebalance_dates) {
      const slice = await this.dataHandler.getSlice(date);
      this.analyzers.forEach(a => a.onSlice(slice, state));

      const insights = await this.pipeline.alpha.generate(slice, universe);
      const targets = await this.pipeline.portfolio.build(insights, state.holdings, slice);
      const adjusted = await this.pipeline.risk.adjust(targets, state.holdings, slice);
      const orders = await this.pipeline.execution.plan(adjusted, state.holdings);

      state.executeOrders(orders, slice.prices);
      this.analyzers.forEach(a => a.onRebalance(adjusted, orders));
    }

    return {
      analyzers: Object.fromEntries(this.analyzers.map(a => [a.name, a.result()])),
      final_state: state.snapshot(),
    };
  }
}
```

---

## 8. 与现有 UI 面板的集成方案

### 8.1 兼容策略：Adapter 层

**原则**: UI 完全不改，REST API 的响应 schema 完全保留。V2 引擎的产物通过 Adapter 降级成旧类型。

| 现有面板 | 现有数据源 | V2 数据源 | Adapter |
|---------|----------|----------|---------|
| BfiPanel | `calculateBfiScores()` | `Insight[]` + `FactorContribution[]` | `insightToBfiScore()` |
| MacroPanel | `MacroSignal[]` | `macro_series` 表 + `MacroPoint` | 直接查表 |
| AllocationPanel | `TargetAllocation[]` | `TargetWeight[]` | `toLegacyAllocation()` |
| HealthPanel | `PortfolioHealth` | 保留原逻辑 + 风险规则结果 | 合并 |
| RebalancePanel | `RebalanceItem[]` | V2 `ExecutionModel` 直出 | 原样 |
| DividendPanel | `dividend-window.ts` | 不变 | 不变 |
| TLHPanel | `TlhOpportunity[]` | 从 `TaxLossHarvestingRule` 结果提取 | `tlhRuleToOpportunity()` |
| FactorDebugPanel (新) | — | `factor_values` 表 | 新增只读面板 |

### 8.2 Adapter 关键实现

```typescript
// src/engine/v2/adapters/bfi.ts
export function insightsToBfiScore(
  ticker: string,
  insights: Insight[],
  factor_contribs: FactorContribution[]
): BfiScore {
  const relevant = insights.filter(i => i.ticker === ticker);
  // magnitude × direction_sign → overall_score (映射到 -10~10)
  const overall_score = relevant.reduce((s, i) => {
    const sign = i.direction === 'up' ? 1 : i.direction === 'down' ? -1 : 0;
    return s + sign * i.magnitude * i.confidence;
  }, 0) * SCALE;

  return {
    ticker,
    overall_score,
    raw_sum: ...,
    divisor: ...,
    breakdown: factor_contribs.map(fc => ({
      factor: fc.factor_name as MacroFactor,  // 映射宏观类因子
      coefficient: fc.beta,
      probability: fc.signal_prob,
      contribution: fc.contribution,
      rationale: fc.rationale,
    })),
    technical_score: null,
    updated_at: new Date().toISOString(),
  };
}
```

### 8.3 API 路由保持

```
旧: GET /api/bfi/scores          → 内部改调 V2 → Adapter → 旧格式
旧: GET /api/allocation/targets  → 同上
新: GET /api/v2/insights         → V2 原生
新: GET /api/v2/factors          → 因子注册表
新: GET /api/v2/backtest/run     → 回测触发
```

---

## 9. 分 3 阶段迁移路径

### 阶段 1：打基础（2~3周）— 不触动现有逻辑

**目标**: V2 骨架就位，因子/数据层可独立运行，但线上仍用旧 BFI。

**交付物**:
- `src/engine/v2/core/` — Slice / Insight / TargetWeight 类型
- `src/engine/v2/factors/` — Registry + Parser + 10个内置因子
- `src/engine/v2/data/` — DataHandler + 3层视图 + SQLite 新表
- 新建数据迁移脚本 `migrations/002_v2_tables.sql`
- 单元测试：因子表达式解析、DataHandler 三路径
- **不改动** `src/engine/*.ts` 任何现有文件

**验证**: 能通过 CLI `npm run v2:compute-factors --date=2025-01-31` 把因子写入 `factor_values` 表。

---

### 阶段 2：平行运行（3~4周）— 双引擎并存

**目标**: V2 管道可产出 Insight / Target，但 UI 仍默认旧 BFI；新增"V2 预览"开关。

**交付物**:
- `src/engine/v2/alpha/` — 实现 3 个 AlphaModel:
  - `LegacyMatrixAlphaModel` (包装旧 macro-matrix)
  - `MacroRegressionAlphaModel` (用 `MACRO_*` 因子回归)
  - `MomentumAlphaModel`
- `src/engine/v2/portfolio/` — `LayeredBudgetConstruction` + `InsightWeightedConstruction`
- `src/engine/v2/risk/` — 6 条 RiskRule 全实现
- `src/engine/v2/execution/` — `TargetRebalanceExecution` (借鉴 vn.py 的 target-position 逻辑)
- `src/engine/v2/adapters/` — 所有 8 个面板的 Adapter
- **新增 API**: `/api/v2/*`
- UI 新增开关: "Preview Engine V2"（默认 off），打开时 BfiPanel/AllocationPanel 调用 V2 API

**现有文件改动**:
| 文件 | 改动 |
|------|------|
| `src/engine/bfi-calculator.ts` | 新增 `calculateBfiScoresV2()` 函数，内部调 V2 pipeline + adapter；旧函数保留 |
| `src/engine/types.ts` | 新增 `export type { Insight, TargetWeight } from './v2/core'`；旧类型不动 |
| `src/engine/macro-matrix.ts` | **不改**，但标记 `@deprecated`，仅 `LegacyMatrixAlphaModel` 使用 |
| `src/engine/portfolio-health.ts` | 新增 `analyzeWithRiskRules()` 入口；原函数保留 |
| `src/engine/dividend-window.ts` | 不改 |

**验证**:
- 回测 2020-2024 数据，V2 vs Legacy 两条净值曲线对比
- 逐 ticker 对比 V2 BFI 和旧 BFI 的 Spearman 相关性 > 0.6（合理分歧）

---

### 阶段 3：切换 + 退役（2周）— V2 成为默认

**目标**: V2 设为默认引擎，macro-matrix.ts 降级为 fallback。

**交付物**:
- UI 去掉 "Preview" 开关，V2 默认启用
- `src/engine/bfi-calculator.ts` → `calculateBfiScores()` 内部直接走 V2
- 新增 FactorDebugPanel（显示每个 ticker 的因子值 + 贡献分解）
- 新增 BacktestPanel（回测历史配置对比）
- 文档：因子作者指南、如何新增 AlphaModel
- Monitoring：因子 IC 每日跟踪 + 告警（IC 连续 3 月 < 0 触发）

**现有文件最终状态**:
| 文件 | 最终状态 |
|------|---------|
| `src/engine/types.ts` | 保留旧类型（被 UI 使用），V2 类型在 `src/engine/v2/core/` |
| `src/engine/bfi-calculator.ts` | 瘦身为"V2 管道调用 + adapter"的薄封装，约 50 行 |
| `src/engine/macro-matrix.ts` | 移至 `src/engine/v2/alpha/legacy/matrix.ts`，仅 `LegacyMatrixAlphaModel` 引用 |
| `src/engine/portfolio-health.ts` | 拆成两部分：纯分析逻辑保留；再平衡规划迁入 `src/engine/v2/execution/` |
| `src/engine/dividend-window.ts` | 保持独立（与因子模型无关） |

---

## 10. 现有引擎文件修改清单

### 10.1 `src/engine/types.ts`

| 阶段 | 动作 |
|------|------|
| 阶段 1 | 不动 |
| 阶段 2 | 追加 `export * from './v2/core'`；新增 `FactorContribution`, `Insight`, `TargetWeight` re-export |
| 阶段 3 | 保持：UI 仍用 `BfiScore`, `LayerSummary` 等旧类型（通过 adapter 填充） |

### 10.2 `src/engine/macro-matrix.ts`

| 阶段 | 动作 |
|------|------|
| 阶段 1 | 不动 |
| 阶段 2 | 加 `@deprecated` JSDoc；提取 `MATRIX_TICKERS` 到 `src/engine/v2/universe/default-universe.ts` |
| 阶段 3 | 物理迁移至 `src/engine/v2/alpha/legacy/matrix-data.ts`，原路径保留一行 re-export 供旧测试 |

### 10.3 `src/engine/bfi-calculator.ts`

| 阶段 | 动作 |
|------|------|
| 阶段 1 | 不动 |
| 阶段 2 | **新增** `calculateBfiScoresV2(slice, options)` 函数 — 调 V2 pipeline；**保留**旧 `calculateBfiScores` |
| 阶段 3 | 旧函数内部实现改为：`return adaptV2ToLegacyBfi(await calculateBfiScoresV2(...))`，保持签名不变 |

### 10.4 `src/engine/portfolio-health.ts`

| 阶段 | 动作 |
|------|------|
| 阶段 1 | 不动 |
| 阶段 2 | 抽出 `computeLayers()` 和 `computeSectorConcentrations()` 为纯函数（供风险规则复用）；新增 `analyzeV2(holdings, riskRuleResults)` 合并入口 |
| 阶段 3 | 再平衡规划 `planRebalance()` 迁入 `src/engine/v2/execution/target-rebalance.ts`；健康度分析保留在本文件 |

### 10.5 `src/engine/dividend-window.ts`

| 阶段 | 动作 |
|------|------|
| 所有阶段 | **不变** — 与因子/组合无关，继续独立服务 DividendPanel |

### 10.6 新增文件总览

```
src/engine/v2/
  core/
    slice.ts                    阶段1
    insight.ts                  阶段1
    target.ts                   阶段1
    pipeline.ts                 阶段2
  factors/
    registry.ts                 阶段1
    parser.ts                   阶段1
    operators.ts                阶段1
    library.ts                  阶段1
  data/
    handler.ts                  阶段1
    processors.ts               阶段1
    storage.ts                  阶段1
  universe/
    default-universe.ts         阶段2
    selectors.ts                阶段2
  alpha/
    legacy-matrix.ts            阶段2
    macro-regression.ts         阶段2
    momentum.ts                 阶段2
  portfolio/
    insight-weighted.ts         阶段2
    layered-budget.ts           阶段2
    composite.ts                阶段2
  risk/
    manager.ts                  阶段2
    rules/
      max-position.ts
      sector-cap.ts
      layer-budget.ts
      vol-target.ts
      drawdown.ts
      tlh.ts
  execution/
    target-rebalance.ts         阶段2
  analyzers/
    returns.ts                  阶段3
    drawdown.ts                 阶段3
    attribution.ts              阶段3
  backtest/
    engine.ts                   阶段3
  adapters/
    bfi.ts                      阶段2
    allocation.ts               阶段2
    tlh.ts                      阶段2
```

---

## 11. 关键风险与缓解

| 风险 | 缓解 |
|------|------|
| 表达式解析器复杂度高 | 阶段 1 只支持扁平嵌套，用 acorn/nearley 等成熟 parser；或直接用 JS function body 子集 |
| 历史数据不够做回归 | 阶段 1 优先拉 10 年日线；宏观数据用 FRED/Yahoo；不足的 ticker 退回 `LegacyMatrixAlphaModel` |
| V2 与旧 BFI 结果差距大引起困惑 | 阶段 2 UI 并排显示两套分数 + 相关性；文档解释因子来源 |
| SQLite factor_values 表爆炸 | 月频快照 + `date` 索引；超 2 年的低价值因子滚动归档 |
| 回测与实盘偏差 | Analyzer 层严格记录成本/滑点；回测用 `getLearn()` 路径，实盘用 `getInfer()` 路径 |

---

## 12. 成功指标

- **技术**: 新增因子 ≤ 5 行配置即可上线；因子计算全市场 300 ticker × 20 因子 < 30 秒
- **业务**: V2 BFI 的 6 个月滚动 IC 均值 > 旧 matrix BFI
- **兼容**: 8 个现有面板在阶段 3 结束时零代码改动（仅数据来源切换）
- **可观测**: 每次再平衡都能回答"为什么这个 ticker 被买入/卖出"（Insight → 因子贡献 → 原始数据）

---

*文档版本: v1.0 · 生成于设计阶段 · 实施前需走一次代码 review + 数据可用性评估*