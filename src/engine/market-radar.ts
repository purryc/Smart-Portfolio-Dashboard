import { fetchYahooPriceHistory, type YahooPriceBar } from '../yahoo-finance.ts';

export type RadarStage =
  | 'early_watch'
  | 'breakout_confirmed'
  | 'pullback_in_leader'
  | 'overextended'
  | 'data_insufficient';

export interface RadarUniverseItem {
  ticker: string;
  displayTicker: string;
  name: string;
  sector: string;
  industry: string;
  region: 'US' | 'CA';
  benchmark: 'SPY' | 'QQQ' | 'XIU.TO';
  source: string;
}

export interface RadarCandidate {
  ticker: string;
  displayTicker: string;
  name: string;
  sector: string;
  industry: string;
  region: 'US' | 'CA';
  stage: RadarStage;
  score: number;
  price: number;
  currency: string;
  return20d: number;
  return60d: number;
  return120d: number;
  relative60d: number;
  volumeRatio: number;
  rsi: number | null;
  distanceTo55dHigh: number | null;
  distanceTo52wHigh: number | null;
  distanceFrom50d: number | null;
  trendStack: boolean;
  risks: string[];
  risksZh: string[];
  reasons: string[];
  reasonsZh: string[];
  learn: string[];
  learnZh: string[];
  lastDataDate: string | null;
  source: string;
}

export interface RadarSectorLeader {
  sector: string;
  region: 'US' | 'CA' | 'Mixed';
  score: number;
  return20d: number;
  return60d: number;
  return120d: number;
  relative60d: number;
  above50dPct: number;
  above200dPct: number;
  sampleSize: number;
  leaders: Array<{ ticker: string; score: number; stage: RadarStage }>;
}

export interface MarketRadarReport {
  generatedAt: string;
  universe: {
    requested: number;
    scanned: number;
    sources: string[];
  };
  sectorLeaders: RadarSectorLeader[];
  candidates: RadarCandidate[];
  overextended: RadarCandidate[];
  dataQuality: {
    scanned: number;
    successful: number;
    failed: number;
    failedTickers: string[];
    lastDataDate: string | null;
  };
  learn: Array<{ title: string; titleZh: string; body: string; bodyZh: string }>;
}

const round = (value: number, digits = 2) => {
  if (!Number.isFinite(value)) return 0;
  const multiplier = 10 ** digits;
  return Math.round(value * multiplier) / multiplier;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const normalizeYahooTicker = (ticker: string) => ticker.trim().toUpperCase().replace(/\./g, '-');

const normalizeDisplayTicker = (ticker: string) => ticker.trim().toUpperCase().replace(/-/g, '.');

const decodeHtml = (value: string) => value
  .replace(/&amp;/g, '&')
  .replace(/&#38;/g, '&')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#160;/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'");

const stripTags = (value: string) => decodeHtml(value.replace(/<sup[\s\S]*?<\/sup>/gi, '').replace(/<[^>]+>/g, '').trim());

const parseTableRows = (html: string) => Array.from(html.matchAll(/<tr[\s\S]*?<\/tr>/gi))
  .map((row) => Array.from(row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((cell) => stripTags(cell[1])))
  .filter((cells) => cells.length >= 2);

const isTickerCell = (value: string) => /^[A-Z][A-Z0-9.-]{0,9}$/.test(value.trim().toUpperCase());

const fetchText = async (url: string) => {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 dividend-dashboard market-radar',
        Accept: 'text/html,text/plain,*/*',
      },
    });
    return response.ok ? response.text() : '';
  } catch {
    return '';
  }
};

