# 🏦 Dividend Dashboard v2.1 — 个人宏观量化系统升级计划

> **For Hermes:** Use Codex CLI (`codex exec` via subagent) to implement this plan task-by-task.
> 
> **目标:** 把现有的 Dividend Dashboard 从"被动记录"升级为"蝴蝶效应驱动的个人宏观量化系统"
> **时间线:** 3 周，分 3 个 Phase
> **技术栈:** TypeScript + Express + React + better-sqlite3 (Electron)
> **代码库:** `/mnt/f/MyFinanceTool/dividend-dashboard/`
> **执行方式:** Codex CLI (`cd /mnt/f/MyFinanceTool/dividend-dashboard && codex exec '...'`)

---

## 背景

用户已经实现了:
- ✅ Wealthsimple 双账户连接（自己和配偶），持仓数据实时同步
- ✅ Yahoo Finance 技术信号（RSI/SMA/MACD）
- ✅ Polymarket 蝴蝶效应信号框架
- ✅ 分红日历 + 交易日程
- ✅ CSV 导入支出分析

现有 15 个持仓 ETF，每月约 $3K 分红收入，目标 $8.1K/月被动收入。

## 待解决问题

1. **支出分类错误** — Chequing → Wealthsimple 转账被标记为"支出"，实际是储蓄投资
2. **目标配置过期** — DB seed 只有 4 个 ETF，现有 15 个
3. **蝴蝶效应信号没闭环** — 有信号但没映射到买卖建议
4. **缺少买入窗口** — 分红除息日前后最优交易时机没有算法
5. **缺少现金流部署** — 分红 + 工资结余该怎么分配没有决策引擎

## 资产配置方案（金融分析师设计）

### 核心原则

> **"能睡得安心、旱涝保收、增长跟住大盘"**

### 建议配置（所有天气组合）

```
核心仓位 (55%) — 旱涝保收
┌──────────────────────────────────────────────┐
│ XDIV  20% │ XEI  15% │ VDY  10% │ EIT.UN 10%│  ← 加拿大股息蓝筹
└──────────────────────────────────────────────┘

收入增强 (25%) — 提高整体分红率
┌──────────────────────────────────────────────┐
│ BANK 5% │ CANY 4% │ CDAY 4% │ HHL 4% │ LMAX 4%│
│ BASE 4% ← 矿业/材料(商品对冲)                │
└──────────────────────────────────────────────┘

增长 (10%) — 维持大盘回报
┌──────────────────────────────────────────────┐
│ ECHI 5% │ (待确认) 5%                          │
└──────────────────────────────────────────────┘

替代/加密收益 (10%) — 小众配置
┌──────────────────────────────────────────────┐
│ BTCY 3% │ ETHY 2% │ BITO 3% │ BLOX 2%        │
└──────────────────────────────────────────────┘
```

## Phase 1: 基础修复（1周）

### Task 1.1: 支出分类引擎修复

**Objective:** 识别从 Chequing 到 Wealthsimple 的转账，标记为"储蓄投资"而非支出

**Files:**
- Modify: `src/spending-categorizer.ts`
- Modify: `src/db.ts`
- Test: 手动验证

**Changes:**

在 `src/spending-categorizer.ts`，`categorizeTransaction` 函数中增加：

```typescript
// 检测投资/储蓄转账（不计入支出）
const SAVINGS_KEYWORDS = [
  'WEALTHSIMPLE', 'WS', 'TRANSFER FROM',
  'TANGERINE', 'SAVINGS TRANSFER', 'INVESTMENT',
  'FUNDS TRANSFER', 'INTERNAL TRANSFER',
  'TO SAVINGS', 'TO INVESTING',
  'TFSA CONTRIBUTION', 'RRSP CONTRIBUTION',
  'FHSA CONTRIBUTION'
];

// 在函数开头加：
const descUpper = (description || '').toUpperCase();
const merchUpper = (merchant || '').toUpperCase();
if (SAVINGS_KEYWORDS.some(kw => descUpper.includes(kw) || merchUpper.includes(kw))) {
  return { 
    category: '储蓄投资', 
    merchant: extracted, 
    isExpense: false,
    transferFlag: 1 
  };
}
```

