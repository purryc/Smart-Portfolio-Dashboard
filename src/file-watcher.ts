import chokidar from 'chokidar';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { getDatabase } from './db';
import { parseCsvFile, parsePdfFile } from './utils/parseCsv';

let watcher: chokidar.FSWatcher | null = null;
let isWatcherActive = false;
const processedFiles = new Map<string, number>();
const DEBOUNCE_TIME = 2000;

const DEFAULT_WATCH_PATHS = [
  path.join(os.homedir(), 'Downloads', 'wealthsimple-statements'),
  path.join(os.homedir(), 'Downloads'),
  'F:\\\\MyFinanceTool\\\\FinanceData',
].filter((item) => {
  try {
    return fs.existsSync(item) && fs.statSync(item).isDirectory();
  } catch {
    return false;
  }
});

let configuredWatchPaths = DEFAULT_WATCH_PATHS;

const configPath = () => {
  const dataDir = process.env.APP_DATA_DIR || process.cwd();
  return path.join(dataDir, 'watcher-config.json');
};

const normalizeWatchPaths = (watchPaths: string[]) => Array.from(new Set(
  watchPaths
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .filter((item) => {
      try {
        return fs.existsSync(item) && fs.statSync(item).isDirectory();
      } catch {
        return false;
      }
    }),
));

const loadWatchPaths = () => {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = JSON.parse(raw) as { watchPaths?: string[] };
    const saved = normalizeWatchPaths(parsed.watchPaths || []);
    configuredWatchPaths = saved.length ? saved : DEFAULT_WATCH_PATHS;
  } catch {
    configuredWatchPaths = DEFAULT_WATCH_PATHS;
  }
  return configuredWatchPaths;
};

const saveWatchPaths = (watchPaths: string[]) => {
  const saved = normalizeWatchPaths(watchPaths);
  configuredWatchPaths = saved.length ? saved : DEFAULT_WATCH_PATHS;
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify({ watchPaths: configuredWatchPaths }, null, 2), 'utf8');
  return configuredWatchPaths;
};

export const startFileWatcher = (watchPaths?: string[]) => {
  if (isWatcherActive) {
    console.log('File watcher already active');
    return true;
  }

  const paths = watchPaths?.length ? normalizeWatchPaths(watchPaths) : loadWatchPaths();
  if (!paths.length) {
    console.error('No valid watch paths found');
    return false;
  }

  console.log(`Starting file watcher for: ${paths.join(', ')}`);
  configuredWatchPaths = paths;

  watcher = chokidar.watch(paths, {
    ignored: /(^|[/\\])\.|node_modules/,
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 2000,
      pollInterval: 100,
    },
  });

  watcher
    .on('add', (filePath) => {
      void handleFileAdded(filePath);
    })
    .on('change', (filePath) => {
      void handleFileChanged(filePath);
    })
    .on('error', (error) => {
      console.error('File watcher error:', error);
    });

  isWatcherActive = true;
  return true;
};

export const stopFileWatcher = async () => {
  if (watcher) {
    await watcher.close();
    watcher = null;
  }
  isWatcherActive = false;
};

export const updateWatchPaths = async (watchPaths: string[]) => {
  const saved = saveWatchPaths(watchPaths);
  await stopFileWatcher();
  startFileWatcher(saved);
  return getWatcherStatus();
};

const isValidStatementFile = (filePath: string): boolean => {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath).toLowerCase();
  if (fileName.startsWith('~') || fileName.startsWith('.')) return false;
  if (!['.csv', '.pdf'].includes(ext)) return false;
  return /\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/i.test(fileName);
};

const handleFileAdded = async (filePath: string) => {
  if (!isValidStatementFile(filePath)) return;
  console.log(`New statement file detected: ${path.basename(filePath)}`);
  await processStatementFile(filePath);
};

const handleFileChanged = async (filePath: string) => {
  if (!isValidStatementFile(filePath)) return;

  const lastProcessed = processedFiles.get(filePath) || 0;
  const now = Date.now();
  if (now - lastProcessed < DEBOUNCE_TIME * 2) return;

  console.log(`Statement file updated: ${path.basename(filePath)}`);
  await processStatementFile(filePath);
};

const processStatementFile = async (filePath: string) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    let transactions: any[] = [];

    if (ext === '.csv') {
      const csvContent = fs.readFileSync(filePath, 'utf-8');
      transactions = parseCsvFile(csvContent);
    } else if (ext === '.pdf') {
      transactions = await parsePdfFile(filePath);
    }

    if (!transactions.length) {
      console.warn(`No transactions found in ${path.basename(filePath)}`);
      return;
    }

    const db = getDatabase();
    const imported = importTransactions(db, transactions, filePath);
    console.log(`Imported ${imported} transactions from ${path.basename(filePath)}`);
    processedFiles.set(filePath, Date.now());
  } catch (error) {
    console.error(`Failed to process ${path.basename(filePath)}:`, error);
  }
};

const importTransactions = (db: any, transactions: any[], sourceFile: string): number => {
  try {
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO dividends (
        date, "transaction", description, amount, balance, currency, ticker, account, source_file, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let count = 0;
    for (const tx of transactions) {
      try {
        const result = insertStmt.run(
          tx.date || '',
          tx.transaction || '',
          tx.description || '',
          tx.amount || 0,
          tx.balance || 0,
          tx.currency || 'CAD',
          tx.ticker || null,
          tx.account || 'Wealthsimple',
          sourceFile,
          new Date().toISOString(),
        );
        if (result.changes > 0) count++;
      } catch (err) {
        console.error('Insert error for transaction:', tx, err);
      }
    }

    return count;
  } catch (error) {
    console.error('Database import error:', error);
    return 0;
  }
};

export const getWatcherStatus = () => ({
  isActive: isWatcherActive,
  watchPaths: configuredWatchPaths,
  defaultWatchPaths: DEFAULT_WATCH_PATHS,
  processedFiles: Array.from(processedFiles.entries()).map(([file, timestamp]) => ({
    file: path.basename(file),
    lastProcessed: new Date(timestamp).toISOString(),
  })),
});

export const manualScanFolder = async (folderPath: string) => {
  console.log(`Manual scan: ${folderPath}`);

  try {
    const files = fs.readdirSync(folderPath);
    let totalImported = 0;

    for (const file of files) {
      const filePath = path.join(folderPath, file);
      if (isValidStatementFile(filePath)) {
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          await processStatementFile(filePath);
          totalImported++;
        }
      }
    }

    return totalImported;
  } catch (error) {
    console.error('Manual scan error:', error);
    return 0;
  }
};