const fallbackUsUniverse: RadarUniverseItem[] = [
  ['AAPL', 'Apple', 'Information Technology', 'Consumer Electronics'],
  ['MSFT', 'Microsoft', 'Information Technology', 'Software'],
  ['NVDA', 'NVIDIA', 'Information Technology', 'Semiconductors'],
  ['AVGO', 'Broadcom', 'Information Technology', 'Semiconductors'],
  ['AMD', 'AMD', 'Information Technology', 'Semiconductors'],
  ['MU', 'Micron Technology', 'Information Technology', 'Semiconductors'],
  ['SNDK', 'SanDisk', 'Information Technology', 'Storage & Peripherals'],
  ['WDC', 'Western Digital', 'Information Technology', 'Storage & Peripherals'],
  ['STX', 'Seagate', 'Information Technology', 'Storage & Peripherals'],
  ['AMZN', 'Amazon', 'Consumer Discretionary', 'Internet Retail'],
  ['META', 'Meta Platforms', 'Communication Services', 'Interactive Media'],
  ['GOOGL', 'Alphabet', 'Communication Services', 'Interactive Media'],
  ['GOOG', 'Alphabet', 'Communication Services', 'Interactive Media'],
  ['TSLA', 'Tesla', 'Consumer Discretionary', 'Automobiles'],
  ['NFLX', 'Netflix', 'Communication Services', 'Entertainment'],
  ['COST', 'Costco', 'Consumer Staples', 'Retail'],
  ['LLY', 'Eli Lilly', 'Health Care', 'Pharmaceuticals'],
  ['UNH', 'UnitedHealth', 'Health Care', 'Managed Care'],
  ['JPM', 'JPMorgan Chase', 'Financials', 'Banks'],
  ['V', 'Visa', 'Financials', 'Payments'],
  ['MA', 'Mastercard', 'Financials', 'Payments'],
  ['XOM', 'Exxon Mobil', 'Energy', 'Integrated Oil'],
  ['CAT', 'Caterpillar', 'Industrials', 'Machinery'],
  ['GE', 'GE Aerospace', 'Industrials', 'Aerospace'],
  ['NEE', 'NextEra Energy', 'Utilities', 'Utilities'],
  ['PLTR', 'Palantir', 'Information Technology', 'Software'],
  ['SMCI', 'Super Micro Computer', 'Information Technology', 'Technology Hardware'],
  ['CRWD', 'CrowdStrike', 'Information Technology', 'Cybersecurity'],
  ['APP', 'AppLovin', 'Information Technology', 'Software'],
  ['COIN', 'Coinbase', 'Financials', 'Capital Markets'],
].map(([ticker, name, sector, industry]) => ({
  ticker,
  displayTicker: ticker,
  name,
  sector,
  industry,
  region: 'US',
  benchmark: 'SPY',
  source: 'fallback-us-core',
}));

const fallbackTsxUniverse: RadarUniverseItem[] = [
  ['SHOP.TO', 'Shopify', 'Information Technology', 'E-commerce Software'],
  ['CLS.TO', 'Celestica', 'Information Technology', 'Technology Hardware'],
  ['CSU.TO', 'Constellation Software', 'Information Technology', 'Software'],
  ['RY.TO', 'Royal Bank of Canada', 'Financials', 'Banks'],
  ['TD.TO', 'Toronto-Dominion Bank', 'Financials', 'Banks'],
  ['BNS.TO', 'Bank of Nova Scotia', 'Financials', 'Banks'],
  ['BMO.TO', 'Bank of Montreal', 'Financials', 'Banks'],
  ['CM.TO', 'CIBC', 'Financials', 'Banks'],
  ['ENB.TO', 'Enbridge', 'Energy', 'Pipelines'],
  ['CNQ.TO', 'Canadian Natural Resources', 'Energy', 'Oil & Gas'],
  ['SU.TO', 'Suncor', 'Energy', 'Oil & Gas'],
  ['CNR.TO', 'Canadian National Railway', 'Industrials', 'Railroads'],
  ['CP.TO', 'Canadian Pacific Kansas City', 'Industrials', 'Railroads'],
  ['WCN.TO', 'Waste Connections', 'Industrials', 'Environmental Services'],
  ['ATD.TO', 'Alimentation Couche-Tard', 'Consumer Staples', 'Retail'],
  ['L.TO', 'Loblaw', 'Consumer Staples', 'Retail'],
  ['NTR.TO', 'Nutrien', 'Materials', 'Fertilizers'],
  ['AEM.TO', 'Agnico Eagle Mines', 'Materials', 'Gold'],
  ['ABX.TO', 'Barrick Gold', 'Materials', 'Gold'],
  ['BAM.TO', 'Brookfield Asset Management', 'Financials', 'Asset Management'],
].map(([ticker, name, sector, industry]) => ({
  ticker,
  displayTicker: ticker.replace(/\.TO$/, ''),
  name,
  sector,
  industry,
  region: 'CA',
  benchmark: 'XIU.TO',
  source: 'fallback-tsx-core',
}));

