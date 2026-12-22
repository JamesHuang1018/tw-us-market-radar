import { useState, type FormEvent } from 'react';
import { Search, X } from 'lucide-react';
import type { MarketCode, WatchlistItem } from '../types';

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
  onClose: () => void;
  onSave: (values: WatchlistFormValues) => Promise<void>;
}

export function WatchlistModal({
  market,
  initialItem,
  availableUsSymbols,
  onClose,
  onSave,
}: Props) {
  const isTw = market === 'TW';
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

  const [lookupLoading, setLookupLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedLinked = Array.from(
    new Set(
      linkedInput
        .split(/[,，\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/.test(s))
    )
  ).slice(0, 10);

  const toggleLinkedUs = (usSym: string) => {
    const set = new Set(parsedLinked);
    if (set.has(usSym)) {
      set.delete(usSym);
    } else if (set.size < 10) {
      set.add(usSym);
    }
    setLinkedInput(Array.from(set).join(', '));
  };

  const handleLookup = async () => {
    setError(null);
    const trimmed = symbol.trim().toUpperCase();
    if (!trimmed) {
      setError(isTw ? '請先輸入台股代號（例如 2330）' : '請先輸入美股代號（例如 NVDA）');
      return;
    }
    setLookupLoading(true);
    try {
      const res = await fetch(
        `/api/lookup?market=${market}&symbol=${encodeURIComponent(trimmed)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '查詢代號失敗');
        return;
      }
      setSymbol(data.symbol);
      if (data.name) setName(data.name);
      if (typeof data.latestPrice === 'number') setLatestPrice(data.latestPrice);
      if (typeof data.changePercent === 'number') setChangePercent(data.changePercent);
      if (data.monthlyRevenueSummary) setMonthlyRevenueSummary(data.monthlyRevenueSummary);
    } catch {
      setError('無法連線取得即時報價，您仍可直接手動填寫名稱後儲存');
    } finally {
      setLookupLoading(false);
    }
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

    if (isTw) {
      if (/^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/.test(cleanedSym)) {
        setError('此為美股代號格式，請切換至「美股情報追蹤」專區新增，勿混合台美股。');
        return;
      }
      if (!/^[0-9]{4,6}[A-Z]{0,2}$/.test(cleanedSym)) {
        setError('台股代號格式應為 4~6 碼數字（如 2330、0050、00878、00631L）');
        return;
      }
    } else {
      if (/^[0-9]{4,6}[A-Z]{0,2}(\.(TW|TWO))?$/.test(cleanedSym)) {
        setError('此為台股代號格式，請切換至「台股情報降噪」專區新增，勿混合台美股。');
        return;
      }
      if (!/^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/.test(cleanedSym)) {
        setError('美股代號格式不正確（如 NVDA、TSM、AAPL、BRK.B、^SOX）');
        return;
      }
    }

    if (!name.trim()) {
      setError('請輸入標的名稱，或先點選「查詢代號」自動帶入');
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

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="watchlist-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="watchlist-modal-title" className="modal-title">
            {initialItem ? '編輯' : '新增'}
            {isTw ? '台股追蹤標的（TW）' : '美股追蹤標的（US）'}
          </h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
              <div className="field-error" role="alert">
                {error}
              </div>
            )}

            <div className="field">
              <label htmlFor="watch-symbol">
                {isTw ? '台股代號（僅限台股，如 2330、2382、00878）' : '美股代號（僅限美股，如 NVDA、TSM、AAPL）'}
              </label>
              <div className="field-row">
                <input
                  id="watch-symbol"
                  className="input mono"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder={isTw ? '例如 2330' : '例如 NVDA'}
                  maxLength={12}
                  disabled={Boolean(initialItem)}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleLookup}
                  disabled={lookupLoading}
                >
                  <Search size={14} />
                  {lookupLoading ? '查詢中…' : '查詢代號'}
                </button>
              </div>
              {latestPrice !== null && (
                <span className="field-hint mono">
                  已帶入參考價：{isTw ? 'NT$' : '$'}
                  {latestPrice}
                  {changePercent !== null
                    ? ` (${changePercent >= 0 ? '+' : ''}${changePercent}%)`
                    : ''}
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="watch-name">標的名稱</label>
              <input
                id="watch-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isTw ? '例如 台積電' : '例如 NVIDIA Corp.'}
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
                placeholder={isTw ? '例如 AI 伺服器、晶圓代工、高股息 ETF' : '例如 AI 晶片、雲端巨頭、半導體 ADR'}
                maxLength={60}
              />
            </div>

            <div className="field">
              <label htmlFor="watch-thesis">降噪追蹤重點（你的個人投資假設）</label>
              <textarea
                id="watch-thesis"
                className="textarea"
                value={thesis}
                onChange={(e) => setThesis(e.target.value)}
                placeholder="例如：只在意月營收年增率是否維持 >20%、毛利率指引與 CoWoS 擴產進度，過濾短線雜訊。"
                maxLength={500}
              />
            </div>

            {isTw && (
              <div className="field">
                <label htmlFor="watch-linked-us">
                  連動美股代號（選填，用於盤前晨報供應鏈對照）
                </label>
                <input
                  id="watch-linked-us"
                  className="input mono"
                  value={linkedInput}
                  onChange={(e) => setLinkedInput(e.target.value.toUpperCase())}
                  placeholder="以逗號分隔，例如：NVDA, TSM, AAPL"
                  maxLength={120}
                />
                {availableUsSymbols.length > 0 && (
                  <div className="quick-us-chips">
                    {availableUsSymbols.map((usSym) => {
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
                  台股與美股清單完全獨立管理，此欄位僅用於盤前晨報生成連動提示。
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
              {saving ? '儲存中…' : initialItem ? '儲存變更' : `加入${isTw ? '台股' : '美股'}清單`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