同时修改 `isExpense` 函数签名：

```typescript
export function isExpense(
  amount: number, 
  type: string
): boolean {
  // 原有逻辑...
}
```

改为支持返回分类+是否支出的复合对象。

**DB 改动:** `spending_transactions` 表增加 `transfer_flag` 列

```sql
ALTER TABLE spending_transactions ADD COLUMN transfer_flag INTEGER DEFAULT 0;
ALTER TABLE spending_transactions ADD COLUMN is_expense INTEGER DEFAULT 1;
```

**SpendingTransaction 接口更新:**

```typescript
export interface SpendingTransaction {
  id: string;
  account_type: 'credit_card' | 'chequing';
  transaction_date: string;
  post_date: string | null;
  type: string;
  description: string;
  amount: number;
  currency: string;
  category: string | null;
  merchant: string | null;
  raw_data: string | null;
  source_file: string | null;
  created_at: number;
  transfer_flag: number;  // 新增: 0=正常, 1=储蓄转移
  is_expense: number;      // 新增: 0=不计入支出
}
```

### Task 1.2: 支出点击展开功能

**Objective:** 点击类别行查看该类别下的所有交易明细

**Files:**
- Modify: `src/components/SpendingDashboard.tsx`

**Changes:**

新增 `TransactionDetailModal` 组件和一个类别点击处理函数。在类别表格的每一行加 `onClick` 处理：

```typescript
// 在 SpendingDashboard 内新增状态
const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
const [categoryTransactions, setCategoryTransactions] = useState<SpendingTransaction[]>([]);

// 新增获取类别交易的 API 调用
const fetchCategoryTransactions = async (category: string, month: string) => {
  const response = await fetch(`/api/spending/transactions?category=${encodeURIComponent(category)}&month=${encodeURIComponent(month)}`);
  const data = await response.json();
  setCategoryTransactions(data.transactions || []);
};
```

在服务端新增 API:

```typescript
// server.ts - 新增
app.get('/api/spending/transactions', (req, res) => {
  const { category, month, page = '1', pageSize = '50' } = req.query;
  
  if (!category || !month) {
    return res.status(400).json({ error: 'category and month are required.' });
  }
  
  const transactions = getCategoryTransactions(
    category as string, 
    month as string, 
    parseInt(page as string), 
    parseInt(pageSize as string)
  );
  const total = getCategoryTransactionCount(category as string, month as string);
  
  res.json({ transactions, total, page: parseInt(page as string), pageSize: parseInt(pageSize as string) });
});
```

在 db.ts 增加查询函数:

```typescript
export function getCategoryTransactions(category: string, month: string, page: number, pageSize: number): SpendingTransaction[] {
  const offset = (page - 1) * pageSize;
  return getDb().prepare(
    `SELECT * FROM spending_transactions 
     WHERE category = ? AND strftime('%Y-%m', transaction_date) = ?
     ORDER BY transaction_date DESC
     LIMIT ? OFFSET ?`
  ).all(category, month, pageSize, offset) as SpendingTransaction[];
}

export function getCategoryTransactionCount(category: string, month: string): number {
  const result = getDb().prepare(
    `SELECT COUNT(*) as count FROM spending_transactions 
     WHERE category = ? AND strftime('%Y-%m', transaction_date) = ?`
  ).get(category, month) as { count: number };
  return result.count;
}
```

**UI:** 在类别行添加 `<tr>` 上的 `onClick`，弹出 Modal 或展开行显示交易列表。每行显示: 日期、商户、金额。

### Task 1.3: 更新目标配置

**Objective:** 更新 portfolio_holdings seed 数据，从 4 个 ETF 改为 15 个 + 增长股