const parseSp500 = async (): Promise<RadarUniverseItem[]> => {
  const html = await fetchText('https://en.wikipedia.org/wiki/List_of_S%26P_500_companies');
  const rows = parseTableRows(html);
  return rows.flatMap((cells) => {
    const symbol = cells[0]?.trim().toUpperCase();
    if (!isTickerCell(symbol) || symbol === 'SYMBOL') return [];
    return [{
      ticker: normalizeYahooTicker(symbol),
      displayTicker: normalizeDisplayTicker(symbol),
      name: cells[1] || symbol,
      sector: cells[2] || 'Unknown',
      industry: cells[3] || 'Unknown',
      region: 'US' as const,
      benchmark: 'SPY' as const,
      source: 'S&P 500',
    }];
  });
};

const parseNasdaq100 = async (): Promise<RadarUniverseItem[]> => {
  const html = await fetchText('https://en.wikipedia.org/wiki/Nasdaq-100');
  const rows = parseTableRows(html);
  return rows.flatMap((cells) => {
    const tickerIndex = cells.findIndex((cell) => isTickerCell(cell) && !['TICKER', 'SYMBOL'].includes(cell.toUpperCase()));
    if (tickerIndex < 0) return [];
    const symbol = cells[tickerIndex].trim().toUpperCase();
    const name = cells[tickerIndex === 0 ? 1 : 0] || symbol;
    const sector = cells.find((cell, index) => index > tickerIndex && !isTickerCell(cell) && cell.length > 3) || 'Unknown';
    return [{
      ticker: normalizeYahooTicker(symbol),
      displayTicker: normalizeDisplayTicker(symbol),
      name,
      sector,
      industry: cells[tickerIndex + 2] || sector,
      region: 'US' as const,
      benchmark: 'QQQ' as const,
      source: 'Nasdaq 100',
    }];
  });
};

const parseTsx60 = async (): Promise<RadarUniverseItem[]> => {
  const html = await fetchText('https://en.wikipedia.org/wiki/S%26P/TSX_60');
  const rows = parseTableRows(html);
  return rows.flatMap((cells) => {
    const tickerIndex = cells.findIndex((cell) => isTickerCell(cell) && !['TICKER', 'SYMBOL'].includes(cell.toUpperCase()));
    if (tickerIndex < 0) return [];
    const symbol = cells[tickerIndex].trim().toUpperCase().replace(/\./g, '-');
    const yahooTicker = symbol.endsWith('.TO') ? symbol : `${symbol}.TO`;
    const name = cells[tickerIndex === 0 ? 1 : 0] || symbol;
    const sector = cells[tickerIndex + 1] && !isTickerCell(cells[tickerIndex + 1]) ? cells[tickerIndex + 1] : 'Unknown';
    return [{
      ticker: yahooTicker,
      displayTicker: symbol.replace(/\.TO$/, ''),
      name,
      sector,
      industry: sector,
      region: 'CA' as const,
      benchmark: 'XIU.TO' as const,
      source: 'TSX 60',
    }];
  });
};

const dedupeUniverse = (items: RadarUniverseItem[]) => {
  const map = new Map<string, RadarUniverseItem>();
  for (const item of items) {
    if (!item.ticker) continue;
    const existing = map.get(item.ticker);
    map.set(item.ticker, {
      ...item,
      source: existing ? Array.from(new Set([...existing.source.split(' + '), item.source])).join(' + ') : item.source,
      benchmark: existing?.benchmark === 'QQQ' ? 'QQQ' : item.benchmark,
    });
  }
  return Array.from(map.values());
};

export const marketRadarWatchlist = (): RadarUniverseItem[] => {
  const raw = process.env.MARKET_RADAR_WATCHLIST || 'SNDK,MU,WDC,STX,NVDA,AVGO,SMCI,PLTR,CRWD,APP,COIN,SHOP.TO,CLS.TO';
  return raw.split(',')
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
    .map((ticker) => ({
      ticker: ticker.endsWith('.TO') ? ticker : normalizeYahooTicker(ticker),
      displayTicker: ticker.replace(/\.TO$/, '').replace(/-/g, '.'),
      name: ticker,
      sector: 'Watchlist',
      industry: 'Manual watchlist',
      region: ticker.endsWith('.TO') ? 'CA' : 'US',
      benchmark: ticker.endsWith('.TO') ? 'XIU.TO' : 'QQQ',
      source: 'manual watchlist',
    }));
};

