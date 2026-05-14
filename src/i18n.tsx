import React, { createContext, useContext, useMemo, useState } from 'react';

export type Language = 'zh' | 'en';

type Dictionary = Record<string, string>;

const STORAGE_KEY = 'dividend-dashboard-language';

const zh: Dictionary = {
  appName: 'GET RICH',
  appSubtitle: '财富学习工作台',
  investmentIncome: '投资收益',
  usdToCad: 'USD 兑 CAD',
  rate: '汇率',
  language: '语言',
  zh: '中文',
  en: 'EN',
  home: '首页',
  analysis: '分析',
  portfolio: '组合',
  settings: '设置',
  quantEconomy: '量化助手',
  bfiScores: 'BFI 评分',
  macroSignals: '宏观信号',
  marketRadar: '市场异动雷达',
  navAnalysis: '收益型 ETF NAV 分析',
  dividendWindows: '分红窗口',
  spending: '收支分析',
  holdings: '持仓',
  allocation: '配置',
  tradePlans: '交易计划',
  dataImport: '文档导入',
  navDesc: '把表面分红率扣掉估算的 NAV 损耗，看看真实收益。',
  ticker: '代码',
  value: '市值',
  category: '类型',
  headline: '表面分红率',
  navErosion: 'NAV 损耗',
  realYield: '真实收益',
  totalAnn: '年化总回报',
  dripValue: 'DRIP 后估值',
  cash: '拿现金',
  verdict: '建议',
  dataQuality: '数据',
  sufficient: '足够',
  limited: '数据不足',
  all: '全部',
  coveredCall: 'Covered Call',
  dividend: '高股息/红利',
  bondCash: '债券/现金',
  goldCommodity: '黄金/商品',
  broadEtf: '宽基/行业 ETF',
  cryptoFund: '加密 ETF',
  incomeFund: '收益基金',
  unknown: '未分类',
  excluded: '已排除',
  refresh: '刷新',
  loadingNav: '正在分析收益型 ETF...',
  noNavRows: '没有找到符合条件的 ETF/基金持仓。',
  dripRecommended: '建议 DRIP',
  takeCash: '拿现金',
  considerSelling: '考虑卖出',
  quantTitle: '量化助手',
  generated: '生成时间',
  activeFactors: '启用因子',
  insightObjects: 'Insight 信号',
  tradeDiffs: '调仓差额',
  marketSignals: '市场信号',
  currentAlphaStack: '当前 Alpha 栈',
  macroRegimeInputs: '宏观状态输入',
  factorLibrary: '因子库',
  targetExecutionDiffs: '目标执行差额',
  model: '模型',
  direction: '方向',
  magnitude: '强度',
  confidence: '置信度',
  settingsTitle: '设置',
  settingsSubtitle: '集中管理文档导入、文件夹监听、Google Drive CSV 和 Wealthsimple 登录。',
  localImport: '本地文档导入',
  monitoredFolders: '监听文件夹',
  chooseFolder: '选择文件夹',
  saveFolders: '保存监听文件夹',
  manualScan: '手动扫描',
  scanImport: '扫描并导入',
  scanning: '扫描中...',
  recentlyImported: '最近导入',
  watcherActive: '监听中',
  watcherInactive: '未启动',
  wealthsimpleLink: 'Wealthsimple 登录',
  wealthsimpleSubtitle: '每个家庭成员登录一次，session 会保存在本机 app data，不进 git。',
  owner: '用户',
  me: '我',
  spouse: '配偶',
  email: '邮箱',
  password: '密码',
  otp: '验证码',
  saveSession: '保存登录',
  syncNow: '立即同步',
  systemStatus: '系统状态',
};