**Files:**
- Modify: `src/db.ts`
- Modify: `server.ts` (如果前端显示硬编码的 ticker 列表)

**Changes:**

替换 `seedDefaultPortfolioHoldings` 中的默认配置:

```typescript
const defaults = [
  // 核心仓位 (55%)
  { ticker: 'XDIV', allocation_target: 20, category: 'core' },
  { ticker: 'XEI', allocation_target: 15, category: 'core' },
  { ticker: 'VDY', allocation_target: 10, category: 'core' },
  { ticker: 'EIT.UN', allocation_target: 10, category: 'core' },
  
  // 收入增强 (25%)
  { ticker: 'BANK', allocation_target: 5, category: 'income' },
  { ticker: 'CANY', allocation_target: 4, category: 'income' },
  { ticker: 'CDAY', allocation_target: 4, category: 'income' },
  { ticker: 'HHL', allocation_target: 4, category: 'income' },
  { ticker: 'LMAX', allocation_target: 4, category: 'income' },
  { ticker: 'BASE', allocation_target: 4, category: 'income' },
  
  // 增长 (10%)
  { ticker: 'ECHI', allocation_target: 5, category: 'growth' },
  { ticker: 'XQQ', allocation_target: 5, category: 'growth' },  // 纳斯达克加拿大ETF
  
  // 替代 (10%)
  { ticker: 'BTCY', allocation_target: 3, category: 'alternative' },
  { ticker: 'ETHY', allocation_target: 2, category: 'alternative' },
  { ticker: 'BITO', allocation_target: 3, category: 'alternative', currency: 'USD' },
  { ticker: 'BLOX', allocation_target: 2, category: 'alternative', currency: 'USD' },
];
```

同时 `DEFAULT_ANALYSIS_TICKERS` 数组（server.ts:67）也更新为完整的 ticker 列表。

**DB 表 `portfolio_holdings`** 增加 `category` 列:

```sql
ALTER TABLE portfolio_holdings ADD COLUMN category TEXT;
```

---

## Phase 2: 蝴蝶效应决策引擎（1周）

### Task 2.1: ETF 宏观敏感度矩阵

**Objective:** 创建一个可查询的敏感度矩阵，把 Polymarket 信号映射到每个 ETF

**Files:**
- Create: `src/butterfly-matrix.ts`
- Modify: `src/components/ButterflyAnalysisPanel.tsx`
- Modify: `server.ts`

**新文件 `src/butterfly-matrix.ts`:**

```typescript
export interface MacroFactor {
  id: string;
  name: string;
  description: string;
}

export interface ETFSensitivity {
  ticker: string;
  name: string;
  category: 'core' | 'income' | 'growth' | 'alternative';
  sensitivities: Record<string, number>; // factorId → score (-10 to +10)
}

// 宏观因子定义
export const MACRO_FACTORS: MacroFactor[] = [
  { id: 'oil', name: '油价', description: '原油价格走势' },
  { id: 'rate', name: '利率', description: '美联储及加拿大央行利率' },
  { id: 'recession_ca', name: '加衰退', description: '加拿大经济衰退风险' },
  { id: 'recession_us', name: '美衰退', description: '美国经济衰退风险' },
  { id: 'gold', name: '金价', description: '黄金价格走势' },
  { id: 'china', name: '中国经济', description: '中国GDP/大宗商品需求' },
  { id: 'crypto_sentiment', name: '加密情绪', description: '比特币和加密货币市场情绪' },
  { id: 'cad_usd', name: '加元汇率', description: 'USDCAD 汇率变动' },
  { id: 'equity_vol', name: '波动率', description: '股市波动率 VIX' },
  { id: 'healthcare_policy', name: '医疗政策', description: '美国医疗政策变化' },
];

// ETF 敏感度矩阵
export const ETF_SENSITIVITY_MATRIX: ETFSensitivity[] = [
  {
    ticker: 'XDIV', name: 'iShares CDN Dividend Aristocrats',
    category: 'core',
    sensitivities: {
      oil: 7, rate: 4, recession_ca: -6, recession_us: -3,
      gold: 2, china: 3, crypto_sentiment: 1, cad_usd: -5,
      equity_vol: -3, healthcare_policy: 0
    }
  },
  {
    ticker: 'XEI', name: 'iShares CDN High Dividend',
    category: 'core',
    sensitivities: {
      oil: 6, rate: 3, recession_ca: -7, recession_us: -4,
      gold: 3, china: 4, crypto_sentiment: 1, cad_usd: -5,
      equity_vol: -4, healthcare_policy: 0
    }
  },
  // ... 完整矩阵见完整实现
];
```