export const fetchMarketRadarUniverse = async (extra: RadarUniverseItem[] = []) => {
  const [sp500, nasdaq100, tsx60] = await Promise.all([parseSp500(), parseNasdaq100(), parseTsx60()]);
  const dynamic = [
    ...(sp500.length >= 400 ? sp500 : fallbackUsUniverse),
    ...(nasdaq100.length >= 80 ? nasdaq100 : []),
    ...(tsx60.length >= 40 ? tsx60 : fallbackTsxUniverse),
  ];
  return dedupeUniverse([...dynamic, ...marketRadarWatchlist(), ...extra]);
};

const selectUniverseForScan = (universe: RadarUniverseItem[], maxTickers: number) => {
  if (universe.length <= maxTickers) return universe;
  const priority = universe.filter((item) => /manual watchlist|current holdings/i.test(item.source));
  const selected = new Map(priority.map((item) => [item.ticker, item]));
  const rest = universe.filter((item) => !selected.has(item.ticker));
  const groups = new Map<string, RadarUniverseItem[]>();
  for (const item of rest) {
    const key = `${item.region}:${item.sector}`;
    groups.set(key, [...(groups.get(key) || []), item]);
  }
  const buckets = Array.from(groups.values()).map((items) => items.sort((a, b) => a.ticker.localeCompare(b.ticker)));
  let cursor = 0;
  while (selected.size < maxTickers && buckets.some((bucket) => cursor < bucket.length)) {
    for (const bucket of buckets) {
      const item = bucket[cursor];
      if (item && selected.size < maxTickers) selected.set(item.ticker, item);
    }
    cursor += 1;
  }
  return Array.from(selected.values());
};

const pctReturn = (bars: YahooPriceBar[], days: number) => {
  if (bars.length <= days) return 0;
  const current = bars.at(-1)?.adj_close || bars.at(-1)?.close || 0;
  const previous = bars.at(-(days + 1))?.adj_close || bars.at(-(days + 1))?.close || 0;
  return previous > 0 ? current / previous - 1 : 0;
};

const sma = (bars: YahooPriceBar[], days: number) => {
  if (bars.length < days) return null;
  const values = bars.slice(-days).map((bar) => bar.adj_close || bar.close).filter((value) => value > 0);
  return values.length === days ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};

const averageVolume = (bars: YahooPriceBar[], days: number) => {
  if (bars.length < days) return 0;
  const values = bars.slice(-days).map((bar) => Number(bar.volume || 0)).filter((value) => value > 0);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
};

const highestClose = (bars: YahooPriceBar[], days: number) => {
  if (bars.length < Math.min(days, 20)) return null;
  return Math.max(...bars.slice(-days).map((bar) => bar.adj_close || bar.close).filter((value) => value > 0));
};

