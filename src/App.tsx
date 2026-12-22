import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Sunrise,
  Trash2,
} from 'lucide-react';
import {
  auth,
  db,
  getStandaloneUrl,
  handleFirestoreError,
  isEmbeddedPreview,
  OperationType,
  reportFirestoreError,
  signInWithGoogle,
  signOutUser,
} from './firebase';

function getSafeExternalUrl(rawUrl: string | undefined): string {
  const value = String(rawUrl || '').trim();
  if (!value || value.length > 500) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}
import {
  SAMPLE_BRIEF,
  SAMPLE_TW_DIGESTS,
  SAMPLE_TW_WATCHLIST,
  SAMPLE_US_DIGESTS,
  SAMPLE_US_WATCHLIST,
} from './sampleData';
import type {
  ActiveTab,
  IntelDigest,
  MarketCode,
  MorningBrief,
  SignalCategory,
  SuggestedDefaultsRequest,
  SuggestedDefaultsResponse,
  WatchlistItem,
} from './types';
import { WatchlistModal, type WatchlistFormValues } from './components/WatchlistModal';
import { PasteAnalyzerModal } from './components/PasteAnalyzerModal';

const CATEGORY_LABELS: Record<SignalCategory, string> = {
  REVENUE: '月營收',
  MOPS: '重大訊息',
  EARNINGS_CALL: '法說 / 財報',
  RISK: '風險警訊',
  US_CATALYST: '美股催化',
};

const SIGNAL_LABELS = {
  HIGH: '高訊號',
  MEDIUM: '中訊號',
  LOW: '低訊號',
};

function formatPriceChange(changePercent: number | null | undefined, market: MarketCode) {
  if (typeof changePercent !== 'number') {
    return { text: '尚未同步', className: 'color-neutral' };
  }
  const sign = changePercent > 0 ? '+' : '';
  const text = `${sign}${changePercent.toFixed(2)}%`;
  if (changePercent === 0) return { text, className: 'color-neutral' };
  if (market === 'TW') {
    // Taiwan convention: Red = Up, Green = Down
    return { text, className: changePercent > 0 ? 'color-red' : 'color-green' };
  }
  // US convention: Green = Up, Red = Down
  return { text, className: changePercent > 0 ? 'color-green' : 'color-red' };
}

