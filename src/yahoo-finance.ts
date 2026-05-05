// Yahoo Finance API wrapper for dividend data
// Reference: https://github.com/DvaMishkaa/yahoo-finance2

const YAHOO_FINANCE_API = 'https://query2.finance.yahoo.com';

export interface YahooDividendData {
  exDividendDate: string;
  recordDate: string;
  paymentDate: string;
  dividends: number;
}

interface YahooHistoryResponse {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      meta?: {
        regularMarketPrice?: number;
        currency?: string;
      };
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
        adjclose?: Array<{
          adjclose?: Array<number | null>;
        }>;
      };
      events?: {
        dividends?: Record<string, {
          amount: number;
          date: number;
        }>;
      };
    }>;
  };
}

export interface YahooPriceBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adj_close: number;
  volume: number;
}

export interface YahooDividendEvent {
  date: string;
  amount: number;
}

/**
 * 从 Yahoo Finance 获取股票的分红信息
 * 返回最近的一次分红记录
 */
export async function fetchDividendFromYahoo(ticker: string): Promise<YahooDividendData | null> {
  try {
    // Yahoo Finance API endpoint - 获取历史数据包括分红信息
    const url = new URL(`${YAHOO_FINANCE_API}/v10/finance/quoteSummary/${ticker}`);
    url.searchParams.append('modules', 'calendarEvents');

    const response = await fetch(url.toString());
    if (!response.ok) {
      console.error(`Failed to fetch dividend for ${ticker}: ${response.statusText}`);
      return null;
    }

    const data = await response.json();
    
    // 提取日历事件中的分红信息
    const calendarEvents = data.quoteSummary?.result?.[0]?.calendarEvents;
    if (!calendarEvents || !calendarEvents.earnings || !calendarEvents.earnings[0]) {
      return null;
    }

    const earnings = calendarEvents.earnings[0];
    
    // 使用另一个 API 端点获取详细的分红信息
    return await fetchDividendHistoryFromYahoo(ticker);
  } catch (error) {
    console.error(`Error fetching dividend from Yahoo for ${ticker}:`, error);
    return null;
  }
}

/**
 * 获取历史分红数据
 */
async function fetchDividendHistoryFromYahoo(ticker: string): Promise<YahooDividendData | null> {
  try {
    // 获取最近 5 年的历史数据
    const now = Math.floor(Date.now() / 1000);
    const fiveYearsAgo = now - 5 * 365 * 24 * 60 * 60;

    const url = new URL(`${YAHOO_FINANCE_API}/v7/finance/download/${ticker}`);
    url.searchParams.append('period1', String(fiveYearsAgo));
    url.searchParams.append('period2', String(now));
    url.searchParams.append('interval', '1d');
    url.searchParams.append('events', 'div');
    url.searchParams.append('includeAdjustedClose', 'true');

    const response = await fetch(url.toString());
    if (!response.ok) {
      return null;
    }

    const csvText = await response.text();
    const lines = csvText.trim().split('\n');
    
    // CSV 格式: Date,Dividends
    // 跳过表头，获取最后一条（最近的）分红记录
    if (lines.length < 2) {
      return null;
    }

    const lastLine = lines[lines.length - 1];
    const [dateStr, dividendStr] = lastLine.split(',');
    
    if (!dateStr || !dividendStr || dividendStr === '0') {
      return null;
    }

    const amount = parseFloat(dividendStr);
    if (isNaN(amount)) {
      return null;
    }

    // 解析日期 (YYYY-MM-DD)
    const exDividendDate = dateStr.trim();
    
    // 推算 record date 和 payment date（这是近似值）
    // 实际上需要从其他 API 获取这些信息
    // 为了简化，我们使用以下规则:
    // Record Date = Ex-Dividend Date - 1 day
    // Payment Date = Ex-Dividend Date + 10 days (通常情况)
    
    const exDate = new Date(exDividendDate);
    const recordDate = new Date(exDate);
    recordDate.setDate(recordDate.getDate() - 1);
    
    const paymentDate = new Date(exDate);
    paymentDate.setDate(paymentDate.getDate() + 10);

    return {
      exDividendDate: exDividendDate,
      recordDate: recordDate.toISOString().split('T')[0],
      paymentDate: paymentDate.toISOString().split('T')[0],
      dividends: amount,
    };
  } catch (error) {
    console.error(`Error fetching dividend history from Yahoo for ${ticker}:`, error);
    return null;
  }
}

