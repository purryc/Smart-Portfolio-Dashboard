import React from 'react';
import { Tooltip, IconButton, Typography, Box } from '@mui/material';
import CircleHelp from 'lucide-react/dist/esm/icons/circle-help';

interface InfoTipProps {
  content: string | React.ReactNode;
  title?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

export default function InfoTip({ content, title, placement = 'right' }: InfoTipProps) {
  return (
    <Tooltip
      title={
        <Box sx={{ p: 1, maxWidth: 320 }}>
          {title && (
            <Typography variant="subtitle2" sx={{ color: '#e2e8f0', fontWeight: 600, mb: 0.5 }}>
              {title}
            </Typography>
          )}
          <Typography variant="body2" sx={{ color: '#cbd5e1', lineHeight: 1.5 }}>
            {content}
          </Typography>
        </Box>
      }
      placement={placement}
      arrow
      slotProps={{
        tooltip: {
          sx: {
            bgcolor: '#1e293b',
            border: '1px solid #334155',
            borderRadius: 1,
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          },
        },
        arrow: {
          sx: { color: '#1e293b' },
        },
      }}
    >
      <IconButton size="small" sx={{ color: '#64748b', '&:hover': { color: '#94a3b8' }, p: 0.5 }}>
        <CircleHelp size={16} />
      </IconButton>
    </Tooltip>
  );
}
