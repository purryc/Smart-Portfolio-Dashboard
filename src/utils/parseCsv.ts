import Papa from 'papaparse';
import * as pdfjs from 'pdfjs-dist';

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`;

export interface Transaction {
  date: string;
  transaction: string;
  description: string;
  amount: number;
  balance: number;
  currency: string;
  ticker?: string;
}

type CsvRow = Record<string, unknown>;

const normalizeHeader = (header: string) => {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
};

const normalizeRow = (row: CsvRow) => {
  return Object.entries(row).reduce<Record<string, unknown>>((accumulator, [key, value]) => {
    accumulator[normalizeHeader(key)] = value;
    return accumulator;
  }, {});
};

const readString = (row: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = row[key];
    if (value === null || value === undefined) {
      continue;
    }

    const text = String(value).trim();
    if (text) {
      return text;
    }
  }

  return '';
};

const readNumber = (row: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = row[key];
    if (value === null || value === undefined || value === '') {
      continue;
    }

    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }

    const raw = String(value).trim();
    if (!raw) {
      continue;
    }

    const wrappedNegative = raw.startsWith('(') && raw.endsWith(')');
    const cleaned = raw.replace(/[$,\s]/g, '');
    const normalized = wrappedNegative ? `-${cleaned.slice(1, -1)}` : cleaned;
    const parsed = Number(normalized);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return 0;
};

const extractTicker = (description: string) => {
  const leadingTicker = description.match(/^([A-Z0-9.-]+)\s+-/);
  if (leadingTicker) {
    return leadingTicker[1];
  }

  const bracketTicker = description.match(/\(([A-Z0-9.-]+)\)/);
  if (bracketTicker) {
    return bracketTicker[1];
  }

  return undefined;
};

export const parseCsvFiles = async (files: File[]): Promise<Transaction[]> => {
  const contents = await Promise.all(files.map((file) => file.text()));
  return parseCsvContents(contents);
};

export const parseCsvContents = (contents: string[]): Transaction[] => {
  const allTransactions: Transaction[] = [];

  for (const text of contents) {
    const result = Papa.parse<CsvRow>(text, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
      transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
    });

    const data = result.data as CsvRow[];

    for (const row of data) {
      const normalized = normalizeRow(row);
      const date = readString(normalized, ['date', 'transactiondate', 'activitydate']);
      const transaction = readString(normalized, ['transaction', 'transactiontype', 'type', 'activitytype']).toUpperCase();
      const description = readString(normalized, ['description', 'details', 'securitydescription', 'activity']);
      const currency = readString(normalized, ['currency', 'settlementcurrency', 'curr']).toUpperCase();

      if (!date || !transaction || !currency) {
        continue;
      }

      allTransactions.push({
        date,
        transaction,
        description,
        amount: readNumber(normalized, ['amount', 'netamount', 'value', 'credit', 'debit']),
        balance: readNumber(normalized, ['balance', 'cashbalance', 'runningbalance']),
        currency,
        ticker: description ? extractTicker(description) : undefined,
      });
    }
  }

  return allTransactions;
};

/**
 * 从 CSV 文件路径解析（Node.js 环境）
 */
export const parseCsvFile = (csvContent: string): Transaction[] => {
  return parseCsvContents([csvContent]);
};

/**
 * 从 PDF 文件解析（支持表格和文本模式）
 * Wealthsimple PDF 通常包含表格，需要特殊处理
 */
export const parsePdfFile = async (filePath: string): Promise<Transaction[]> => {
  try {
    const fs = require('fs');
    const fileData = fs.readFileSync(filePath);
    const pdf = await pdfjs.getDocument({ data: fileData }).promise;
    
    let fullText = '';
    
    // 提取所有页面的文本
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str || '')
        .join(' ');
      fullText += pageText + '\n';
    }

    // 尝试从 PDF 文本提取交易数据
    return extractTransactionsFromPdfText(fullText);
  } catch (error) {
    console.error('PDF parsing error:', error);
    return [];
  }
};

/**
 * 从 PDF 纯文本模式提取交易
 * 模式: YYYY-MM-DD | TYPE | DESCRIPTION | AMOUNT | BALANCE | CURRENCY
 */
const extractTransactionsFromPdfText = (text: string): Transaction[] => {
  const transactions: Transaction[] = [];
  const lines = text.split('\n').filter(line => line.trim());

  // 正则表达式匹配 Wealthsimple 常见的交易格式
  const datePattern = /(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})/;
  const amountPattern = /\$?([\d,]+\.?\d{0,2})/;

  for (const line of lines) {
    // 跳过标题行和汇总行
    if (/date|total|summary|balance|statement/i.test(line)) continue;

    // 尝试匹配交易行
    const dateMatch = line.match(datePattern);
    if (!dateMatch) continue;

    const date = dateMatch[1];
    
    // 简单启发式提取 - 这里需要根据实际 PDF 格式调整
    const parts = line.split(/\s{2,}/).filter(p => p.trim());
    
    if (parts.length >= 4) {
      const transaction = parts[1]?.toUpperCase() || 'UNKNOWN';
      const description = parts[2] || '';
      const amountStr = parts[3]?.replace(/[$,]/g, '') || '0';
      const amount = parseFloat(amountStr) || 0;

      // 检测币种（USD 或 CAD）
      const currency = /usd|us\$/i.test(description) ? 'USD' : 'CAD';

      transactions.push({
        date,
        transaction,
        description,
        amount,
        balance: 0, // PDF 中通常没有余额信息
        currency,
        ticker: description ? extractTicker(description) : undefined,
      });
    }
  }

  return transactions;
};

const extractTicker = (description: string) => {
  const leadingTicker = description.match(/^([A-Z0-9.-]+)\s+-/);
  if (leadingTicker) {
    return leadingTicker[1];
  }

  const bracketTicker = description.match(/\(([A-Z0-9.-]+)\)/);
  if (bracketTicker) {
    return bracketTicker[1];
  }

  return undefined;
};
