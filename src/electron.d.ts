export {};

export type StatementProvider = 'wealthsimple' | 'td';

export interface StatementPortalOptions {
  provider: StatementProvider;
  destinationFolder: string;
}

export interface StatementDownloadEvent {
  provider?: StatementProvider;
  status?: 'started' | 'progress' | 'completed' | 'interrupted' | 'failed';
  fileName?: string;
  savePath?: string;
  destinationFolder?: string;
  receivedBytes?: number;
  totalBytes?: number;
  duplicate?: boolean;
  duplicateOf?: string | null;
  sha256?: string;
  error?: string;
}

declare global {
  interface Window {
    dividendDashboard?: {
      selectFolder: () => Promise<string | null>;
      openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
      openStatementPortal: (options: StatementPortalOptions) => Promise<{ ok: boolean; error?: string; provider?: StatementProvider; url?: string; destinationFolder?: string }>;
      onStatementDownload: (callback: (event: StatementDownloadEvent) => void) => () => void;
      onAskSelection: (callback: (text: string) => void) => () => void;
    };
  }
}
