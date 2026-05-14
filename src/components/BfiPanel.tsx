import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Drawer,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { Signal, X } from 'lucide-react';
import type { BfiScore } from '../engine/types';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const scoreColor = (score: number) => {
  if (score > 0.25) return '#22c55e';
  if (score < -0.25) return '#ef4444';
  return '#94a3b8';
};

const pct = (value: number) => `${Math.round(value * 100)}%`;

export default function BfiPanel({ useV2 = false }: { useV2?: boolean }) {
  const [scores, setScores] = useState<BfiScore[]>([]);
  const [selected, setSelected] = useState<BfiScore | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(useV2 ? '/api/v2/bfi/scores' : '/api/bfi/scores');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to fetch BFI scores.');
        setScores(Array.isArray(data.scores) ? data.scores : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch BFI scores.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [useV2]);

  const sortedScores = useMemo(
    () => scores.slice().sort((a, b) => b.overall_score - a.overall_score || a.ticker.localeCompare(b.ticker)),
    [scores],
  );

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <Signal size={22} color="#38bdf8" />
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>BFI Scores</Typography>
              <InfoTip content="BFI蝴蝶效应指数衡量每只ETF对22个宏观经济因子的敏感度。评分范围从-10（看空）到+10（看多），基于286个系数的敏感度矩阵计算得出。评分越高表示该ETF在当前宏观环境下预期表现越好。" title="BFI Scores" />
            </Box>
            <Typography variant="body2" sx={{ color: '#94a3b8' }}>Butterfly factor impact by holding and watchlist ticker.</Typography>
          </Box>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}
        {!loading && !error && !sortedScores.length && <Alert severity="info">No BFI scores computed</Alert>}

        {!loading && !error && sortedScores.length > 0 && (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  {['Ticker', 'Overall Score', '# Factors'].map((label) => (
                    <TableCell key={label} sx={{ color: '#94a3b8', borderColor, fontWeight: 700 }}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {sortedScores.map((score) => (
                  <TableRow
                    hover
                    key={score.ticker}
                    onClick={() => setSelected(score)}
                    sx={{ cursor: 'pointer', '&:hover': { bgcolor: '#273449' } }}
                  >
                    <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 700 }}>
                      <TickerHoverCard
                        ticker={score.ticker}
                        variant="table"
                        snapshot={{
                          stage: 'BFI',
                          score: score.overall_score,
                          reasons: [`Overall BFI score ${score.overall_score.toFixed(2)} across ${score.breakdown?.length ?? 0} factors.`],
                        }}
                      />
                    </TableCell>
                    <TableCell sx={{ borderColor }}>
                      <Chip
                        label={score.overall_score.toFixed(2)}
                        size="small"
                        sx={{ bgcolor: `${scoreColor(score.overall_score)}22`, color: scoreColor(score.overall_score), fontWeight: 700 }}
                      />
                    </TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{score.breakdown?.length ?? 0}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </CardContent>

      <Drawer
        anchor="right"
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        PaperProps={{ sx: { width: { xs: '100%', sm: 520 }, bgcolor: '#0f172a', color: '#e2e8f0', borderLeft: `1px solid ${borderColor}` } }}
      >
        {selected && (
          <Box sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 2 }}>
              <Box>
                <TickerHoverCard
                  ticker={selected.ticker}
                  variant="table"
                  snapshot={{
                    stage: 'BFI',
                    score: selected.overall_score,
                    reasons: [`Overall BFI score ${selected.overall_score.toFixed(2)} across ${selected.breakdown?.length ?? 0} factors.`],
                  }}
                />
                <Typography variant="body2" sx={{ color: '#94a3b8' }}>Factor-by-factor BFI breakdown</Typography>
              </Box>
              <IconButton onClick={() => setSelected(null)} sx={{ color: '#cbd5e1' }}><X size={18} /></IconButton>
            </Box>
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              {selected.breakdown.map((item) => (
                <Box key={item.factor} sx={{ border: `1px solid ${borderColor}`, borderRadius: 2, p: 2, bgcolor: '#1e293b' }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mb: 1 }}>
                    <Typography sx={{ color: '#f8fafc', fontWeight: 700 }}>{item.factor.replace(/_/g, ' ')}</Typography>
                    <Typography sx={{ color: scoreColor(item.contribution), fontWeight: 800 }}>{item.contribution.toFixed(4)}</Typography>
                  </Box>
                  <Typography variant="body2" sx={{ color: '#cbd5e1' }}>
                    Probability {pct(item.probability)} · Coefficient {item.coefficient}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#94a3b8', mt: 1 }}>{item.rationale}</Typography>
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </Drawer>
    </Card>
  );
}
