export const VALID_MARKETS = Object.freeze(['TW', 'US']);

export const TW_SYMBOL_REGEX = /^[0-9]{4,6}[A-Z]{0,2}$/;
export const US_SYMBOL_REGEX = /^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/;

export function normalizeSymbol(rawSymbol, market) {
  if (!VALID_MARKETS.includes(market)) {
    throw new Error('市場別僅限 TW（台股）或 US（美股）');
  }
  const cleaned = String(rawSymbol || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

  if (!cleaned) {
    throw new Error('請輸入股票代號');
  }

  if (market === 'TW') {
    const stripped = cleaned.replace(/\.(TW|TWO)$/i, '');
    if (US_SYMBOL_REGEX.test(stripped)) {
      throw new Error(`「${cleaned}」看起來是美股代號，請切換至「美股專區」新增，勿與台股混合`);
    }
    if (!TW_SYMBOL_REGEX.test(stripped)) {
      throw new Error('台股代號格式不正確（例如：2330、2317、0050、00878、00631L）');
    }
    return stripped;
  }

  // US market
  if (/^[0-9]{4,6}[A-Z]{0,2}(\.(TW|TWO))?$/.test(cleaned)) {
    throw new Error(`「${cleaned}」看起來是台股代號，請切換至「台股專區」新增，勿與美股混合`);
  }
  if (!US_SYMBOL_REGEX.test(cleaned)) {
    throw new Error('美股代號格式不正確（例如：NVDA、TSM、AAPL、BRK.B、^SOX）');
  }
  return cleaned;
}

export function sanitizeExternalUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value || value.length > 500) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return '';
  }
}

export function filterWatchlistByMarket(items, market) {
  if (!VALID_MARKETS.includes(market)) return [];
  return (Array.isArray(items) ? items : []).filter((item) => item && item.market === market);
}

const NOISE_PATTERNS = [
  /盤中快訊/i,
  /個股點評.{0,40}懶人包/i,
  /網友熱議/i,
  /熱門股排行/i,
  /今日焦點股一覽/i,
  /stock\s{1,4}to\s{1,4}buy\s{1,4}now/i,
  /motley\s{1,4}fool/i,
  /top\s{1,4}\d{1,3}\s{1,4}stocks\s{1,4}to\s{1,4}watch/i,
];

const RISK_PATTERNS = [
  /下修|調降|不如預期|衰退|年減|虧損|違約|處分|停工|裁員|訴訟|警示|異常|庫存調整|毛利率下滑/i,
  /downgrade|miss(?:es|ed)?|guidance\s{1,4}cut|lawsuit|recall|investigation|tariff|slump|plunge|warning/i,
];

const REVENUE_PATTERNS = [
  /月營收|合併營收|營收|YoY|MoM|年增|月增|創新高|同期新高/i,
  /revenue|sales\s{1,4}growth|quarterly\s{1,4}sales/i,
];

const EARNINGS_CALL_PATTERNS = [
  /法說會|法人說明會|毛利率|營業利益率|產能利用率|資本支出|展望|指引|法說/i,
  /earnings\s{1,4}call|guidance|margin|capex|outlook|q[1-4]\s{1,4}results/i,
];

const MOPS_PATTERNS = [
  /重大訊息|董事會|股利|配息|除息|除權|增資|減資|庫藏股|併購|取得|處分資產|私募|可轉債|代子公司公告/i,
];

export function classifySignal(text, market) {
  const content = String(text || '').slice(0, 12000).trim();
  const isNoise = NOISE_PATTERNS.some((re) => re.test(content));

  const isRisk = RISK_PATTERNS.some((re) => re.test(content));
  const isRevenue = REVENUE_PATTERNS.some((re) => re.test(content));
  const isEarningsCall = EARNINGS_CALL_PATTERNS.some((re) => re.test(content));
  const isMops = MOPS_PATTERNS.some((re) => re.test(content));

  let category = market === 'US' ? 'US_CATALYST' : 'MOPS';
  if (isRisk && !isRevenue) {
    category = 'RISK';
  } else if (market === 'TW' && isRevenue) {
    category = 'REVENUE';
  } else if (isEarningsCall) {
    category = 'EARNINGS_CALL';
  } else if (market === 'TW' && isMops) {
    category = 'MOPS';
  } else if (market === 'US') {
    category = isRisk ? 'RISK' : 'US_CATALYST';
  }

  let signalLevel = 'LOW';
  if (!isNoise && (isRisk || isRevenue || isEarningsCall || isMops)) {
    signalLevel = isRisk || isRevenue || isEarningsCall ? 'HIGH' : 'MEDIUM';
  } else if (!isNoise && content.length >= 24) {
    signalLevel = 'MEDIUM';
  }

  return { category, signalLevel, isNoise };
}

