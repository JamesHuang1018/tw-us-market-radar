export const VALID_MARKETS = Object.freeze(['TW', 'US']);

export const TW_SYMBOL_REGEX = /^[0-9]{4,6}[A-Z]{0,2}$/;
export const US_SYMBOL_REGEX = /^(\^[A-Z]{1,10}|[A-Z][A-Z0-9]{0,6}([.-][A-Z0-9]{1,4})?)$/;

// Verified 2-digit official TWSE / TPEx industry code mapping
export const TW_INDUSTRY_CODE_MAP = Object.freeze({
  '01': '水泥工業',
  '02': '食品工業',
  '03': '塑膠工業',
  '04': '紡織纖維',
  '05': '電機機械',
  '06': '電器電纜',
  '07': '化學生技醫療',
  '08': '玻璃陶瓷',
  '09': '造紙工業',
  '10': '鋼鐵工業',
  '11': '橡膠工業',
  '12': '汽車工業',
  '13': '電子工業',
  '14': '建材營造',
  '15': '航運業',
  '16': '觀光餐旅',
  '17': '金融保險業',
  '18': '貿易百貨',
  '19': '綜合',
  '20': '其他',
  '21': '化學工業',
  '22': '生技醫療業',
  '23': '油電燃氣業',
  '24': '半導體業',
  '25': '電腦及週邊設備業',
  '26': '光電業',
  '27': '通信網路業',
  '28': '電子零組件業',
  '29': '電子通路業',
  '30': '資訊服務業',
  '31': '其他電子業',
  '32': '文化創意業',
  '33': '農業科技業',
  '34': '電子商務',
  '35': '綠能環保',
  '36': '數位雲端',
  '37': '運動休閒',
  '38': '居家生活',
  '80': '管理股票',
  '91': '存託憑證',
});

export function resolveTwIndustryLabel(rawCode) {
  const code = String(rawCode || '').trim().padStart(2, '0');
  return TW_INDUSTRY_CODE_MAP[code] || '台股上市櫃';
}

export function resolveTwEtfSector({ symbol = '', name = '', fundType = '', exchange = 'TWSE' }) {
  const sym = String(symbol || '').trim().toUpperCase();
  const label = String(name || '').trim();
  const type = String(fundType || '').trim();

  if (/^01\d{3}T$/.test(sym)) return 'REITs 不動產信託';
  if (/^02\d{3,4}[A-Z]?$/.test(sym)) return 'ETN 指數投資證券';

  if (type) {
    const isActive = /主動式/.test(type);
    if (/高股息|高息|股利/.test(label)) {
      return isActive ? '主動高股息 ETF' : '高股息 ETF';
    }
    if (/債券|美債|公債|投資等?級債|非投等債/.test(type) || /債/.test(label)) {
      return '債券 ETF';
    }
    if (/槓桿|反向/.test(type) || /[LR]$/.test(sym)) {
      return '槓桿 / 反向 ETF';
    }
    if (/期貨/.test(type)) {
      return '期貨 ETF';
    }
    if (/國外|境外/.test(type)) {
      return isActive ? '主動海外 ETF' : '海外 ETF';
    }
    if (/國內|連結式/.test(type)) {
      return isActive ? '主動台股 ETF' : '台股 ETF';
    }
  }

  // TPEx ETFs or fallback heuristic by symbol & name
  if (/[BCD]$/.test(sym) || /債/.test(label)) return '債券 ETF';
  if (/高股息|高息|股利/.test(label)) return '高股息 ETF';
  if (/[LR]$/.test(sym) || /正2|反1/.test(label)) return '槓桿 / 反向 ETF';
  if (/A$/.test(sym) || /主動/.test(label)) return '主動式 ETF';
  return exchange === 'TPEx' ? '上櫃 ETF' : '台股 ETF';
}