const en: Dictionary = {
  appName: 'GET RICH',
  appSubtitle: 'Wealth learning dashboard',
  investmentIncome: 'Investment Income',
  usdToCad: 'USD to CAD',
  rate: 'rate',
  language: 'Language',
  zh: '中文',
  en: 'EN',
  home: 'Home',
  analysis: 'Analysis',
  portfolio: 'Portfolio',
  settings: 'Settings',
  quantEconomy: 'Quant Coach',
  bfiScores: 'BFI Scores',
  macroSignals: 'Macro Signals',
  marketRadar: 'Market Radar',
  navAnalysis: 'Income ETF NAV Analysis',
  dividendWindows: 'Dividend Windows',
  spending: 'Income & Spending',
  holdings: 'Holdings',
  allocation: 'Allocation',
  tradePlans: 'Trade Plans',
  dataImport: 'Data Import',
  navDesc: 'Headline yield adjusted for estimated NAV erosion.',
  ticker: 'Ticker',
  value: 'Value',
  category: 'Category',
  headline: 'Headline',
  navErosion: 'NAV erosion',
  realYield: 'Real yield',
  totalAnn: 'Total ann.',
  dripValue: 'DRIP value',
  cash: 'Cash',
  verdict: 'Verdict',
  dataQuality: 'Data',
  sufficient: 'Sufficient',
  limited: 'Limited',
  all: 'All',
  coveredCall: 'Covered Call',
  dividend: 'Dividend',
  bondCash: 'Bond/Cash',
  goldCommodity: 'Gold/Commodity',
  broadEtf: 'Broad/Sector ETF',
  cryptoFund: 'Crypto ETF',
  incomeFund: 'Income Fund',
  unknown: 'Unknown',
  excluded: 'Excluded',
  refresh: 'Refresh',
  loadingNav: 'Analyzing income ETFs...',
  noNavRows: 'No eligible ETF or fund holdings found.',
  dripRecommended: 'DRIP recommended',
  takeCash: 'Take cash',
  considerSelling: 'Consider selling',
  quantTitle: 'Quant Coach',
  generated: 'Generated',
  activeFactors: 'Active Factors',
  insightObjects: 'Insight Objects',
  tradeDiffs: 'Trade Diffs',
  marketSignals: 'Market Signals',
  currentAlphaStack: 'Current Alpha Stack',
  macroRegimeInputs: 'Macro Regime Inputs',
  factorLibrary: 'Factor Library',
  targetExecutionDiffs: 'Target Execution Diffs',
  model: 'Model',
  direction: 'Direction',
  magnitude: 'Magnitude',
  confidence: 'Confidence',
  settingsTitle: 'Settings',
  settingsSubtitle: 'Manage document import, watched folders, Google Drive CSV, and Wealthsimple login.',
  localImport: 'Local Document Import',
  monitoredFolders: 'Monitored Folders',
  chooseFolder: 'Choose Folder',
  saveFolders: 'Save Folders',
  manualScan: 'Manual Scan',
  scanImport: 'Scan & Import',
  scanning: 'Scanning...',
  recentlyImported: 'Recently Imported',
  watcherActive: 'Active',
  watcherInactive: 'Inactive',
  wealthsimpleLink: 'Wealthsimple Link',
  wealthsimpleSubtitle: 'Log in once per family profile. Sessions are stored in local app data, not git.',
  owner: 'Owner',
  me: 'Me',
  spouse: 'Spouse',
  email: 'Email',
  password: 'Password',
  otp: 'TOTP code',
  saveSession: 'Save Session',
  syncNow: 'Sync Now',
  systemStatus: 'System Status',
};

const dictionaries: Record<Language, Dictionary> = { zh, en };

interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const initialLanguage = (): Language => {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === 'en' ? 'en' : 'zh';
};

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);

  const value = useMemo<LanguageContextValue>(() => ({
    language,
    setLanguage: (next) => {
      localStorage.setItem(STORAGE_KEY, next);
      setLanguageState(next);
    },
    t: (key) => dictionaries[language][key] || dictionaries.en[key] || key,
  }), [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
};
