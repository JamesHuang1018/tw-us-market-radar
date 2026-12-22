import { describe, expect, it } from 'vitest';
import {
  buildFallbackDefaults,
  buildPreMarketBrief,
  classifySignal,
  distillAnnouncementText,
  filterWatchlistByMarket,
  normalizeSymbol,
  resolveTwEtfSector,
  resolveTwIndustryLabel,
  sanitizeExternalUrl,
  sanitizeSuggestedDefaults,
  searchTwCatalog,
  type TwCatalogEntry,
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

describe('TW catalog keyword search, industry mapping, and ETF classification', () => {
  const sampleCatalog: TwCatalogEntry[] = [
    {
      symbol: '2330',
      name: '台積電',
      fullName: '台灣積體電路製造股份有限公司',
      exchange: 'TWSE',
      exchangeLabel: '上市',
      assetType: 'STOCK',
      sector: '半導體業',
    },
    {
      symbol: '2317',
      name: '鴻海',
      fullName: '鴻海精密工業股份有限公司',
      exchange: 'TWSE',
      exchangeLabel: '上市',
      assetType: 'STOCK',
      sector: '其他電子業',
    },
    {
      symbol: '00878',
      name: '國泰永續高股息',
      fullName: '國泰台灣ESG永續高股息ETF基金',
      exchange: 'TWSE',
      exchangeLabel: '上市',
      assetType: 'ETF',
      sector: '高股息 ETF',
    },
    {
      symbol: '6488',
      name: '環球晶',
      fullName: '環球晶圓股份有限公司',
      exchange: 'TPEx',
      exchangeLabel: '上櫃',
      assetType: 'STOCK',
      sector: '半導體業',
    },
    {
      symbol: '00679B',
      name: '元大美債20年',
      fullName: '元大美國政府20年期以上債券ETF',
      exchange: 'TPEx',
      exchangeLabel: '上櫃',
      assetType: 'ETF',
      sector: '債券 ETF',
    },
  ];

  it('maps verified official TW industry codes and ETF types accurately', () => {
    expect(resolveTwIndustryLabel('24')).toBe('半導體業');
    expect(resolveTwIndustryLabel('25')).toBe('電腦及週邊設備業');
    expect(resolveTwIndustryLabel('17')).toBe('金融保險業');
    expect(resolveTwIndustryLabel('99')).toBe('台股上市櫃');

    expect(
      resolveTwEtfSector({
        symbol: '00878',
        name: '國泰永續高股息',
        fundType: '國內成分證券指數股票型基金',
        exchange: 'TWSE',
      })
    ).toBe('高股息 ETF');
    expect(
      resolveTwEtfSector({ symbol: '00679B', name: '元大美債20年', exchange: 'TPEx' })
    ).toBe('債券 ETF');
    expect(resolveTwEtfSector({ symbol: '00631L', name: '元大台灣50正2', exchange: 'TWSE' })).toBe(
      '槓桿 / 反向 ETF'
    );
  });

  it('ranks TW keyword searches cleanly by code, Chinese name, fullName, and sector', () => {
    expect(searchTwCatalog(sampleCatalog, '2330').results[0]?.symbol).toBe('2330');
    expect(searchTwCatalog(sampleCatalog, '台積').results[0]?.symbol).toBe('2330');
    expect(searchTwCatalog(sampleCatalog, '高股息').results[0]?.symbol).toBe('00878');
    expect(searchTwCatalog(sampleCatalog, '美債').results[0]?.symbol).toBe('00679B');

    const semi = searchTwCatalog(sampleCatalog, '半導體');
    expect(semi.crossMarketWarning).toBe(false);
    expect(semi.results.map((r) => r.symbol)).toEqual(['2330', '6488']);
  });

  it('flags US ticker queries in TW search with crossMarketWarning', () => {
    const res = searchTwCatalog(sampleCatalog, 'NVDA');
    expect(res.crossMarketWarning).toBe(true);
    expect(res.results).toEqual([]);
  });
});

describe('AI default suggestions sanitization and deterministic fallback', () => {
  it('sanitizes AI defaults strictly to firestore.rules bounds and TW-only linkedUsSymbols', () => {
    const twOut = sanitizeSuggestedDefaults({
      market: 'TW',
      thesis: '  追蹤毛利率\n與月營收動能  ',
      linkedUsSymbols: ['nvda', 'NVDA', '2330', '..', 'tsm', 'AAPL', 'MSFT', 'AMD', 'AVGO', 'META'],
    });
    expect(twOut.thesis).toBe('追蹤毛利率 與月營收動能');
    expect(twOut.linkedUsSymbols).toEqual(['NVDA', 'TSM', 'AAPL', 'MSFT', 'AMD', 'AVGO']);

    const usOut = sanitizeSuggestedDefaults({
      market: 'US',
      thesis: '追蹤資料中心成長',
      linkedUsSymbols: ['NVDA', 'TSM'],
    });
    expect(usOut.linkedUsSymbols).toEqual([]);
  });

  it('builds rich curated and sector-based fallback defaults when Gemini is unavailable', () => {
    const tsmc = buildFallbackDefaults({
      market: 'TW',
      symbol: '2330',
      name: '台積電',
      sector: '半導體業',
    });
    expect(tsmc.thesis).toContain('CoWoS');
    expect(tsmc.linkedUsSymbols).toContain('TSM');

    const bondEtf = buildFallbackDefaults({
      market: 'TW',
      symbol: '00687B',
      name: '國泰20年美債',
      sector: '債券 ETF',
    });
    expect(bondEtf.linkedUsSymbols).toEqual(['TLT', '^TNX']);

    const usFallback = buildFallbackDefaults({
      market: 'US',
      symbol: 'NVDA',
      name: 'NVIDIA',
      sector: 'Semiconductors',
    });
    expect(usFallback.thesis).toContain('GPU');
    expect(usFallback.linkedUsSymbols).toEqual([]);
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
