import React from 'react';
import { Database, Folder, Link2, Settings } from 'lucide-react';
import FileWatcherConfig from './FileWatcherConfig';
import WealthsimpleLinkPanel from './WealthsimpleLinkPanel';
import StatementDownloaderPanel from './StatementDownloaderPanel';
import InfoTip from './InfoTip';
import { useLanguage } from '../i18n';

export default function SettingsPanel() {
  const { t, language } = useLanguage();

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-sky-400/10 p-2 text-sky-300">
            <Settings className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-50">{t('settingsTitle')}</h2>
              <InfoTip
                title={language === 'zh' ? '设置页放什么？' : 'What belongs here?'}
                content={language === 'zh' ? '凡是“连接数据源、选择文件夹、导入文档、登录外部账户”的事都放这里；分析和看持仓留在其他页面。' : 'Data connections, folder choices, imports, and external logins live here. Analysis and portfolio reading stay on their own pages.'}
              />
            </div>
            <p className="mt-1 text-sm text-slate-400">{t('settingsSubtitle')}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <SummaryTile icon={Folder} title={t('localImport')} body={language === 'zh' ? 'CSV/PDF statement 与本地文件夹' : 'CSV/PDF statements and local folders'} />
          <SummaryTile icon={Link2} title={t('wealthsimpleLink')} body={language === 'zh' ? '登录、session、同步状态' : 'Login, session, and sync status'} />
          <SummaryTile icon={Database} title="Google Drive CSV" body={language === 'zh' ? '保留现有 Drive CSV 读取 API' : 'Uses the existing Drive CSV APIs'} />
        </div>
      </section>

      <FileWatcherConfig />
      <StatementDownloaderPanel />
      <WealthsimpleLinkPanel />
    </div>
  );
}

function SummaryTile({ icon: Icon, title, body }: { icon: React.ComponentType<{ className?: string }>; title: string; body: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-cyan-300" />
        <p className="font-bold text-slate-100">{title}</p>
      </div>
      <p className="mt-2 text-sm text-slate-500">{body}</p>
    </div>
  );
}