function formatDateTime(iso: string | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('TW');

  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [digests, setDigests] = useState<IntelDigest[]>([]);
  const [briefs, setBriefs] = useState<MorningBrief[]>([]);

  const [selectedSymbolTw, setSelectedSymbolTw] = useState<string | null>(null);
  const [selectedSymbolUs, setSelectedSymbolUs] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [highSignalOnly, setHighSignalOnly] = useState(false);
  const [selectedBriefId, setSelectedBriefId] = useState<string | null>(null);

  const [modalMarket, setModalMarket] = useState<MarketCode | null>(null);
  const [editingItem, setEditingItem] = useState<WatchlistItem | null>(null);
  const [analyzerMarket, setAnalyzerMarket] = useState<MarketCode | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showOpenInBrowserHint, setShowOpenInBrowserHint] = useState(false);

  const standaloneUrl = useMemo(() => getStandaloneUrl(), []);

  useEffect(() => {
    let unsubWatch: (() => void) | null = null;
    let unsubDigests: (() => void) | null = null;
    let unsubBriefs: (() => void) | null = null;

    const cleanup = () => {
      unsubWatch?.();
      unsubDigests?.();
      unsubBriefs?.();
      unsubWatch = null;
      unsubDigests = null;
      unsubBriefs = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      cleanup();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setWatchlist([]);
        setDigests([]);
        setBriefs([]);
        return;
      }

      const watchQ = query(
        collection(db, 'watchlistItems'),
        where('ownerId', '==', nextUser.uid)
      );
      unsubWatch = onSnapshot(
        watchQ,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<WatchlistItem, 'id'>) }))
            .sort((a, b) => a.symbol.localeCompare(b.symbol));
          setWatchlist(items);
        },
        (err) => {
          reportFirestoreError(err, OperationType.LIST, 'watchlistItems');
          setStatusMessage({ type: 'error', text: '讀取追蹤清單權限不足或連線異常' });
        }
      );

      const digestQ = query(
        collection(db, 'intelDigests'),
        where('ownerId', '==', nextUser.uid)
      );
      unsubDigests = onSnapshot(
        digestQ,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<IntelDigest, 'id'>) }))
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
          setDigests(items);
        },
        (err) => {
          reportFirestoreError(err, OperationType.LIST, 'intelDigests');
          setStatusMessage({ type: 'error', text: '讀取情報摘要失敗' });
        }
      );

      const briefQ = query(
        collection(db, 'morningBriefs'),
        where('ownerId', '==', nextUser.uid)
      );
      unsubBriefs = onSnapshot(
        briefQ,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<MorningBrief, 'id'>) }))
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
          setBriefs(items);
        },
        (err) => {
          reportFirestoreError(err, OperationType.LIST, 'morningBriefs');
          setStatusMessage({ type: 'error', text: '讀取盤前晨報失敗' });
        }
      );
    });

    return () => {
      cleanup();
      unsubAuth();
    };
  }, []);

  const isPreview = authReady && !user;

  // Strictly separated TW vs US lists — never mixed
  const twWatchlist = useMemo(
    () => (isPreview ? SAMPLE_TW_WATCHLIST : watchlist.filter((i) => i.market === 'TW')),
    [isPreview, watchlist]
  );
  const usWatchlist = useMemo(
    () => (isPreview ? SAMPLE_US_WATCHLIST : watchlist.filter((i) => i.market === 'US')),
    [isPreview, watchlist]
  );

  const twDigests = useMemo(
    () => (isPreview ? SAMPLE_TW_DIGESTS : digests.filter((d) => d.market === 'TW')),
    [isPreview, digests]
  );
  const usDigests = useMemo(
    () => (isPreview ? SAMPLE_US_DIGESTS : digests.filter((d) => d.market === 'US')),
    [isPreview, digests]
  );

  const displayedBriefs = useMemo(
    () => (isPreview ? [SAMPLE_BRIEF] : briefs),
    [isPreview, briefs]
  );

  const activeBrief = useMemo(() => {
    if (displayedBriefs.length === 0) return null;
    return displayedBriefs.find((b) => b.id === selectedBriefId) ?? displayedBriefs[0];
  }, [displayedBriefs, selectedBriefId]);

  const ensureSignedIn = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const signedIn = await signInWithGoogle();
      setShowOpenInBrowserHint(false);
      return signedIn;
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: string }).code) : '';
      if (
        isEmbeddedPreview() ||
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowOpenInBrowserHint(true);
      }
      setStatusMessage({
        type: 'error',
        text: 'Google 登入未完成，請允許彈出視窗或於獨立瀏覽器分頁開啟後重試。',
      });
      return null;
    }
  };

  const handleSaveWatchlist = async (values: WatchlistFormValues) => {
    if (!modalMarket) return;
    const currentUser = await ensureSignedIn();
    if (!currentUser) {
      throw new Error('請先登入 Google 帳號以儲存自選追蹤標的');
    }

    const nowIso = new Date().toISOString();
    const market = modalMarket;

    if (editingItem && !isPreview) {
      const docRef = doc(db, 'watchlistItems', editingItem.id);
      try {
        await updateDoc(docRef, {
          name: values.name,
          sector: values.sector,
          thesis: values.thesis,
          linkedUsSymbols: market === 'TW' ? values.linkedUsSymbols : [],
          ...(values.latestPrice !== null ? { latestPrice: values.latestPrice } : {}),
          ...(values.changePercent !== null ? { changePercent: values.changePercent } : {}),
          ...(market === 'TW' && values.monthlyRevenueSummary
            ? { monthlyRevenueSummary: values.monthlyRevenueSummary }
            : {}),
          updatedAt: nowIso,
        });
        setStatusMessage({
          type: 'success',
          text: `已更新${market === 'TW' ? '台股' : '美股'}標的 ${values.symbol} ${values.name}`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `watchlistItems/${editingItem.id}`);
      }
      return;
    }

    // Check duplicate symbol within the same market
    const existingSameMarket = watchlist.find(
      (i) => i.market === market && i.symbol === values.symbol
    );
    if (existingSameMarket) {
      throw new Error(`${values.symbol} 已存在於你的${market === 'TW' ? '台股' : '美股'}清單中`);
    }

    const payload: Record<string, unknown> = {
      ownerId: currentUser.uid,
      market,
      symbol: values.symbol,
      name: values.name,
      sector: values.sector,
      thesis: values.thesis,
      currency: market === 'TW' ? 'TWD' : 'USD',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (market === 'TW' && values.linkedUsSymbols.length > 0) {
      payload.linkedUsSymbols = values.linkedUsSymbols;
    }
    if (values.latestPrice !== null) payload.latestPrice = values.latestPrice;
    if (values.changePercent !== null) payload.changePercent = values.changePercent;
    if (market === 'TW' && values.monthlyRevenueSummary) {
      payload.monthlyRevenueSummary = values.monthlyRevenueSummary;
    }

    try {
      await addDoc(collection(db, 'watchlistItems'), payload);
      setStatusMessage({
        type: 'success',
        text: `已新增${market === 'TW' ? '台股' : '美股'}標的 ${values.symbol} ${values.name}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'watchlistItems');
    }
  };

  const handleDeleteWatchlist = async (item: WatchlistItem) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser || isPreview) return;

    try {
      await deleteDoc(doc(db, 'watchlistItems', item.id));
      if (item.market === 'TW' && selectedSymbolTw === item.symbol) setSelectedSymbolTw(null);
      if (item.market === 'US' && selectedSymbolUs === item.symbol) setSelectedSymbolUs(null);
      setStatusMessage({
        type: 'success',
        text: `已移除${item.market === 'TW' ? '台股' : '美股'}標的 ${item.symbol}`,
      });
    } catch (err) {
      reportFirestoreError(err, OperationType.DELETE, `watchlistItems/${item.id}`);
      setStatusMessage({ type: 'error', text: '移除追蹤標的失敗，請確認登入狀態後重試' });
    }
  };

  const handleSeedStarterWatchlist = async (market: MarketCode) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;

    setBusyAction(`seed-${market}`);
    setStatusMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const templates = market === 'TW' ? SAMPLE_TW_WATCHLIST : SAMPLE_US_WATCHLIST;
      const batch = writeBatch(db);
      for (const tpl of templates) {
        const ref = doc(collection(db, 'watchlistItems'));
        const record: Record<string, unknown> = {
          ownerId: currentUser.uid,
          market,
          symbol: tpl.symbol,
          name: tpl.name,
          sector: tpl.sector,
          thesis: tpl.thesis,
          currency: market === 'TW' ? 'TWD' : 'USD',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        if (market === 'TW' && tpl.linkedUsSymbols) {
          record.linkedUsSymbols = tpl.linkedUsSymbols;
        }
        batch.set(ref, record);
      }
      await batch.commit();
      setStatusMessage({
        type: 'success',
        text: `已匯入 ${templates.length} 檔常見${market === 'TW' ? '台股' : '美股'}範例標的，接著可點選「即時同步」或自由增刪！`,
      });
    } catch (err) {
      reportFirestoreError(err, OperationType.WRITE, 'watchlistItems');
      setStatusMessage({ type: 'error', text: '匯入範例清單失敗，請稍後再試' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncMarket = async (market: MarketCode) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;

    setBusyAction(`sync-${market}`);
    setStatusMessage(null);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/sync/${market}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '同步失敗');
      }
      setStatusMessage({
        type: 'success',
        text:
          data.syncedCount === 0
            ? data.message
            : `已完成${market === 'TW' ? '台股' : '美股'}即時同步：更新 ${data.syncedCount} 檔報價與數據，新增 ${data.digestsCreated} 則降噪情報。`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '同步市場情報失敗',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnalyzeText = async (payload: {
    market: MarketCode;
    symbol: string;
    stockName: string;
    sourceName: string;
    rawText: string;
  }) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) {
      throw new Error('請先登入 Google 帳號才能儲存降噪摘要');
    }

    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/analyze-text', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '原文降噪提煉失敗');
    }
    setStatusMessage({
      type: 'success',
      text: `已提煉並存入 ${payload.symbol} 的${payload.market === 'TW' ? '台股' : '美股'}降噪情報！`,
    });
  };

  const handleDeleteDigest = async (digestId: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser || isPreview) return;

    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/digests/${encodeURIComponent(digestId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || '刪除失敗');
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '刪除情報紀錄失敗',
      });
    }
  };

  const handleGenerateBrief = async () => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;

    setBusyAction('generate-brief');
    setStatusMessage(null);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/brief/generate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '生成盤前晨報失敗');
      }
      setSelectedBriefId(data.id);
      setStatusMessage({
        type: 'success',
        text: `已產出「${data.title}」，美股隔夜表現與台股自選焦點已分區整理完成。`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '生成盤前晨報失敗',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteBrief = async (briefId: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser || isPreview) return;

    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/briefs/${encodeURIComponent(briefId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || '刪除晨報失敗');
      }
      if (selectedBriefId === briefId) setSelectedBriefId(null);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '刪除晨報失敗',
      });
    }
  };

  // Current market workspace derived values (only used when activeTab is TW or US)
  const currentMarket: MarketCode = activeTab === 'US' ? 'US' : 'TW';
  const currentWatchlist = currentMarket === 'TW' ? twWatchlist : usWatchlist;
  const currentDigests = currentMarket === 'TW' ? twDigests : usDigests;
  const selectedSymbol = currentMarket === 'TW' ? selectedSymbolTw : selectedSymbolUs;
  const setSelectedSymbol = currentMarket === 'TW' ? setSelectedSymbolTw : setSelectedSymbolUs;

  const filteredDigests = useMemo(() => {
    return currentDigests.filter((d) => {
      if (selectedSymbol && d.symbol !== selectedSymbol) return false;
      if (highSignalOnly && d.signalLevel !== 'HIGH') return false;
      if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
      return true;
    });
  }, [currentDigests, selectedSymbol, highSignalOnly, categoryFilter]);

  const switchTab = (next: ActiveTab) => {
    setActiveTab(next);
    setCategoryFilter('ALL');
    setHighSignalOnly(false);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              MR
            </div>
            <div>
              <h1 className="brand-title">澄訊雷達 MarketRadar</h1>
              <p className="brand-subtitle">台股／美股獨立追蹤・投資資訊降噪工作台</p>
            </div>
          </div>

          <nav className="market-tabs" aria-label="市場分區導覽">
            <button
              type="button"
              id="tab-tw"
              className={`market-tab ${activeTab === 'TW' ? 'active-tw' : ''}`}
              onClick={() => switchTab('TW')}
            >
              <span>🇹🇼 台股專區</span>
              <span className="tab-count">{twWatchlist.length}</span>
            </button>
            <button
              type="button"
              id="tab-us"
              className={`market-tab ${activeTab === 'US' ? 'active-us' : ''}`}
              onClick={() => switchTab('US')}
            >
              <span>🇺🇸 美股專區</span>
              <span className="tab-count">{usWatchlist.length}</span>
            </button>
            <button
              type="button"
              id="tab-brief"
              className={`market-tab ${activeTab === 'BRIEF' ? 'active-brief' : ''}`}
              onClick={() => switchTab('BRIEF')}
            >
              <Sunrise size={15} />
              <span>盤前美股連動晨報</span>
              <span className="tab-count">{displayedBriefs.length}</span>
            </button>
          </nav>

          <div className="auth-area">
            {user ? (
              <>
                <div className="user-chip">
                  {user.photoURL && (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || '使用者頭像'}
                      className="user-avatar"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span>{user.displayName || user.email}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => signOutUser()}
                >
                  <LogOut size={14} />
                  登出
                </button>
              </>
            ) : (
              <button
                type="button"
                id="btn-signin-google"
                className="btn btn-primary"
                onClick={() => ensureSignedIn()}
              >
                <LogIn size={14} />
                使用 Google 帳號登入
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-container">
        {isPreview && (
          <div className="banner banner-preview" role="status">
            <span>
              目前為<strong>預覽範例模式</strong>（台股與美股清單已獨立分隔展示）。登入 Google 帳號後即可建立、儲存並即時同步你的專屬追蹤清單與歷史晨報。
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => ensureSignedIn()}
            >
              立即登入開始追蹤
            </button>
          </div>
        )}

        {(showOpenInBrowserHint || (isPreview && isEmbeddedPreview())) && (
          <div className="banner banner-error" role="alert">
            <span>若內嵌視窗阻擋了 Google 登入彈窗，請於獨立瀏覽器分頁開啟本頁完成登入。</span>
            <a
              className="banner-link"
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Browser to Sign In
            </a>
          </div>
        )}

        {statusMessage && (
          <div
            className={`banner ${statusMessage.type === 'error' ? 'banner-error' : 'banner-success'}`}
            role="status"
          >
            <span>{statusMessage.text}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setStatusMessage(null)}
            >
              關閉
            </button>
          </div>
        )}

        {/* TW OR US DEDICATED MARKET WORKSPACE */}
        {(activeTab === 'TW' || activeTab === 'US') && (
          <>
            <section className="market-hero">
              <div>
                <span className={`market-badge ${currentMarket === 'TW' ? 'badge-tw' : 'badge-us'}`}>
                  {currentMarket === 'TW'
                    ? 'TAIWAN MARKET・台股獨立區（紅漲綠跌）'
                    : 'US MARKET・美股獨立區（綠漲紅跌）'}
                </span>
                <h2 className="hero-title">
                  {currentMarket === 'TW'
                    ? '台股自選追蹤與重訊／月營收／法說會降噪雷達'
                    : '美股自選追蹤與隔夜催化情報中心'}
                </h2>
                <p className="hero-desc">
                  {currentMarket === 'TW'
                    ? '僅顯示台股自選標的與台灣市場公告（MOPS 重訊、證交所月營收、法說會重點），絕不與美股清單混雜。'
                    : '獨立管理美股領頭羊與科技巨頭（如 NVDA、TSM、AAPL），提供美股隔夜行情與催化摘要，並可連動至盤前晨報。'}
                </p>
              </div>

              <div className="hero-actions">
                <button
                  type="button"
                  id={`btn-add-${currentMarket.toLowerCase()}`}
                  className={`btn ${currentMarket === 'TW' ? 'btn-tw' : 'btn-us'}`}
                  onClick={() => {
                    setEditingItem(null);
                    setModalMarket(currentMarket);
                  }}
                >
                  <Plus size={15} />
                  新增{currentMarket === 'TW' ? '台股' : '美股'}標的
                </button>
                <button
                  type="button"
                  id={`btn-sync-${currentMarket.toLowerCase()}`}
                  className="btn btn-secondary"
                  disabled={busyAction === `sync-${currentMarket}`}
                  onClick={() => handleSyncMarket(currentMarket)}
                >
                  <RefreshCw size={14} />
                  {busyAction === `sync-${currentMarket}`
                    ? '同步中…'
                    : `同步${currentMarket === 'TW' ? '台股' : '美股'}最新情報`}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setAnalyzerMarket(currentMarket)}
                >
                  <FileText size={14} />
                  貼上原文降噪
                </button>
              </div>
            </section>

            <div className="workspace-grid">
              {/* Left Column: Strictly Market-Scoped Custom Watchlist */}
              <aside className="panel" aria-label={`${currentMarket === 'TW' ? '台股' : '美股'}自選清單`}>
                <div className="panel-header">
                  <h3 className="panel-title">
                    {currentMarket === 'TW' ? '🇹🇼 台股追蹤清單' : '🇺🇸 美股追蹤清單'}
                  </h3>
                  <span className="panel-meta mono">{currentWatchlist.length} 檔</span>
                </div>

                {currentWatchlist.length === 0 ? (
                  <div className="empty-state">
                    <h3>尚未新增{currentMarket === 'TW' ? '台股' : '美股'}追蹤標的</h3>
                    <p>
                      點擊下方按鈕自由新增任何{currentMarket === 'TW' ? '台股代號（如 2330、00878）' : '美股代號（如 NVDA、TSM）'}，或先匯入一組常見範例開始。
                    </p>
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`btn ${currentMarket === 'TW' ? 'btn-tw' : 'btn-us'} btn-sm`}
                        onClick={() => {
                          setEditingItem(null);
                          setModalMarket(currentMarket);
                        }}
                      >
                        <Plus size={14} />
                        自訂新增標的
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyAction === `seed-${currentMarket}`}
                        onClick={() => handleSeedStarterWatchlist(currentMarket)}
                      >
                        匯入 3 檔常見範例
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="watchlist-list">
                    {currentWatchlist.map((item) => {
                      const isSelected = selectedSymbol === item.symbol;
                      const pct = formatPriceChange(item.changePercent, currentMarket);
                      return (
                        <div
                          key={item.id}
                          className={`watch-row ${
                            isSelected ? (currentMarket === 'TW' ? 'selected-tw' : 'selected-us') : ''
                          }`}
                          onClick={() =>
                            setSelectedSymbol(isSelected ? null : item.symbol)
                          }
                        >
                          <div className="watch-row-top">
                            <div>
                              <span className="ticker-code">{item.symbol}</span>
                              <span className="ticker-name">{item.name}</span>
                              <div>
                                <span className="ticker-sector">{item.sector}</span>
                              </div>
                            </div>
                            <div className="price-col">
                              <div className="price-value">
                                {typeof item.latestPrice === 'number'
                                  ? `${currentMarket === 'TW' ? 'NT$' : '$'}${item.latestPrice.toLocaleString()}`
                                  : '—'}
                              </div>
                              <div className={`price-change ${pct.className}`}>{pct.text}</div>
                            </div>
                          </div>

                          {item.thesis && <p className="watch-thesis">{item.thesis}</p>}

                          {currentMarket === 'TW' && item.monthlyRevenueSummary && (
                            <div className="watch-rev">{item.monthlyRevenueSummary}</div>
                          )}

                          <div className="watch-footer">
                            {currentMarket === 'TW' &&
                              Array.isArray(item.linkedUsSymbols) &&
                              item.linkedUsSymbols.some((s) => typeof s === 'string') && (
                                <div className="linked-tags">
                                  <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                                    連動美股:
                                  </span>
                                  {item.linkedUsSymbols
                                    .filter((usSym): usSym is string => typeof usSym === 'string')
                                    .map((usSym) => (
                                      <span key={usSym} className="linked-pill">
                                        {usSym}
                                      </span>
                                    ))}
                                </div>
                              )}

                            <div
                              className="row-actions"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                title="編輯標的"
                                onClick={() => {
                                  setEditingItem(item);
                                  setModalMarket(currentMarket);
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                title="移除標的"
                                onClick={() => handleDeleteWatchlist(item)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </aside>

              {/* Right Column: Strictly Market-Scoped Noise-Reduced Intelligence Feed */}
              <section className="panel" aria-label="降噪情報流">
                <div className="panel-header">
                  <h3 className="panel-title">
                    {currentMarket === 'TW' ? '台股降噪情報摘要' : '美股降噪情報摘要'}
                    {selectedSymbol && (
                      <span className="tab-count" style={{ marginLeft: '6px' }}>
                        已篩選：{selectedSymbol}
                      </span>
                    )}
                  </h3>
                  {selectedSymbol && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setSelectedSymbol(null)}
                    >
                      顯示全部{currentMarket === 'TW' ? '台股' : '美股'}
                    </button>
                  )}
                </div>

                <div className="filter-bar">
                  <div className="filter-pills">
                    <button
                      type="button"
                      className={`filter-pill ${categoryFilter === 'ALL' ? 'active' : ''}`}
                      onClick={() => setCategoryFilter('ALL')}
                    >
                      全部類別
                    </button>
                    {currentMarket === 'TW' ? (
                      <>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'REVENUE' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('REVENUE')}
                        >
                          月營收
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'MOPS' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('MOPS')}
                        >
                          重大訊息
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'EARNINGS_CALL' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('EARNINGS_CALL')}
                        >
                          法說會
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'RISK' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('RISK')}
                        >
                          風險警訊
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'US_CATALYST' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('US_CATALYST')}
                        >
                          美股催化
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'EARNINGS_CALL' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('EARNINGS_CALL')}
                        >
                          財報 / 指引
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${categoryFilter === 'RISK' ? 'active' : ''}`}
                          onClick={() => setCategoryFilter('RISK')}
                        >
                          風險警訊
                        </button>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`filter-pill ${highSignalOnly ? 'active' : ''}`}
                    onClick={() => setHighSignalOnly((prev) => !prev)}
                  >
                    僅看高訊號
                  </button>
                </div>

                {filteredDigests.length === 0 ? (
                  <div className="empty-state">
                    <h3>目前沒有符合篩選條件的{currentMarket === 'TW' ? '台股' : '美股'}降噪情報</h3>
                    <p>
                      可點擊右上角「同步{currentMarket === 'TW' ? '台股' : '美股'}最新情報」抓取最新公告與營收，或點擊「貼上原文降噪」立即提煉法說會／重訊重點。
                    </p>
                  </div>
                ) : (
                  <div className="digest-list">
                    {filteredDigests.map((digest) => (
                      <article key={digest.id} className="digest-card">
                        <div className="digest-meta">
                          <div className="digest-tags">
                            <span className="ticker-code">{digest.symbol}</span>
                            <span style={{ fontSize: '13px', fontWeight: 600 }}>
                              {digest.stockName}
                            </span>
                            <span className={`signal-tag signal-${digest.signalLevel}`}>
                              {SIGNAL_LABELS[digest.signalLevel]}
                            </span>
                            <span className="category-tag">
                              {CATEGORY_LABELS[digest.category] ?? digest.category}
                            </span>
                          </div>
                          {!isPreview && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="刪除此情報"
                              onClick={() => handleDeleteDigest(digest.id)}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>

                        <h4 className="digest-headline">{digest.headline}</h4>

                        <ul className="digest-bullets">
                          {digest.summaryPoints.map((pt, idx) => (
                            <li key={idx}>{pt}</li>
                          ))}
                        </ul>

                        {digest.riskNote && (
                          <div className="digest-risk">
                            <strong>風險 / 觀察提醒：</strong>
                            {digest.riskNote}
                          </div>
                        )}

                        <div className="digest-footer">
                          <span>
                            來源：{digest.sourceName}・{formatDateTime(digest.publishedAt)}
                          </span>
                          {(() => {
                            const safeUrl = getSafeExternalUrl(digest.sourceUrl);
                            return safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="digest-source-link"
                              >
                                檢視來源{' '}
                                <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                              </a>
                            ) : null;
                          })()}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* PRE-MARKET LINKAGE BRIEF WORKSPACE */}
        {activeTab === 'BRIEF' && (
          <>
            <section className="market-hero">
              <div>
                <span className="market-badge badge-brief">
                  PRE-MARKET BRIEF・盤前 30 秒美股連動晨報
                </span>
                <h2 className="hero-title">盤前美股隔夜信號與台股供應鏈對照晨報</h2>
                <p className="hero-desc">
                  以左右分區嚴格區隔美股隔夜表現與台股開盤觀察，並依據你自訂的「美股 → 台股連動規則」自動整理當日關鍵焦點與風險警訊。
                </p>
              </div>
              <div className="hero-actions">
                <button
                  type="button"
                  id="btn-generate-brief"
                  className="btn btn-brief"
                  disabled={busyAction === 'generate-brief'}
                  onClick={handleGenerateBrief}
                >
                  <Sparkles size={15} />
                  {busyAction === 'generate-brief' ? '正在整合晨報…' : '立即生成今日盤前晨報'}
                </button>
              </div>
            </section>

            <div className="brief-layout">
              <aside className="panel" aria-label="歷史盤前晨報">
                <div className="panel-header">
                  <h3 className="panel-title">歷史晨報存檔</h3>
                  <span className="panel-meta mono">{displayedBriefs.length} 份</span>
                </div>

                {displayedBriefs.length === 0 ? (
                  <div className="empty-state">
                    <h3>尚未生成盤前晨報</h3>
                    <p>先分別於台股與美股專區同步報價後，即可一鍵生成每日盤前晨報。</p>
                  </div>
                ) : (
                  <div>
                    {displayedBriefs.map((brief) => {
                      const isActive = activeBrief?.id === brief.id;
                      return (
                        <div
                          key={brief.id}
                          className={`brief-history-item ${isActive ? 'active' : ''}`}
                          onClick={() => setSelectedBriefId(brief.id)}
                        >
                          <div>
                            <div className="mono" style={{ fontSize: '12px', fontWeight: 600 }}>
                              {brief.briefDate}
                            </div>
                            <div style={{ fontSize: '13px', marginTop: '2px' }}>{brief.title}</div>
                          </div>
                          {!isPreview && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="刪除晨報"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBrief(brief.id);
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </aside>

              <section className="panel" aria-label="盤前晨報詳情">
                {!activeBrief ? (
                  <div className="empty-state">
                    <h3>尚無可顯示的盤前晨報</h3>
                    <p>點擊右上角「立即生成今日盤前晨報」，系統將依你的美股與台股追蹤清單自動產出。</p>
                  </div>
                ) : (
                  <>
                    <div className="panel-header">
                      <div>
                        <h3 className="panel-title">{activeBrief.title}</h3>
                        <span className="panel-meta">
                          產出時間：{formatDateTime(activeBrief.createdAt)}
                        </span>
                      </div>
                      <span className="mono panel-meta">{activeBrief.briefDate}</span>
                    </div>

                    {/* Strictly Separated US Overnight vs TW Focus Columns */}
                    <div className="brief-split">
                      <div className="brief-column us-col">
                        <h4 className="brief-col-title">🇺🇸 美股隔夜摘要（US Market）</h4>
                        <pre className="brief-pre">{activeBrief.usSnapshot}</pre>
                      </div>
                      <div className="brief-column tw-col">
                        <h4 className="brief-col-title">🇹🇼 台股開盤焦點（TW Market）</h4>
                        <pre className="brief-pre">{activeBrief.twFocus}</pre>
                      </div>
                    </div>

                    <div className="brief-section">
                      <h4 className="brief-section-title">美股 → 台股自訂供應鏈連動判讀</h4>
                      <ul className="linkage-list">
                        {activeBrief.linkageHighlights.map((line, idx) => (
                          <li key={idx} className="linkage-item">
                            {line}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="brief-section">
                      <h4 className="brief-section-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <AlertTriangle size={15} color="#b91c1c" />
                        盤前風險警訊清單
                      </h4>
                      <ul className="risk-list">
                        {activeBrief.riskAlerts.map((alert, idx) => (
                          <li key={idx} className="risk-item">
                            {alert}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </main>

      {modalMarket && (
        <WatchlistModal
          market={modalMarket}
          initialItem={editingItem}
          availableUsSymbols={usWatchlist.map((u) => u.symbol)}
          isAuthenticated={Boolean(user)}
          onRequestSignIn={ensureSignedIn}
          onSuggestDefaults={async (
            payload: SuggestedDefaultsRequest,
            signal?: AbortSignal
          ): Promise<SuggestedDefaultsResponse | null> => {
            const currentUser = auth.currentUser;
            if (!currentUser) return null;
            const idToken = await currentUser.getIdToken();
            const res = await fetch('/api/suggest-defaults', {
              method: 'POST',
              signal,
              headers: {
                Authorization: `Bearer ${idToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(payload),
            });
            if (!res.ok) return null;
            return (await res.json()) as SuggestedDefaultsResponse;
          }}
          onClose={() => {
            setModalMarket(null);
            setEditingItem(null);
          }}
          onSave={handleSaveWatchlist}
        />
      )}

      {analyzerMarket && (
        <PasteAnalyzerModal
          market={analyzerMarket}
          watchlist={analyzerMarket === 'TW' ? twWatchlist : usWatchlist}
          onClose={() => setAnalyzerMarket(null)}
          onAnalyze={handleAnalyzeText}
        />
      )}
    </div>
  );
}
