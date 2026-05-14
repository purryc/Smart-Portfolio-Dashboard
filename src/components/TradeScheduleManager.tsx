import React, { useEffect, useState } from 'react';
import { Plus, Trash2, CheckCircle2, Calendar, RefreshCw } from 'lucide-react';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';

interface TradeSchedule {
  id: string;
  ticker: string;
  action: 'BUY' | 'SELL';
  planned_date: string;
  quantity: number;
  target_price: number | null;
  notes: string | null;
  google_calendar_event_id: string | null;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  created_at: number;
  updated_at: number;
}

interface TradeScheduleProps {
  isCalendarAuthed?: boolean;
}

export default function TradeScheduleManager({ isCalendarAuthed = false }: TradeScheduleProps) {
  const [schedules, setSchedules] = useState<TradeSchedule[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [formData, setFormData] = useState({
    ticker: '',
    action: 'BUY' as 'BUY' | 'SELL',
    plannedDate: new Date().toISOString().split('T')[0],
    quantity: 1,
    targetPrice: '',
    notes: '',
    syncToCalendar: isCalendarAuthed,
  });

  useEffect(() => {
    fetchSchedules();
  }, []);

  const fetchSchedules = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/trade-schedules');
      const data = await response.json();
      if (response.ok) {
        setSchedules(data.schedules || []);
        setError('');
      } else {
        setError(data.error || 'Failed to fetch schedules');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch schedules');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.ticker || !formData.plannedDate || formData.quantity < 1) {
      setError('Please fill in all required fields');
      return;
    }

    try {
      setLoading(true);
      const response = await fetch('/api/trade-schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: formData.ticker.toUpperCase(),
          action: formData.action,
          plannedDate: formData.plannedDate,
          quantity: formData.quantity,
          targetPrice: formData.targetPrice ? parseFloat(formData.targetPrice) : null,
          notes: formData.notes || null,
          syncToCalendar: formData.syncToCalendar && isCalendarAuthed,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setError('');
        setFormData({
          ticker: '',
          action: 'BUY',
          plannedDate: new Date().toISOString().split('T')[0],
          quantity: 1,
          targetPrice: '',
          notes: '',
          syncToCalendar: isCalendarAuthed,
        });
        setShowForm(false);
        fetchSchedules();
      } else {
        setError(data.error || 'Failed to create schedule');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create schedule');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this trade schedule?')) return;

    try {
      const response = await fetch(`/api/trade-schedules/${id}`, { method: 'DELETE' });

      if (response.ok) {
        setError('');
        fetchSchedules();
      } else {
        const data = await response.json();
        setError(data.error || 'Failed to delete schedule');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete schedule');
    }
  };

  const handleStatusChange = async (id: string, newStatus: 'PENDING' | 'COMPLETED' | 'CANCELLED') => {
    try {
      const response = await fetch(`/api/trade-schedules/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });

      if (response.ok) {
        setError('');
        fetchSchedules();
      } else {
        const data = await response.json();
        setError(data.error || 'Failed to update status');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const formatDate = (date: string) => {
    return new Date(date).toLocaleDateString('en-CA', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const getDaysUntil = (date: string) => {
    const now = new Date();
    const target = new Date(date);
    const diff = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-semibold text-slate-900">Trade Planning Schedule</h3>
          <InfoTip content="在指定日期执行定时交易。交易可以同步到Google日历。已计划的交易会计入现金流预测。" title="Trade Planning Schedule" />
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="inline-flex gap-2 rounded-2xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          New Plan
        </button>
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {showForm && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Ticker *</label>
                <input
                  type="text"
                  value={formData.ticker}
                  onChange={(e) => setFormData({ ...formData, ticker: e.target.value })}
                  placeholder="XDIV"
                  className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Action *</label>
                <select
                  value={formData.action}
                  onChange={(e) => setFormData({ ...formData, action: e.target.value as 'BUY' | 'SELL' })}
                  className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Planned Date *</label>
                <input
                  type="date"
                  value={formData.plannedDate}
                  onChange={(e) => setFormData({ ...formData, plannedDate: e.target.value })}
                  className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Quantity *</label>
                <input
                  type="number"
                  min="1"
                  value={formData.quantity}
                  onChange={(e) => setFormData({ ...formData, quantity: parseInt(e.target.value) || 1 })}
                  className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Target Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.targetPrice}
                  onChange={(e) => setFormData({ ...formData, targetPrice: e.target.value })}
                  placeholder="Optional"
                  className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                />
              </div>

              <div className="flex items-end">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={formData.syncToCalendar && isCalendarAuthed}
                    onChange={(e) => setFormData({ ...formData, syncToCalendar: e.target.checked })}
                    disabled={!isCalendarAuthed}
                    className="rounded border-slate-300"
                  />
                  <span className="text-sm font-medium text-slate-700">
                    {isCalendarAuthed ? 'Sync to Calendar' : 'Auth Calendar First'}
                  </span>
                </label>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Notes</label>
              <textarea
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Optional notes or reason for this trade"
                rows={2}
                className="w-full rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-2xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:bg-slate-400"
              >
                {loading ? 'Creating...' : 'Create Plan'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex-1 rounded-2xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {schedules.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="min-w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-6 py-4 font-medium">Date</th>
                <th className="px-6 py-4 font-medium">Action</th>
                <th className="px-6 py-4 font-medium">Ticker</th>
                <th className="px-6 py-4 font-medium">Qty</th>
                <th className="px-6 py-4 font-medium">Target Price</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium">Calendar</th>
                <th className="px-6 py-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schedules
                .sort((a, b) => new Date(a.planned_date).getTime() - new Date(b.planned_date).getTime())
                .map((schedule) => (
                  <tr key={schedule.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-6 py-4">{formatDate(schedule.planned_date)}</td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                          schedule.action === 'BUY'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {schedule.action}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <TickerHoverCard
                        ticker={schedule.ticker}
                        variant="table"
                        snapshot={{
                          stage: schedule.action,
                          reasons: [`${schedule.action} ${schedule.quantity} on ${formatDate(schedule.planned_date)}`],
                        }}
                      />
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">{schedule.quantity}</td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {schedule.target_price ? `$${schedule.target_price.toFixed(2)}` : '-'}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <select
                        value={schedule.status}
                        onChange={(e) =>
                          handleStatusChange(
                            schedule.id,
                            e.target.value as 'PENDING' | 'COMPLETED' | 'CANCELLED'
                          )
                        }
                        className={`rounded-full px-3 py-1 text-xs font-semibold outline-none ${
                          schedule.status === 'PENDING'
                            ? 'bg-yellow-100 text-yellow-700'
                            : schedule.status === 'COMPLETED'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <option value="PENDING">Pending</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {schedule.google_calendar_event_id ? (
                        <span className="inline-flex gap-1 rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-700">
                          <Calendar className="h-3 w-3" />
                          Synced
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => handleDelete(schedule.id)}
                        className="inline-flex gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600 transition hover:bg-rose-100 hover:text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center">
          <Calendar className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-4 text-lg font-semibold text-slate-900">No trade plans yet</h3>
          <p className="mt-2 text-sm text-slate-500">Create your first trade plan to start planning your investments</p>
        </div>
      )}
    </div>
  );
}
