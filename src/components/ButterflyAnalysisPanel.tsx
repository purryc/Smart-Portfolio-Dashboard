import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Typography } from '@mui/material';
import { DollarSign, RefreshCw, Signal, TrendingDown, TrendingUp } from 'lucide-react';
import type { BfiScore, MacroSignal, PortfolioHealth } from '../engine/types';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const tileSx = { bgcolor: '#0f172a', border: '1px solid #334155', borderRadius: 2, p: 2 };

const scoreColor = (score: number) => {
  if (score > 0.25) return '#22c55e';
  if (score < -0.25) return '#ef4444';
  return '#94a3b8';
};

const formatFactor = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const normalizedProbability = (value: number) => (value > 1 ? value / 100 : value);
const probabilityPct = (value: number) => `${Math.round(value > 1 ? value : value * 100)}%`;
const money = (value: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(value);

export default function ButterflyAnalysisPanel() {
  const [scores, setScores] = useState<BfiScore[]>([]);
  const [signals, setSignals] = useState<MacroSignal[]>([]);
  const [health, setHealth] = useState<PortfolioHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchAnalysis = async () => {
    setLoading(true);
    setError('');
    try {
      const [bfiResponse, macroResponse, healthResponse] = await Promise.all([
        fetch('/api/bfi/scores'),
        fetch('/api/macro/signals'),
        fetch('/api/portfolio/health'),
      ]);
      const [bfiData, macroData, healthData] = await Promise.all([
        bfiResponse.json(),
        macroResponse.json(),
        healthResponse.json(),
      ]);
      if (!bfiResponse.ok) throw new Error(bfiData.error || 'Failed to fetch BFI scores.');
      if (!macroResponse.ok) throw new Error(macroData.error || 'Failed to fetch macro signals.');
      if (!healthResponse.ok) throw new Error(healthData.error || 'Failed to fetch portfolio health.');
      setScores(Array.isArray(bfiData.scores) ? bfiData.scores : []);
      setSignals(Array.isArray(macroData.signals) ? macroData.signals : []);
      setHealth(healthData as PortfolioHealth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch butterfly analysis.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAnalysis();
  }, []);

  const positiveScores = useMemo(
    () => scores.filter((score) => score.overall_score > 0).sort((a, b) => b.overall_score - a.overall_score).slice(0, 3),
    [scores],
  );
  const negativeScores = useMemo(
    () => scores.filter((score) => score.overall_score < 0).sort((a, b) => a.overall_score - b.overall_score).slice(0, 3),
    [scores],
  );
  const compactSignals = useMemo(
    () => signals.slice().sort((a, b) => Math.abs(0.5 - normalizedProbability(b.probability)) - Math.abs(0.5 - normalizedProbability(a.probability))).slice(0, 6),
    [signals],
  );

  const scoreList = (items: BfiScore[], emptyText: string) => (
    <Box sx={{ display: 'grid', gap: 1.25 }}>
      {items.map((score) => (
        <Box key={score.ticker} sx={{ ...tileSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
          <Box>
            <TickerHoverCard
              ticker={score.ticker}
              variant="table"
              snapshot={{
                stage: 'BFI',
                score: score.overall_score,
                reasons: [`Overall BFI score ${score.overall_score.toFixed(2)} across ${score.breakdown.length} macro factors.`],
              }}
            />
            <Typography variant="body2" sx={{ color: '#94a3b8' }}>{score.breakdown.length} macro factors</Typography>
          </Box>
          <Chip
            label={score.overall_score.toFixed(2)}
            size="small"
            sx={{ bgcolor: `${scoreColor(score.overall_score)}22`, color: scoreColor(score.overall_score), fontWeight: 800 }}
          />
        </Box>
      ))}
      {!items.length && <Typography variant="body2" sx={{ color: '#94a3b8' }}>{emptyText}</Typography>}
    </Box>
  );

  return (
    <Box sx={{ display: 'grid', gap: 3 }}>
      <Card sx={panelSx}>
        <CardContent>
          <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, justifyContent: 'space-between', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Signal size={24} color="#38bdf8" />
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 800 }}>Butterfly Analysis</Typography>
                  <InfoTip content="综合分析面板，汇总BFI评分、宏观信号和组合健康度指标。Top 3正负评分展示当前宏观环境下最适合/最不适合持仓的ETF。" title="Butterfly Analysis" />
                </Box>
                <Typography variant="body2" sx={{ color: '#94a3b8' }}>BFI scores, macro probabilities, and portfolio health context.</Typography>
              </Box>
            </Box>
            <Button
              variant="contained"
              onClick={() => void fetchAnalysis()}
              disabled={loading}
              startIcon={<RefreshCw size={16} className={loading ? 'animate-spin' : ''} />}
              sx={{ bgcolor: '#0f766e', '&:hover': { bgcolor: '#115e59' }, alignSelf: { xs: 'stretch', md: 'center' } }}
            >
              Refresh
            </Button>
          </Box>
        </CardContent>
      </Card>

      {loading && <Card sx={panelSx}><CardContent><Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box></CardContent></Card>}
      {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}

      {!loading && !error && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 3 }}>
            <Card sx={panelSx}>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <TrendingUp size={20} color="#22c55e" />
                  <Typography sx={{ color: '#f8fafc', fontWeight: 800 }}>Top Positive Scores</Typography>
                </Box>
                {scoreList(positiveScores, 'No positive BFI scores.')}
              </CardContent>
            </Card>

            <Card sx={panelSx}>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <TrendingDown size={20} color="#ef4444" />
                  <Typography sx={{ color: '#f8fafc', fontWeight: 800 }}>Top Negative Scores</Typography>
                </Box>
                {scoreList(negativeScores, 'No negative BFI scores.')}
              </CardContent>
            </Card>

            <Card sx={panelSx}>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <DollarSign size={20} color="#38bdf8" />
                  <Typography sx={{ color: '#f8fafc', fontWeight: 800 }}>Portfolio Health</Typography>
                </Box>
                <Box sx={{ display: 'grid', gap: 1.25 }}>
                  <Box sx={tileSx}>
                    <Typography variant="body2" sx={{ color: '#94a3b8' }}>Total Value</Typography>
                    <Typography sx={{ color: '#f8fafc', fontSize: 26, fontWeight: 800 }}>{health ? money(health.total_value) : '-'}</Typography>
                  </Box>
                  <Box sx={tileSx}>
                    <Typography variant="body2" sx={{ color: '#94a3b8' }}>Warnings</Typography>
                    <Typography sx={{ color: health?.warnings?.length ? '#f59e0b' : '#22c55e', fontWeight: 800 }}>{health?.warnings?.length ?? 0}</Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Box>

          <Card sx={panelSx}>
            <CardContent>
              <Typography sx={{ color: '#f8fafc', fontWeight: 800, mb: 2 }}>Latest Macro Signals</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                {compactSignals.map((signal) => (
                  <Box key={signal.id} sx={tileSx}>
                    <Typography sx={{ color: '#f8fafc', fontWeight: 800 }}>{formatFactor(signal.signal_type)}</Typography>
                    <Typography sx={{ color: '#cbd5e1', fontSize: 24, fontWeight: 800, mt: 1 }}>{probabilityPct(signal.probability)}</Typography>
                    <Typography variant="body2" sx={{ color: '#94a3b8', textTransform: 'capitalize' }}>{signal.trend} · {signal.source}</Typography>
                  </Box>
                ))}
                {!compactSignals.length && <Typography variant="body2" sx={{ color: '#94a3b8' }}>No macro signals returned.</Typography>}
              </Box>
            </CardContent>
          </Card>
        </>
      )}
    </Box>
  );
}