**核心函数:**

```typescript
/**
 * 计算单个 ETF 的蝴蝶效应指数
 * @param ticker ETF 代码
 * @param signalScores 各个因子的信号得分 (-1 到 +1)
 * @returns BFI (-100 到 +100)
 */
export function calculateBFI(
  ticker: string,
  signalScores: Record<string, number>
): { score: number; breakdown: Record<string, number> } {
  const sensitivity = ETF_SENSITIVITY_MATRIX.find(e => e.ticker === ticker);
  if (!sensitivity) return { score: 0, breakdown: {} };
  
  let totalScore = 0;
  const breakdown: Record<string, number> = {};
  
  for (const [factorId, sensitivityScore] of Object.entries(sensitivity.sensitivities)) {
    const signal = signalScores[factorId] || 0;
    const contribution = signal * sensitivityScore * 10; // scale to -100 to +100
    breakdown[factorId] = Math.round(contribution * 100) / 100;
    totalScore += contribution;
  }
  
  return { score: Math.round(totalScore * 100) / 100, breakdown };
}

/**
 * 把 Polymarket 赔率转换为宏观因子得分
 */
export function polymarketToSignal(polymarketSignal: {
  type: string;
  probability: number;
  change24h: number;
}): { factorId: string; score: number } | null {
  // 映射逻辑:
  // oil_probs → oil factor
  // rate_probs → rate factor
  // 等等
}
```

### Task 2.2: 增强 Butterfly Panel

**Objective:** 在 ButterflyAnalysisPanel 中按 ETF 显示 BFI 排序

**Files:**
- Modify: `src/components/ButterflyAnalysisPanel.tsx`
- Modify: `server.ts`

**新增 API 端点:**

```typescript
// GET /api/analysis/bfi
// 返回每个 ETF 的 BFI 分数，按得分排序
app.get('/api/analysis/bfi', async (req, res) => {
  try {
    const signalScores = await getCurrentSignalScores();
    const tickers = getAllPortfolioTickers();
    
    const results = tickers.map(ticker => {
      const bfi = calculateBFI(ticker, signalScores);
      return {
        ticker,
        ...bfi,
        signal: bfi.score > 20 ? '看多' : bfi.score < -20 ? '看空' : '中性',
      };
    });
    
    res.json({
      generatedAt: new Date().toISOString(),
      signalScores,
      results: results.sort((a, b) => b.score - a.score),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to calculate BFI.' });
  }
});
```

**UI 改动:** 在蝴蝶效应面板加一个 "ETF BFI 排行" 子标签页，显示:
```
┌─────────────────────────────────────────────────────┐
│ ETF 蝴蝶效应指数排行                                  │
├─────────┬──────────┬────────────┬──────────────────┤
│ ETF     │ BFI      │ 信号方向    │ 主要驱动因子      │
├─────────┼──────────┼────────────┼──────────────────┤
│ XDIV    │ +43      │ 🟢 看多    │ 油价(+28) 利率(+8)│
│ BANK    │ +38      │ 🟢 看多    │ 利率(+22) 衰退(-5)│
│ BASE    │ +35      │ 🟢 看多    │ 金价(+30) 中国(+3)│
│ EIT.UN  │ -12      │ ⚪ 中性    │ 波动率(-10) 利率(-3)│
│ HHL     │ -18      │ ⚪ 中性    │ 医疗政策(-15)      │
│ BTCY    │ -35      │ 🔴 看空    │ BTC横盘(-25)      │
└─────────┴──────────┴────────────┴──────────────────┘
```

