import { useState, type FormEvent } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { MarketCode, WatchlistItem } from '../types';

interface Props {
  market: MarketCode;
  watchlist: WatchlistItem[];
  onClose: () => void;
  onAnalyze: (payload: {
    market: MarketCode;
    symbol: string;
    stockName: string;
    sourceName: string;
    rawText: string;
  }) => Promise<void>;
}

export function PasteAnalyzerModal({ market, watchlist, onClose, onAnalyze }: Props) {
  const isTw = market === 'TW';
  const [selectedSymbol, setSelectedSymbol] = useState(watchlist[0]?.symbol ?? '');
  const [customSymbol, setCustomSymbol] = useState('');
  const [sourceName, setSourceName] = useState(
    isTw ? '法說會簡報 / MOPS 重大訊息原文' : '美股財報 / Earnings Call 原文'
  );
  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const symbol = (selectedSymbol === '__CUSTOM__' ? customSymbol : selectedSymbol)
      .trim()
      .toUpperCase();
    if (!symbol) {
      setError('請選擇或輸入股票代號');
      return;
    }
    if (rawText.trim().length < 15) {
      setError('請貼上至少 15 字以上的公告、月營收或法說會內容');
      return;
    }

    const matched = watchlist.find((w) => w.symbol === symbol);

    setSubmitting(true);
    try {
      await onAnalyze({
        market,
        symbol,
        stockName: matched?.name || symbol,
        sourceName: sourceName.trim() || (isTw ? 'MOPS / 法說會降噪' : '美股公告降噪'),
        rawText: rawText.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '降噪分析失敗');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="analyzer-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="analyzer-modal-title" className="modal-title">
            {isTw ? '台股重訊 / 法說會原文降噪提煉' : '美股財報 / 公告原文降噪提煉'}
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
              <label htmlFor="analyze-symbol">對應{isTw ? '台股' : '美股'}標的</label>
              {watchlist.length > 0 ? (
                <select
                  id="analyze-symbol"
                  className="select"
                  value={selectedSymbol}
                  onChange={(e) => setSelectedSymbol(e.target.value)}
                >
                  {watchlist.map((item) => (
                    <option key={item.id} value={item.symbol}>
                      {item.symbol} — {item.name}
                    </option>
                  ))}
                  <option value="__CUSTOM__">自行輸入其他{isTw ? '台股' : '美股'}代號…</option>
                </select>
              ) : (
                <input
                  id="analyze-symbol"
                  className="input mono"
                  value={customSymbol}
                  onChange={(e) => setCustomSymbol(e.target.value.toUpperCase())}
                  placeholder={isTw ? '例如 2330' : '例如 NVDA'}
                />
              )}
            </div>

            {selectedSymbol === '__CUSTOM__' && watchlist.length > 0 && (
              <div className="field">
                <label htmlFor="analyze-custom-symbol">自訂{isTw ? '台股' : '美股'}代號</label>
                <input
                  id="analyze-custom-symbol"
                  className="input mono"
                  value={customSymbol}
                  onChange={(e) => setCustomSymbol(e.target.value.toUpperCase())}
                  placeholder={isTw ? '例如 2382' : '例如 AVGO'}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="analyze-source">資料來源標籤</label>
              <input
                id="analyze-source"
                className="input"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                maxLength={100}
              />
            </div>

            <div className="field">
              <label htmlFor="analyze-text">貼上原始長文（MOPS 重訊、月營收公告或法說會摘要）</label>
              <textarea
                id="analyze-text"
                className="textarea"
                style={{ minHeight: '165px' }}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  isTw
                    ? '貼上公開資訊觀測站重訊、月營收說明或法說會 Q&A 紀錄，系統會自動萃取出核心數據、重點條列與風險警訊…'
                    : 'Paste earnings release highlights, guidance changes, or conference call excerpts to extract key signals and risks...'
                }
                maxLength={12000}
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className={`btn ${isTw ? 'btn-tw' : 'btn-us'}`}
              disabled={submitting}
            >
              <Sparkles size={14} />
              {submitting ? '降噪提煉中…' : '提煉並存入情報庫'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