export function searchTwCatalog(catalog, rawQuery, limit = 10) {
  const cleaned = String(rawQuery || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 40);

  if (!cleaned) {
    return { results: [], crossMarketWarning: false };
  }

  const stripped = cleaned.replace(/\.(TW|TWO)$/i, '');
  const qUpper = stripped.toUpperCase();
  const qLower = stripped.toLowerCase();

  // Cross-market guardrail: flag obvious US ticker inputs (e.g. NVDA, TSM, ^SOX, BRK.B)
  if (US_SYMBOL_REGEX.test(qUpper) && !TW_SYMBOL_REGEX.test(qUpper)) {
    return { results: [], crossMarketWarning: true };
  }

  const maxResults = Math.min(15, Math.max(1, Number(limit) || 10));
  const list = Array.isArray(catalog) ? catalog : [];
  const scored = [];

  for (const entry of list) {
    if (!entry || !entry.symbol) continue;
    const sym = String(entry.symbol).toUpperCase();
    const name = String(entry.name || '');
    const fullName = String(entry.fullName || '');
    const sector = String(entry.sector || '');
    const nameLower = name.toLowerCase();
    const fullLower = fullName.toLowerCase();
    const sectorLower = sector.toLowerCase();

    let score = 0;
    if (sym === qUpper) {
      score = 1000;
    } else if (nameLower === qLower) {
      score = 800;
    } else if (sym.startsWith(qUpper)) {
      score = 650;
    } else if (nameLower.startsWith(qLower)) {
      score = 550;
    } else if (nameLower.includes(qLower)) {
      score = 400;
    } else if (fullLower.includes(qLower)) {
      score = 250;
    } else if (sectorLower.includes(qLower)) {
      score = 150;
    }

    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  const assetOrder = { STOCK: 0, ETF: 1, TDR: 2, PREF: 3, REIT: 4, ETN: 5 };

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const exA = a.entry.exchange === 'TWSE' ? 0 : 1;
    const exB = b.entry.exchange === 'TWSE' ? 0 : 1;
    if (exA !== exB) return exA - exB;
    const typeA = assetOrder[a.entry.assetType] ?? 9;
    const typeB = assetOrder[b.entry.assetType] ?? 9;
    if (typeA !== typeB) return typeA - typeB;
    if (a.entry.symbol.length !== b.entry.symbol.length) {
      return a.entry.symbol.length - b.entry.symbol.length;
    }
    return a.entry.symbol.localeCompare(b.entry.symbol);
  });

  return {
    crossMarketWarning: false,
    results: scored.slice(0, maxResults).map(({ entry }) => ({
      symbol: entry.symbol,
      name: entry.name,
      exchange: entry.exchange,
      exchangeLabel: entry.exchangeLabel,
      assetType: entry.assetType,
      sector: entry.sector,
    })),
  };
}

export function sanitizeSuggestedDefaults({ market, thesis, linkedUsSymbols }) {
  const safeThesis = String(thesis || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);

  if (market !== 'TW') {
    return {
      thesis: safeThesis,
      linkedUsSymbols: [],
    };
  }

  const rawList = Array.isArray(linkedUsSymbols) ? linkedUsSymbols : [];
  const deduped = [];
  const seen = new Set();

  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const sym = item.trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    if (TW_SYMBOL_REGEX.test(sym) || !US_SYMBOL_REGEX.test(sym)) continue;
    seen.add(sym);
    deduped.push(sym);
    if (deduped.length >= 6) break;
  }

  return {
    thesis: safeThesis,
    linkedUsSymbols: deduped,
  };
}

