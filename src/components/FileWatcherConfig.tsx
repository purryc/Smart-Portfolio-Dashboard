import React, { useEffect, useState } from 'react';
import { Folder, RefreshCw, CheckCircle2, AlertCircle, Eye, EyeOff } from 'lucide-react';

interface WatcherStatus {
  isActive: boolean;
  watchPaths: string[];
  processedFiles: Array<{
    file: string;
    lastProcessed: string;
  }>;
}

export default function FileWatcherConfig() {
  const [status, setStatus] = useState<WatcherStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [manualPath, setManualPath] = useState('');
  const [scanning, setScanning] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState<boolean>(false);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const response = await fetch('/api/watcher/status');
        const data = await response.json();
        setStatus(data);
      } catch (error) {
        console.error('Failed to fetch watcher status:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchStatus();
    const interval = setInterval(fetchStatus, 5000); // 每5秒刷新一次
    return () => clearInterval(interval);
  }, []);

  const handleManualScan = async () => {
    if (!manualPath.trim()) {
      alert('Please enter a folder path');
      return;
    }

    setScanning(true);
    try {
      const response = await fetch('/api/watcher/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath: manualPath.trim() }),
      });

      const data = await response.json();
      if (data.success) {
        alert(`✅ Imported ${data.imported} statement(s)`);
        setManualPath('');
        // 刷新状态
        const statusResponse = await fetch('/api/watcher/status');
        setStatus(await statusResponse.json());
      } else {
        alert('❌ ' + (data.error || 'Scan failed'));
      }
    } catch (error) {
      alert('❌ Error: ' + String(error));
    } finally {
      setScanning(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
          <span className="text-sm text-slate-600">Loading watcher status...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Status Card */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className={`rounded-2xl p-3 ${status?.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                <Folder className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-500">Wealthsimple Statement Monitor</p>
                <h3 className="text-lg font-semibold text-slate-900">
                  {status?.isActive ? '🟢 Active' : '🔴 Inactive'}
                </h3>
              </div>
            </div>
            <p className="mt-4 text-sm text-slate-600">
              Automatically scans for new Wealthsimple statements and imports them into your dashboard.
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" />
          </div>
        </div>

        {/* Watch Paths */}
        <div className="mt-6 space-y-3 border-t border-slate-200 pt-6">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <span>📂 Monitored Folders</span>
            <button
              onClick={() => setExpandedPaths(!expandedPaths)}
              className="ml-auto rounded-lg bg-slate-100 p-1 hover:bg-slate-200"
            >
              {expandedPaths ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </h4>
          {expandedPaths && (
            <div className="space-y-2">
              {status?.watchPaths.map((path, idx) => (
                <div key={idx} className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-mono text-slate-600">
                  {path}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recently Processed */}
        {status?.processedFiles.length > 0 && (
          <div className="mt-6 space-y-3 border-t border-slate-200 pt-6">
            <h4 className="text-sm font-semibold text-slate-900">📋 Recently Imported</h4>
            <div className="space-y-2">
              {status.processedFiles.slice(0, 5).map((file, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-600">{file.file}</span>
                  <span className="text-slate-500">{new Date(file.lastProcessed).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Manual Scan Card */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <RefreshCw className="h-5 w-5" />
          Manual Scan
        </h3>
        <p className="mt-2 text-sm text-slate-600">
          Point to a folder with Wealthsimple statements to manually import them.
        </p>

        <div className="mt-4 space-y-4">
          <input
            type="text"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            placeholder="e.g., C:\\Users\YourName\Downloads\wealthsimple-statements"
            className="w-full rounded-xl border border-slate-300 px-4 py-2 text-sm focus:border-slate-900 focus:outline-none"
          />

          <button
            onClick={handleManualScan}
            disabled={scanning || !manualPath.trim()}
            className={`w-full rounded-xl px-4 py-3 font-semibold text-white transition ${
              scanning || !manualPath.trim()
                ? 'bg-slate-300 cursor-not-allowed'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            {scanning ? (
              <div className="flex items-center justify-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin" />
                Scanning...
              </div>
            ) : (
              'Scan & Import'
            )}
          </button>
        </div>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="flex gap-2 text-sm text-amber-900">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">💡 Tips:</p>
              <ul className="mt-1 space-y-1 text-xs">
                <li>• Download Wealthsimple statements to your Downloads folder</li>
                <li>• File watcher automatically detects new CSV/PDF files</li>
                <li>• Or use this form to scan a specific folder manually</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
