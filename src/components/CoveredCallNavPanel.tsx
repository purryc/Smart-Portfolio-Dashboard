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
import { TrendingDown } from 'lucide-react';

type Verdict = 'DRIP recommended' | 'Take cash' | 'Consider selling';

interface CoveredCallNavReport {
  ticker: string;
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

export default function CoveredCallNavPanel() {
  const [reports, setReports] = useState<CoveredCallNavReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/v2/cc-nav');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to fetch NAV analysis.');
        setReports(Array.isArray(data.reports) ? data.reports : data.report ? [data.report] : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch NAV analysis.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  const sorted = useMemo(() => reports.slice().sort((a, b) => a.verdict.localeCompare(b.verdict) || b.current_market_value - a.current_market_value), [reports]);

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <TrendingDown size={22} color="#38bdf8" />
          <Box>
            <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>Covered Call NAV Analysis</Typography>
            <Typography variant="body2" sx={{ color: '#94a3b8' }}>Headline yield adjusted for estimated NAV erosion.</Typography>
          </Box>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}
        {!loading && !error && !sorted.length && <Alert severity="info">No covered-call ETF holdings found.</Alert>}

        {!loading && !error && sorted.length > 0 && (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  {['Ticker', 'Value', 'Headline', 'NAV erosion', 'Real yield', 'Total ann.', 'DRIP value', 'Cash', 'Verdict'].map((label) => (
                    <TableCell key={label} sx={{ color: '#94a3b8', borderColor, fontWeight: 700 }}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {sorted.map((report) => (
                  <TableRow key={report.ticker}>
                    <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 800 }}>{report.ticker}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.current_market_value)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{pct(report.headline_yield_pct)}</TableCell>
                    <TableCell sx={{ color: report.nav_erosion_annual_pct > 0 ? '#ef4444' : '#94a3b8', borderColor }}>{pct(report.nav_erosion_annual_pct)}</TableCell>
                    <TableCell sx={{ color: report.real_yield_pct >= 0 ? '#22c55e' : '#ef4444', borderColor, fontWeight: 700 }}>{pct(report.real_yield_pct)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{pct(report.total_return_annualized)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.drip_value)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(report.cash_taken_amount)}</TableCell>
                    <TableCell sx={{ borderColor }}>
                      <Chip
                        label={report.verdict}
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