const CURATED_TW_DEFAULTS = Object.freeze({
  '2330': {
    thesis: '追蹤先進製程（2nm/3nm）產能利用率、CoWoS 擴產進度、法說會毛利率指引與月營收年增動能。',
    linkedUsSymbols: ['TSM', 'NVDA', 'AAPL', 'AMD', 'ASML'],
  },
  '2317': {
    thesis: '觀察 AI 伺服器機櫃出貨進度、雲端網路營收佔比提升與消費智能產品旺季拉貨節奏。',
    linkedUsSymbols: ['NVDA', 'AAPL'],
  },
  '2454': {
    thesis: '關注旗艦手機 SoC 出貨量、資料中心 AI ASIC 專案貢獻時程與法說會毛利率區間。',
    linkedUsSymbols: ['QCOM', 'ARM', 'AVGO'],
  },
  '2382': {
    thesis: '追蹤北美雲端大廠 AI 伺服器訂單出貨節奏、毛利率變化與月營收年增趨勢。',
    linkedUsSymbols: ['NVDA', 'MSFT', 'META', 'AMZN'],
  },
  '3231': {
    thesis: '觀察 AI 伺服器主板與整機組裝營收佔比、液冷散熱良率與法說會營益率展望。',
    linkedUsSymbols: ['NVDA', 'AMD', 'MSFT'],
  },
  '6669': {
    thesis: '聚焦北美四大雲端巨頭資本支出指引、ASIC 與 GPU 伺服器出貨占比及毛利率表現。',
    linkedUsSymbols: ['META', 'MSFT', 'AMZN', 'NVDA'],
  },
  '2308': {
    thesis: '追蹤 AI 資料中心電源與液冷散熱解決方案成長動能、電動車需求回溫與毛利率走勢。',
    linkedUsSymbols: ['NVDA', 'TSLA', 'VRT'],
  },
  '3017': {
    thesis: '觀察水冷散熱模組出貨比重、雲端伺服器客戶認證進度與月營收 YoY 成長率。',
    linkedUsSymbols: ['NVDA', 'VRT', 'SMCI'],
  },
  '2303': {
    thesis: '追蹤成熟製程產能利用率、ASP 價格壓力與特殊製程營收比重變化。',
    linkedUsSymbols: ['UMC', '^SOX', 'TXN'],
  },
  '3711': {
    thesis: '關注先進封裝（CoWoS/FOPLP）資本支出與營收佔比提升、稼動率與毛利率回升節奏。',
    linkedUsSymbols: ['ASX', 'TSM', 'NVDA'],
  },
  '2603': {
    thesis: '追蹤上海出口集裝箱運價指數（SCFI）、紅海航線繞道動態與單季營業利益率變化。',
    linkedUsSymbols: ['ZIM', 'MATX'],
  },
  '0050': {
    thesis: '追蹤台灣 50 權值股整體獲利成長、台積電權重表現與大盤評價位階，過濾短線個股雜訊。',
    linkedUsSymbols: ['TSM', '^SOX'],
  },
  '0056': {
    thesis: '聚焦成分股換股調整、歷年配息穩定度、填息天數與殖利率區間。',
    linkedUsSymbols: [],
  },
  '00878': {
    thesis: '觀察季配息金額穩定性、成分股股利政策變化、收益平準金比重與填息表現。',
    linkedUsSymbols: [],
  },
  '00919': {
    thesis: '追蹤成分股高息宣告與換股名單、季配息水準與填息節奏，留意單一產業集中風險。',
    linkedUsSymbols: [],
  },
  '00679B': {
    thesis: '關注美國聯準會利率路徑、美國 20 年期公債殖利率走勢與台幣匯率波動對折溢價影響。',
    linkedUsSymbols: ['TLT', '^TNX'],
  },
});

const CURATED_US_DEFAULTS = Object.freeze({
  NVDA: '追蹤資料中心營收年增率、新一代 GPU 機櫃交期與毛利率指引，以及北美雲端巨頭資本支出變化。',
  TSM: '關注 ADR 折溢價幅度、先進製程與 CoWoS 擴產節奏、美元營收指引及法說會毛利率區間。',
  AAPL: '觀察高階機型出貨動能、大中華區市佔變化與服務業務高毛利成長趨勢。',
  MSFT: '聚焦 Azure 雲端與 AI 服務成長貢獻、資本支出節奏與企業軟體訂閱營益率。',
  AMD: '追蹤資料中心 AI 加速器出貨目標、伺服器 CPU 市佔提升與毛利率擴張進度。',
  AVGO: '關注客製化 AI 晶片（XPU）大客戶訂單能見度、網通晶片需求與軟體業務現金流。',
  TSLA: '追蹤全球交車量、汽車業務毛利率（不含碳權）、儲能成長與自駕商業化進度。',
});

