import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { google } from 'googleapis';
import cookieSession from 'cookie-session';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { initializeDb, upsertDividendEvent, getAllDividendEvents, createTradeSchedule, getAllTradeSchedules, updateTradeScheduleCalendarId, deleteTradeSchedule, updateTradeScheduleStatus } from './src/db';
import { fetchDividendFromYahoo, fetchDividendsForTickers } from './src/yahoo-finance';
import { createTradeCalendarEvent, deleteTradeCalendarEvent } from './src/google-calendar';
import { startFileWatcher, stopFileWatcher, getWatcherStatus, manualScanFolder } from './src/file-watcher';
const envSearchDirs = [
  process.env.APP_ENV_DIR,
  process.env.PORTABLE_EXECUTABLE_DIR,
  process.env.PORTABLE_EXECUTABLE_FILE ? path.dirname(process.env.PORTABLE_EXECUTABLE_FILE) : undefined,
  process.cwd(),
].filter((value): value is string => Boolean(value));

for (const directory of envSearchDirs) {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(directory, filename);
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET=process.env.SESSION_SECRET || 'dividend-dashboard-local-session-secret';
const DRIVE_FILE_FIELDS = 'files(id, name, createdTime, size, mimeType)';
const DIST_DIR = process.env.APP_DIST_DIR || path.join(process.cwd(), 'dist');

// 初始化数据库
initializeDb();

const collectCsvFiles = async (folderPath: string): Promise<string[]> => {
  const entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  const nestedFiles = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(folderPath, entry.name);
    if (entry.isDirectory()) {
      return collectCsvFiles(fullPath);
    }

    if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) {
      return [fullPath];
    }

    return [];
  }));

  return nestedFiles.flat();
};

app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieSession({
  name: 'session',
  keys: [SESSION_SECRET],
  maxAge: 24 * 60 * 60 * 1000,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  httpOnly: true,
}));

const hasGoogleOAuthConfig = () => {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
};

const getGeminiClient = () => {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }

  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
};

const getBaseUrl = (req: express.Request) => {
  return process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
};

