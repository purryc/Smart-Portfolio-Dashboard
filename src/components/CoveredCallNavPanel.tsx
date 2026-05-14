import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { RefreshCw, TrendingDown } from 'lucide-react';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';
import { useLanguage } from '../i18n';

type Verdict = 'DRIP recommended' | 'Take cash' | 'Consider selling';
type IncomeFundCategory = 'covered_call' | 'dividend' | 'bond_cash' | 'gold_commodity' | 'broad_etf' | 'crypto_fund' | 'income_fund' | 'unknown';
type FilterKey = 'all' | IncomeFundCategory | 'limited';

interface CoveredCallNavReport {
  ticker: string;
  category: IncomeFundCategory;
  current_market_value: number;
  total_return_annualized: number;
  nav_erosion_annual_pct: number;
  headline_yield_pct: number;
  real_yield_pct: number;
  drip_value: number;
  cash_taken_amount: number;
  verdict: Verdict;
  rationale: string;
  data_quality: 'sufficient' | 'limited';
  data_quality_reason?: string;
  yield_source?: 'yahoo' | 'statement' | 'mixed' | 'none';
  price_points?: number;
  dividend_events?: number;
  actual_dividend_events?: number;
}

interface NavResponse {
  reports: CoveredCallNavReport[];
  universe?: Array<{ ticker: string; category: IncomeFundCategory }>;
  excluded?: Array<{ ticker: string; reason: string }>;
  coverage?: { total: number; analyzed: number; limited: number; excluded: number };
}

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const verdictColor = (verdict: Verdict) => {
  if (verdict === 'DRIP recommended') return '#22c55e';
  if (verdict === 'Take cash') return '#eab308';
  return '#ef4444';
};

