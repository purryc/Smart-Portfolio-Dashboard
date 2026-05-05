// 自动分类引擎 - 基于关键词匹配
// 结合预置规则 + 数据库中的用户自定义规则

import { getSpendingCategories, getDb } from './db';

interface CategoryRule {
  name: string;
  emoji: string;
  keywords: string[];
}

let cachedRules: CategoryRule[] | null = null;

const TRANSFER_KEYWORDS = [
  'wealthsimple',
  'ws',
  'transfer',
  'tangerine',
  'savings transfer',
  'investment',
  'funds transfer',
  'internal transfer',
  'to savings',
  'to investing',
];

function getRules(): CategoryRule[] {
  if (cachedRules) return cachedRules;

  try {
    const db = getDb();
    const cats = db.prepare(
      "SELECT category_name, emoji, keywords FROM spending_categories WHERE is_active = 1"
    ).all() as Array<{ category_name: string; emoji: string; keywords: string }>;

    cachedRules = cats.map(c => ({
      name: c.category_name,
      emoji: c.emoji,
      keywords: JSON.parse(c.keywords || '[]') as string[],
    }));
  } catch {
    // Fallback: use built-in defaults
    cachedRules = getDefaultRules();
  }

  return cachedRules;
}

export function invalidateCache() {
  cachedRules = null;
}

function getDefaultRules(): CategoryRule[] {
  return [
    { name: '餐饮', emoji: '🍜', keywords: ['RESTAURANT','BISTRO','BURRITO','SUSHI','RAMEN','COFFEE','STARBUCKS','TIM HORTON','MCDONALD','KFC','PIZZA','TAO BISTRO','FAT BASTARD','FOOD','CAFE','BAKERY','DINING'] },
    { name: '购物', emoji: '🛍️', keywords: ['AMAZON','AMZN','WALMART','COSTCO','SHOP','MALL','STORE','TARGET'] },
    { name: '交通', emoji: '🚗', keywords: ['GAS','SHELL','ESSO','PETRO','UBER','TRANSIT','PARKING','PARKADE','TOLL','ENBRIDGE'] },
    { name: '住房', emoji: '🏠', keywords: ['HYDRO','TORONTO HYDRO','RENT','MORTGAGE','PROPERTY TAX'] },
    { name: '宠物', emoji: '🐾', keywords: ['PET VALU','PETSMART','VET','GROOM','PET'] },
    { name: '娱乐', emoji: '🎮', keywords: ['NETFLIX','SPOTIFY','DISNEY','GAME','CINEMA','THEATRE'] },
    { name: '旅行', emoji: '✈️', keywords: ['AIRBNB','HOTEL','AIRLINE','FLIGHT','EXPEDIA','BOOKING'] },
    { name: '医疗', emoji: '💊', keywords: ['PHARMACY','DRUG','CLINIC','DENTAL','DOCTOR','HOSPITAL','SHOPPERS'] },
    { name: '订阅', emoji: '📋', keywords: ['SUBSCRIPTION','MEMBERSHIP','PATREON','ONEDRIVE','ICLOUD'] },
    { name: '转账', emoji: '💰', keywords: ['TRANSFER','EFT','DEPOSIT'] },
  ];
}

/**
 * 提取商户名：从描述中清理出有意义的商户名称
 */
export function extractMerchant(description: string, type: string): string | null {
  if (!description || !description.trim()) return null;

  // 信用卡: details 字段就是商户名
  // 去掉可能的交易ID后缀如 *NF1GB3QT2
  let cleaned = description.trim();

  // 去掉星号后的随机ID (*XXXX → 前面的部分)
  cleaned = cleaned.replace(/\*[A-Z0-9]+$/, '').trim();
  // 去掉 # 号后的数字 (#2388 → #)
  cleaned = cleaned.replace(/#\d+\s*$/, '').trim();

  // 如果清理后为空，返回原始值
  return cleaned || description.trim();
}

/**
 * 自动分类交易
 * @param description 交易描述/商户名
 * @returns 分类名称 (如 '餐饮', '购物'), 匹配失败返回 '其他'
 */
export function categorizeTransaction(
  description: string,
  merchant?: string | null
): { category: string; merchant: string | null; transferFlag: number } {
  const extracted = merchant || extractMerchant(description, '');
  const text = (extracted || description).toUpperCase();

  if (isTransferTransaction(description, extracted)) {
    return { category: '转账', merchant: extracted, transferFlag: 1 };
  }

  const rules = getRules();

  for (const rule of rules) {
    for (const keyword of rule.keywords) {
      if (text.includes(keyword.toUpperCase())) {
        return { category: rule.name, merchant: extracted, transferFlag: 0 };
      }
    }
  }

  // Chequing 特殊规则
  const descUpper = description.toUpperCase();
  if (descUpper.includes('VISA') || descUpper.includes('CREDIT CARD') || descUpper.includes('PAYMENT') || descUpper.includes('INTEREST')) {
    return { category: '其他', merchant: extracted, transferFlag: 0 };
  }

  return { category: '其他', merchant: extracted, transferFlag: 0 };
}

export function isTransferTransaction(description: string, merchant?: string | null): boolean {
  const text = `${description || ''} ${merchant || ''}`.toLowerCase();
  if (!text.trim()) return false;

  return TRANSFER_KEYWORDS.some((keyword) => {
    if (keyword === 'ws') {
      return /\bws\b/.test(text);
    }
    return text.includes(keyword);
  });
}

/**
 * 判断是否为支出交易（amount < 0 或 type 是 Purchase）
 */
export function isExpense(amount: number, type: string): boolean {
  if (amount < 0) return true;
  const upperType = (type || '').toUpperCase();
  // 信用卡 Purchase 是支出
  if (upperType === 'PURCHASE') return true;
  // Chequing 的 AFT_OUT / TRFOUT / VISA 是支出
  if (['AFT_OUT', 'TRFOUT', 'VISA'].includes(upperType)) return true;
  return false;
}
