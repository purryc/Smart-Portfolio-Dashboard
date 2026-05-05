import React, { useEffect, useState } from 'react';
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
import { Calendar } from 'lucide-react';
import type { DividendWindow } from '../engine/types';
import InfoTip from './InfoTip';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const statusColor = (status: DividendWindow['status']) => {
  if (status === 'open') return '#22c55e';
  if (status === 'closed') return '#ef4444';
  return '#f59e0b';
};

const money = (value: number | null) => value === null || value === undefined
  ? '-'
  : new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(value);

const dateText = (value: string | null) => value || '-';

export default function DividendWindowPanel() {
  const [windows, setWindows] = useState<DividendWindow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/dividend/windows');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to fetch dividend windows.');
        setWindows(Array.isArray(data.windows) ? data.windows : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch dividend windows.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <Calendar size={22} color="#38bdf8" />
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>Dividend Windows</Typography>
              <InfoTip content="买入窗口在除息日前3个工作日打开。在窗口期内买入可以捕获即将发放的分红。状态说明：Open=窗口打开可买入，Closed=已过除息日，Upcoming=窗口即将打开。" title="Dividend Windows" />
            </Box>
            <Typography variant="body2" sx={{ color: '#94a3b8' }}>Ex-dividend timing and buy-window status.</Typography>
          </Box>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}
        {!loading && !error && !windows.length && <Alert severity="info">No dividend windows</Alert>}

        {!loading && !error && windows.length > 0 && (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  {['Ticker', 'Ex-Div Date', 'Record Date', 'Pay Date', 'Est Amount', 'Buy Window'].map((label) => (
                    <TableCell key={label} sx={{ color: '#94a3b8', borderColor, fontWeight: 700 }}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {windows.map((window) => (
                  <TableRow key={`${window.ticker}-${window.ex_div_date}`}>
                    <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 700 }}>{window.ticker}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.ex_div_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.record_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.payment_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(window.estimated_amount)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        <Chip
                          label={window.status}
                          size="small"
                          sx={{ alignSelf: 'flex-start', bgcolor: `${statusColor(window.status)}22`, color: statusColor(window.status), fontWeight: 700, textTransform: 'capitalize' }}
                        />
                        <Typography variant="caption" sx={{ color: '#94a3b8' }}>{window.buy_window_open} to {window.buy_window_close}</Typography>
                      </Box>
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
