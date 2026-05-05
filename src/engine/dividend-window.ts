import type { DividendEvent } from '../db';
import type { DividendWindow } from './types';

const ymd = (date: Date) => date.toISOString().slice(0, 10);
const isBusinessDay = (date: Date) => {
  const day = date.getDay();
  return day !== 0 && day !== 6;
};

export function subtractBusinessDays(dateInput: string, days: number): string {
  const date = new Date(`${dateInput}T00:00:00`);
  let remaining = days;
  while (remaining > 0) {
    date.setDate(date.getDate() - 1);
    if (isBusinessDay(date)) remaining -= 1;
  }
  return ymd(date);
}

export function dividendWindowStatus(open: string, close: string, today = ymd(new Date())): DividendWindow['status'] {
  if (today < open) return 'upcoming';
  if (today > close) return 'closed';
  return 'open';
}

export function buildDividendWindow(event: DividendEvent, shares = 0): DividendWindow {
  const estimatedAmount = shares > 0 ? Math.round(shares * event.amount * 100) / 100 : event.amount;
  const buyWindowOpen = subtractBusinessDays(event.ex_dividend_date, 3);
  return {
    ticker: event.ticker.toUpperCase(),
    ex_div_date: event.ex_dividend_date,
    record_date: event.record_date,
    payment_date: event.payment_date,
    estimated_amount: estimatedAmount,
    buy_window_open: buyWindowOpen,
    buy_window_close: event.ex_dividend_date,
    dividend_drop: event.amount,
    status: dividendWindowStatus(buyWindowOpen, event.ex_dividend_date),
  };
}

export function dividendWindowToRow(window: DividendWindow) {
  return {
    id: `${window.ticker}:${window.ex_div_date}:${window.payment_date || 'no-payment'}:${window.dividend_drop ?? 0}`,
    ticker: window.ticker,
    ex_div_date: window.ex_div_date,
    record_date: window.record_date,
    payment_date: window.payment_date,
    estimated_amount: window.estimated_amount,
    buy_window_open: window.buy_window_open,
    buy_window_close: window.buy_window_close,
    dividend_drop: window.dividend_drop,
    status: window.status,
  };
}
