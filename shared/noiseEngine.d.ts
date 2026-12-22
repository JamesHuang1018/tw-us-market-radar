export declare const VALID_MARKETS: readonly ['TW', 'US'];
export declare const TW_SYMBOL_REGEX: RegExp;
export declare const US_SYMBOL_REGEX: RegExp;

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