### Task 2.3: 信号变化趋势追踪

**Objective:** 记录 Polymarket 信号的历史，显示趋势变化

**Files:**
- Create: `butterfly_signals` DB table
- Modify: `server.ts`

**DB Schema:**

```sql
CREATE TABLE IF NOT EXISTS butterfly_signals (
  id TEXT PRIMARY KEY,
  signal_type TEXT NOT NULL,
  source TEXT NOT NULL,
  factor_id TEXT NOT NULL,
  probability REAL,
  score REAL,
  detail_json TEXT,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_butterfly_signal_type_time 
  ON butterfly_signals(signal_type, recorded_at);
```

**新增定时任务:** 每天抓取 Polymarket 数据并记录到 butterfly_signals 表。

**前端:** 在 Butterfly Panel 增加趋势图表，显示最近 7 天/30 天信号变化。

---

## Phase 3: 现金流部署 + 买入窗口（1周）

### Task 3.1: 分红日历交易窗口算法

**Objective:** 根据分红日期计算最优买入/卖出窗口

**Files:**
- Create: `src/dividend-timing-engine.ts`
- Modify: `src/components/DividendCalendar.tsx`
- Modify: `server.ts`

```typescript
// src/dividend-timing-engine.ts

export interface TradeWindow {
  ticker: string;
  action: 'BUY' | 'HOLD' | 'SELL';
  startDate: string;
  endDate: string;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
}

export function calculateTradeWindows(
  dividends: DividendEvent[],
  prices: Record<string, number>,
  bfiScores: Record<string, number>,
  currentDate: Date = new Date()
): TradeWindow[] {
  const windows: TradeWindow[] = [];
  
  for (const div of dividends) {
    const exDiv = new Date(div.ex_dividend_date);
    const payDate = new Date(div.payment_date);
    const daysUntilExDiv = (exDiv.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24);
    const price = prices[div.ticker] || 0;
    const bfi = bfiScores[div.ticker] || 0;
    
    // 除息前购买窗口
    if (daysUntilExDiv > 5 && daysUntilExDiv < 30 && bfi > -20) {
      windows.push({
        ticker: div.ticker,
        action: 'BUY',
        startDate: formatDate(addDays(currentDate, 1)),
        endDate: formatDate(addDays(exDiv, -2)),
        reason: `除息前买入窗口: 预计分红 $${div.amount}/股`,
        confidence: bfi > 20 ? 'high' : 'medium',
      });
    }
    
    // 除息后最佳买入（价格已消化分红下跌）
    if (daysUntilExDiv > -5 && daysUntilExDiv < 0) {
      const postExDiv = addDays(exDiv, 3);
      windows.push({
        ticker: div.ticker,
        action: 'BUY',
        startDate: formatDate(postExDiv),
        endDate: formatDate(addDays(postExDiv, 5)),
        reason: `除息后买入窗口: 股价已反映分红调整`,
        confidence: 'high',
      });
    }
  }
  
  return windows.sort((a, b) => a.startDate.localeCompare(b.startDate));
}
```

### Task 3.2: 现金流池分配引擎

**Objective:** 把每月分红 + 工资结余按 BFI 信号分配到具体 ETF

**Files:**
- Create: `src/cash-pool-engine.ts`
- Modify: `server.ts`

