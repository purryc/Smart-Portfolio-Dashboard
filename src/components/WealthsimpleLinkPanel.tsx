import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Lock, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import InfoTip from './InfoTip';
import { useLanguage } from '../i18n';

interface WealthsimpleSummary {
  syncState: { status: string; message: string | null; last_synced_at: number | null } | null;
  syncStates?: Array<{ id: string; status: string; message: string | null; last_synced_at: number | null }>;
  accounts: Array<{ owner?: string | null; name: string | null; net_liquidation_value: number | null }>;
  holdings: Array<{ owner?: string | null }>;
}

const ownerLabel = (owner: string, language: 'zh' | 'en') => {
  if (owner === 'spouse') return language === 'zh' ? '配偶' : 'Spouse';
  return language === 'zh' ? '我' : 'Me';
};

export default function WealthsimpleLinkPanel() {
  const { t, language } = useLanguage();
  const [summary, setSummary] = useState<WealthsimpleSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ owner: 'me', username: '', password: '', otp: '' });

  const fetchSummary = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/portfolio/summary');
      setSummary(await response.json());
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  const ownerRows = useMemo(() => {
    const rows = new Map<string, { owner: string; accounts: number; holdings: number; lastSync: number | null; message: string | null }>();
    for (const owner of ['me', 'spouse']) rows.set(owner, { owner, accounts: 0, holdings: 0, lastSync: null, message: null });
    for (const account of summary?.accounts || []) {
      const owner = account.owner || 'me';
      const row = rows.get(owner) || { owner, accounts: 0, holdings: 0, lastSync: null, message: null };
      row.accounts += 1;
      rows.set(owner, row);
    }
    for (const holding of summary?.holdings || []) {
      const owner = holding.owner || 'me';
      const row = rows.get(owner) || { owner, accounts: 0, holdings: 0, lastSync: null, message: null };
      row.holdings += 1;
      rows.set(owner, row);
    }
    for (const state of summary?.syncStates || []) {
      const row = rows.get(state.id) || { owner: state.id, accounts: 0, holdings: 0, lastSync: null, message: null };
      row.lastSync = state.last_synced_at;
      row.message = state.message;
      rows.set(state.id, row);
    }
    return Array.from(rows.values());
  }, [summary]);

  const login = async () => {
    setMessage('');
    const response = await fetch('/api/wealthsimple/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error || 'Login failed.');
      return;
    }
    setMessage(data.message || (language === 'zh' ? '登录已保存。' : 'Login saved.'));
    setForm({ ...form, password: '', otp: '' });
    void fetchSummary();
  };

  const sync = async () => {
    setIsSyncing(true);
    setMessage('');
    try {
      const response = await fetch('/api/wealthsimple/sync', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Sync failed.');
      setSummary(data.summary);
      setMessage(data.message || (language === 'zh' ? '同步完成。' : 'Sync completed.'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sync failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_1fr]">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-emerald-400/10 p-2 text-emerald-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-slate-50">{t('wealthsimpleLink')}</h3>
              <InfoTip
                title={language === 'zh' ? '为什么放在 Settings？' : 'Why is this in Settings?'}
                content={language === 'zh' ? '登录和 session 管理属于连接设置；真正的持仓和资产分析留在 Portfolio 页面，这样你日常看组合时不会被登录表单打断。' : 'Login and session management are connection settings. Holdings stay in Portfolio so the portfolio view remains focused.'}
              />
            </div>
            <p className="mt-1 text-sm text-slate-400">{t('wealthsimpleSubtitle')}</p>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <div>
            <label className="mb-2 block text-sm font-bold text-slate-200">{t('owner')}</label>
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-900 p-1">
              {['me', 'spouse'].map((owner) => (
                <button
                  key={owner}
                  type="button"
                  onClick={() => setForm({ ...form, owner })}
                  className={`rounded-md px-3 py-2 text-sm font-bold transition ${form.owner === owner ? 'bg-emerald-500/20 text-emerald-100' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`}
                >
                  {ownerLabel(owner, language)}
                </button>
              ))}
            </div>
          </div>
          <input value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder={t('email')} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-400" />
          <input value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} type="password" placeholder={t('password')} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-400" />
          <input value={form.otp} onChange={(event) => setForm({ ...form, otp: event.target.value })} placeholder={t('otp')} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-400" />
          <button type="button" onClick={() => void login()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-500">
            <Lock className="h-4 w-4" />
            {t('saveSession')}
          </button>
        </div>
      </section>

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-50">{t('systemStatus')}</h3>
            <p className="mt-1 text-sm text-slate-400">{isLoading ? (language === 'zh' ? '正在读取状态...' : 'Loading status...') : summary?.syncState?.message || (language === 'zh' ? '登录后可同步 Wealthsimple 持仓。' : 'Log in to sync Wealthsimple holdings.')}</p>
          </div>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={isSyncing}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-3 py-2 text-sm font-bold text-emerald-100 transition hover:bg-emerald-400/20 disabled:text-slate-400"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {t('syncNow')}
          </button>
        </div>

        {message && (
          <div className="mt-4 flex gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {ownerRows.map((row) => (
            <div key={row.owner} className="rounded-lg border border-slate-700 bg-slate-900 p-4">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-slate-800 p-2 text-slate-300">
                  <Users className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-100">{ownerLabel(row.owner, language)}</p>
                  <p className="text-xs text-slate-500">{row.accounts} accounts · {row.holdings} holdings</p>
                </div>
              </div>
              <p className="mt-3 text-sm text-slate-400">{row.lastSync ? new Date(row.lastSync).toLocaleString() : (language === 'zh' ? '尚未同步' : 'Not synced yet')}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
