export type MarketCode = 'TW' | 'US';

export type SignalCategory = 'REVENUE' | 'MOPS' | 'EARNINGS_CALL' | 'RISK' | 'US_CATALYST';

export type SignalLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface WatchlistItem {
  id: string;
  ownerId: string;
  market: MarketCode;
  symbol: string;
  name: string;
  sector: string;
  thesis: string;
  linkedUsSymbols?: string[];
  latestPrice?: number | null;
  changePercent?: number | null;
  currency: 'TWD' | 'USD';
  monthlyRevenueSummary?: string;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IntelDigest {
  id: string;
  ownerId: string;
  market: MarketCode;
  symbol: string;
  stockName: string;
  category: SignalCategory;
  signalLevel: SignalLevel;
  headline: string;
  summaryPoints: string[];
  riskNote: string;
  sourceName: string;
  sourceUrl?: string;
  publishedAt: string;
  createdAt: string;
}

export interface MorningBrief {
  id: string;
  ownerId: string;
  briefDate: string;
  title: string;
  usSnapshot: string;
  twFocus: string;
  linkageHighlights: string[];
  riskAlerts: string[];
  createdAt: string;
}

export interface TwSearchResult {
  symbol: string;
  name: string;
  exchange: 'TWSE' | 'TPEx';
  exchangeLabel: '上市' | '上櫃';
  assetType: 'STOCK' | 'ETF' | 'TDR' | 'PREF' | 'REIT' | 'ETN';
  sector: string;
}

export interface LookupResponse {
  market: MarketCode;
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  exchangeLabel: string;
  assetType: string;
  latestPrice: number | null;
  changePercent: number | null;
  currency: 'TWD' | 'USD';
  monthlyRevenueSummary: string;
}

export interface SuggestedDefaultsRequest {
  market: MarketCode;
  symbol: string;
  name?: string;
  sector?: string;
  monthlyRevenueSummary?: string;
  refresh?: boolean;
}

export interface SuggestedDefaultsResponse {
  market: MarketCode;
  symbol: string;
  thesis: string;
  linkedUsSymbols: string[];
  source: 'gemini' | 'fallback';
  model: string | null;
  cached: boolean;
}

export type ActiveTab = 'TW' | 'US' | 'BRIEF';
