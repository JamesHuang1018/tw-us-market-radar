import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp as initializeAdminApp, getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import {
  normalizeSymbol,
  classifySignal,
  distillAnnouncementText,
  buildPreMarketBrief,
} from './shared/noiseEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'))
  : {};

const adminApp =
  getAdminApps().length > 0
    ? getAdminApps()[0]
    : initializeAdminApp({
        projectId: firebaseConfig.projectId || process.env.GOOGLE_CLOUD_PROJECT,
      });

const adminAuth = getAdminAuth(adminApp);
const db = firebaseConfig.firestoreDatabaseId
  ? getAdminFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
  : getAdminFirestore(adminApp);

const app = express();
app.use(express.json({ limit: '1mb' }));

// Simple in-memory caches for official TWSE OpenAPI tables to keep syncs fast & polite
const cache = {
  twseRevenue: { data: null, fetchedAt: 0 },
  twseMops: { data: null, fetchedAt: 0 },
};

async function fetchJsonWithTimeout(url, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MarketRadar/1.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYahooQuote(yahooSymbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol
  )}?interval=1d&range=5d`;
  const data = await fetchJsonWithTimeout(url);
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== 'number') return null;

  const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPrice;
  const price = Number(meta.regularMarketPrice);
  const changePercent = prevClose ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  return {
    price: Number(price.toFixed(2)),
    changePercent,
    name: meta.shortName || meta.longName || yahooSymbol,
    currency: meta.currency || (yahooSymbol.endsWith('.TW') || yahooSymbol.endsWith('.TWO') ? 'TWD' : 'USD'),
    yahooSymbol,
  };
}

async function fetchMarketQuote(symbol, market) {
  if (market === 'TW') {
    const twse = await fetchYahooQuote(`${symbol}.TW`);
    if (twse) return twse;
    const tpex = await fetchYahooQuote(`${symbol}.TWO`);
    if (tpex) return tpex;
    return null;
  }
  return await fetchYahooQuote(symbol);
}

async function fetchYahooNews(querySymbol) {
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    querySymbol
  )}&newsCount=6&quotesCount=0`;
  const data = await fetchJsonWithTimeout(url);
  const items = Array.isArray(data?.news) ? data.news : [];
  return items.map((n) => ({
    title: String(n.title || '').trim(),
    publisher: String(n.publisher || 'Yahoo Finance').trim(),
    link: String(n.link || '').trim(),
    publishedAt: n.providerPublishTime
      ? new Date(n.providerPublishTime * 1000).toISOString()
      : new Date().toISOString(),
  }));
}

async function getTwseMonthlyRevenueMap() {
  const ONE_HOUR = 60 * 60 * 1000;
  if (cache.twseRevenue.data && Date.now() - cache.twseRevenue.fetchedAt < ONE_HOUR) {
    return cache.twseRevenue.data;
  }
  const rows = await fetchJsonWithTimeout('https://openapi.twse.com.tw/v1/opendata/t187ap05_L', 9000);
  const map = new Map();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const code = String(row['公司代號'] || '').trim();
      if (!code) continue;
      map.set(code, {
        companyName: String(row['公司名稱'] || '').trim(),
        period: String(row['資料年月'] || '').trim(),
        revenueThousand: Number(row['營業收入-當月營收'] || 0),
        momPct: row['營業收入-上月比較增減(%)'],
        yoyPct: row['營業收入-去年同月增減(%)'],
        cumYoyPct: row['累計營業收入-前期比較增減(%)'],
        note: String(row['備註'] || '').trim(),
      });
    }
  }
  cache.twseRevenue = { data: map, fetchedAt: Date.now() };
  return map;
}

async function getTwseMopsList() {
  const FIFTEEN_MIN = 15 * 60 * 1000;
  if (cache.twseMops.data && Date.now() - cache.twseMops.fetchedAt < FIFTEEN_MIN) {
    return cache.twseMops.data;
  }
  const rows = await fetchJsonWithTimeout('https://openapi.twse.com.tw/v1/opendata/t187ap04_L', 9000);
  const list = Array.isArray(rows) ? rows : [];
  cache.twseMops = { data: list, fetchedAt: Date.now() };
  return list;
}