```typescript
// src/cash-pool-engine.ts

export interface AllocationSuggestion {
  ticker: string;
  amount: number;
  priority: number;
  reason: string;
  targetAllocation: number;
  currentAllocation: number;
}

/**
 * 现金流池分配引擎
 * 
 * 优先级:
 * 1. 补缺口（当前比例低于目标比例 5%+）
 * 2. BFI 看多信号强（BFI > +20）
 * 3. 买入窗口（除息日后）
 * 4. DCA 均摊到所有 ETF
 */
export function allocateCashPool(
  totalCash: number,
  holdings: PortfolioHolding[],
  targets: Record<string, number>,
  bfiScores: Record<string, number>,
  tradeWindows: TradeWindow[]
): AllocationSuggestion[] {
  const suggestions: AllocationSuggestion[] = [];
  let remainingCash = totalCash;
  
  // Step 1: 计算当前 vs 目标差异
  const totalValue = holdings.reduce((sum, h) => sum + (h.market_value || 0), 0);
  const currentPcts: Record<string, number> = {};
  for (const h of holdings) {
    currentPcts[h.ticker] = ((h.market_value || 0) / totalValue) * 100;
  }
  
  // Step 2: 找缺口最大的 ETF 先补
  const gaps = Object.entries(targets)
    .map(([ticker, target]) => ({
      ticker,
      target,
      current: currentPcts[ticker] || 0,
      gap: target - (currentPcts[ticker] || 0),
      bfi: bfiScores[ticker] || 0,
    }))
    .filter(g => g.gap > 2) // 偏差超过 2% 才触发
    .sort((a, b) => b.gap * (1 + b.bfi / 100) - a.gap * (1 + a.bfi / 100));
  
  // Step 3: 分配现金
  for (const gap of gaps) {
    if (remainingCash <= 0) break;
    const gapAmount = (gap.gap / 100) * totalValue;
    const allocAmount = Math.min(remainingCash, gapAmount);
    
    suggestions.push({
      ticker: gap.ticker,
      amount: Math.round(allocAmount * 100) / 100,
      priority: 1,
      reason: `配置缺口 ${gap.gap.toFixed(1)}%${gap.bfi > 0 ? ` + BFI看多(${gap.bfi})` : ''}`,
      targetAllocation: gap.target,
      currentAllocation: gap.current,
    });
    remainingCash -= allocAmount;
  }
  
  // Step 4: 剩余现金按 BFI 比例分配
  if (remainingCash > 50) { // 50以下不处理
    // 按 BFI 分的逻辑...
  }
  
  return suggestions;
}
```

### Task 3.3: 策略建议仪表板

**Objective:** 新增策略建议标签页，显示 BFI 排行 + 买入窗口 + 现金流建议

**Files:**
- Create: `src/components/StrategyPanel.tsx`
- Modify: `src/App.tsx`
- Modify: `src/components/Dashboard.tsx`

新建 `StrategyPanel.tsx` 组件。布局：

```
┌───────────────────────────────────────────────────────┐
│ 📊 策略建议 · 本月 ${totalCash} 可用                   │
├───────────────────────────────────────────────────────┤
│                                                        │
│ 🎯 配置缺口补仓                                        │
│  ┌─────────────────────────────────────────┐          │
│  │ XDIV 目标 20% 当前 17.5% → 买入 $450    │🟢       │
│  │ BTCY 目标 3%  当前 1.2%  → 买入 $210    │🟠       │
│  └─────────────────────────────────────────┘          │
│                                                        │
│ 🦋 BFI 排行（最高看多的 5 个 ETF）                      │
│  ┌─────────────────────────────────────────┐          │
│  │ 1. BANK   +38   利率环境利好             │          │
│  │ 2. XDIV   +35   油价飙涨 + 高息          │          │
│  │ 3. BASE   +30   金价破 $5000             │          │
│  │ 4. VDY    +22   稳健高息                 │          │
│  │ 5. EIT.UN +12   中性                     │          │
│  └─────────────────────────────────────────┘          │
│                                                        │
│ 📅 买入窗口（未来 30 天）                               │
│  ┌─────────────────────────────────────────┐          │
│  │ 5/10 XDIV  除息后 → 买入窗口 $28.50     │🟢       │
│  │ 5/12 BANK  除息前 → 最后买入日          │🟡       │
│  │ 5/15 EIT.UN 除息 → 分红 $0.10/股        │💰       │
│  └─────────────────────────────────────────┘          │
│                                                        │
│ 💰 建议行动清单                                         │
│  ┌─────────────────────────────────────────┐          │
│  │ □ 补仓 XDIV $450                         │          │
│  │ □ 补仓 BTCY $210                         │          │
│  │ □ 5/12 前买入 BANK $300                  │          │
│  └─────────────────────────────────────────┘          │
└───────────────────────────────────────────────────────┘
```