/**
 * 从 CNBC 获取更准确的分红日期
 * 这是备选方案，因为 CNBC 提供更准确的记录日期和派息日期
 */
export async function fetchDividendFromCNBC(ticker: string): Promise<YahooDividendData | null> {
  try {
    const url = `https://www.cnbc.com/quotes/${ticker}`;
    // 注意：这需要 HTML 解析，实际实现会更复杂
    // 为了简单起见，我们目前只使用 Yahoo Finance
    return null;
  } catch (error) {
    console.error(`Error fetching from CNBC for ${ticker}:`, error);
    return null;
  }
}

/**
 * 获取多个 ticker 的分红信息
 */
export async function fetchDividendsForTickers(tickers: string[]): Promise<Record<string, YahooDividendData | null>> {
  const results: Record<string, YahooDividendData | null> = {};
  
  for (const ticker of tickers) {
    // 添加延迟以避免 API rate limit
    await new Promise(resolve => setTimeout(resolve, 500));
    const dividend = await fetchDividendFromYahoo(ticker);
    results[ticker] = dividend;
  }
  
  return results;
}

export async function fetchYahooPriceHistory(ticker: string, start: string, end: string): Promise<YahooPriceBar[]> {
  const period1 = Math.floor(new Date(`${start}T00:00:00.000Z`).getTime() / 1000);
  const period2 = Math.floor(new Date(`${end}T23:59:59.000Z`).getTime() / 1000);
  const url = new URL(`${YAHOO_FINANCE_API}/v8/finance/chart/${encodeURIComponent(ticker)}`);
  url.searchParams.set('period1', String(period1));
  url.searchParams.set('period2', String(period2));
  url.searchParams.set('interval', '1d');
  url.searchParams.set('events', 'history');
  url.searchParams.set('includeAdjustedClose', 'true');

  const response = await fetch(url.toString());
  if (!response.ok) return [];
  const data = await response.json() as YahooHistoryResponse;
  const result = data.chart?.result?.[0];
  const timestamps = result?.timestamp || [];
  const quote = result?.indicators?.quote?.[0] || {};
  const adjClose = result?.indicators?.adjclose?.[0]?.adjclose || [];

  return timestamps.flatMap((timestamp, index) => {
    const close = Number(quote.close?.[index]);
    if (!Number.isFinite(close) || close <= 0) return [];
    return [{
      date: new Date(timestamp * 1000).toISOString().slice(0, 10),
      open: Number(quote.open?.[index] ?? close),
      high: Number(quote.high?.[index] ?? close),
      low: Number(quote.low?.[index] ?? close),
      close,
      adj_close: Number(adjClose[index] ?? close),
      volume: Number(quote.volume?.[index] ?? 0),
    }];
  });
}

export async function fetchYahooDividendHistory(ticker: string, start: string, end: string): Promise<YahooDividendEvent[]> {
  const period1 = Math.floor(new Date(`${start}T00:00:00.000Z`).getTime() / 1000);
  const period2 = Math.floor(new Date(`${end}T23:59:59.000Z`).getTime() / 1000);
  const url = new URL(`${YAHOO_FINANCE_API}/v8/finance/chart/${encodeURIComponent(ticker)}`);
  url.searchParams.set('period1', String(period1));
  url.searchParams.set('period2', String(period2));
  url.searchParams.set('interval', '1d');
  url.searchParams.set('events', 'div');

  const response = await fetch(url.toString());
  if (!response.ok) return [];
  const data = await response.json() as YahooHistoryResponse;
  const dividends = data.chart?.result?.[0]?.events?.dividends || {};
  return Object.values(dividends)
    .map((event) => ({
      date: new Date(event.date * 1000).toISOString().slice(0, 10),
      amount: Number(event.amount || 0),
    }))
    .filter((event) => event.amount > 0 && event.date >= start && event.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
}
