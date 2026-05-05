import type { PortfolioHoldingInput, PortfolioHealth, RebalanceItem, TargetAllocation } from './types';

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const SECTOR_BY_TICKER: Record<string, string> = {
  XDIV: 'Dividend Equity',
  XEI: 'Dividend Equity',
  VDY: 'Dividend Equity',
  'EIT.UN': 'Covered Call Income',
  ZWC: 'Covered Call Income',
  HHL: 'Healthcare',
  LIFE: 'Healthcare',
  ZRE: 'Real Estate',
  XEG: 'Energy',
  ENCC: 'Energy',
  ECHI: 'Gold',
  'CGL.C': 'Gold',
  CEF: 'Gold',
  CASH: 'Cash',
  PSA: 'Cash',
  CBIL: 'Cash',
  'BTCC.B': 'Crypto',
  BTCY: 'Crypto',
  ETHY: 'Crypto',
  BLOX: 'Crypto',
  TEC: 'Technology',
  QQC: 'Technology',
  HXQ: 'Technology',
  CHQQ: 'China Equity',
  ZAG: 'Bonds',
  XBB: 'Bonds',
  ZPR: 'Preferred Shares',
  XUT: 'Utilities',
};

const TLH_SWAPS: Record<string, string> = {
  XDIV: 'VDY',
  XEI: 'XDIV',
  VDY: 'XEI',
  ZAG: 'XBB',
  XBB: 'ZAG',
  TEC: 'HXQ',
  HXQ: 'TEC',
  XEG: 'ENCC',
  ZRE: 'REIT',
  'BTCC.B': 'BTCX.B',
};

export function portfolioLayer(holding: PortfolioHoldingInput): 1 | 2 | 3 | 4 {
  const ticker = holding.ticker.toUpperCase();
  const account = String(holding.account_name || '').toLowerCase();
  if (['BTC', 'ETH', 'SOL', 'BTCC.B', 'BTCY', 'ETHY', 'BLOX'].includes(ticker) || account.includes('crypto')) return 4;
  if (account.includes('direct indexing')) return 3;
  if (account.includes('private') || account.includes('credit')) return 2;
  return 1;
}

export function computeLayers(holdings: PortfolioHoldingInput[]) {
  const visible = holdings.filter((holding) => Number(holding.market_value || 0) > 0 || Number(holding.shares || 0) > 0);
  const totalValue = visible.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'Public income and ETF core',
    2: 'Private credit',
    3: 'Direct indexing',
    4: 'Self-custodied and crypto',
  };

  return ([1, 2, 3, 4] as const).map((layer) => {
    const layerHoldings = visible.filter((holding) => portfolioLayer(holding) === layer);
    const layerValue = layerHoldings.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
    return {
      layer,
      label: labels[layer],
      total_value: round(layerValue),
      count: layerHoldings.length,
      pct_of_portfolio: totalValue > 0 ? round((layerValue / totalValue) * 100) : 0,
    };
  });
}

export function computeSectorConcentrations(holdings: PortfolioHoldingInput[]) {
  const visible = holdings.filter((holding) => Number(holding.market_value || 0) > 0 || Number(holding.shares || 0) > 0);
  const layer1 = visible.filter((holding) => portfolioLayer(holding) === 1);
  const layer1Value = layer1.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
  const bySector = new Map<string, { total: number; holdings: string[] }>();
  for (const holding of layer1) {
    const ticker = holding.ticker.toUpperCase();
    const sector = SECTOR_BY_TICKER[ticker] || 'Other';
    const current = bySector.get(sector) || { total: 0, holdings: [] };
    current.total += Number(holding.market_value || 0);
    current.holdings.push(ticker);
    bySector.set(sector, current);
  }

  return Array.from(bySector.entries()).map(([sector, item]) => {
    const pct = layer1Value > 0 ? (item.total / layer1Value) * 100 : 0;
    return {
      sector,
      total_value: round(item.total),
      pct_of_layer1: round(pct),
      is_concentrated: pct > 25,
      holdings: Array.from(new Set(item.holdings)).sort(),
    };
  }).sort((a, b) => b.total_value - a.total_value);
}

export function analyzePortfolioHealth(holdings: PortfolioHoldingInput[]): PortfolioHealth {
  const visible = holdings.filter((holding) => Number(holding.market_value || 0) > 0 || Number(holding.shares || 0) > 0);
  const totalValue = visible.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
  const layers = computeLayers(visible);
  const sector_concentrations = computeSectorConcentrations(visible);

  const tlh_opportunities = visible.flatMap((holding) => {
    const cost = Number(holding.cost_basis || 0);
    const value = Number(holding.market_value || 0);
    if (cost <= 0 || value >= cost) return [];
    const loss = cost - value;
    const lossPct = (loss / cost) * 100;
    if (lossPct < 5 && loss < 250) return [];
    const ticker = holding.ticker.toUpperCase();
    return [{
      ticker,
      unrealized_loss: round(loss),
      loss_pct: round(lossPct),
      estimated_tax_benefit: round(loss * 0.30),
      swap_ticker: TLH_SWAPS[ticker] || null,
    }];
  }).sort((a, b) => b.unrealized_loss - a.unrealized_loss);

  const warnings = [
    ...sector_concentrations.filter((item) => item.is_concentrated).map((item) => `${item.sector} is ${item.pct_of_layer1}% of Layer 1.`),
    ...tlh_opportunities.slice(0, 3).map((item) => `${item.ticker} has an unrealized loss of ${item.loss_pct}%.`),
  ];

  return {
    as_of: new Date().toISOString(),
    total_value: round(totalValue),
    layers,
    sector_concentrations,
    tlh_opportunities,
    warnings,
  };
}

export function buildRebalancePlan(holdings: PortfolioHoldingInput[], targets: TargetAllocation[]): RebalanceItem[] {
  const totalValue = holdings.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
  const valueByTicker = new Map<string, number>();
  for (const holding of holdings) {
    const ticker = holding.ticker.toUpperCase();
    valueByTicker.set(ticker, (valueByTicker.get(ticker) || 0) + Number(holding.market_value || 0));
  }

  return targets.map((target) => {
    const ticker = target.ticker.toUpperCase();
    const marketValue = valueByTicker.get(ticker) || 0;
    const currentPct = totalValue > 0 ? (marketValue / totalValue) * 100 : 0;
    const drift = currentPct - target.target_pct;
    const threshold = target.rebalance_threshold || 5;
    const action: RebalanceItem['action'] = Math.abs(drift) < threshold ? 'hold' : drift > 0 ? 'sell' : 'buy';
    return {
      ticker,
      current_pct: round(currentPct),
      target_pct: target.target_pct,
      drift_pct: round(drift),
      market_value: round(marketValue),
      action,
      threshold,
    };
  }).sort((a, b) => Math.abs(b.drift_pct) - Math.abs(a.drift_pct));
}
