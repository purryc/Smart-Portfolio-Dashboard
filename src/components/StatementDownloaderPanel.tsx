import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, ExternalLink, FolderOpen, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import InfoTip from './InfoTip';
import { useLanguage } from '../i18n';
import type { StatementDownloadEvent, StatementProvider } from '../electron';

type KnownFolder = {
  id: string;
  label: string;
  path: string;
  kind: string;
  importFlow: string;
};

type DownloaderConfigResponse = {
  config?: {
    destinationFolder?: string;
    lastUpdatedAt?: string;
  };
  knownFolders?: KnownFolder[];
};

type ImportResult = {
  label: string;
  ok: boolean;
  summary: string;
};

const providerCopy = {
  wealthsimple: {
    zh: '打开 Wealthsimple Documents',
    en: 'Open Wealthsimple Documents',
  },
  td: {
    zh: '打开 TD EasyWeb Statements',
    en: 'Open TD EasyWeb Statements',
  },
} satisfies Record<StatementProvider, { zh: string; en: string }>;

const shortPath = (value: string) => {
  if (value.length <= 72) return value;
  return `...${value.slice(-69)}`;
};

const formatBytes = (value?: number) => {
  const bytes = Number(value || 0);
  if (bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
};

export default function StatementDownloaderPanel() {
  const { language } = useLanguage();
  const [folder, setFolder] = useState('');
  const [knownFolders, setKnownFolders] = useState<KnownFolder[]>([]);
  const [downloads, setDownloads] = useState<StatementDownloadEvent[]>([]);
  const [importResults, setImportResults] = useState<ImportResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState<StatementProvider | ''>('');
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState('');

  const copy = language === 'zh'
    ? {
      title: 'Statements 自动下载',
      subtitle: '打开官方网页，你自己登录和过 2FA；GET RICH 只负责把下载文件保存到指定文件夹并触发导入。',
      helpTitle: '为什么不保存密码？',
      help: '银行和券商登录有 2FA、设备信任和风控。这里采用安全半自动：你控制登录，App 控制下载目录、重复提示和导入。',
      destination: '下载保存到',
      choose: '选择文件夹',
      save: '保存路径',
      saving: '保存中...',
      quickFolders: '常用 finance 文件夹',
      scan: '扫描并导入这个文件夹',
      scanning: '扫描中...',
      downloads: '本次下载',
      noDownloads: '还没有捕捉到下载。打开 portal 后，在网页里点 statement 下载即可。',
      duplicate: '内容重复',
      safe: '不保存密码，不绕过 2FA，不自动下买卖决定。',
      desktopOnly: '下载窗口需要在 Electron 桌面版里使用。',
    }
    : {
      title: 'Statement Downloader',
      subtitle: 'Open the official site, log in and pass 2FA yourself; GET RICH only controls the download folder and import trigger.',
      helpTitle: 'Why not store passwords?',
      help: 'Bank and brokerage logins use 2FA, trusted devices, and fraud controls. This is safe semi-automation: you control login; the app controls destination, duplicate hints, and imports.',
      destination: 'Save downloads to',
      choose: 'Choose Folder',
      save: 'Save Path',
      saving: 'Saving...',
      quickFolders: 'Common finance folders',
      scan: 'Scan & Import This Folder',
      scanning: 'Scanning...',
      downloads: 'Downloads this session',
      noDownloads: 'No downloads captured yet. Open a portal and download statements from the site.',
      duplicate: 'Duplicate content',
      safe: 'No password storage, no 2FA bypass, no trade decisions.',
      desktopOnly: 'Statement portal windows require the Electron desktop app.',
    };

  const completedDownloads = useMemo(
    () => downloads.filter((item) => item.status === 'completed'),
    [downloads],
  );

  const fetchConfig = useCallback(async () => {
    try {
      const response = await fetch('/api/statement-downloader/config');
      const data = await response.json() as DownloaderConfigResponse;
      if (!response.ok) throw new Error((data as { error?: string }).error || 'Failed to load downloader config.');
      setFolder(data.config?.destinationFolder || '');
      setKnownFolders(data.knownFolders || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to load downloader config.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchConfig();
  }, [fetchConfig]);

  useEffect(() => {
    const unsubscribe = window.dividendDashboard?.onStatementDownload?.((event) => {
      setDownloads((current) => [
        event,
        ...current.filter((item) => item.savePath !== event.savePath || item.status === 'completed'),
      ].slice(0, 12));
    });
    return () => unsubscribe?.();
  }, []);

  const saveFolder = async (nextFolder = folder) => {
    const destinationFolder = nextFolder.trim();
    if (!destinationFolder) {
      setMessage(language === 'zh' ? '请先选择下载文件夹。' : 'Choose a download folder first.');
      return false;
    }
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/statement-downloader/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destinationFolder }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to save downloader config.');
      setFolder(data.config?.destinationFolder || destinationFolder);
      setKnownFolders(data.knownFolders || knownFolders);
      setMessage(language === 'zh' ? '下载路径已保存。' : 'Download path saved.');
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to save downloader config.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const chooseFolder = async () => {
    const selected = await window.dividendDashboard?.selectFolder();
    if (!selected) return;
    setFolder(selected);
    await saveFolder(selected);
  };

  const openPortal = async (provider: StatementProvider) => {
    const destinationFolder = folder.trim();
    if (!destinationFolder) {
      setMessage(language === 'zh' ? '请先选择下载文件夹。' : 'Choose a download folder first.');
      return;
    }
    if (!window.dividendDashboard?.openStatementPortal) {
      setMessage(copy.desktopOnly);
      return;
    }
    setOpening(provider);
    setMessage('');
    try {
      const saved = await saveFolder(destinationFolder);
      if (!saved) return;
      const result = await window.dividendDashboard.openStatementPortal({ provider, destinationFolder });
      if (!result.ok) throw new Error(result.error || 'Failed to open statement portal.');
      setMessage(language === 'zh'
        ? '下载窗口已打开。登录后在官网里下载 statement，文件会保存到这里。'
        : 'Portal opened. Log in and download statements; files will be saved here.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to open statement portal.');
    } finally {
      setOpening('');
    }
  };

  const postImport = async (label: string, url: string, body: Record<string, unknown>): Promise<ImportResult> => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) {
        throw new Error(data.error || `${label} failed.`);
      }
      const summary = [
        data.imported !== undefined ? `imported ${data.imported}` : null,
        data.importedSpending !== undefined ? `spending ${data.importedSpending}` : null,
        data.importedIncome !== undefined ? `income ${data.importedIncome}` : null,
        data.dividendRows !== undefined ? `dividend rows ${data.dividendRows}` : null,
        data.scannedFiles !== undefined ? `scanned ${data.scannedFiles}` : null,
      ].filter(Boolean).join(', ') || 'completed';
      return { label, ok: true, summary };
    } catch (error) {
      return { label, ok: false, summary: error instanceof Error ? error.message : `${label} failed.` };
    }
  };

  const scanAndImport = async () => {
    const destinationFolder = folder.trim();
    if (!destinationFolder) {
      setMessage(language === 'zh' ? '请先选择下载文件夹。' : 'Choose a download folder first.');
      return;
    }
    setScanning(true);
    setImportResults([]);
    setMessage('');
    try {
      const results = await Promise.all([
        postImport('Watcher scan', '/api/watcher/scan', { folderPath: destinationFolder }),
        postImport('Dividend statements', '/api/dividend/statements/load', { rebuild: false }),
        postImport('Spending statements', '/api/spending/load', { accountType: 'all', rebuild: false }),
      ]);
      setImportResults(results);
      setMessage(language === 'zh' ? '扫描完成。查看下面的导入结果。' : 'Scan complete. See import results below.');
    } finally {
      setScanning(false);
    }
  };

  if (loading) {
    return (
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5 text-slate-300">
        <RefreshCw className="inline h-4 w-4 animate-spin" /> {language === 'zh' ? '正在读取下载设置...' : 'Loading downloader settings...'}
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-amber-300/10 p-2 text-amber-200">
            <Download className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-slate-50">{copy.title}</h3>
              <InfoTip title={copy.helpTitle} content={copy.help} />
            </div>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">{copy.subtitle}</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-100">
          <ShieldCheck className="h-4 w-4" />
          {copy.safe}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-bold text-slate-200">{copy.destination}</label>
            <div className="flex flex-col gap-2 md:flex-row">
              <input
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-amber-300"
                placeholder="F:\\MyFinanceTool\\FinanceData\\..."
              />
              <button
                type="button"
                onClick={() => void chooseFolder()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-sky-400/40 bg-sky-400/10 px-3 py-2 text-sm font-bold text-sky-100 transition hover:bg-sky-400/20"
              >
                <FolderOpen className="h-4 w-4" />
                {copy.choose}
              </button>
              <button
                type="button"
                onClick={() => void saveFolder()}
                disabled={saving || !folder.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:bg-slate-600 disabled:text-slate-300"
              >
                <Save className="h-4 w-4" />
                {saving ? copy.saving : copy.save}
              </button>
            </div>
          </div>

          {!!knownFolders.length && (
            <div>
              <p className="mb-2 text-sm font-bold text-slate-200">{copy.quickFolders}</p>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {knownFolders.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setFolder(item.path);
                      void saveFolder(item.path);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left transition hover:border-amber-300/60 hover:bg-slate-900/80"
                  >
                    <p className="text-sm font-bold text-slate-100">{item.label}</p>
                    <p className="mt-1 truncate font-mono text-[11px] text-slate-500">{shortPath(item.path)}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(['wealthsimple', 'td'] as StatementProvider[]).map((provider) => (
              <button
                key={provider}
                type="button"
                onClick={() => void openPortal(provider)}
                disabled={opening === provider || !folder.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-300 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-200 disabled:bg-slate-700 disabled:text-slate-400"
              >
                {opening === provider ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                {providerCopy[provider][language]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void scanAndImport()}
              disabled={scanning || !folder.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 text-sm font-black text-white transition hover:bg-cyan-500 disabled:bg-slate-700 disabled:text-slate-400"
            >
              <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? copy.scanning : copy.scan}
            </button>
          </div>

          {message && (
            <div className="flex gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {!!importResults.length && (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {importResults.map((result) => (
                <div key={result.label} className={`rounded-lg border px-3 py-2 text-sm ${result.ok ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100' : 'border-rose-400/30 bg-rose-400/10 text-rose-100'}`}>
                  <div className="flex items-center gap-2 font-bold">
                    {result.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                    {result.label}
                  </div>
                  <p className="mt-1 text-xs opacity-80">{result.summary}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-slate-100">{copy.downloads}</h4>
            <span className="rounded-full bg-slate-800 px-2 py-1 text-xs text-slate-400">{completedDownloads.length}</span>
          </div>
          <div className="mt-3 space-y-2">
            {!downloads.length && (
              <p className="text-sm leading-6 text-slate-500">{copy.noDownloads}</p>
            )}
            {downloads.map((item, index) => (
              <div key={`${item.savePath || item.fileName}-${index}`} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate font-bold text-slate-200">{item.fileName || 'statement'}</p>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 font-bold ${
                    item.status === 'completed'
                      ? 'bg-emerald-400/15 text-emerald-200'
                      : item.status === 'failed' || item.status === 'interrupted'
                        ? 'bg-rose-400/15 text-rose-200'
                        : 'bg-sky-400/15 text-sky-200'
                  }`}>
                    {item.status || 'download'}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-slate-500">{item.savePath}</p>
                <div className="mt-2 flex items-center justify-between gap-2 text-slate-500">
                  <span>{item.provider}</span>
                  <span>{formatBytes(item.receivedBytes || item.totalBytes)}</span>
                </div>
                {item.duplicate && (
                  <p className="mt-2 rounded bg-amber-300/10 px-2 py-1 text-amber-100">
                    {copy.duplicate}: {shortPath(item.duplicateOf || '')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