async function maybeEnhanceWithGemini(promptText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: '需要登入 Google 帳號才能執行此操作' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(match[1]);
    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: '登入憑證已過期或無效，請重新登入' });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api/lookup', async (req, res) => {
  try {
    const market = String(req.query.market || '').toUpperCase();
    const rawSymbol = String(req.query.symbol || '');
    const symbol = normalizeSymbol(rawSymbol, market);

    const quote = await fetchMarketQuote(symbol, market);
    let companyName = quote?.name || symbol;
    let monthlyRevenueSummary = '';

    if (market === 'TW') {
      const revMap = await getTwseMonthlyRevenueMap();
      const rev = revMap.get(symbol);
      if (rev) {
        if (rev.companyName) companyName = rev.companyName;
        const revBillion = (rev.revenueThousand / 100000).toFixed(2);
        monthlyRevenueSummary = `${rev.period} 營收 ${revBillion} 億（MoM ${rev.momPct || '—'}% / YoY ${rev.yoyPct || '—'}%）`;
      }
    }

    return res.json({
      market,
      symbol,
      name: companyName,
      latestPrice: quote?.price ?? null,
      changePercent: quote?.changePercent ?? null,
      currency: market === 'TW' ? 'TWD' : 'USD',
      monthlyRevenueSummary,
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : '查詢標的失敗' });
  }
});

