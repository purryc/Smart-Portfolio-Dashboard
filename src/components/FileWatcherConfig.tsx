import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Folder, FolderOpen, RefreshCw, Save } from 'lucide-react';
import InfoTip from './InfoTip';
import { useLanguage } from '../i18n';

interface WatcherStatus {
  isActive: boolean;
  watchPaths: string[];
  defaultWatchPaths?: string[];
  processedFiles: Array<{
    file: string;
    lastProcessed: string;
  }>;
}

export default function FileWatcherConfig() {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState<WatcherStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [manualPath, setManualPath] = useState('');
  const [pathsText, setPathsText] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState(true);
  const [message, setMessage] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/watcher/status');
      const data = await response.json();
      setStatus(data);
      setPathsText((current) => current || (Array.isArray(data.watchPaths) ? data.watchPaths.join('\n') : ''));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to fetch watcher status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const interval = window.setInterval(() => void fetchStatus(), 5000);
    return () => window.clearInterval(interval);
  }, [fetchStatus]);

  const paths = useMemo(
    () => pathsText.split('\n').map((item) => item.trim()).filter(Boolean),
    [pathsText],
  );

  const chooseFolder = async () => {
    const folder = await window.dividendDashboard?.selectFolder();
    if (!folder) return;
    const next = Array.from(new Set([...paths, folder]));
    setPathsText(next.join('\n'));
    setManualPath(folder);
  };

  const savePaths = async () => {
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/watcher/paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watchPaths: paths }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to save folders.');
      setStatus(data);
      setMessage(language === 'zh' ? '监听文件夹已保存。' : 'Watched folders saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to save folders.');
    } finally {
      setSaving(false);
    }
  };

  const handleManualScan = async () => {
    if (!manualPath.trim()) {
      setMessage(language === 'zh' ? '请先选择或输入一个文件夹。' : 'Please choose or enter a folder path.');
      return;
    }

    setScanning(true);
    setMessage('');
    try {
      const response = await fetch('/api/watcher/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath: manualPath.trim() }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Scan failed.');
      setMessage(language === 'zh' ? `已处理 ${data.imported} 个文件。` : `Processed ${data.imported} file(s).`);
      await fetchStatus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Scan failed.');
    } finally {
      setScanning(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-700 bg-slate-800 p-5 text-slate-300">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
          <span className="text-sm">{language === 'zh' ? '正在读取导入设置...' : 'Loading import settings...'}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-3">
            <div className={`rounded-lg p-2 ${status?.isActive ? 'bg-emerald-400/10 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>
              <Folder className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-slate-50">{t('localImport')}</h3>
                <InfoTip
                  title={language === 'zh' ? '文件夹监听是什么？' : 'What is folder monitoring?'}
                  content={language === 'zh' ? '把 Wealthsimple 或银行 CSV/PDF 放进这些文件夹后，桌面 app 会自动识别并导入。你也可以用手动扫描立即处理一个文件夹。' : 'The desktop app watches these folders for Wealthsimple or bank CSV/PDF files and imports them automatically. Manual scan processes one folder immediately.'}
                />
              </div>
              <p className="mt-1 text-sm text-slate-400">
                {status?.isActive ? t('watcherActive') : t('watcherInactive')} · {paths.length} {language === 'zh' ? '个文件夹' : 'folder(s)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void chooseFolder()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-sky-400/40 bg-sky-400/10 px-3 py-2 text-sm font-bold text-sky-100 transition hover:bg-sky-400/20"
          >
            <FolderOpen className="h-4 w-4" />
            {t('chooseFolder')}
          </button>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <label className="text-sm font-bold text-slate-200">{t('monitoredFolders')}</label>
            <button
              type="button"
              onClick={() => setExpandedPaths((value) => !value)}
              className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-700 hover:text-slate-100"
              aria-label={expandedPaths ? 'Hide paths' : 'Show paths'}
            >
              {expandedPaths ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {expandedPaths && (
            <textarea
              value={pathsText}
              onChange={(event) => setPathsText(event.target.value)}
              rows={Math.max(4, paths.length + 1)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 outline-none transition focus:border-sky-400"
              placeholder="C:\\Users\\You\\Downloads"
            />
          )}
          <button
            type="button"
            onClick={() => void savePaths()}
            disabled={saving || !paths.length}
            className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:bg-slate-600 disabled:text-slate-300"
          >
            <Save className="h-4 w-4" />
            {saving ? (language === 'zh' ? '保存中...' : 'Saving...') : t('saveFolders')}
          </button>
        </div>

        {message && (
          <div className="mt-4 flex gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-50">
          <RefreshCw className="h-5 w-5 text-cyan-300" />
          {t('manualScan')}
        </h3>
        <p className="mt-2 text-sm text-slate-400">
          {language === 'zh' ? '选择一个已有文件夹，立即扫描里面的 statement。' : 'Choose an existing folder and scan its statements now.'}
        </p>

        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={manualPath}
            onChange={(event) => setManualPath(event.target.value)}
            placeholder="C:\\Users\\You\\Downloads"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={() => void handleManualScan()}
            disabled={scanning || !manualPath.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-500 disabled:bg-slate-600 disabled:text-slate-300"
          >
            <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? t('scanning') : t('scanImport')}
          </button>
        </div>

        {!!status?.processedFiles.length && (
          <div className="mt-5 border-t border-slate-700 pt-4">
            <h4 className="text-sm font-bold text-slate-200">{t('recentlyImported')}</h4>
            <div className="mt-3 space-y-2">
              {status.processedFiles.slice(0, 5).map((file) => (
                <div key={`${file.file}:${file.lastProcessed}`} className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                    <span className="truncate">{file.file}</span>
                  </div>
                  <p className="mt-1 text-slate-500">{new Date(file.lastProcessed).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
