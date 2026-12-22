export declare const VALID_MARKETS: readonly ['TW', 'US'];
export declare const TW_SYMBOL_REGEX: RegExp;
export declare const US_SYMBOL_REGEX: RegExp;
export declare const TW_INDUSTRY_CODE_MAP: Readonly<Record<string, string>>;

export interface TwCatalogEntry {
  symbol: string;
  name: string;
  fullName?: string;
  exchange: 'TWSE' | 'TPEx';
  exchangeLabel: '上市' | '上櫃';
  assetType: 'STOCK' | 'ETF' | 'TDR' | 'PREF' | 'REIT' | 'ETN';
  sector: string;
}

export declare function resolveTwIndustryLabel(rawCode: string): string;
export declare function resolveTwEtfSector(input: {
  symbol?: string;
  name?: string;
  fundType?: string;
  exchange?: 'TWSE' | 'TPEx';
}): string;

export declare function searchTwCatalog(
  catalog: TwCatalogEntry[],
  rawQuery: string,
  limit?: number
): {
  results: Array<{
    symbol: string;
    name: string;
    exchange: 'TWSE' | 'TPEx';
    exchangeLabel: '上市' | '上櫃';
    assetType: 'STOCK' | 'ETF' | 'TDR' | 'PREF' | 'REIT' | 'ETN';
    sector: string;
  }>;
  crossMarketWarning: boolean;
};

export declare function sanitizeSuggestedDefaults(input: {
  market: string;
  thesis?: string;
  linkedUsSymbols?: unknown;
}): {
  thesis: string;
  linkedUsSymbols: string[];
};

export declare function buildFallbackDefaults(input: {
  market: string;
  symbol: string;
  name?: string;
  sector?: string;
  monthlyRevenueSummary?: string;
}): {
  thesis: string;
  linkedUsSymbols: string[];
};

export declare function normalizeSymbol(rawSymbol: string, market: string): string;
export declare function sanitizeExternalUrl(rawUrl: string): string;

export declare function filterWatchlistByMarket<T extends { market?: string }>(
  items: T[],
  market: string
): T[];

export declare function classifySignal(
  text: string,
  market: string
): {
  category: 'REVENUE' | 'MOPS' | 'EARNINGS_CALL' | 'RISK' | 'US_CATALYST';
  signalLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  isNoise: boolean;
};

export declare function distillAnnouncementText(input: {
  text: string;
  symbol: string;
  stockName?: string;
  market: string;
  sourceName?: string;
  sourceUrl?: string;
  publishedAt?: string;
}): {
  market: string;
  symbol: string;
  stockName: string;
  category: 'REVENUE' | 'MOPS' | 'EARNINGS_CALL' | 'RISK' | 'US_CATALYST';
  signalLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  headline: string;
  summaryPoints: string[];
  riskNote: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string;
};

export declare function buildPreMarketBrief(input: {
  usWatchlist?: Array<Record<string, unknown>>;
  twWatchlist?: Array<Record<string, unknown>>;
  usDigests?: Array<Record<string, unknown>>;
  twDigests?: Array<Record<string, unknown>>;
  dateStr?: string;
}): {
  briefDate: string;
  title: string;
  usSnapshot: string;
  twFocus: string;
  linkageHighlights: string[];
  riskAlerts: string[];
};