const pct = (value: number) => `${Number(value || 0).toFixed(1)}%`;
const money = (value: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(value || 0);

const dataSourceLabel = (report: CoveredCallNavReport, language: string) => {
  if (report.yield_source === 'mixed') return language === 'zh' ? 'Yahoo + Statement' : 'Yahoo + Statement';
  if (report.yield_source === 'statement') return language === 'zh' ? 'Statement' : 'Statement';
  if (report.yield_source === 'yahoo') return 'Yahoo';
  return language === 'zh' ? '不足' : 'Limited';
};

export default function CoveredCallNavPanel() {
  const { t, language } = useLanguage();
  const [data, setData] = useState<NavResponse>({ reports: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/v2/cc-nav');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Failed to fetch NAV analysis.');
      setData({
        reports: Array.isArray(payload.reports) ? payload.reports : payload.report ? [payload.report] : [],
        universe: Array.isArray(payload.universe) ? payload.universe : [],
        excluded: Array.isArray(payload.excluded) ? payload.excluded : [],
        coverage: payload.coverage,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch NAV analysis.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const rows = useMemo(() => {
    const filtered = data.reports.filter((report) => {
      if (filter === 'all') return true;
      if (filter === 'limited') return report.data_quality === 'limited';
      return report.category === filter;
    });
    return filtered.slice().sort((a, b) => {
      if (a.data_quality !== b.data_quality) return a.data_quality === 'sufficient' ? -1 : 1;
      return b.current_market_value - a.current_market_value || a.ticker.localeCompare(b.ticker);
    });
  }, [data.reports, filter]);

  const filters: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: t('all') },
    { key: 'covered_call', label: t('coveredCall') },
    { key: 'dividend', label: t('dividend') },
    { key: 'bond_cash', label: t('bondCash') },
    { key: 'gold_commodity', label: t('goldCommodity') },
    { key: 'broad_etf', label: t('broadEtf') },
    { key: 'limited', label: t('limited') },
  ];

  const categoryLabel = (category: IncomeFundCategory) => {
    const key: Record<IncomeFundCategory, string> = {
      covered_call: 'coveredCall',
      dividend: 'dividend',
      bond_cash: 'bondCash',
      gold_commodity: 'goldCommodity',
      broad_etf: 'broadEtf',
      crypto_fund: 'cryptoFund',
      income_fund: 'incomeFund',
      unknown: 'unknown',
    };
    return t(key[category]);
  };

  const verdictLabel = (verdict: Verdict) => {
    if (verdict === 'DRIP recommended') return t('dripRecommended');
    if (verdict === 'Take cash') return t('takeCash');
    return t('considerSelling');
  };

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, justifyContent: 'space-between', gap: 2, mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <TrendingDown size={22} color="#38bdf8" />
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>{t('navAnalysis')}</Typography>
                <InfoTip
                  title={language === 'zh' ? '这页在看什么？' : 'What this page does'}
                  content={language === 'zh' ? '这里不是只看 covered call，而是把你的收益型 ETF/基金都列出来。表面分红率很高不一定代表赚得多，所以要同时看 NAV 是否长期被分红消耗。' : 'This is no longer only covered-call ETFs. It lists your income ETFs/funds and compares headline yield with estimated NAV erosion.'}
                />
              </Box>
              <Typography variant="body2" sx={{ color: '#94a3b8' }}>{t('navDesc')}</Typography>
            </Box>
          </Box>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>
        </Box>

        {!!data.coverage && (
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            <Coverage label={language === 'zh' ? '纳入范围' : 'Universe'} value={data.coverage.total} />
            <Coverage label={language === 'zh' ? '数据足够' : 'Analyzed'} value={data.coverage.analyzed} />
            <Coverage label={t('limited')} value={data.coverage.limited} />
            <Coverage label={t('excluded')} value={data.coverage.excluded} />
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${filter === item.key ? 'border-cyan-300 bg-cyan-300/15 text-cyan-100' : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-700 hover:text-slate-100'}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}
        {!loading && !error && !rows.length && <Alert severity="info">{t('noNavRows')}</Alert>}

        {!loading && !error && rows.length > 0 && (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <HeaderCell label={t('ticker')} />
                  <HeaderCell label={t('value')} />
                  <HeaderCell label={t('category')} />
                  <HeaderCell label={t('headline')} tip={language === 'zh' ? '最近一年分红除以当前价格。它回答“看起来派息多少”，但不代表最后真的赚到这么多。' : 'Last year distributions divided by current price. It is the advertised income rate, not the final return.'} />
                  <HeaderCell label={t('navErosion')} tip={language === 'zh' ? '如果 ETF 净值长期下滑，说明一部分分红可能来自本金或策略损耗。这里用近一年价格变化估算。' : 'Estimated annual NAV decline. If NAV keeps falling, part of the payout may be coming from capital or strategy drag.'} />
                  <HeaderCell label={t('realYield')} tip={language === 'zh' ? '真实收益约等于表面分红率减去 NAV 损耗。新手先盯这个，比只看高分红率靠谱。' : 'Headline yield minus NAV erosion. This is the beginner-friendly number to watch before chasing high yield.'} />
                  <HeaderCell label={t('totalAnn')} />
                  <HeaderCell label={t('dripValue')} tip={language === 'zh' ? '假设分红自动买回同一 ETF，估算一年后持仓价值。适合看复利效果。' : 'Estimated value if distributions were reinvested into the same ETF.'} />
                  <HeaderCell label={t('cash')} />
                  <HeaderCell label={t('dataQuality')} />
                  <HeaderCell label={t('verdict')} />
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((report) => (
                  <TableRow key={report.ticker}>
                    <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 800 }}>
                      <TickerHoverCard
                        ticker={report.ticker}
                        variant="table"
                        snapshot={{
                          stage: categoryLabel(report.category),
                          score: report.real_yield_pct,
                          sector: categoryLabel(report.category),
                          reasons: [
                            language === 'zh'
                              ? `表面分红率 ${pct(report.headline_yield_pct)}，扣除 NAV 损耗后真实收益约 ${pct(report.real_yield_pct)}。`
                              : `Headline yield is ${pct(report.headline_yield_pct)} and estimated real yield after NAV erosion is ${pct(report.real_yield_pct)}.`,
                          ],
                          risks: report.data_quality === 'limited'
                            ? [report.data_quality_reason || (language === 'zh' ? 'NAV 或分红历史数据不足。' : 'NAV or dividend history is limited.')]
                            : [],
                        }}
                      />
                    </TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.current_market_value)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{categoryLabel(report.category)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{pct(report.headline_yield_pct)}</TableCell>
                    <TableCell sx={{ color: report.nav_erosion_annual_pct > 0 ? '#ef4444' : '#94a3b8', borderColor }}>{pct(report.nav_erosion_annual_pct)}</TableCell>
                    <TableCell sx={{ color: report.real_yield_pct >= 0 ? '#22c55e' : '#ef4444', borderColor, fontWeight: 700 }}>{pct(report.real_yield_pct)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{pct(report.total_return_annualized)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.drip_value)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.cash_taken_amount)}</TableCell>
                    <TableCell sx={{ borderColor }}>
                      <Chip
                        label={report.data_quality === 'sufficient' ? dataSourceLabel(report, language) : t('limited')}
                        size="small"
                        title={report.data_quality_reason}
                        sx={{ bgcolor: report.data_quality === 'sufficient' ? '#22c55e22' : '#eab30822', color: report.data_quality === 'sufficient' ? '#22c55e' : '#eab308', fontWeight: 800 }}
                      />
                    </TableCell>
                    <TableCell sx={{ borderColor }}>
                      <Chip
                        label={verdictLabel(report.verdict)}
                        size="small"
                        title={report.rationale}
                        sx={{ bgcolor: `${verdictColor(report.verdict)}22`, color: verdictColor(report.verdict), fontWeight: 800 }}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </CardContent>
    </Card>
  );
}

function HeaderCell({ label, tip }: { label: string; tip?: string }) {
  return (
    <TableCell sx={{ color: '#94a3b8', borderColor, fontWeight: 700, whiteSpace: 'nowrap' }}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
        {label}
        {tip && <InfoTip content={tip} placement="top" />}
      </Box>
    </TableCell>
  );
}

function Coverage({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-100">{value}</p>
    </div>
  );
}
