# 澄訊雷達 MarketRadar — 台股／美股分離式投資資訊降噪平台

專為投資台股與美股的投資人設計的資訊降噪 Web App，解決重大訊息、月營收、法說會與隔夜美股消息過載問題，並**嚴格區分台股（TW）與美股（US）追蹤清單**，不混雜呈現。

## 核心功能

1. **🇹🇼 台股專區（紅漲綠跌）**
   - 自定義台股追蹤清單（支援上市 `.TW` 與上櫃 `.TWO`，自動查詢即時報價與官方月營收）
   - 一鍵同步證交所 OpenAPI 官方月營收（MoM / YoY）、MOPS 重大訊息與去雜訊新聞摘要
   - 支援「貼上原文降噪」，可貼入法說會簡報或 MOPS 長篇重訊自動萃取核心數據與風險警訊
2. **🇺🇸 美股專區（綠漲紅跌）**
   - 完全獨立的美股追蹤清單與美股隔夜催化情報流
   - 嚴格代號防呆驗證，避免台美股清單混在一起
3. **🌅 盤前美股連動晨報**
   - 左右分欄獨立顯示「美股隔夜表現」與「台股開盤觀察焦點」
   - 依據使用者自訂的「美股 → 台股連動對照規則」自動生成盤前 30 秒連動判讀與風險警示

## 技術架構

- **Frontend**: React 19 + TypeScript + Vite + Vanilla CSS
- **Backend**: Node.js 22 + Express 5（代理證交所 OpenAPI、Yahoo Finance 與降噪分析引擎，可選擇設定 `GEMINI_API_KEY` 啟用 Gemini 深度摘要）
- **Cloud / Data / Auth**: Google Cloud Run + Firestore Enterprise + Firebase Auth（Google 登入）

## 本地開發與品質驗證

```bash
npm install
npm run typecheck          # TypeScript 靜態型別檢查
npm run lint               # ESLint（含 Firestore Security Rules 規則檢查）
npm test                   # Vitest 單元測試
npm run build              # Vite 正式建置
node --check server.js     # 後端語法檢查
npm start                  # 啟動本地服務 (http://localhost:8080)
```

## CI/CD 與多 Agent 協作規範

- **CI Quality Gate (`.github/workflows/ci.yml`)**：每次 Push 或 Pull Request 至 `main` 自動執行 `node --check`、TypeScript 檢查、ESLint（包含 `firestore.rules` 安全規則靜態檢測）、Vitest 單元測試與正式建置，確保發版品質。
- **CD Deploy (`.github/workflows/cd.yml`)**：支援透過 Google Cloud Workload Identity Federation (WIF) 在合併至 `main` 後自動部署 Firestore Security Rules 與 Cloud Run 服務（於 GitHub Repository Variables 設定 `GCP_PROJECT_ID`、`GCP_REGION`、`GCP_SERVICE_NAME`、`GCP_FIRESTORE_DB`、`GCP_WORKLOAD_IDENTITY_PROVIDER`、`GCP_SERVICE_ACCOUNT` 後自動啟用）。
- **多 Agent 協作指引**：詳見 [`AGENTS.md`](./AGENTS.md)。