app.post('/api/sync/:market', requireAuth, async (req, res) => {
  const market = String(req.params.market || '').toUpperCase();
  if (market !== 'TW' && market !== 'US') {
    return res.status(400).json({ error: '市場參數僅限 TW 或 US' });
  }

  try {
    const uid = req.user.uid;
    const snap = await db
      .collection('watchlistItems')
      .where('ownerId', '==', uid)
      .where('market', '==', market)
      .get();

    if (snap.empty) {
      return res.json({ syncedCount: 0, digestsCreated: 0, message: `目前尚無${market === 'TW' ? '台股' : '美股'}追蹤標的` });
    }

    const nowIso = new Date().toISOString();
    const revMap = market === 'TW' ? await getTwseMonthlyRevenueMap() : new Map();
    const mopsList = market === 'TW' ? await getTwseMopsList() : [];

    // Fetch existing recent headlines for this user & market to deduplicate
    const existingDigestsSnap = await db
      .collection('intelDigests')
      .where('ownerId', '==', uid)
      .where('market', '==', market)
      .limit(100)
      .get();
    const existingKeys = new Set(
      existingDigestsSnap.docs.map((d) => `${d.data().symbol}::${d.data().headline}`)
    );

    let syncedCount = 0;
    let digestsCreated = 0;
    const batch = db.batch();

    for (const docSnap of snap.docs) {
      const item = docSnap.data();
      const symbol = item.symbol;
      const quote = await fetchMarketQuote(symbol, market);
      const updatePayload = {
        lastSyncedAt: nowIso,
        updatedAt: nowIso,
      };
      if (quote) {
        updatePayload.latestPrice = quote.price;
        updatePayload.changePercent = quote.changePercent;
      }

      if (market === 'TW') {
        // 1. Official TWSE Monthly Revenue
        const rev = revMap.get(symbol);
        if (rev) {
          const revBillion = (rev.revenueThousand / 100000).toFixed(2);
          const yoyNum = Number(rev.yoyPct);
          const momNum = Number(rev.momPct);
          const summaryStr = `${rev.period} 營收 ${revBillion} 億｜MoM ${rev.momPct || '—'}%｜YoY ${rev.yoyPct || '—'}%`;
          updatePayload.monthlyRevenueSummary = summaryStr.slice(0, 240);

          const headline = `${rev.period} 月營收 ${revBillion} 億元（YoY ${rev.yoyPct || '—'}% / MoM ${rev.momPct || '—'}%）`;
          const dedupKey = `${symbol}::${headline}`;
          if (!existingKeys.has(dedupKey)) {
            existingKeys.add(dedupKey);
            const isWarning = (!Number.isNaN(yoyNum) && yoyNum < -10) || (!Number.isNaN(momNum) && momNum < -15);
            const signalLevel =
              (!Number.isNaN(yoyNum) && Math.abs(yoyNum) >= 15) || isWarning ? 'HIGH' : 'MEDIUM';
            const digestRef = db.collection('intelDigests').doc();
            batch.set(digestRef, {
              ownerId: uid,
              market: 'TW',
              symbol,
              stockName: item.name || rev.companyName || symbol,
              category: isWarning ? 'RISK' : 'REVENUE',
              signalLevel,
              headline,
              summaryPoints: [
                `當月合併營收：${revBillion} 億元（資料期別 ${rev.period}）`,
                `成長動能：月增率 ${rev.momPct || '—'}%、年增率 ${rev.yoyPct || '—'}%`,
                `累計年增率：${rev.cumYoyPct || '—'}%${rev.note && rev.note !== '-' ? `（備註：${rev.note.slice(0, 60)}）` : ''}`,
              ],
              riskNote: isWarning
                ? '營收出現明顯年減或月減，需確認是否為季節性淡季或終端需求轉弱。'
                : '建議搭配毛利率趨勢與法說會展望交叉檢視營收成長含金量。',
              sourceName: '證交所 OpenAPI 月營收',
              sourceUrl: 'https://mops.twse.com.tw/',
              publishedAt: nowIso,
              createdAt: nowIso,
            });
            digestsCreated += 1;
          }
        }

        // 2. Official TWSE MOPS Material Announcements
        const mopsMatches = mopsList
          .filter((row) => String(row['公司代號'] || '').trim() === symbol)
          .slice(0, 2);

        for (const m of mopsMatches) {
          const subject = String(m['主旨 '] || m['主旨'] || '').trim();
          const detail = String(m['說明'] || subject).trim();
          if (!subject) continue;
          const headline = subject.slice(0, 120);
          const dedupKey = `${symbol}::${headline}`;
          if (existingKeys.has(dedupKey)) continue;
          existingKeys.add(dedupKey);

          const distilled = distillAnnouncementText({
            text: `${subject}\n${detail}`,
            symbol,
            stockName: item.name || symbol,
            market: 'TW',
            sourceName: 'MOPS 公開資訊觀測站重訊',
            sourceUrl: 'https://mops.twse.com.tw/',
            publishedAt: nowIso,
          });
          const digestRef = db.collection('intelDigests').doc();
          batch.set(digestRef, {
            ownerId: uid,
            ...distilled,
            headline,
            createdAt: nowIso,
          });
          digestsCreated += 1;
        }
      }

      // 3. Yahoo Finance news (strictly scoped per market query)
      const querySym = market === 'TW' ? `${symbol}.TW` : symbol;
      const newsItems = await fetchYahooNews(querySym);
      let addedNews = 0;
      for (const n of newsItems) {
        if (addedNews >= 2 || !n.title) break;
        const { category, signalLevel, isNoise } = classifySignal(n.title, market);
        if (isNoise) continue;

        const headline = n.title.slice(0, 160);
        const dedupKey = `${symbol}::${headline}`;
        if (existingKeys.has(dedupKey)) continue;
        existingKeys.add(dedupKey);

        const quoteLine = quote
          ? `最新參考價：${market === 'TW' ? 'NT$' : '$'}${quote.price}（${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent}%）`
          : '已納入追蹤清單降噪觀察';

        const digestRef = db.collection('intelDigests').doc();
        batch.set(digestRef, {
          ownerId: uid,
          market,
          symbol,
          stockName: item.name || symbol,
          category,
          signalLevel,
          headline,
          summaryPoints: [
            `重點訊號：${headline}`,
            quoteLine,
            `追蹤焦點：${item.thesis || `${item.sector} 產業基本面與重要公告變化`}`,
          ],
          riskNote:
            category === 'RISK'
              ? '偵測到潛在負面關鍵字，建議點開原始來源確認是否影響核心投資假設。'
              : '已過濾重複與情緒化新聞標題，建議搭配財報與公司公告判讀。',
          sourceName: n.publisher.slice(0, 80),
          sourceUrl: n.link.slice(0, 500),
          publishedAt: n.publishedAt,
          createdAt: nowIso,
        });
        digestsCreated += 1;
        addedNews += 1;
      }

      batch.update(docSnap.ref, updatePayload);
      syncedCount += 1;
    }

    await batch.commit();
    return res.json({
      market,
      syncedCount,
      digestsCreated,
      syncedAt: nowIso,
    });
  } catch (err) {
    console.error('Sync error:', err);
    return res.status(500).json({ error: '同步市場資料時發生錯誤，請稍後再試' });
  }
});

