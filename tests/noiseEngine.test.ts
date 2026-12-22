import { describe, expect, it } from 'vitest';
import {
  buildPreMarketBrief,
  classifySignal,
  distillAnnouncementText,
  filterWatchlistByMarket,
  normalizeSymbol,
  sanitizeExternalUrl,
} from '../shared/noiseEngine.js';

describe('TW vs US strict market separation', () => {
  it('normalizes valid TW tickers and strips .TW/.TWO suffixes', () => {
    expect(normalizeSymbol('2330.TW', 'TW')).toBe('2330');
    expect(normalizeSymbol(' 00878 ', 'TW')).toBe('00878');
    expect(normalizeSymbol('00631l', 'TW')).toBe('00631L');
  });

  it('rejects US tickers inside the TW market partition', () => {
    expect(() => normalizeSymbol('NVDA', 'TW')).toThrow(/美股代號/);
    expect(() => normalizeSymbol('^SOX', 'TW')).toThrow(/美股代號/);
  });

  it('normalizes valid US tickers and rejects TW numeric codes or dot-segments inside US market', () => {
    expect(normalizeSymbol(' nvda ', 'US')).toBe('NVDA');
    expect(normalizeSymbol('brk.b', 'US')).toBe('BRK.B');
    expect(normalizeSymbol('^sox', 'US')).toBe('^SOX');
    expect(() => normalizeSymbol('2330', 'US')).toThrow(/台股代號/);
    expect(() => normalizeSymbol('0050.TW', 'US')).toThrow(/台股代號/);
    expect(() => normalizeSymbol('..', 'US')).toThrow(/美股代號格式/);
    expect(() => normalizeSymbol('A..', 'US')).toThrow(/美股代號格式/);
  });

  it('filters watchlist strictly by market without mixing', () => {
    const mixed = [
      { symbol: '2330', market: 'TW' },
      { symbol: 'NVDA', market: 'US' },
      { symbol: '2317', market: 'TW' },
    ];
    expect(filterWatchlistByMarket(mixed, 'TW').map((x) => x.symbol)).toEqual(['2330', '2317']);
    expect(filterWatchlistByMarket(mixed, 'US').map((x) => x.symbol)).toEqual(['NVDA']);
  });
});

describe('External URL sanitization', () => {
  it('permits valid https and http URLs only', () => {
    expect(sanitizeExternalUrl('https://mops.twse.com.tw/')).toBe('https://mops.twse.com.tw/');
    expect(sanitizeExternalUrl('http://example.com/news')).toBe('http://example.com/news');
  });

  it('rejects dangerous schemes and malformed URLs', () => {
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeExternalUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
    expect(sanitizeExternalUrl('file:///etc/passwd')).toBe('');
    expect(sanitizeExternalUrl('not a valid url')).toBe('');
  });
});

describe('Noise-reduction classification and distillation', () => {
  it('flags clickbait market chatter as noise', () => {
    const res = classifySignal('盤中快訊：網友熱議今日焦點股一覽懶人包', 'TW');
    expect(res.isNoise).toBe(true);
    expect(res.signalLevel).toBe('LOW');
  });

  it('classifies TW monthly revenue and extracts quantitative metrics', () => {
    const digest = distillAnnouncementText({
      text: '台積電公布11月合併營收2760億元，月增3.2%，年增34.0%。先進製程需求強勁，毛利率維持高檔展望。',
      symbol: '2330',
      stockName: '台積電',
      market: 'TW',
      sourceName: 'MOPS',
      sourceUrl: 'javascript:alert(1)',
    });
    expect(digest.category).toBe('REVENUE');
    expect(digest.signalLevel).toBe('HIGH');
    expect(digest.summaryPoints[0]).toContain('關鍵數據');
    expect(digest.sourceUrl).toBe('');
  });

  it('classifies negative guidance as high-signal RISK', () => {
    const res = classifySignal('公司下修本季毛利率指引且終端庫存調整延長', 'TW');
    expect(res.category).toBe('RISK');
    expect(res.signalLevel).toBe('HIGH');
  });
});

describe('Pre-market US-to-TW linkage brief generation', () => {
  it('separates US overnight snapshot and TW focus while ignoring malformed linkedUsSymbols', () => {
    const brief = buildPreMarketBrief({
      usWatchlist: [
        { symbol: 'NVDA', name: 'NVIDIA', market: 'US', latestPrice: 148.6, changePercent: 2.8 },
      ],
      twWatchlist: [
        {
          symbol: '2317',
          name: '鴻海',
          market: 'TW',
          sector: 'AI 伺服器',
          thesis: '追蹤 GB200 出貨',
          linkedUsSymbols: ['NVDA', null as unknown as string, { bad: true } as unknown as string, '..'],
          monthlyRevenueSummary: '11月營收年增 +18%',
        },
      ],
      usDigests: [],
      twDigests: [],
      dateStr: '2026-12-22',
    });

    expect(brief.usSnapshot).toContain('NVDA');
    expect(brief.usSnapshot).not.toContain('2317');
    expect(brief.twFocus).toContain('2317');
    expect(brief.linkageHighlights).toHaveLength(1);
    expect(brief.linkageHighlights[0]).toContain('NVDA');
    expect(brief.linkageHighlights[0]).toContain('2317 鴻海');
  });
});
