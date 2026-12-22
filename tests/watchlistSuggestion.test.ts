import { describe, expect, it } from 'vitest';
import {
  buildVisibleUsChips,
  detectCrossMarketInput,
  mergeSuggestionIntoForm,
  parseLinkedUsInput,
} from '../src/utils/watchlistSuggestion';
import type { SuggestedDefaultsResponse } from '../src/types';

const SAMPLE_TW_SUGGESTION: SuggestedDefaultsResponse = {
  market: 'TW',
  symbol: '2330',
  thesis: '追蹤 CoWoS 擴產、2nm 進度與毛利率指引。',
  linkedUsSymbols: ['TSM', 'NVDA', 'AAPL'],
  source: 'gemini',
  model: 'gemini-helium',
  cached: false,
};

describe('WatchlistModal suggestion merge & anti-overwrite logic', () => {
  it('auto-fills empty non-dirty TW fields cleanly', () => {
    const res = mergeSuggestionIntoForm({
      market: 'TW',
      draft: { thesis: '', linkedInput: '', thesisDirty: false, linkedDirty: false },
      suggestion: SAMPLE_TW_SUGGESTION,
      requestSeq: 2,
      latestSeq: 2,
    });
    expect(res.appliedThesis).toBe(true);
    expect(res.appliedLinked).toBe(true);
    expect(res.nextThesis).toBe(SAMPLE_TW_SUGGESTION.thesis);
    expect(res.nextLinkedInput).toBe('TSM, NVDA, AAPL');
    expect(res.pendingSuggestion).toBeNull();
  });

  it('protects user-typed thesis and exposes pendingSuggestion instead of overwriting', () => {
    const res = mergeSuggestionIntoForm({
      market: 'TW',
      draft: {
        thesis: '我自己的核心筆記',
        linkedInput: '',
        thesisDirty: true,
        linkedDirty: false,
      },
      suggestion: SAMPLE_TW_SUGGESTION,
      requestSeq: 3,
      latestSeq: 3,
    });
    expect(res.appliedThesis).toBe(false);
    expect(res.nextThesis).toBe('我自己的核心筆記');
    expect(res.appliedLinked).toBe(true);
    expect(res.nextLinkedInput).toBe('TSM, NVDA, AAPL');
    expect(res.pendingSuggestion?.thesis).toBe(SAMPLE_TW_SUGGESTION.thesis);
  });

  it('overwrites on forceApply and captures previousDraft for 1-step undo', () => {
    const res = mergeSuggestionIntoForm({
      market: 'TW',
      draft: {
        thesis: '舊的手動內容',
        linkedInput: 'AMD',
        thesisDirty: true,
        linkedDirty: true,
      },
      suggestion: SAMPLE_TW_SUGGESTION,
      forceApply: true,
      requestSeq: 4,
      latestSeq: 4,
    });
    expect(res.nextThesis).toBe(SAMPLE_TW_SUGGESTION.thesis);
    expect(res.nextLinkedInput).toBe('TSM, NVDA, AAPL');
    expect(res.previousDraft).toEqual({ thesis: '舊的手動內容', linkedInput: 'AMD' });
  });

  it('discards stale out-of-order responses cleanly', () => {
    const res = mergeSuggestionIntoForm({
      market: 'TW',
      draft: { thesis: '', linkedInput: '', thesisDirty: false, linkedDirty: false },
      suggestion: SAMPLE_TW_SUGGESTION,
      requestSeq: 1,
      latestSeq: 2,
    });
    expect(res.appliedThesis).toBe(false);
    expect(res.nextThesis).toBe('');
    expect(res.pendingSuggestion).toBeNull();
  });

  it('never accepts or emits linkedUsSymbols in US market mode', () => {
    const res = mergeSuggestionIntoForm({
      market: 'US',
      draft: { thesis: '', linkedInput: '', thesisDirty: false, linkedDirty: false },
      suggestion: { ...SAMPLE_TW_SUGGESTION, market: 'US', symbol: 'NVDA' },
      requestSeq: 1,
      latestSeq: 1,
    });
    expect(res.appliedThesis).toBe(true);
    expect(res.appliedLinked).toBe(false);
    expect(res.nextLinkedInput).toBe('');
  });

  it('deduplicates linked US symbols and flags cross-market inputs accurately', () => {
    expect(parseLinkedUsInput('nvda, NVDA, 2330, tsm, ..')).toEqual(['NVDA', 'TSM']);
    expect(buildVisibleUsChips(['AAPL', 'NVDA'], ['NVDA', 'TSM'])).toEqual([
      'AAPL',
      'NVDA',
      'TSM',
    ]);
    expect(detectCrossMarketInput('NVDA', 'TW')).toContain('美股專區');
    expect(detectCrossMarketInput('2330', 'US')).toContain('台股專區');
    expect(detectCrossMarketInput('台積電', 'TW')).toBeNull();
  });
});