export function distillAnnouncementText({
  text,
  symbol,
  stockName,
  market,
  sourceName = '公開公告 / 手動輸入',
  sourceUrl = '',
  publishedAt = new Date().toISOString(),
}) {
  const cleanText = String(text || '')
    .slice(0, 12000)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!cleanText) {
    throw new Error('請輸入欲降噪分析的公告、營收或法說會內容');
  }

  const { category, signalLevel } = classifySignal(cleanText, market);
  const sentences = cleanText
    .split(/[\n。；;!?！？]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const metrics = [];
  const pctMatches = cleanText.match(
    /(?:年增|年減|月增|月減|YoY|MoM|毛利率|營益率|成長|下滑|上漲|下跌)[^，,。\n;；]{0,16}?[+-]?\d{1,6}(?:\.\d{1,4})?%/gi
  );
  if (pctMatches) {
    for (const m of pctMatches.slice(0, 3)) {
      metrics.push(m.trim());
    }
  }
  const amountMatches = cleanText.match(
    /(?:營收|股利|配息|資本支出|EPS|獲利)[^，,。\n;；]{0,18}?\d{1,12}(?:\.\d{1,4})?\s{0,4}(?:億元|百萬|元|美元|B|M)/gi
  );
  if (amountMatches) {
    for (const m of amountMatches.slice(0, 2)) {
      metrics.push(m.trim());
    }
  }

  const summaryPoints = [];
  if (metrics.length > 0) {
    summaryPoints.push(`關鍵數據：${[...new Set(metrics)].slice(0, 3).join('；')}`);
  }

  const scoredSentences = sentences
    .map((sentence) => {
      let score = 0;
      if (/\d{1,10}%|\d{1,12}(?:\.\d{1,4})?\s{0,4}(?:億|元|美元|B|M)/i.test(sentence)) score += 3;
      if (REVENUE_PATTERNS.some((re) => re.test(sentence))) score += 2;
      if (EARNINGS_CALL_PATTERNS.some((re) => re.test(sentence))) score += 2;
      if (MOPS_PATTERNS.some((re) => re.test(sentence))) score += 2;
      if (RISK_PATTERNS.some((re) => re.test(sentence))) score += 2;
      return { sentence, score };
    })
    .sort((a, b) => b.score - a.score);

  for (const item of scoredSentences) {
    if (summaryPoints.length >= 4) break;
    const truncated =
      item.sentence.length > 110 ? `${item.sentence.slice(0, 108)}…` : item.sentence;
    if (!summaryPoints.includes(truncated)) {
      summaryPoints.push(truncated);
    }
  }

  if (summaryPoints.length === 0) {
    summaryPoints.push(cleanText.slice(0, 120));
  }

  const riskSentences = sentences.filter((s) => RISK_PATTERNS.some((re) => re.test(s)));
  const riskNote =
    riskSentences.length > 0
      ? riskSentences[0].slice(0, 240)
      : category === 'REVENUE'
        ? '需持續對照累計營收年增率與後續毛利率是否同步走升，避免單月基期效應干擾。'
        : market === 'US'
          ? '留意財報指引、估值修正與聯準會利率預期對科技股波動的外溢效應。'
          : '建議對照 MOPS 正式公告全文與法人後續法說會紀要，確認對獲利之實質影響。';

  const rawHeadline = sentences[0] || cleanText.slice(0, 80);
  const headline = rawHeadline.length > 90 ? `${rawHeadline.slice(0, 88)}…` : rawHeadline;

  return {
    market,
    symbol,
    stockName: stockName || symbol,
    category,
    signalLevel,
    headline,
    summaryPoints: summaryPoints.slice(0, 4),
    riskNote,
    sourceName: String(sourceName).slice(0, 100),
    sourceUrl: sanitizeExternalUrl(sourceUrl),
    publishedAt,
  };
}

