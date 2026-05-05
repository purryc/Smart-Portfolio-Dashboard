import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Typography } from '@mui/material';
import { RefreshCw, Signal, TrendingDown, TrendingUp } from 'lucide-react';
import type { MacroSignal } from '../engine/types';
import InfoTip from './InfoTip';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const formatFactor = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const normalizedProbability = (value: number) => (value > 1 ? value / 100 : value);
const probabilityPct = (value: number) => `${Math.round((value > 1 ? value : value * 100))}%`;

const trendIcon = (trend: MacroSignal['trend']) => {
  if (trend === 'up') return <TrendingUp size={18} color="#22c55e" />;
  if (trend === 'down') return <TrendingDown size={18} color="#ef4444" />;
  return <Signal size={18} color="#94a3b8" />;
};

export default function MacroPanel() {
  const [signals, setSignals] = useState<MacroSignal[]>([]);
  const [generatedAt, setGeneratedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');

  const fetchSignals = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/macro/signals');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch macro signals.');
      setSignals(Array.isArray(data.signals) ? data.signals : []);
      setGeneratedAt(data.generatedAt || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch macro signals.');
    } finally {
      setLoading(false);
    }
  };

  const syncSignals = async () => {
    setSyncing(true);
    setError('');
    try {
      const response = await fetch('/api/macro/sync', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to refresh macro signals.');
      setSignals(Array.isArray(data.signals) ? data.signals : []);
      setGeneratedAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh macro signals.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void fetchSignals();
  }, []);

  const sortedSignals = useMemo(
    () => signals.slice().sort((a, b) => Math.abs(0.5 - normalizedProbability(b.probability)) - Math.abs(0.5 - normalizedProbability(a.probability))),
    [signals],
  );

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, justifyContent: 'space-between', gap: 2, mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Signal size={22} color="#38bdf8" />
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>Macro Signals</Typography>
                <InfoTip content="从Polymarket预测市场获取的22个宏观经济指标。每个信号显示市场隐含的事件发生概率。概率偏离0.5越多，说明市场对该方向的预期越强烈。这些概率直接输入BFI引擎计算评分。" title="Macro Signals" />
              </Box>
              <Typography variant="body2" sx={{ color: '#94a3b8' }}>
                {generatedAt ? `Generated ${new Date(generatedAt).toLocaleString()}` : 'Current probability matrix'}
              </Typography>
            </Box>
          </Box>
          <Button
            variant="contained"
            onClick={() => void syncSignals()}
            disabled={syncing}
            startIcon={<RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />}
            sx={{ bgcolor: '#0f766e', '&:hover': { bgcolor: '#115e59' }, alignSelf: { xs: 'stretch', md: 'center' } }}
          >
            Refresh
          </Button>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca', mb: 2 }}>{error}</Alert>}

        {!loading && !error && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))', xl: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
            {sortedSignals.map((signal) => (
              <Box key={signal.id} sx={{ border: `1px solid ${borderColor}`, borderRadius: 2, p: 2, bgcolor: '#0f172a' }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2 }}>
                  <Typography sx={{ color: '#f8fafc', fontWeight: 800 }}>{formatFactor(signal.signal_type)}</Typography>
                  {trendIcon(signal.trend)}
                </Box>
                <Typography sx={{ color: '#f8fafc', fontSize: 30, fontWeight: 800, mt: 2 }}>{probabilityPct(signal.probability)}</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mt: 2 }}>
                  <Chip label={signal.trend} size="small" sx={{ bgcolor: '#334155', color: '#e2e8f0', textTransform: 'capitalize' }} />
                  <Typography variant="body2" sx={{ color: '#94a3b8' }}>{signal.source}</Typography>
                </Box>
              </Box>
            ))}
            {!sortedSignals.length && <Alert severity="info">No macro signals available</Alert>}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
