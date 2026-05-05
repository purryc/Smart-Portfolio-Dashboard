import chokidar from 'chokidar';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { getDatabase } from './db';
import { parseCsvFile, parsePdfFile } from './utils/parseCsv';

/**
 * 文件监听系统 - 自动检测 Wealthsimple statements
 * 支持格式: CSV, PDF
 */

let watcher: chokidar.FSWatcher | null = null;
let isWatcherActive = false;
const processedFiles = new Map<string, number>(); // 防重复处理
const DEBOUNCE_TIME = 2000; // 2秒去抖

// 默认监听文件夹路径（用户可配置）
const DEFAULT_WATCH_PATHS = [
  path.join(os.homedir(), 'Downloads', 'wealthsimple-statements'),
  path.join(os.homedir(), 'Downloads'),
  'F:\\\\MyFinanceTool\\\\FinanceData', // Windows 路径
].filter(p => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
});

/**
 * 启动文件监听
 */
export const startFileWatcher = (watchPaths?: string[]) => {
  if (isWatcherActive) {
    console.log('✓ File watcher already active');
    return;
  }

  const paths = watchPaths?.length ? watchPaths : DEFAULT_WATCH_PATHS;
  
  if (!paths.length) {
    console.error('❌ No valid watch paths found');
    return false;
  }

  console.log(`🔍 Starting file watcher for: ${paths.join(', ')}`);

  watcher = chokidar.watch(paths, {
    ignored: /(^|[/\\])\.|node_modules/,
    persistent: true,
    ignoreInitial: true, // 不处理启动时的已有文件
    awaitWriteFinish: {
      stabilityThreshold: 2000,
      pollInterval: 100,
    },
  });

  watcher
    .on('add', (filePath) => {
      handleFileAdded(filePath);
    })
    .on('change', (filePath) => {
      handleFileChanged(filePath);
    })
    .on('error', (error) => {
      console.error('File watcher error:', error);
    });

  isWatcherActive = true;
  return true;
};

/**
 * 停止文件监听
 */
export const stopFileWatcher = async () => {
  if (watcher) {
    await watcher.close();
    isWatcherActive = false;
    console.log('✓ File watcher stopped');
  }
};

/**
 * 判断是否为有效的 statement 文件
 */
const isValidStatementFile = (filePath: string): boolean => {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath).toLowerCase();

  // 排除临时文件
  if (fileName.startsWith('~') || fileName.startsWith('.')) return false;

  // 只接受 CSV 和 PDF
  if (!['.csv', '.pdf'].includes(ext)) return false;

  // 文件名应该包含日期标识
  // 例如: statement-2024-01.csv, statement_Jan2024.pdf
  const hasDatePattern = /\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/i.test(fileName);
  
  return hasDatePattern;
};

/**
 * 处理新增文件
 */
const handleFileAdded = async (filePath: string) => {
  if (!isValidStatementFile(filePath)) return;

  console.log(`📄 New statement file detected: ${path.basename(filePath)}`);
  await processStatementFile(filePath);
};

/**
 * 处理文件变更（不重复处理同一文件）
 */
const handleFileChanged = async (filePath: string) => {
  if (!isValidStatementFile(filePath)) return;

  const lastProcessed = processedFiles.get(filePath) || 0;
  const now = Date.now();

  if (now - lastProcessed < DEBOUNCE_TIME * 2) {
    return; // 最近已处理过，跳过
  }

  console.log(`🔄 Statement file updated: ${path.basename(filePath)}`);
  await processStatementFile(filePath);
};

/**
 * 处理 statement 文件 - 解析并导入到数据库
 */
const processStatementFile = async (filePath: string) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    let transactions: any[] = [];

    console.log(`⏳ Processing: ${path.basename(filePath)}`);

    // 根据文件格式解析
    if (ext === '.csv') {
      const csvContent = fs.readFileSync(filePath, 'utf-8');
      transactions = parseCsvFile(csvContent);
    } else if (ext === '.pdf') {
      transactions = await parsePdfFile(filePath);
    }

    if (!transactions.length) {
      console.warn(`⚠️ No transactions found in ${path.basename(filePath)}`);
      return;
    }

    // 导入到数据库
    const db = getDatabase();
    const imported = importTransactions(db, transactions, filePath);

    console.log(`✅ Successfully imported ${imported} transactions from ${path.basename(filePath)}`);
    processedFiles.set(filePath, Date.now());

  } catch (error) {
    console.error(`❌ Failed to process ${path.basename(filePath)}:`, error);
  }
};

/**
 * 将交易导入到数据库（去重）
 */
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
          new Date().toISOString()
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

/**
 * 获取文件监听状态
 */
export const getWatcherStatus = () => {
  return {
    isActive: isWatcherActive,
    watchPaths: DEFAULT_WATCH_PATHS,
    processedFiles: Array.from(processedFiles.entries()).map(([file, timestamp]) => ({
      file: path.basename(file),
      lastProcessed: new Date(timestamp).toISOString(),
    })),
  };
};

/**
 * 手动扫描并导入文件夹中的所有 statement
 */
export const manualScanFolder = async (folderPath: string) => {
  console.log(`🔎 Manual scan: ${folderPath}`);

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

    console.log(`✅ Manual scan complete: ${totalImported} files processed`);
    return totalImported;
  } catch (error) {
    console.error('Manual scan error:', error);
    return 0;
  }
};