app.post('/api/analyze-text', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const market = String(req.body?.market || '').toUpperCase();
    const symbol = normalizeSymbol(req.body?.symbol, market);
    const stockName = String(req.body?.stockName || symbol).trim().slice(0, 80);
    const sourceName = String(req.body?.sourceName || (market === 'TW' ? '法說會 / MOPS 原文降噪' : '美股財報 / 公告降噪'))
      .trim()
      .slice(0, 100);
    const rawText = String(req.body?.rawText || '').trim();

    if (rawText.length < 15 || rawText.length > 12000) {
      return res.status(400).json({ error: '請貼上 15 至 12,000 字的公告、重訊或法說會內容' });
    }

    let distilled = distillAnnouncementText({
      text: rawText,
      symbol,
      stockName,
      market,
      sourceName,
    });

    // Optional Gemini upgrade if GEMINI_API_KEY is configured
    const aiResult = await maybeEnhanceWithGemini(
      `你是一位專業的台美股基本面分析師。請將以下 ${market === 'TW' ? '台股' : '美股'} ${symbol} (${stockName}) 的原始內容進行資訊降噪，以繁體中文回傳嚴格 JSON：{"headline":"40字內核心標題","summaryPoints":["重點1","重點2","重點3"],"riskNote":"60字內關鍵風險提示"}。原始內容：\n${rawText.slice(0, 4000)}`
    );
    if (aiResult && typeof aiResult.headline === 'string' && Array.isArray(aiResult.summaryPoints)) {
      distilled = {
        ...distilled,
        headline: aiResult.headline.slice(0, 160),
        summaryPoints: aiResult.summaryPoints.map((s) => String(s).slice(0, 160)).slice(0, 4),
        riskNote: typeof aiResult.riskNote === 'string' ? aiResult.riskNote.slice(0, 360) : distilled.riskNote,
      };
    }

    const nowIso = new Date().toISOString();
    const record = {
      ownerId: uid,
      ...distilled,
      createdAt: nowIso,
    };

    const ref = await db.collection('intelDigests').add(record);
    return res.status(201).json({ id: ref.id, ...record });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : '文本降噪分析失敗' });
  }
});

app.post('/api/brief/generate', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const [watchSnap, digestSnap] = await Promise.all([
      db.collection('watchlistItems').where('ownerId', '==', uid).get(),
      db.collection('intelDigests').where('ownerId', '==', uid).limit(60).get(),
    ]);

    const allWatch = watchSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const allDigests = digestSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const usWatchlist = allWatch.filter((i) => i.market === 'US');
    const twWatchlist = allWatch.filter((i) => i.market === 'TW');

    // Compute Taiwan date (UTC+8) for briefDate
    const taiwanDate = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const briefData = buildPreMarketBrief({
      usWatchlist,
      twWatchlist,
      usDigests: allDigests.filter((d) => d.market === 'US'),
      twDigests: allDigests.filter((d) => d.market === 'TW'),
      dateStr: taiwanDate,
    });

    const nowIso = new Date().toISOString();
    const record = {
      ownerId: uid,
      ...briefData,
      createdAt: nowIso,
    };

    const ref = await db.collection('morningBriefs').add(record);
    return res.status(201).json({ id: ref.id, ...record });
  } catch (err) {
    console.error('Brief generation error:', err);
    return res.status(500).json({ error: '產出盤前連動晨報失敗，請稍後再試' });
  }
});

app.delete('/api/digests/:id', requireAuth, async (req, res) => {
  try {
    const docRef = db.collection('intelDigests').doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: '找不到該筆情報紀錄' });
    }
    if (snap.data()?.ownerId !== req.user.uid) {
      return res.status(403).json({ error: '無權限刪除此紀錄' });
    }
    await docRef.delete();
    return res.json({ deleted: true, id: req.params.id });
  } catch {
    return res.status(500).json({ error: '刪除情報紀錄失敗' });
  }
});

app.delete('/api/briefs/:id', requireAuth, async (req, res) => {
  try {
    const docRef = db.collection('morningBriefs').doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: '找不到該筆盤前晨報' });
    }
    if (snap.data()?.ownerId !== req.user.uid) {
      return res.status(403).json({ error: '無權限刪除此晨報' });
    }
    await docRef.delete();
    return res.json({ deleted: true, id: req.params.id });
  } catch {
    return res.status(500).json({ error: '刪除盤前晨報失敗' });
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));

app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`MarketRadar server listening on http://localhost:${port}`);
});