export function buildPreMarketBrief({
  usWatchlist = [],
  twWatchlist = [],
  usDigests = [],
  twDigests = [],
  dateStr = new Date().toISOString().slice(0, 10),
}) {
  const usItems = filterWatchlistByMarket(usWatchlist, 'US');
  const twItems = filterWatchlistByMarket(twWatchlist, 'TW');

  const usMap = new Map(
    usItems
      .filter((item) => typeof item.symbol === 'string')
      .map((item) => [item.symbol.toUpperCase(), item])
  );

  const sortedUs = [...usItems].sort(
    (a, b) => Math.abs(b.changePercent ?? 0) - Math.abs(a.changePercent ?? 0)
  );
  const usMoversText =
    sortedUs.length > 0
      ? sortedUs
          .slice(0, 5)
          .map((item) => {
            const pct =
              typeof item.changePercent === 'number'
                ? `${item.changePercent >= 0 ? '+' : ''}${item.changePercent.toFixed(2)}%`
                : '尚未同步報價';
            const price =
              typeof item.latestPrice === 'number' ? `$${item.latestPrice.toFixed(2)}` : '—';
            return `${item.symbol} (${item.name}) ${price} (${pct})`;
          })
          .join('｜')
      : '尚未在美股專區新增追蹤標的。';

  const usCatalystLines = usDigests
    .filter((d) => d.market === 'US' && d.signalLevel !== 'LOW')
    .slice(0, 3)
    .map((d) => `• ${d.symbol}：${d.headline}`);

  const usSnapshot = [
    `【美股自選隔夜表現】${usMoversText}`,
    usCatalystLines.length > 0
      ? `【美股關鍵催化】\n${usCatalystLines.join('\n')}`
      : '【美股關鍵催化】目前尚無高訊號美股隔夜新聞，建議於美股專區執行一次即時同步。',
  ].join('\n\n');

  const twHighDigests = twDigests.filter((d) => d.market === 'TW' && d.signalLevel === 'HIGH');
  const twRevHighlights = twItems
    .filter((item) => item.monthlyRevenueSummary)
    .slice(0, 4)
    .map((item) => `• ${item.symbol} ${item.name}：${item.monthlyRevenueSummary}`);

  const twFocusLines =
    twHighDigests.length > 0
      ? twHighDigests.slice(0, 4).map((d) => `• [${d.symbol} ${d.stockName}] ${d.headline}`)
      : twItems
          .slice(0, 5)
          .map(
            (item) =>
              `• ${item.symbol} ${item.name}（${item.sector}）— ${item.thesis || '追蹤基本面與營收節奏'}`
          );

  const twFocus = [
    twFocusLines.length > 0
      ? `【台股自選開盤焦點】\n${twFocusLines.join('\n')}`
      : '【台股自選開盤焦點】尚未在台股專區新增追蹤標的。',
    twRevHighlights.length > 0 ? `【最新月營收追蹤】\n${twRevHighlights.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // Compute structured US -> TW linkage highlights from user-defined linkedUsSymbols
  const linkageMap = new Map();
  for (const tw of twItems) {
    const linked = Array.isArray(tw.linkedUsSymbols) ? tw.linkedUsSymbols : [];
    for (const usSymRaw of linked) {
      if (typeof usSymRaw !== 'string') continue;
      const usSym = usSymRaw.trim().toUpperCase();
      if (!usSym || !US_SYMBOL_REGEX.test(usSym)) continue;
      if (!linkageMap.has(usSym)) linkageMap.set(usSym, []);
      linkageMap.get(usSym).push(tw);
    }
  }

  const linkageHighlights = [];
  for (const [usSym, linkedTwList] of linkageMap.entries()) {
    const usQuote = usMap.get(usSym);
    const moveLabel =
      usQuote && typeof usQuote.changePercent === 'number'
        ? `${usQuote.changePercent >= 0 ? '+' : ''}${usQuote.changePercent.toFixed(2)}%`
        : '自訂連動';
    const directionHint =
      usQuote && typeof usQuote.changePercent === 'number'
        ? usQuote.changePercent >= 1.5
          ? '美股轉強，留意台股供應鏈開盤動能'
          : usQuote.changePercent <= -1.5
            ? '美股回檔，注意台股相關族群開盤壓力'
            : '美股溫和震盪，回歸台股個股籌碼與營收基本面'
        : '可於美股專區同步報價以強化連動判讀';

    const twNames = linkedTwList.map((t) => `${t.symbol} ${t.name}`).join('、');
    linkageHighlights.push(`🇺🇸 ${usSym} (${moveLabel}) → 🇹🇼 ${twNames}：${directionHint}`);
  }

  if (linkageHighlights.length === 0) {
    linkageHighlights.push(
      '尚未設定台股標的的「連動美股代號」。編輯任一台股追蹤標的並填入對應美股（如 NVDA、TSM、AAPL），即可自動產出供應鏈連動判讀。'
    );
  }

  const riskAlerts = [];
  for (const d of [...twDigests, ...usDigests]) {
    if (d.category === 'RISK' || d.signalLevel === 'HIGH') {
      if (d.riskNote && riskAlerts.length < 4) {
        const marketTag = d.market === 'TW' ? '🇹🇼 台股' : '🇺🇸 美股';
        riskAlerts.push(`${marketTag} ${d.symbol}：${d.riskNote}`);
      }
    }
  }
  for (const us of usItems) {
    if (typeof us.changePercent === 'number' && us.changePercent <= -2.5 && riskAlerts.length < 5) {
      riskAlerts.push(
        `🇺🇸 美股 ${us.symbol} 隔夜跌幅達 ${us.changePercent.toFixed(2)}%，留意相關台股供應鏈開盤波動。`
      );
    }
  }
  if (riskAlerts.length === 0) {
    riskAlerts.push('今日追蹤清單未偵測到重大負面重訊或美股急跌警訊，維持既定紀律觀察。');
  }

  return {
    briefDate: dateStr,
    title: `${dateStr} 盤前美股連動與台股降噪晨報`,
    usSnapshot: usSnapshot.slice(0, 2000),
    twFocus: twFocus.slice(0, 2000),
    linkageHighlights: linkageHighlights.slice(0, 8),
    riskAlerts: riskAlerts.slice(0, 6),
  };
}