const getOAuthClient = (req: express.Request) => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${getBaseUrl(req)}/auth/callback`
  );
};

const extractFolderId = (input?: string) => {
  const value = input?.trim();
  if (!value) {
    return undefined;
  }

  if (/^[a-zA-Z0-9_-]{10,}$/.test(value)) {
    return value;
  }

  const folderPatterns = [
    /\/folders\/([a-zA-Z0-9_-]+)/,
    /[?&]id=([a-zA-Z0-9_-]+)/,
  ];

  for (const pattern of folderPatterns) {
    const match = value.match(pattern);
    if (match) {
      return match[1];
    }
  }

  return undefined;
};

const getDriveListOptions = (query: string) => ({
  q: query,
  fields: DRIVE_FILE_FIELDS,
  orderBy: 'createdTime desc',
  pageSize: 100,
  includeItemsFromAllDrives: true,
  supportsAllDrives: true,
  spaces: 'drive' as const,
});

app.get('/api/auth/url', (req, res) => {
  try {
    if (!hasGoogleOAuthConfig()) {
      return res.status(400).json({ error: 'Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.' });
    }

    const oauth2Client = getOAuthClient(req);
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: ['https://www.googleapis.com/auth/drive.readonly'],
      prompt: 'consent',
    });
    res.json({ url });
  } catch (error) {
    console.error('Error generating auth URL:', error);
    res.status(500).json({ error: 'Failed to generate auth URL' });
  }
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const { code } = req.query;

  try {
    if (!hasGoogleOAuthConfig()) {
      return res.status(400).send('Google OAuth is not configured.');
    }

    const oauth2Client = getOAuthClient(req);
    const { tokens } = await oauth2Client.getToken(code as string);
    req.session!.tokens = tokens;
    const baseUrl = getBaseUrl(req);

    res.send(`
      <html>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, ${JSON.stringify(baseUrl)});
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
          <p>Authentication successful. This window should close automatically.</p>
        </body>
      </html>
    `);
  } catch (error) {
    console.error('OAuth callback error:', error);
    res.status(500).send('Authentication failed');
  }
});

app.get('/api/auth/status', (req, res) => {
  res.json({
    isAuthenticated: !!req.session?.tokens,
    isConfigured: hasGoogleOAuthConfig(),
  });
});

app.post('/api/auth/logout', (req, res) => {
  req.session = null;
  res.json({ success: true });
});

app.post('/api/local-folder/import', async (req, res) => {
  const { folderPath } = req.body ?? {};
  const normalizedFolderPath = typeof folderPath === 'string' ? folderPath.trim() : '';

  if (!normalizedFolderPath) {
    return res.status(400).json({ error: 'Missing folderPath.' });
  }

  try {
    const stats = await fs.promises.stat(normalizedFolderPath);
    if (!stats.isDirectory()) {
      return res.status(400).json({ error: 'The provided path is not a folder.' });
    }

    const csvFilePaths = await collectCsvFiles(normalizedFolderPath);
    if (csvFilePaths.length === 0) {
      return res.json({ files: [], contents: [], folderPath: normalizedFolderPath });
    }

    const files = await Promise.all(csvFilePaths.map(async (filePath) => {
      const fileStats = await fs.promises.stat(filePath);
      return {
        id: filePath,
        name: path.relative(normalizedFolderPath, filePath) || path.basename(filePath),
        size: String(fileStats.size),
        fullPath: filePath,
      };
    }));

    const contents = await Promise.all(csvFilePaths.map((filePath) => {
      return fs.promises.readFile(filePath, 'utf8');
    }));

    res.json({
      files,
      contents,
      folderPath: normalizedFolderPath,
    });
  } catch (error) {
    console.error('Local folder import error:', error);
    res.status(500).json({ error: 'Failed to read CSV files from the local folder.' });
  }
});

app.post('/api/insights', async (req, res) => {
  const geminiClient = getGeminiClient();
  if (!geminiClient) {
    return res.status(400).json({ error: 'Missing GEMINI_API_KEY.' });
  }

  const {
    selectedMonth,
    previousMonth,
    currentSummary,
    previousSummary,
    topPositiveChanges,
    topNegativeChanges,
    frequencySignals,
  } = req.body ?? {};

  if (!selectedMonth || !currentSummary) {
    return res.status(400).json({ error: 'Missing selected month insight payload.' });
  }

  try {
    const prompt = [
      'You are a dividend portfolio analyst.',
      'Explain why dividend income changed for the selected month compared with the previous month.',
      'Use only the supplied data. Do not invent macro news, company events, or unsupported facts.',
      'If a reason is an inference from the data, phrase it as likely/probably.',
      'Keep the answer concise and practical for a retail investor.',
      'Return valid JSON only with this shape:',
      '{"headline":"string","summary":"string","increaseDrivers":["string"],"decreaseDrivers":["string"],"watchlist":["string"]}',
      '',
      `Selected month: ${selectedMonth}`,
      `Previous month: ${previousMonth || 'none'}`,
      `Current month summary: ${JSON.stringify(currentSummary)}`,
      `Previous month summary: ${JSON.stringify(previousSummary ?? null)}`,
      `Top positive ticker changes in CAD terms: ${JSON.stringify(topPositiveChanges ?? [])}`,
      `Top negative ticker changes in CAD terms: ${JSON.stringify(topNegativeChanges ?? [])}`,
      `Possible payout frequency changes: ${JSON.stringify(frequencySignals ?? [])}`,
    ].join('\n');

    const response = await geminiClient.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim() || '{}';
    let parsed: Record<string, unknown>;

    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {
        headline: `Dividend changes for ${selectedMonth}`,
        summary: text,
        increaseDrivers: [],
        decreaseDrivers: [],
        watchlist: [],
      };
    }

    res.json({ insights: parsed });
  } catch (error) {
    console.error('Insights generation error:', error);
    res.status(500).json({ error: 'Failed to generate dividend insights.' });
  }
});

app.get('/api/drive/csv-files', async (req, res) => {
  if (!req.session?.tokens) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const oauth2Client = getOAuthClient(req);
  oauth2Client.setCredentials(req.session.tokens);
  const drive = google.drive({ version: 'v3', auth: oauth2Client });

  try {
    const folderReference = (req.query.folder ?? req.query.folderId ?? req.query.folderUrl) as string | undefined;
    const folderId = extractFolderId(folderReference);

    if (folderReference && !folderId) {
      return res.status(400).json({ error: 'Invalid Google Drive folder link or ID.' });
    }

    let q = "(mimeType='text/csv' or mimeType='application/vnd.ms-excel' or name contains '.csv' or name contains '.CSV') and trashed=false";
    if (folderId) {
      q += ` and '${folderId}' in parents`;
    }

    const response = await drive.files.list(getDriveListOptions(q));
    const files = (response.data.files || []).filter((file) => file.name?.toLowerCase().endsWith('.csv'));

    res.json({
      files,
      folderId: folderId || null,
    });
  } catch (error) {
    console.error('Drive list error:', error);
    res.status(500).json({ error: 'Failed to fetch files from Drive' });
  }
});

app.post('/api/drive/read', async (req, res) => {
  if (!req.session?.tokens) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { fileIds } = req.body;
  if (!fileIds || !Array.isArray(fileIds)) {
    return res.status(400).json({ error: 'Invalid fileIds' });
  }

  const oauth2Client = getOAuthClient(req);
  oauth2Client.setCredentials(req.session.tokens);
  const drive = google.drive({ version: 'v3', auth: oauth2Client });

  try {
    const fileContents = await Promise.all(
      fileIds.map(async (id) => {
        const response = await drive.files.get(
          { fileId: id, alt: 'media', supportsAllDrives: true },
          { responseType: 'text' }
        );
        return typeof response.data === 'string' ? response.data : String(response.data ?? '');
      })
    );

    res.json({ contents: fileContents });
  } catch (error) {
    console.error('Drive read error:', error);
    res.status(500).json({ error: 'Failed to read files from Drive' });
  }
});

// ===== 分红日期相关 API =====

app.post('/api/dividends/sync/:ticker', async (req, res) => {
  const { ticker } = req.params;

  if (!ticker) {
    return res.status(400).json({ error: 'Missing ticker parameter.' });
  }

  try {
    const dividendData = await fetchDividendFromYahoo(ticker.toUpperCase());

    if (!dividendData) {
      return res.status(404).json({ error: `No dividend data found for ${ticker}` });
    }

    // 保存到数据库
    const event = {
      id: uuidv4(),
      ticker: ticker.toUpperCase(),
      record_date: dividendData.recordDate,
      ex_dividend_date: dividendData.exDividendDate,
      payment_date: dividendData.paymentDate,
      amount: dividendData.dividends,
      currency: 'CAD',
    };

    upsertDividendEvent(event);

    res.json({ success: true, dividend: event });
  } catch (error) {
    console.error('Error syncing dividend:', error);
    res.status(500).json({ error: 'Failed to sync dividend data.' });
  }
});

app.post('/api/dividends/sync-all', async (req, res) => {
  try {
    // 获取所有已有的分红日期表中的 ticker
    const existingDividends = getAllDividendEvents();
    const tickers = existingDividends.map((d) => d.ticker);

    if (tickers.length === 0) {
      return res.status(400).json({ error: 'No tickers found in dividend events.' });
    }

    const results = await fetchDividendsForTickers(tickers);

    const synced = [];
    for (const [ticker, dividendData] of Object.entries(results)) {
      if (dividendData) {
        const event = {
          id: uuidv4(),
          ticker,
          record_date: dividendData.recordDate,
          ex_dividend_date: dividendData.exDividendDate,
          payment_date: dividendData.paymentDate,
          amount: dividendData.dividends,
          currency: 'CAD',
        };
        upsertDividendEvent(event);
        synced.push(ticker);
      }
    }

    res.json({ success: true, synced, total: tickers.length });
  } catch (error) {
    console.error('Error syncing all dividends:', error);
    res.status(500).json({ error: 'Failed to sync dividend data.' });
  }
});

app.get('/api/dividends', (req, res) => {
  try {
    const dividends = getAllDividendEvents();
    res.json({ dividends });
  } catch (error) {
    console.error('Error fetching dividends:', error);
    res.status(500).json({ error: 'Failed to fetch dividend data.' });
  }
});

// ===== 交易计划相关 API =====

app.post('/api/trade-schedules', async (req, res) => {
  const { ticker, action, plannedDate, quantity, targetPrice, notes, syncToCalendar } = req.body;

  if (!ticker || !action || !plannedDate || !quantity) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  try {
    const scheduleId = uuidv4();
    let calendarEventId: string | null = null;

    // 如果选择同步到日历
    if (syncToCalendar && req.session?.tokens) {
      const oauth2Client = getOAuthClient(req);
      oauth2Client.setCredentials(req.session.tokens);

      const calendarEvent = await createTradeCalendarEvent(oauth2Client, {
        ticker,
        action: action as 'BUY' | 'SELL',
        quantity,
        targetPrice,
        plannedDate,
        notes,
      });

      if (calendarEvent) {
        calendarEventId = calendarEvent.id;
      }
    }

    // 保存到数据库
    const schedule = {
      id: scheduleId,
      ticker,
      action,
      planned_date: plannedDate,
      quantity,
      target_price: targetPrice || null,
      notes: notes || null,
      google_calendar_event_id: calendarEventId,
      status: 'PENDING' as const,
    };

    createTradeSchedule(schedule);

    res.json({ success: true, schedule });
  } catch (error) {
    console.error('Error creating trade schedule:', error);
    res.status(500).json({ error: 'Failed to create trade schedule.' });
  }
});

app.get('/api/trade-schedules', (req, res) => {
  try {
    const schedules = getAllTradeSchedules();
    res.json({ schedules });
  } catch (error) {
    console.error('Error fetching trade schedules:', error);
    res.status(500).json({ error: 'Failed to fetch trade schedules.' });
  }
});

app.patch('/api/trade-schedules/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status || !['PENDING', 'COMPLETED', 'CANCELLED'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }

  try {
    updateTradeScheduleStatus(id, status);
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating trade schedule status:', error);
    res.status(500).json({ error: 'Failed to update trade schedule.' });
  }
});

app.delete('/api/trade-schedules/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // 如果有关联的日历事件，删除它
    const schedule = getAllTradeSchedules().find((s) => s.id === id);
    if (schedule?.google_calendar_event_id && req.session?.tokens) {
      const oauth2Client = getOAuthClient(req);
      oauth2Client.setCredentials(req.session.tokens);
      await deleteTradeCalendarEvent(oauth2Client, schedule.google_calendar_event_id);
    }

    deleteTradeSchedule(id);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting trade schedule:', error);
    res.status(500).json({ error: 'Failed to delete trade schedule.' });
  }
});

export async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
  }

  // ===== 启动文件监听系统 =====
  console.log('📂 Initializing Wealthsimple Statement File Watcher...');
  startFileWatcher();

  // ===== 文件监听 API 端点 =====
  // 获取文件监听状态
  app.get('/api/watcher/status', (req, res) => {
    res.json(getWatcherStatus());
  });

  // 手动扫描文件夹
  app.post('/api/watcher/scan', async (req, res) => {
    try {
      const { folderPath } = req.body;
      if (!folderPath) {
        return res.status(400).json({ error: 'folderPath is required' });
      }

      const count = await manualScanFolder(folderPath);
      res.json({ success: true, imported: count });
    } catch (error) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
  });

  // 优雅关闭
  process.on('SIGINT', async () => {
    console.log('\n🛑 Shutting down...');
    await stopFileWatcher();
    process.exit(0);
  });
}

startServer();
