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
  TextField,
  Typography,
} from '@mui/material';
import { Target } from 'lucide-react';
import type { RebalanceItem, TargetAllocation } from '../engine/types';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const numberTextFieldSx = {
  width: 96,
  '& .MuiInputBase-root': { color: '#f8fafc', bgcolor: '#0f172a' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#64748b' },
  '& .Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#38bdf8' },
};

const actionColor = (action: RebalanceItem['action']) => {
  if (action === 'buy') return '#22c55e';
  if (action === 'sell') return '#ef4444';
  return '#94a3b8';
};

const statusFor = (item?: RebalanceItem) => {
  if (!item || item.action === 'hold') return 'on target';
  return item.action === 'sell' ? 'over' : 'under';
};

export default function AllocationPanel({ useV2 = false }: { useV2?: boolean }) {
  const [targets, setTargets] = useState<TargetAllocation[]>([]);
  const [rebalance, setRebalance] = useState<RebalanceItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingTicker, setSavingTicker] = useState('');
  const [error, setError] = useState('');

  const fetchAllocation = async () => {
    setLoading(true);
    setError('');
    try {
      const [targetsResponse, rebalanceResponse] = await Promise.all([
        fetch(useV2 ? '/api/v2/allocation/targets' : '/api/allocation/targets'),
        fetch(useV2 ? '/api/v2/allocation/rebalance' : '/api/allocation/rebalance'),
      ]);
      const [targetsData, rebalanceData] = await Promise.all([targetsResponse.json(), rebalanceResponse.json()]);
      if (!targetsResponse.ok) throw new Error(targetsData.error || 'Failed to fetch allocation targets.');
      if (!rebalanceResponse.ok) throw new Error(rebalanceData.error || 'Failed to fetch rebalance plan.');
      const nextTargets = Array.isArray(targetsData.targets) ? targetsData.targets : [];
      setTargets(nextTargets);
      setRebalance(Array.isArray(rebalanceData.rebalance) ? rebalanceData.rebalance : []);
      setDrafts(Object.fromEntries(nextTargets.map((target: TargetAllocation) => [target.ticker, String(target.target_pct)])));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch allocation data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAllocation();
  }, [useV2]);

  const rebalanceByTicker = useMemo(
    () => new Map(rebalance.map((item) => [item.ticker, item])),
    [rebalance],
  );

  const saveTarget = async (ticker: string) => {
    const target = targets.find((item) => item.ticker === ticker);
    const nextValue = Number(drafts[ticker]);
    if (!target || !Number.isFinite(nextValue) || nextValue === target.target_pct) return;

    setSavingTicker(ticker);
    setError('');
    try {
      const response = await fetch('/api/allocation/targets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...target, target_pct: nextValue }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to save target allocation.');
      await fetchAllocation();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save target allocation.');
    } finally {
      setSavingTicker('');
    }
  };

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <Target size={22} color="#38bdf8" />
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>Allocation Targets</Typography>
              <InfoTip content="目标配置与实际组合的对比。偏离超过阈值将触发BUY/SELL/HOLD信号。定期再平衡可以维持风险水平并利用税收亏损收割机会。" title="Allocation Targets" />
            </Box>
            <Typography variant="body2" sx={{ color: '#94a3b8' }}>Portfolio drift against target allocations.</Typography>
          </Box>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca', mb: 2 }}>{error}</Alert>}

        {!loading && !targets.length && !error && <Alert severity="info">No allocation targets configured</Alert>}

        {!loading && targets.length > 0 && (
          <>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    {['Ticker', 'Current %', 'Target %', 'Status'].map((label) => (
                      <TableCell key={label} sx={{ color: '#94a3b8', borderColor, fontWeight: 700 }}>{label}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {targets.map((target) => {
                    const plan = rebalanceByTicker.get(target.ticker);
                    const status = statusFor(plan);
                    return (
                      <TableRow key={target.ticker}>
                        <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 700 }}>
                          <TickerHoverCard
                            ticker={target.ticker}
                            variant="table"
                            snapshot={{
                              stage: status,
                              score: plan ? Math.abs(plan.drift_pct) : 0,
                              reasons: plan
                                ? [`Current ${plan.current_pct.toFixed(1)}% / Target ${plan.target_pct.toFixed(1)}% / Drift ${plan.drift_pct.toFixed(1)}%`]
                                : [`Target ${target.target_pct.toFixed(1)}%`],
                            }}
                          />
                        </TableCell>
                        <TableCell sx={{ color: '#cbd5e1', borderColor }}>{plan ? `${plan.current_pct.toFixed(1)}%` : '-'}</TableCell>
                        <TableCell sx={{ borderColor }}>
                          <TextField
                            size="small"
                            type="number"
                            value={drafts[target.ticker] ?? ''}
                            disabled={savingTicker === target.ticker}
                            onChange={(event) => setDrafts((prev) => ({ ...prev, [target.ticker]: event.target.value }))}
                            onBlur={() => void saveTarget(target.ticker)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.currentTarget.blur();
                              }
                            }}
                            inputProps={{ min: 0, max: 100, step: 0.1 }}
                            sx={numberTextFieldSx}
                          />
                        </TableCell>
                        <TableCell sx={{ borderColor }}>
                          <Chip
                            label={status}
                            size="small"
                            sx={{
                              bgcolor: status === 'on target' ? '#334155' : status === 'over' ? '#ef444422' : '#22c55e22',
                              color: status === 'on target' ? '#cbd5e1' : status === 'over' ? '#ef4444' : '#22c55e',
                              fontWeight: 700,
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>

            <Box sx={{ mt: 4 }}>
              <Typography variant="subtitle1" sx={{ color: '#f8fafc', fontWeight: 800, mb: 1.5 }}>Rebalance Plan</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                {rebalance.map((item) => (
                  <Box key={item.ticker} sx={{ border: `1px solid ${borderColor}`, borderRadius: 2, p: 2, bgcolor: '#0f172a' }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                      <TickerHoverCard
                        ticker={item.ticker}
                        variant="table"
                        snapshot={{
                          stage: item.action,
                          score: Math.abs(item.drift_pct),
                          reasons: [`Drift ${item.drift_pct.toFixed(1)}% / Target ${item.target_pct.toFixed(1)}%`],
                        }}
                      />
                      <Chip label={item.action} size="small" sx={{ bgcolor: `${actionColor(item.action)}22`, color: actionColor(item.action), fontWeight: 700, textTransform: 'capitalize' }} />
                    </Box>
                    <Typography variant="body2" sx={{ color: '#94a3b8', mt: 1 }}>
                      Drift {item.drift_pct.toFixed(1)}% · Target {item.target_pct.toFixed(1)}%
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          </>
        )}
      </CardContent>
    </Card>
  );
}
