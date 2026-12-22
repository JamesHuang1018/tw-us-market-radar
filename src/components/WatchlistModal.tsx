import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Loader2, RefreshCw, Search, Sparkles, Undo2, X } from 'lucide-react';
import type {
  LookupResponse,
  MarketCode,
  SuggestedDefaultsRequest,
  SuggestedDefaultsResponse,
  TwSearchResult,
  WatchlistItem,
} from '../types';
import {
  buildVisibleUsChips,
  detectCrossMarketInput,
  mergeSuggestionIntoForm,
  parseLinkedUsInput,
} from '../utils/watchlistSuggestion';

export interface WatchlistFormValues {
  symbol: string;
  name: string;
  sector: string;
  thesis: string;
  linkedUsSymbols: string[];
  latestPrice: number | null;
  changePercent: number | null;
  monthlyRevenueSummary: string;
}

interface Props {
  market: MarketCode;
  initialItem: WatchlistItem | null;
  availableUsSymbols: string[];
  isAuthenticated: boolean;
  onRequestSignIn: () => Promise<unknown>;
  onSuggestDefaults: (
    payload: SuggestedDefaultsRequest,
    signal?: AbortSignal
  ) => Promise<SuggestedDefaultsResponse | null>;
  onClose: () => void;
  onSave: (values: WatchlistFormValues) => Promise<void>;
}

const TW_TICKER_RE = /^[0-9]{4,6}[A-Z]{0,2}$/;
const US_TICKER_RE = /^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/;

