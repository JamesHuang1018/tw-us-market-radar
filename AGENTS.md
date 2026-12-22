# AGENTS.md — Multi-Agent Collaboration Guide

This repository hosts **MarketRadar（台美股投資資訊降噪雷達）**, a Google Cloud Run + Firestore + Firebase Auth web application designed to eliminate investment information noise while keeping **Taiwan (TW)** and **US (US)** stock tracking strictly separated.

## Core Product Invariants (Must Preserve)

1. **Strict Market Separation (`TW` vs `US`)**:
   - Taiwan stocks (`market: 'TW'`) and US stocks (`market: 'US'`) MUST NEVER be merged into a single mixed list or combined feed.
   - Always maintain separate navigation tabs, separate watchlist CRUD flows, and market-appropriate color conventions:
     - **TW Market**: Red = Up (`#c81e1e`), Green = Down (`#047857`)
     - **US Market**: Green = Up (`#047857`), Red = Down (`#c81e1e`)
   - Cross-market insights belong strictly in the **Pre-Market Linkage Brief (盤前美股連動晨報)** tab, presented in clearly separated US Overnight vs. TW Watchlist Focus sections.
2. **User-Defined Watchlists**:
   - Never hardcode fixed tickers as the only tracked list. Users must be able to add, edit, and remove any TW or US ticker, plus customize US → TW supply-chain linkages.
3. **Authentication & Persistence**:
   - Use Firebase Auth (Google Sign-In via `signInWithPopup` only; never `signInWithRedirect` or custom auth).
   - Persist all user watchlists (`watchlistItems`), noise-reduced digests (`intelDigests`), and morning briefs (`morningBriefs`) in the named Firestore Enterprise database defined in `firebase-applet-config.json`.
   - Never fall back to `localStorage` or guest IDs for saving user data.

## Architecture Overview

- `src/`: React + TypeScript + Vite frontend (Vanilla CSS with design tokens in `src/index.css`).
- `server.js`: Node.js Express server serving the built `dist/` SPA and authenticated `/api/*` endpoints (market data aggregation, noise-reduction summarization, Firestore Admin SDK writes).
- `shared/noiseEngine.js`: Pure, unit-tested market normalization & noise-reduction logic shared across backend and tests.
- `firestore.rules` & `firebase-blueprint.json`: Canonical Firestore schema and security rules.
  - `watchlistItems`: Client read/write restricted strictly to document owner (`ownerId == request.auth.uid`).
  - `intelDigests`, `morningBriefs`: Server-owned (`allow write: if false;` in `firestore.rules`); client reads own documents only; mutations go through `server.js` after `verifyIdToken`.

## Quality Gates & Release Workflow

Before opening a PR or merging to `main`, every agent must run and pass:

```bash
npm run typecheck          # TypeScript check
npm run lint               # ESLint for app code + firestore.rules
npm test                   # Vitest unit tests
npm run build              # Vite production build
node --check server.js     # Express server syntax verification
```

### Branch & PR Policy
- Create feature branches (`feat/<topic>`, `fix/<topic>`) and open Pull Requests targeting `main`.
- Ensure the `CI` GitHub Actions workflow passes before merging.
- Any modification to `firestore.rules` MUST be reflected in `firebase-blueprint.json` and linted with `@firebase/eslint-plugin-security-rules`.

## Reporting & Communication Standard

- **Consolidated Final Report for Large Tasks**: For multi-step or large tasks (3+ distinct milestones such as scaffolding, testing, security audits, deployment, or CI/CD setup), do **not** send fragmented step-by-step completion updates across turns. Keep intermediate status minimal (only when blocked or awaiting explicit user confirmation) and deliver **one consolidated Work Summary Report** (`work_summary_report.md` artifact) upon completion.
- **Required Report Sections**:
  1. **Deliverables Table** (live URLs, repo/PR links, cloud resources, status)
  2. **Architecture & Implemented Scope** (concise summary + diagram if helpful)
  3. **Verification & Quality Gates** (tests, lint, typecheck, build, security audit scores)
  4. **Open Decisions & Next Steps** (only items requiring user input)
- **Concise Chat Follow-Up**: After creating the report artifact, point to the report and list only pending user decisions—do not repeat the entire report inline.