export function buildFallbackDefaults({
  market,
  symbol,
  name = '',
  sector = '',
  monthlyRevenueSummary = '',
}) {
  const sym = String(symbol || '').trim().toUpperCase();
  const displayName = String(name || sym).trim();
  const sectorLabel = String(sector || '').trim();

  if (market === 'TW') {
    const curated = CURATED_TW_DEFAULTS[sym];
    if (curated) {
      return sanitizeSuggestedDefaults({
        market: 'TW',
        thesis: curated.thesis,
        linkedUsSymbols: curated.linkedUsSymbols,
      });
    }

    let linkedUsSymbols = [];
    let thesis = '';

    if (/債券 ETF/.test(sectorLabel)) {
      linkedUsSymbols = ['TLT', '^TNX'];
      thesis = `關注美國長天期公債殖利率走勢、聯準會降息預期、配息水準與折溢價幅度。`;
    } else if (/高股息 ETF/.test(sectorLabel)) {
      linkedUsSymbols = [];
      thesis = `追蹤成分股換股調整、配息穩定度、填息天數與殖利率區間，過濾每日淨值短線雜訊。`;
    } else if (/海外 ETF|主動海外 ETF/.test(sectorLabel)) {
      linkedUsSymbols = ['QQQ', 'SPY'];
      thesis = `觀察追蹤海外指數成分股財報動能、台幣匯率變動與市場折溢價偏離狀況。`;
    } else if (/ETF/.test(sectorLabel)) {
      linkedUsSymbols = [];
      thesis = `追蹤標的指數長期獲利趨勢、成分股權重調整與配息填息紀錄，維持紀律配置。`;
    } else if (/半導體/.test(sectorLabel)) {
      linkedUsSymbols = ['^SOX', 'TSM', 'NVDA'];
      thesis = `追蹤 ${displayName} 月營收 YoY/MoM 動能、法說會毛利率與產能利用率指引，對照費半與美股晶片龍頭展望。`;
    } else if (/電腦及週邊|電子零組件|通信網路|其他電子/.test(sectorLabel)) {
      linkedUsSymbols = ['NVDA', 'AAPL'];
      thesis = `關注 ${displayName} 月營收成長節奏、AI 伺服器或消費電子拉貨能見度與毛利率變化，過濾短線籌碼雜訊。`;
    } else if (/金融/.test(sectorLabel)) {
      linkedUsSymbols = ['XLF', '^TNX'];
      thesis = `追蹤 ${displayName} 單月與累計 EPS、利差變化、配息政策與債券評價損益對淨值影響。`;
    } else if (/航運/.test(sectorLabel)) {
      linkedUsSymbols = ['ZIM'];
      thesis = `觀察國際運價指數變化、運力供需結構、月營收年增表現與單季毛利率走勢。`;
    } else {
      linkedUsSymbols = [];
      const revHint = monthlyRevenueSummary ? '搭配最新月營收節奏，' : '';
      thesis = `${revHint}追蹤 ${displayName}（${sectorLabel || '台股自選'}）月營收 YoY/MoM 變化、MOPS 重大訊息與法說會毛利率及訂單展望。`;
    }

    return sanitizeSuggestedDefaults({
      market: 'TW',
      thesis,
      linkedUsSymbols,
    });
  }

  // US market fallback (strictly no linkedUsSymbols)
  if (CURATED_US_DEFAULTS[sym]) {
    return sanitizeSuggestedDefaults({
      market: 'US',
      thesis: CURATED_US_DEFAULTS[sym],
      linkedUsSymbols: [],
    });
  }

  const sectorPart = sectorLabel ? `（${sectorLabel}）` : '';
  return sanitizeSuggestedDefaults({
    market: 'US',
    thesis: `追蹤 ${displayName}${sectorPart} 季度財報營收與 EPS 驚喜度、下季財測指引、毛利率趨勢及機構資本支出變化。`,
    linkedUsSymbols: [],
  });
}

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
