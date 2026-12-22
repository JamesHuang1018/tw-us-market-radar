import type { MarketCode, SuggestedDefaultsResponse } from '../types';

const US_TICKER_RE = /^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/;
const TW_TICKER_RE = /^[0-9]{4,6}[A-Z]{0,2}$/;

export interface SuggestionDraftState {
  thesis: string;
  linkedInput: string;
  thesisDirty: boolean;
  linkedDirty: boolean;
}

export interface SuggestionMergeResult {
  nextThesis: string;
  nextLinkedInput: string;
  appliedThesis: boolean;
  appliedLinked: boolean;
  pendingSuggestion: SuggestedDefaultsResponse | null;
  previousDraft: { thesis: string; linkedInput: string } | null;
}

export function parseLinkedUsInput(rawInput: string): string[] {
  return Array.from(
    new Set(
      String(rawInput || '')
        .split(/[,，\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter((s) => US_TICKER_RE.test(s) && !TW_TICKER_RE.test(s))
    )
  ).slice(0, 10);
}

export function buildVisibleUsChips(
  availableUsSymbols: string[],
  currentLinked: string[]
): string[] {
  return Array.from(new Set([...availableUsSymbols, ...currentLinked])).filter(
    (s) => US_TICKER_RE.test(s) && !TW_TICKER_RE.test(s)
  );
}

export function detectCrossMarketInput(rawInput: string, market: MarketCode): string | null {
  const trimmed = String(rawInput || '').trim().toUpperCase();
  if (!trimmed) return null;
  if (market === 'TW') {
    const stripped = trimmed.replace(/\.(TW|TWO)$/i, '');
    if (US_TICKER_RE.test(stripped) && !TW_TICKER_RE.test(stripped)) {
      return '此為美股代號格式，請切換至「美股專區」新增，勿混合台美股。';
    }
    return null;
  }
  if (/^[0-9]{4,6}[A-Z]{0,2}(\.(TW|TWO))?$/.test(trimmed)) {
    return '此為台股代號格式，請切換至「台股專區」新增，勿混合台美股。';
  }
  return null;
}

export function mergeSuggestionIntoForm({
  market,
  draft,
  suggestion,
  forceApply = false,
  requestSeq,
  latestSeq,
}: {
  market: MarketCode;
  draft: SuggestionDraftState;
  suggestion: SuggestedDefaultsResponse;
  forceApply?: boolean;
  requestSeq: number;
  latestSeq: number;
}): SuggestionMergeResult {
  if (requestSeq !== latestSeq) {
    return {
      nextThesis: draft.thesis,
      nextLinkedInput: draft.linkedInput,
      appliedThesis: false,
      appliedLinked: false,
      pendingSuggestion: null,
      previousDraft: null,
    };
  }

  const sanitizedThesis = String(suggestion.thesis || '').trim().slice(0, 500);
  const sanitizedLinked =
    market === 'TW' ? parseLinkedUsInput((suggestion.linkedUsSymbols || []).join(', ')) : [];
  const nextLinkedStr = sanitizedLinked.join(', ');

  const sanitizedSuggestion: SuggestedDefaultsResponse = {
    ...suggestion,
    market,
    thesis: sanitizedThesis,
    linkedUsSymbols: sanitizedLinked,
  };

  if (forceApply) {
    const hadExisting = Boolean(draft.thesis.trim() || draft.linkedInput.trim());
    return {
      nextThesis: sanitizedThesis || draft.thesis,
      nextLinkedInput: market === 'TW' ? nextLinkedStr : '',
      appliedThesis: Boolean(sanitizedThesis),
      appliedLinked: market === 'TW' && sanitizedLinked.length > 0,
      pendingSuggestion: null,
      previousDraft: hadExisting
        ? { thesis: draft.thesis, linkedInput: draft.linkedInput }
        : null,
    };
  }

  const canApplyThesis = Boolean(sanitizedThesis) && (!draft.thesisDirty || !draft.thesis.trim());
  const canApplyLinked =
    market === 'TW' &&
    sanitizedLinked.length > 0 &&
    (!draft.linkedDirty || !draft.linkedInput.trim());

  const thesisBlocked = Boolean(sanitizedThesis) && !canApplyThesis;
  const linkedBlocked =
    market === 'TW' && sanitizedLinked.length > 0 && !canApplyLinked;

  return {
    nextThesis: canApplyThesis ? sanitizedThesis : draft.thesis,
    nextLinkedInput:
      market === 'TW'
        ? canApplyLinked
          ? nextLinkedStr
          : draft.linkedInput
        : '',
    appliedThesis: canApplyThesis,
    appliedLinked: canApplyLinked,
    pendingSuggestion: thesisBlocked || linkedBlocked ? sanitizedSuggestion : null,
    previousDraft: null,
  };
}