const calculateRsi = (bars: YahooPriceBar[], period = 14) => {
  if (bars.length <= period) return null;
  const closes = bars.map((bar) => bar.adj_close || bar.close);
  let gains = 0;
  let losses = 0;
  for (let index = closes.length - period; index < closes.length; index += 1) {
    const change = closes[index] - closes[index - 1];
    if (change >= 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
};

const benchmarkReturn = (benchmarks: Map<string, YahooPriceBar[]>, benchmark: string, days: number) => pctReturn(benchmarks.get(benchmark) || [], days);

const scoreCandidate = (
  item: RadarUniverseItem,
  bars: YahooPriceBar[],
  sectorSnapshot: Map<string, RadarSectorLeader>,
  benchmarks: Map<string, YahooPriceBar[]>,
): RadarCandidate => {
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted.at(-1);
  const close = last?.adj_close || last?.close || 0;
  const sma20 = sma(sorted, 20);
  const sma50 = sma(sorted, 50);
  const sma200 = sma(sorted, 200);
  const ret20 = pctReturn(sorted, 20);
  const ret60 = pctReturn(sorted, 60);
  const ret120 = pctReturn(sorted, 120);
  const rel60 = ret60 - benchmarkReturn(benchmarks, item.benchmark, 60);
  const volRatio = averageVolume(sorted, 5) / (averageVolume(sorted, 60) || 1);
  const high55 = highestClose(sorted, 55);
  const high252 = highestClose(sorted, 252);
  const distanceTo55dHigh = high55 && close > 0 ? close / high55 - 1 : null;
  const distanceTo52wHigh = high252 && close > 0 ? close / high252 - 1 : null;
  const distanceFrom50d = sma50 && close > 0 ? close / sma50 - 1 : null;
  const rsi = calculateRsi(sorted);
  const sector = sectorSnapshot.get(`${item.region}:${item.sector}`);
  const sectorScore = Number(sector?.score || 0);
  const trendStack = Boolean(sma20 && sma50 && sma200 && close > sma20 && sma20 > sma50 && sma50 > sma200);
  const breaks55 = distanceTo55dHigh !== null && distanceTo55dHigh >= -0.002;
  const breaks252 = distanceTo52wHigh !== null && distanceTo52wHigh >= -0.004;
  const near55 = distanceTo55dHigh !== null && distanceTo55dHigh > -0.035;
  const overheat = Boolean((rsi !== null && rsi >= 78 && (distanceFrom50d || 0) > 0.18) || ret20 > 0.55);
  const enoughData = sorted.length >= 120;

  let stage: RadarStage = 'data_insufficient';
  if (enoughData && overheat) stage = 'overextended';
  else if (enoughData && breaks252 && volRatio >= 1.35 && rel60 > 0.04) stage = 'breakout_confirmed';
  else if (enoughData && sectorScore >= 58 && near55 && (volRatio >= 1.12 || trendStack || rel60 > 0.06)) stage = 'early_watch';
  else if (enoughData && sectorScore >= 58 && ret60 > 0.08 && sma200 !== null && close > sma200 && sma20 !== null && close < sma20) stage = 'pullback_in_leader';

  const trendScore = clamp((ret20 * 90) + (ret60 * 70) + (trendStack ? 12 : 0), 0, 25);
  const relativeScore = clamp(rel60 * 180, 0, 20);
  const volumeScore = clamp((volRatio - 1) * 22, 0, 15);
  const breakoutScore = clamp((near55 ? 8 : 0) + (breaks55 ? 6 : 0) + (breaks252 ? 8 : 0), 0, 20);
  const sectorContribution = clamp(sectorScore * 0.25, 0, 20);
  const overheatPenalty = overheat ? 16 : 0;
  const dataPenalty = enoughData ? 0 : 35;
  const score = clamp(trendScore + relativeScore + volumeScore + breakoutScore + sectorContribution - overheatPenalty - dataPenalty, 0, 100);

  const risks: string[] = [];
  const risksZh: string[] = [];
  if (!enoughData) {
    risks.push('Not enough daily price history.');
    risksZh.push('日线历史不足，暂时不要过度解读。');
  }
  if (rsi !== null && rsi >= 78) {
    risks.push('RSI is very hot; chasing risk is high.');
    risksZh.push('RSI 已经过热，追高风险偏高。');
  }
  if ((distanceFrom50d || 0) > 0.18) {
    risks.push('Price is stretched far above the 50-day average.');
    risksZh.push('价格离 50 日均线太远，可能需要等回调。');
  }
  if (volRatio < 0.8 && ret20 > 0.08) {
    risks.push('Price rose without volume confirmation.');
    risksZh.push('价格上涨但成交量没有确认。');
  }

  const reasons: string[] = [];
  const reasonsZh: string[] = [];
  if (sector && sector.score >= 58) {
    reasons.push(`${item.sector} is showing sector strength.`);
    reasonsZh.push(`${item.sector} 板块整体在走强。`);
  }
  if (rel60 > 0.04) {
    reasons.push(`60-day relative strength is ${round(rel60 * 100, 1)} pts above benchmark.`);
    reasonsZh.push(`60 日相对强度跑赢基准 ${round(rel60 * 100, 1)} 个百分点。`);
  }
  if (volRatio >= 1.15) {
    reasons.push(`Recent volume is ${round(volRatio, 2)}x the 60-day baseline.`);
    reasonsZh.push(`最近成交量是 60 日均量的 ${round(volRatio, 2)} 倍。`);
  }
  if (breaks252) {
    reasons.push('Price is pressing against a 52-week high.');
    reasonsZh.push('价格正在接近或突破 52 周新高。');
  } else if (breaks55 || near55) {
    reasons.push('Price is close to a 55-day breakout zone.');
    reasonsZh.push('价格接近 55 日突破区间。');
  }
  if (trendStack) {
    reasons.push('Trend structure is aligned: price > 20d > 50d > 200d.');
    reasonsZh.push('趋势结构顺：价格 > 20 日线 > 50 日线 > 200 日线。');
  }
  if (!reasons.length) {
    reasons.push('No strong early acceleration signal yet.');
    reasonsZh.push('暂时没有明显的早期加速信号。');
  }

  return {
    ticker: item.ticker,
    displayTicker: item.displayTicker,
    name: item.name,
    sector: item.sector,
    industry: item.industry,
    region: item.region,
    stage,
    score: round(score, 1),
    price: round(close, 2),
    currency: item.region === 'CA' ? 'CAD' : 'USD',
    return20d: round(ret20 * 100, 1),
    return60d: round(ret60 * 100, 1),
    return120d: round(ret120 * 100, 1),
    relative60d: round(rel60 * 100, 1),
    volumeRatio: round(volRatio, 2),
    rsi: rsi === null ? null : round(rsi, 1),
    distanceTo55dHigh: distanceTo55dHigh === null ? null : round(distanceTo55dHigh * 100, 1),
    distanceTo52wHigh: distanceTo52wHigh === null ? null : round(distanceTo52wHigh * 100, 1),
    distanceFrom50d: distanceFrom50d === null ? null : round(distanceFrom50d * 100, 1),
    trendStack,
    risks,
    risksZh,
    reasons,
    reasonsZh,
    learn: [
      'Relative strength asks whether this stock is doing better than its benchmark.',
      'Volume confirmation means more investors are participating in the move.',
      'New highs can mark institutional demand, but after a huge run they can also mean chasing risk.',
    ],
    learnZh: [
      '相对强度是在问：这只股票是不是比大盘/基准更强。',
      '放量确认是在问：这波上涨是不是有更多资金参与。',
      '新高可能代表机构需求，也可能代表已经过热，所以要和风险一起看。',
    ],
    lastDataDate: last?.date || null,
    source: item.source,
  };
};

const sectorKey = (item: RadarUniverseItem) => `${item.region}:${item.sector}`;

const buildSectorLeaders = (
  universe: RadarUniverseItem[],
  histories: Map<string, YahooPriceBar[]>,
  benchmarks: Map<string, YahooPriceBar[]>,
) => {
  const groups = new Map<string, RadarUniverseItem[]>();
  for (const item of universe) {
    groups.set(sectorKey(item), [...(groups.get(sectorKey(item)) || []), item]);
  }

  const sectors: RadarSectorLeader[] = [];
  groups.forEach((items, key) => {
    const valid = items
      .map((item) => ({ item, bars: histories.get(item.ticker) || [] }))
      .filter(({ bars }) => bars.length >= 120);
    if (valid.length < 2) return;
    const ret20 = valid.map(({ bars }) => pctReturn(bars, 20));
    const ret60 = valid.map(({ bars }) => pctReturn(bars, 60));
    const ret120 = valid.map(({ bars }) => pctReturn(bars, 120));
    const above50 = valid.filter(({ bars }) => {
      const close = bars.at(-1)?.adj_close || bars.at(-1)?.close || 0;
      const ma = sma(bars, 50);
      return ma !== null && close > ma;
    }).length / valid.length;
    const above200 = valid.filter(({ bars }) => {
      const close = bars.at(-1)?.adj_close || bars.at(-1)?.close || 0;
      const ma = sma(bars, 200);
      return ma !== null && close > ma;
    }).length / valid.length;
    const region = key.startsWith('CA:') ? 'CA' : 'US';
    const benchmark = region === 'CA' ? 'XIU.TO' : 'SPY';
    const avg = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const r20 = avg(ret20);
    const r60 = avg(ret60);
    const r120 = avg(ret120);
    const rel60 = r60 - benchmarkReturn(benchmarks, benchmark, 60);
    const score = clamp((r20 * 95) + (r60 * 75) + (rel60 * 110) + (above50 * 18) + (above200 * 14), 0, 100);
    sectors.push({
      sector: key.split(':').slice(1).join(':') || 'Unknown',
      region,
      score: round(score, 1),
      return20d: round(r20 * 100, 1),
      return60d: round(r60 * 100, 1),
      return120d: round(r120 * 100, 1),
      relative60d: round(rel60 * 100, 1),
      above50dPct: round(above50 * 100, 0),
      above200dPct: round(above200 * 100, 0),
      sampleSize: valid.length,
      leaders: [],
    });
  });
  return sectors.sort((a, b) => b.score - a.score);
};

const fetchHistories = async (tickers: string[], start: string, end: string, concurrency = 8) => {
  const results = new Map<string, YahooPriceBar[]>();
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tickers.length) }, async () => {
    while (cursor < tickers.length) {
      const ticker = tickers[cursor];
      cursor += 1;
      const bars = await fetchYahooPriceHistory(ticker, start, end);
      results.set(ticker, bars);
    }
  });
  await Promise.all(workers);
  return results;
};