---

## UX/UI 设计指南（给 Codex 的 UI 设计参考）

### 视觉风格
- **整体颜色:** 深色模式 (dark slate)
- **主色:** 青色 (#22d3ee = 数据/科技感)
- **强调色:** 金色 (#f59e0b = 财富/收益)
- **危险色:** 玫瑰红 (#fb7185 = 亏损/风险)
- **UI 框架:** Tailwind CSS (已配置)
- **图标库:** lucide-react (已安装)
- **图表库:** recharts (已安装)

### 排版
- 数据用等宽字体（数字对齐好看）
- 货币金额右对齐
- BFI 正数绿色，负数红色

### 交互模式
- **导航标签:** Dashboard | Strategy | Portfolio | Butterfly | Spending
- **可展开卡片:** 所有列表点击可展开详细
- **Tooltip:** BFI 分数字段 hover 显示 breakdown
- **Pull-to-refresh:** 顶部下拉刷新数据

### 布局参考
```
┌─────────────────────────────────────────────────────┐
│ 💰 Dividend Dashboard              [Refresh] [Sync]  │
├─────────────────────────────────────────────────────┤
│ [Dashboard] [Strategy🆕] [Portfolio] [🦋Butterfly] [Spending]│
│━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━│
│                                                       │
│  (当前标签页内容)                                     │
│                                                       │
└─────────────────────────────────────────────────────┘
│  分红 YTD: $X,XXX  | 组合价值: $XXX,XXX  | 配置偏移    │
└─────────────────────────────────────────────────────┘
```

---

## 实施顺序

```
Phase 1 (本周):
  Task 1.1 → 支出分类修复
  Task 1.2 → 支出展开功能
  Task 1.3 → 目标配置更新

Phase 2 (下周):
  Task 2.1 → 宏观敏感度矩阵
  Task 2.2 → BFI 排行面板
  Task 2.3 → 信号历史追踪

Phase 3 (下周+):
  Task 3.1 → 交易窗口算法
  Task 3.2 → 现金流分配引擎
  Task 3.3 → 策略建议面板
```

---

## 验证方法

### Phase 1 验证
- [ ] Chequing CSV 导入 → Wealthsimple 转账显示为"储蓄投资"，不计入支出总额
- [ ] 点击支出类别 → 弹出交易明细列表
- [ ] Portfolio 页面显示 15 个 ETF 的正确目标比例

### Phase 2 验证
- [ ] Butterfly Panel 显示每个 ETF 的 BFI 排名
- [ ] BFI 分数与 Polymarket 信号联动
- [ ] 敏感度矩阵数据合理（油价涨→XDIV/BASE 分数高）

### Phase 3 验证
- [ ] 分红日历显示买入/卖出窗口
- [ ] 现金分配建议与 BFI + 缺口一致
- [ ] 建议金额总和不超过可用现金

---

## 风险与注意事项

1. **DB 迁移:** 改 spending_transactions 表结构需处理列不存在的情况（用 `ensureColumn` 函数）
2. **Polymarket API 稳定性:** 如果拉不到数据，BFI fallback 到 0 不要报错
3. **Wealthsimple 同步频率:** 建议每小时一次，避免被限流
4. **目标配置是动态的:** 用户应能在 UI 里调整，第一次上线先用种子数据
5. **覆盖式卖出:** 此系统只建议买入，不自动卖出（用户确认后才执行）