export function WatchlistModal({
  market,
  initialItem,
  availableUsSymbols,
  isAuthenticated,
  onRequestSignIn,
  onSuggestDefaults,
  onClose,
  onSave,
}: Props) {
  const isTw = market === 'TW';
  const isEdit = Boolean(initialItem);

  const [symbol, setSymbol] = useState(initialItem?.symbol ?? '');
  const [name, setName] = useState(initialItem?.name ?? '');
  const [sector, setSector] = useState(initialItem?.sector ?? '');
  const [thesis, setThesis] = useState(initialItem?.thesis ?? '');
  const [linkedInput, setLinkedInput] = useState(
    (initialItem?.linkedUsSymbols ?? []).join(', ')
  );
  const [latestPrice, setLatestPrice] = useState<number | null>(
    initialItem?.latestPrice ?? null
  );
  const [changePercent, setChangePercent] = useState<number | null>(
    initialItem?.changePercent ?? null
  );
  const [monthlyRevenueSummary, setMonthlyRevenueSummary] = useState(
    initialItem?.monthlyRevenueSummary ?? ''
  );

  // TW keyword/code combobox state (Add mode only)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TwSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDegraded, setSearchDegraded] = useState(false);
  const [crossMarketNotice, setCrossMarketNotice] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selectedExchangeLabel, setSelectedExchangeLabel] = useState<string>('');

  // AI default suggestion & dirty-state anti-overwrite tracking
  const [thesisDirty, setThesisDirty] = useState(Boolean(initialItem?.thesis?.trim()));
  const [linkedDirty, setLinkedDirty] = useState(
    Boolean((initialItem?.linkedUsSymbols ?? []).length > 0)
  );
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestSource, setSuggestSource] = useState<'gemini' | 'fallback' | null>(null);
  const [thesisSuggested, setThesisSuggested] = useState(false);
  const [linkedSuggested, setLinkedSuggested] = useState(false);
  const [pendingSuggestion, setPendingSuggestion] = useState<SuggestedDefaultsResponse | null>(
    null
  );
  const [previousDraft, setPreviousDraft] = useState<{
    thesis: string;
    linkedInput: string;
  } | null>(null);
  const [liveStatus, setLiveStatus] = useState('');

  const [lookupLoading, setLookupLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isComposingRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const suggestSeqRef = useRef(0);
  const draftRef = useRef({
    thesis,
    linkedInput,
    thesisDirty,
    linkedDirty,
  });

  useEffect(() => {
    draftRef.current = { thesis, linkedInput, thesisDirty, linkedDirty };
  }, [thesis, linkedInput, thesisDirty, linkedDirty]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      suggestAbortRef.current?.abort();
    };
  }, []);

  const parsedLinked = useMemo(() => parseLinkedUsInput(linkedInput), [linkedInput]);
  const visibleUsChips = useMemo(
    () => (isTw ? buildVisibleUsChips(availableUsSymbols, parsedLinked) : []),
    [isTw, availableUsSymbols, parsedLinked]
  );

  const isValidCurrentSymbol = useMemo(() => {
    const cleaned = symbol.trim().toUpperCase();
    if (!cleaned) return false;
    return isTw ? TW_TICKER_RE.test(cleaned) : US_TICKER_RE.test(cleaned);
  }, [symbol, isTw]);

  // Debounced TW keyword/code search
  useEffect(() => {
    if (!isTw || isEdit) return;
    const trimmed = searchQuery.trim();
    const crossMsg = detectCrossMarketInput(trimmed, 'TW');
    setCrossMarketNotice(crossMsg);

    if (!trimmed || crossMsg) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchLoading(false);
      setActiveIndex(-1);
      if (!trimmed) setSearchOpen(false);
      return;
    }

    if (isComposingRef.current) return;

    const timer = window.setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const reqSeq = ++searchSeqRef.current;

      setSearchLoading(true);
      try {
        const res = await fetch(
          `/api/tw/search?q=${encodeURIComponent(trimmed)}&limit=10`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          if (reqSeq === searchSeqRef.current) {
            setSearchResults([]);
            setSearchLoading(false);
          }
          return;
        }
        const data = await res.json();
        if (reqSeq !== searchSeqRef.current) return;

        if (data.crossMarketWarning) {
          setCrossMarketNotice('此為美股代號格式，請切換至「美股專區」新增，勿混合台美股。');
          setSearchResults([]);
          setSearchOpen(false);
        } else {
          const list = Array.isArray(data.results) ? (data.results as TwSearchResult[]) : [];
          setSearchResults(list);
          setSearchDegraded(Boolean(data.degraded));
          setActiveIndex(list.length > 0 ? 0 : -1);
          setSearchOpen(true);
          setLiveStatus(
            list.length > 0 ? `找到 ${list.length} 筆台股標的` : '查無符合的台股標的'
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError' && reqSeq === searchSeqRef.current) {
          setSearchResults([]);
        }
      } finally {
        if (reqSeq === searchSeqRef.current) {
          setSearchLoading(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [searchQuery, isTw, isEdit]);

  const requestDefaults = useCallback(
    async ({
      targetSymbol,
      targetName,
      targetSector,
      targetRevenue,
      forceApply = false,
      refresh = false,
    }: {
      targetSymbol: string;
      targetName: string;
      targetSector: string;
      targetRevenue: string;
      forceApply?: boolean;
      refresh?: boolean;
    }) => {
      if (!isAuthenticated) return;
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      const reqSeq = ++suggestSeqRef.current;

      setSuggestLoading(true);
      setPendingSuggestion(null);
      try {
        const suggestion = await onSuggestDefaults(
          {
            market,
            symbol: targetSymbol,
            name: targetName,
            sector: targetSector,
            monthlyRevenueSummary: isTw ? targetRevenue : undefined,
            refresh,
          },
          controller.signal
        );
        if (!suggestion || reqSeq !== suggestSeqRef.current) return;

        const merged = mergeSuggestionIntoForm({
          market,
          draft: draftRef.current,
          suggestion,
          forceApply,
          requestSeq: reqSeq,
          latestSeq: suggestSeqRef.current,
        });

        setSuggestSource(suggestion.source);
        if (merged.appliedThesis) {
          setThesis(merged.nextThesis);
          setThesisDirty(false);
          setThesisSuggested(true);
        }
        if (isTw && merged.appliedLinked) {
          setLinkedInput(merged.nextLinkedInput);
          setLinkedDirty(false);
          setLinkedSuggested(true);
        }
        if (merged.pendingSuggestion) {
          setPendingSuggestion(merged.pendingSuggestion);
        }
        if (merged.previousDraft) {
          setPreviousDraft(merged.previousDraft);
        }
        setLiveStatus('已取得追蹤重點與連動標的建議');
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          // Non-blocking: ignore transient suggestion failures so user can save smoothly
        }
      } finally {
        if (reqSeq === suggestSeqRef.current) {
          setSuggestLoading(false);
        }
      }
    },
    [isAuthenticated, market, isTw, onSuggestDefaults]
  );

  const fetchLookupDetails = useCallback(
    async (targetSymbol: string, triggerSuggestion: boolean, initialMeta?: { name: string; sector: string }) => {
      setLookupLoading(true);
      try {
        const res = await fetch(
          `/api/lookup?market=${market}&symbol=${encodeURIComponent(targetSymbol)}`
        );
        const data = (await res.json()) as Partial<LookupResponse> & { error?: string };
        if (!res.ok) {
          setError(data.error || '查詢代號失敗');
          return;
        }
        const resolvedSymbol = data.symbol || targetSymbol;
        const resolvedName = data.name || initialMeta?.name || resolvedSymbol;
        const resolvedSector = data.sector || initialMeta?.sector || '';
        const resolvedRev = data.monthlyRevenueSummary || '';

        setSymbol(resolvedSymbol);
        if (resolvedName) setName(resolvedName);
        if (resolvedSector) setSector(resolvedSector);
        if (data.exchangeLabel) setSelectedExchangeLabel(data.exchangeLabel);
        if (typeof data.latestPrice === 'number') setLatestPrice(data.latestPrice);
        if (typeof data.changePercent === 'number') setChangePercent(data.changePercent);
        if (isTw && resolvedRev) setMonthlyRevenueSummary(resolvedRev);

        if (triggerSuggestion) {
          void requestDefaults({
            targetSymbol: resolvedSymbol,
            targetName: resolvedName,
            targetSector: resolvedSector,
            targetRevenue: resolvedRev,
          });
        }
      } catch {
        setError('無法連線取得即時報價，您仍可直接手動填寫名稱後儲存');
      } finally {
        setLookupLoading(false);
      }
    },
    [market, isTw, requestDefaults]
  );

  const handleSelectTwResult = (item: TwSearchResult) => {
    setError(null);
    setCrossMarketNotice(null);
    setSearchOpen(false);
    setSearchQuery(`${item.symbol} ${item.name}`);

    const switchingSymbol = symbol.trim().toUpperCase() !== item.symbol;
    if (switchingSymbol) {
      suggestAbortRef.current?.abort();
      setSuggestSource(null);
      setThesisSuggested(false);
      setLinkedSuggested(false);
      setPendingSuggestion(null);
      setPreviousDraft(null);
      setLatestPrice(null);
      setChangePercent(null);
      setMonthlyRevenueSummary('');
      if (!thesisDirty) setThesis('');
      if (!linkedDirty) setLinkedInput('');
    }

    setSymbol(item.symbol);
    setName(item.name);
    setSector(item.sector);
    setSelectedExchangeLabel(item.exchangeLabel);

    // Parallel non-blocking quote/revenue fetch + AI defaults suggestion
    void fetchLookupDetails(item.symbol, false, { name: item.name, sector: item.sector });
    void requestDefaults({
      targetSymbol: item.symbol,
      targetName: item.name,
      targetSector: item.sector,
      targetRevenue: '',
    });
  };

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingRef.current) return;

    if (e.key === 'ArrowDown') {
      if (!searchOpen && searchResults.length > 0) {
        e.preventDefault();
        setSearchOpen(true);
        setActiveIndex(0);
        return;
      }
      if (searchResults.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % searchResults.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (searchResults.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? searchResults.length - 1 : prev - 1));
      }
    } else if (e.key === 'Enter' && searchOpen && activeIndex >= 0 && searchResults[activeIndex]) {
      e.preventDefault();
      handleSelectTwResult(searchResults[activeIndex]);
    } else if (e.key === 'Escape') {
      if (searchOpen) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(false);
      }
    }
  };

  const toggleLinkedUs = (usSym: string) => {
    const set = new Set(parsedLinked);
    if (set.has(usSym)) {
      set.delete(usSym);
    } else if (set.size < 10) {
      set.add(usSym);
    }
    setLinkedInput(Array.from(set).join(', '));
    setLinkedDirty(true);
    setLinkedSuggested(false);
  };

  const handleLookup = async () => {
    setError(null);
    const trimmed = symbol.trim().toUpperCase();
    if (!trimmed) {
      setError(isTw ? '請先輸入台股代號（例如 2330）' : '請先輸入美股代號（例如 NVDA）');
      return;
    }
    const crossMsg = detectCrossMarketInput(trimmed, market);
    if (crossMsg) {
      setError(crossMsg);
      return;
    }
    await fetchLookupDetails(trimmed, !isEdit);
  };

  const handleRegenerateDefaults = () => {
    if (!isValidCurrentSymbol || suggestLoading) return;
    void requestDefaults({
      targetSymbol: symbol.trim().toUpperCase(),
      targetName: name.trim() || symbol.trim().toUpperCase(),
      targetSector: sector.trim(),
      targetRevenue: monthlyRevenueSummary,
      forceApply: true,
      refresh: true,
    });
  };

  const handleApplyPendingSuggestion = () => {
    if (!pendingSuggestion) return;
    setPreviousDraft({ thesis, linkedInput });
    if (pendingSuggestion.thesis) {
      setThesis(pendingSuggestion.thesis);
      setThesisDirty(false);
      setThesisSuggested(true);
    }
    if (isTw && pendingSuggestion.linkedUsSymbols.length > 0) {
      setLinkedInput(pendingSuggestion.linkedUsSymbols.join(', '));
      setLinkedDirty(false);
      setLinkedSuggested(true);
    }
    setPendingSuggestion(null);
  };

  const handleUndoDraft = () => {
    if (!previousDraft) return;
    setThesis(previousDraft.thesis);
    setLinkedInput(previousDraft.linkedInput);
    setThesisDirty(Boolean(previousDraft.thesis.trim()));
    setLinkedDirty(Boolean(previousDraft.linkedInput.trim()));
    setThesisSuggested(false);
    setLinkedSuggested(false);
    setPreviousDraft(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const rawTrimmed = symbol.trim().toUpperCase();
    const cleanedSym = isTw ? rawTrimmed.replace(/\.(TW|TWO)$/i, '') : rawTrimmed;
    if (!cleanedSym) {
      setError('請輸入股票代號');
      return;
    }

    const crossMsg = detectCrossMarketInput(cleanedSym, market);
    if (crossMsg) {
      setError(crossMsg);
      return;
    }

    if (isTw && !TW_TICKER_RE.test(cleanedSym)) {
      setError('台股代號格式應為 4~6 碼數字（如 2330、0050、00878、00631L）');
      return;
    }
    if (!isTw && !US_TICKER_RE.test(cleanedSym)) {
      setError('美股代號格式不正確（如 NVDA、TSM、AAPL、BRK.B、^SOX）');
      return;
    }

    if (!name.trim()) {
      setError('請輸入標的名稱，或先搜尋／點選「查詢代號」自動帶入');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        symbol: cleanedSym,
        name: name.trim().slice(0, 80),
        sector: (sector.trim() || (isTw ? '台股自選' : '美股自選')).slice(0, 60),
        thesis: thesis.trim().slice(0, 500),
        linkedUsSymbols: isTw ? parsedLinked : [],
        latestPrice,
        changePercent,
        monthlyRevenueSummary: isTw ? monthlyRevenueSummary.slice(0, 240) : '',
      });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg && !msg.startsWith('{') ? msg : '儲存追蹤標的失敗，請確認權限後重試');
    } finally {
      setSaving(false);
    }
  };

  const priceColorClass =
    changePercent === null || changePercent === 0
      ? 'color-neutral'
      : isTw
        ? changePercent > 0
          ? 'color-red'
          : 'color-green'
        : changePercent > 0
          ? 'color-green'
          : 'color-red';

  const suggestionBadgeText =
    suggestSource === 'gemini' ? 'AI 建議，可自由修改' : '系統預設，可自由修改';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="watchlist-modal-title"
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="watchlist-modal-title" className="modal-title">
            {isEdit ? '編輯' : '新增'}
            {isTw ? '台股追蹤標的（TW）' : '美股追蹤標的（US）'}
          </h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <span className="sr-only" aria-live="polite">
              {liveStatus}
            </span>

            {error && (
              <div className="field-error" role="alert">
                {error}
              </div>
            )}

            {/* TW Keyword & Code Unified Search Combobox (Add mode only) */}
            {isTw && !isEdit && (
              <div className="field">
                <label htmlFor="watch-tw-search">
                  快速搜尋台股（支援代號、中文名稱、ETF 或產業關鍵字）
                </label>
                <div className="combobox-wrapper">
                  <div className="combobox-input-box">
                    <Search size={15} className="combobox-icon" aria-hidden="true" />
                    <input
                      id="watch-tw-search"
                      className="input combobox-input"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={searchOpen}
                      aria-controls="tw-search-listbox"
                      aria-activedescendant={
                        searchOpen && activeIndex >= 0
                          ? `tw-search-option-${activeIndex}`
                          : undefined
                      }
                      aria-busy={searchLoading}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onFocus={() => {
                        if (searchResults.length > 0) setSearchOpen(true);
                      }}
                      onBlur={() => {
                        window.setTimeout(() => setSearchOpen(false), 120);
                      }}
                      onCompositionStart={() => {
                        isComposingRef.current = true;
                      }}
                      onCompositionEnd={(e) => {
                        isComposingRef.current = false;
                        setSearchQuery(e.currentTarget.value);
                      }}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="輸入「台積電」、「高股息」、「散熱」、「2330」或「00878」…"
                      maxLength={40}
                      autoComplete="off"
                    />
                    {searchLoading && (
                      <Loader2 size={15} className="combobox-spinner icon-spin" aria-hidden="true" />
                    )}
                  </div>

                  {searchOpen && (
                    <ul id="tw-search-listbox" role="listbox" className="combobox-listbox">
                      {searchResults.length === 0 ? (
                        <li className="combobox-empty">
                          查無符合「{searchQuery.trim()}」的台股標的，仍可於下方手動輸入代號查詢。
                        </li>
                      ) : (
                        searchResults.map((item, idx) => (
                          <li
                            key={item.symbol}
                            id={`tw-search-option-${idx}`}
                            role="option"
                            aria-selected={idx === activeIndex}
                            className={`combobox-option ${idx === activeIndex ? 'active' : ''}`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectTwResult(item);
                            }}
                            onMouseEnter={() => setActiveIndex(idx)}
                          >
                            <div className="combobox-option-main">
                              <span className="mono combobox-symbol">{item.symbol}</span>
                              <span className="combobox-name">{item.name}</span>
                              <span
                                className={`exchange-badge ${
                                  item.exchange === 'TPEx' ? 'exchange-tpex' : 'exchange-twse'
                                }`}
                              >
                                {item.exchangeLabel}
                              </span>
                            </div>
                            <span className="ticker-sector">{item.sector}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </div>

                {crossMarketNotice && (
                  <div className="field-error" role="alert">
                    {crossMarketNotice}
                  </div>
                )}
                {searchDegraded && searchOpen && (
                  <span className="field-hint">
                    部分官方目錄暫時連線較慢，若未找到標的請直接於下方輸入代號查詢。
                  </span>
                )}
              </div>
            )}

            <div className="field">
              <label htmlFor="watch-symbol">
                {isTw
                  ? '台股代號（僅限台股，如 2330、2382、00878）'
                  : '美股代號（僅限美股，如 NVDA、TSM、AAPL）'}
              </label>
              <div className="field-row">
                <input
                  id="watch-symbol"
                  className="input mono"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder={isTw ? '例如 2330' : '例如 NVDA'}
                  maxLength={12}
                  disabled={isEdit}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleLookup}
                  disabled={lookupLoading}
                >
                  <Search size={14} />
                  {lookupLoading ? '查詢中…' : isEdit ? '更新報價' : '查詢代號'}
                </button>
              </div>
              {latestPrice !== null && (
                <span className="field-hint mono">
                  {selectedExchangeLabel ? `${selectedExchangeLabel}｜` : ''}
                  參考價：{isTw ? 'NT$' : '$'}
                  {latestPrice.toLocaleString()}{' '}
                  {changePercent !== null && (
                    <span className={priceColorClass}>
                      ({changePercent >= 0 ? '+' : ''}
                      {changePercent.toFixed(2)}%)
                    </span>
                  )}
                </span>
              )}
            </div>

            <div className="field-grid-2">
              <div className="field">
                <label htmlFor="watch-name">標的名稱</label>
                <input
                  id="watch-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isTw ? '選取搜尋結果將自動帶入' : '例如 NVIDIA Corp.'}
                  maxLength={80}
                />
              </div>

              <div className="field">
                <label htmlFor="watch-sector">產業 / 族群標籤</label>
                <input
                  id="watch-sector"
                  className="input"
                  value={sector}
                  onChange={(e) => setSector(e.target.value)}
                  placeholder={
                    isTw ? '自動帶入（如 半導體業、高股息 ETF）' : '例如 Semiconductors、AI 晶片'
                  }
                  maxLength={60}
                />
              </div>
            </div>

            {pendingSuggestion && (
              <div className="ai-pending-bar" role="status">
                <span>
                  <Sparkles size={13} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
                  追蹤重點與關聯建議已就緒（已保留你的手動輸入）
                </span>
                <div className="ai-pending-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleApplyPendingSuggestion}
                  >
                    套用建議
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setPendingSuggestion(null)}
                  >
                    略過
                  </button>
                </div>
              </div>
            )}

            <div className="field">
              <div className="field-label-row">
                <div className="field-label-left">
                  <label htmlFor="watch-thesis">降噪追蹤重點（你的個人投資假設）</label>
                  {thesisSuggested && !suggestLoading && (
                    <span className="ai-badge">
                      <Sparkles size={11} />
                      {suggestionBadgeText}
                    </span>
                  )}
                  {suggestLoading && (
                    <span className="ai-status-inline">
                      <Loader2 size={12} className="icon-spin" />
                      智慧建議生成中…
                    </span>
                  )}
                </div>
                <div className="field-label-actions">
                  {previousDraft && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleUndoDraft}
                    >
                      <Undo2 size={12} />
                      復原剛才內容
                    </button>
                  )}
                  {isAuthenticated && isValidCurrentSymbol && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleRegenerateDefaults}
                      disabled={suggestLoading}
                    >
                      <RefreshCw size={12} className={suggestLoading ? 'icon-spin' : ''} />
                      重新生成建議
                    </button>
                  )}
                </div>
              </div>
              <textarea
                id="watch-thesis"
                className="textarea"
                value={thesis}
                onChange={(e) => {
                  setThesis(e.target.value);
                  setThesisDirty(true);
                  setThesisSuggested(false);
                }}
                placeholder="例如：只在意月營收年增率是否維持 >20%、毛利率指引與 CoWoS 擴產進度，過濾短線雜訊。"
                maxLength={500}
              />
              {!isAuthenticated && (
                <div className="ai-signin-hint">
                  <span>登入 Google 帳號後，選取標的即可自動產生追蹤重點與連動美股建議。</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void onRequestSignIn()}
                  >
                    立即登入
                  </button>
                </div>
              )}
            </div>

            {isTw && (
              <div className="field">
                <div className="field-label-row">
                  <div className="field-label-left">
                    <label htmlFor="watch-linked-us">
                      連動美股代號（選填，用於盤前晨報供應鏈對照）
                    </label>
                    {linkedSuggested && !suggestLoading && parsedLinked.length > 0 && (
                      <span className="ai-badge">
                        <Sparkles size={11} />
                        {suggestionBadgeText}
                      </span>
                    )}
                  </div>
                </div>
                <input
                  id="watch-linked-us"
                  className="input mono"
                  value={linkedInput}
                  onChange={(e) => {
                    setLinkedInput(e.target.value.toUpperCase());
                    setLinkedDirty(true);
                    setLinkedSuggested(false);
                  }}
                  placeholder="以逗號分隔，例如：NVDA, TSM, AAPL"
                  maxLength={120}
                />
                {visibleUsChips.length > 0 && (
                  <div className="quick-us-chips">
                    {visibleUsChips.map((usSym) => {
                      const selected = parsedLinked.includes(usSym);
                      return (
                        <button
                          key={usSym}
                          type="button"
                          className={`chip-toggle ${selected ? 'selected' : ''}`}
                          onClick={() => toggleLinkedUs(usSym)}
                        >
                          {selected ? '✓ ' : '+ '}
                          {usSym}
                        </button>
                      );
                    })}
                  </div>
                )}
                <span className="field-hint">
                  台股與美股清單完全獨立管理，此欄位僅用於盤前晨報生成供應鏈連動判讀。
                </span>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className={`btn ${isTw ? 'btn-tw' : 'btn-us'}`}
              disabled={saving}
            >
              {saving ? '儲存中…' : isEdit ? '儲存變更' : `加入${isTw ? '台股' : '美股'}清單`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