export const buildMarketRadarReport = async (extraUniverse: RadarUniverseItem[] = []): Promise<MarketRadarReport> => {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 430);
  const startDate = start.toISOString().slice(0, 10);
  const endDate = end.toISOString().slice(0, 10);
  const maxTickers = Number(process.env.MARKET_RADAR_MAX_TICKERS || 280);
  const fullUniverse = await fetchMarketRadarUniverse(extraUniverse);
  const universe = selectUniverseForScan(fullUniverse, maxTickers);
  const benchmarkTickers = ['SPY', 'QQQ', 'XIU.TO'];
  const histories = await fetchHistories(Array.from(new Set([...universe.map((item) => item.ticker), ...benchmarkTickers])), startDate, endDate);
  const benchmarks = new Map(benchmarkTickers.map((ticker) => [ticker, histories.get(ticker) || []]));
  const sectorLeaders = buildSectorLeaders(universe, histories, benchmarks);
  const sectorMap = new Map(sectorLeaders.map((sector) => [`${sector.region}:${sector.sector}`, sector]));
  const scored = universe.map((item) => scoreCandidate(item, histories.get(item.ticker) || [], sectorMap, benchmarks));
  const candidates = scored
    .filter((item) => item.stage !== 'overextended' && item.stage !== 'data_insufficient' && item.score >= 45)
    .sort((a, b) => b.score - a.score)
    .slice(0, 50);
  const overextended = scored
    .filter((item) => item.stage === 'overextended')
    .sort((a, b) => b.score - a.score)
    .slice(0, 40);
  const leaderMap = new Map(candidates.map((item) => [item.ticker, item]));
  sectorLeaders.forEach((sector) => {
    sector.leaders = universe
      .filter((item) => item.region === sector.region && item.sector === sector.sector)
      .map((item) => leaderMap.get(item.ticker))
      .filter((item): item is RadarCandidate => Boolean(item))
      .slice(0, 3)
      .map((item) => ({ ticker: item.displayTicker, score: item.score, stage: item.stage }));
  });
  const successful = scored.filter((item) => item.lastDataDate).length;
  const failedTickers = scored.filter((item) => !item.lastDataDate).map((item) => item.displayTicker).slice(0, 60);
  const lastDataDate = scored.map((item) => item.lastDataDate).filter((value): value is string => Boolean(value)).sort().at(-1) || null;
  return {
    generatedAt: new Date().toISOString(),
    universe: {
      requested: fullUniverse.length,
      scanned: scored.length,
      sources: Array.from(new Set(fullUniverse.flatMap((item) => item.source.split(' + ')))).sort(),
    },
    sectorLeaders: sectorLeaders.slice(0, 12),
    candidates,
    overextended,
    dataQuality: {
      scanned: scored.length,
      successful,
      failed: scored.length - successful,
      failedTickers,
      lastDataDate,
    },
    learn: [
      {
        title: 'Relative strength',
        titleZh: '相对强度',
        body: 'The stock is compared with a benchmark. A strong stock in a strong sector deserves more attention than a stock rising alone.',
        bodyZh: '把个股和大盘/基准比较。强板块里的强个股，比单独乱涨的个股更值得研究。',
      },
      {
        title: 'Volume confirmation',
        titleZh: '放量确认',
        body: 'A move with higher volume suggests broader participation. It is not proof, but it reduces the chance that the move is random noise.',
        bodyZh: '上涨同时成交量变大，说明参与资金更多。它不是证明，但能降低“只是噪音”的概率。',
      },
      {
        title: 'Breakout vs chasing',
        titleZh: '突破和追高',
        body: 'A new high can mark demand. If RSI is very hot and price is far above the 50-day average, the radar marks it as overextended.',
        bodyZh: '新高可能代表需求，但如果 RSI 过热、价格离 50 日线太远，雷达会把它标成过热学习案例。',
      },
    ],
  };
};
