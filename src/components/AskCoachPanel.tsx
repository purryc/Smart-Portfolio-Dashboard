import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import type { ViewMode } from './layout/types';
import { useLanguage } from '../i18n';

type AssistantMode = 'fast' | 'auto' | 'deep';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  meta?: {
    providerUsed?: string;
    modelUsed?: string;
    routeMode?: string;
    routeReason?: string;
  };
};

const formatModelName = (model?: string) => {
  if (!model) return '';
  if (model === 'local-dictionary') return 'Local Dictionary';
  if (model === 'local-profile-context') return 'Local Profile Context';
  if (model === 'gemini-3.1-flash-lite') return 'Gemini 3.1 Flash Lite';
  if (model === 'gemini-3.1-flash-lite-preview') return 'Gemini 3.1 Flash Lite';
  if (model === 'gemini-2.5-flash') return 'Gemini Flash';
  if (model === 'gemini-2.5-pro') return 'Gemini Pro';
  if (model === 'codex-gpt-5.5') return 'Codex GPT-5.5';
  if (model === 'claude-haiku-4.5') return 'Claude Haiku';
  if (model === 'claude-sonnet-4') return 'Claude Sonnet';
  return model;
};

export default function AskCoachPanel({ activeView }: { activeView: ViewMode }) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<AssistantMode>('auto');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasNewReply, setHasNewReply] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const copy = language === 'zh'
    ? {
      title: '金小宝',
      shortTitle: '问小宝',
      subtitle: '问当前页面、Ticker、雷达信号或指标含义',
      placeholder: '比如：这段话是什么意思？AVGO 是什么公司？为什么被雷达标记？',
      send: '发送',
      empty: '选中文本后右键“问金小宝”，或者直接问：这个 Ticker 是干什么的？60 日相对强度是什么意思？为什么是过热？',
      missingKey: '金小宝暂时连不上模型。请启动 Hermes local model proxy，或在 .env.local 设置 GEMINI_API_KEY 后重启 app。',
      guardrail: '解释数据，不替你下买卖决定。',
      thinking: '金小宝正在想...',
      selectedPrefix: '帮我解释这段内容：',
      close: '关闭金小宝',
      mascotLabel: '打开金小宝',
      modeLabel: '模型模式',
      modes: {
        fast: '省钱快答',
        auto: '自动',
        deep: '深度分析',
      },
      modelPrefix: '本次使用',
      routePrefix: '路由',
    }
    : {
      title: 'Jin Xiaobao',
      shortTitle: 'Ask Xiaobao',
      subtitle: 'Ask about this page, tickers, radar signals, or metric meanings',
      placeholder: 'Example: Explain this text. What does AVGO do? Why is it flagged?',
      send: 'Send',
      empty: 'Select text, right-click “Ask Jin Xiaobao”, or ask: What does this ticker do? What is 60d relative strength?',
      missingKey: 'No assistant model is available. Start the Hermes local model proxy or set GEMINI_API_KEY in .env.local and restart the app.',
      guardrail: 'Explains data, not buy/sell decisions.',
      thinking: 'Thinking...',
      selectedPrefix: 'Explain this selection:',
      close: 'Close Jin Xiaobao',
      mascotLabel: 'Open Jin Xiaobao',
      modeLabel: 'Model mode',
      modes: {
        fast: 'Fast value',
        auto: 'Auto',
        deep: 'Deep research',
      },
      modelPrefix: 'Used',
      routePrefix: 'Route',
    };

  const context = useMemo(() => ({
    activeView,
    language,
    route: window.location.hash || '#dashboard',
  }), [activeView, language]);

  useEffect(() => {
    const unsubscribe = window.dividendDashboard?.onAskSelection?.((text) => {
      const selection = text.trim();
      if (!selection) return;
      setOpen(true);
      setInput(`${copy.selectedPrefix}\n\n${selection}`);
      window.setTimeout(() => inputRef.current?.focus(), 50);
    });
    return () => unsubscribe?.();
  }, [copy.selectedPrefix]);

  const ask = async () => {
    const question = input.trim();
    if (!question || loading) return;
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: question }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);
    setError('');
    setHasNewReply(false);
    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages, pageContext: context, mode }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.setup || payload.error || 'Jin Xiaobao failed.');
      }
      setMessages([
        ...nextMessages,
        {
          role: 'assistant',
          content: payload.answer || '',
          meta: {
            providerUsed: payload.providerUsed || payload.provider,
            modelUsed: payload.modelUsed || payload.model,
            routeMode: payload.routeMode,
            routeReason: payload.routeReason,
          },
        },
      ]);
      setHasNewReply(true);
      window.setTimeout(() => setHasNewReply(false), 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.missingKey);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {open && (
        <div className="mb-3 flex h-[590px] w-[410px] flex-col overflow-hidden rounded-xl border border-amber-300/30 bg-slate-950 shadow-2xl shadow-slate-950/70">
          <div className="flex items-start justify-between gap-3 border-b border-amber-300/20 bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 p-4">
            <div className="flex items-start gap-3">
              <MiniIngot thinking={loading} />
              <div>
                <p className="font-bold text-amber-100">{copy.title}</p>
                <p className="mt-1 text-xs text-slate-400">{copy.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
              aria-label={copy.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="border-b border-slate-800 px-4 py-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{copy.modeLabel}</p>
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-700 bg-slate-900 p-1">
              {(['fast', 'auto', 'deep'] as AssistantMode[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setMode(item)}
                  className={`rounded-md px-2 py-1.5 text-xs font-bold transition ${
                    mode === item
                      ? 'bg-amber-300 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  {copy.modes[item]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {!messages.length && (
              <div className="rounded-lg border border-amber-300/20 bg-amber-300/10 p-3 text-sm leading-6 text-amber-50">
                {copy.empty}
              </div>
            )}
            {messages.map((message, index) => (
              <div
                key={`${message.role}-${index}`}
                className={`whitespace-pre-wrap rounded-lg p-3 text-sm leading-6 ${
                  message.role === 'user'
                    ? 'ml-8 bg-cyan-400/15 text-cyan-50'
                    : 'mr-8 border border-slate-700 bg-slate-900 text-slate-200'
                }`}
              >
                {message.content}
                {message.role === 'assistant' && message.meta?.modelUsed && (
                  <div className="mt-3 space-y-1 border-t border-slate-700 pt-2 text-[11px] leading-4 text-slate-500">
                    <p>
                      {copy.modelPrefix}: {formatModelName(message.meta.modelUsed)}
                      {message.meta.providerUsed ? ` · ${message.meta.providerUsed}` : ''}
                    </p>
                    {message.meta.routeMode && (
                      <p>{copy.routePrefix}: {message.meta.routeMode}</p>
                    )}
                    {message.meta.routeReason && (
                      <p>{message.meta.routeReason}</p>
                    )}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="mr-8 flex items-center gap-2 rounded-lg border border-amber-300/20 bg-slate-900 p-3 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
                {copy.thinking}
              </div>
            )}
            {error && (
              <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm leading-6 text-amber-100">
                {error}
              </div>
            )}
          </div>

          <div className="border-t border-slate-700 p-3">
            <p className="mb-2 text-xs text-slate-500">{copy.guardrail}</p>
            <div className="flex gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void ask();
                  }
                }}
                placeholder={copy.placeholder}
                rows={2}
                className="min-h-11 flex-1 resize-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-amber-300"
              />
              <button
                type="button"
                onClick={() => void ask()}
                disabled={loading || !input.trim()}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-300 text-slate-950 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                aria-label={copy.send}
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          window.setTimeout(() => inputRef.current?.focus(), 50);
        }}
        className={`group flex items-center gap-3 rounded-full border border-amber-300/40 bg-slate-950/95 px-3 py-2 text-sm font-bold text-amber-100 shadow-xl shadow-slate-950/40 transition hover:border-amber-200 hover:bg-slate-900 ${hasNewReply ? 'get-rich-pulse' : ''}`}
        aria-label={copy.mascotLabel}
      >
        <GoldIngotMascot thinking={loading} />
        <span className="pr-1">{copy.shortTitle}</span>
      </button>
    </div>
  );
}

function MiniIngot({ thinking }: { thinking: boolean }) {
  return (
    <div className={`get-rich-mini-ingot ${thinking ? 'is-thinking' : ''}`} aria-hidden="true">
      <span className="get-rich-mini-shine" />
      <span className="get-rich-mini-face">￥</span>
    </div>
  );
}

function GoldIngotMascot({ thinking }: { thinking: boolean }) {
  return (
    <div className={`get-rich-ingot ${thinking ? 'is-thinking' : ''}`} aria-hidden="true">
      <span className="get-rich-sparkle get-rich-sparkle-a"><Sparkles className="h-3 w-3" /></span>
      <span className="get-rich-sparkle get-rich-sparkle-b"><Sparkles className="h-2.5 w-2.5" /></span>
      <span className="get-rich-ingot-body">
        <span className="get-rich-ingot-shine" />
        <span className="get-rich-ingot-eye left" />
        <span className="get-rich-ingot-eye right" />
        <span className="get-rich-ingot-smile" />
      </span>
    </div>
  );
}
