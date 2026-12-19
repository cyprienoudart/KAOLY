# AI orchestration — Recette (Brévane 2.0)

Two diagrams: how the **product** turns Brévane's raw exports into human-validated actions, and how the **team** built it with AI agents. No prompts, only roles and checks.

## 1. Product: from raw files to a validated action

```mermaid
flowchart LR
    RAW["data/raw/<br/>15 Brévane exports<br/>Sage, EBP, Sellsy, interventions,<br/>contracts, parts, e-mails"]
    subgraph PY["Deterministic Python pipeline (data/recette, stdlib, 22 tests)"]
        LOAD["charge.py<br/>Paris + Lyon formats,<br/>client & duplicate matching"]
        DET["detecteurs.py<br/>R-BON unbilled visits<br/>R-REL overdue invoices<br/>R-CTX disputes > 180 d<br/>R-REN expiring contracts"]
        VAL["euros_attendus<br/>gain caused by the action,<br/>rates measured in history"]
        REP["rejeu.py<br/>same detectors replayed<br/>month by month since Dec 2024"]
    end
    OUT["data/out/recette/*.json<br/>actions + line-level proof,<br/>findings, replay, meta (sources)"]
    subgraph APP["Next.js on Vercel (app/, 19 tests)"]
        UI["Ce matin · File · Preuve<br/>Rejeu · Journal"]
        TER["Terrain (375 px)<br/>browser speech-to-text fr-FR"]
        LLM["LLM via Vercel AI Gateway<br/>claude-haiku-5.5<br/>ONLY splits the dictated text<br/>into client / parts / duration"]
        PRICE["Deterministic pricing<br/>grid 2026 + contract,<br/>bounds from history"]
    end
    HUM["Human decision<br/>Valider / Écarter (reason)<br/>injonction / perte"]
    LOG["Append-only journal<br/>Upstash Redis,<br/>SHA-256 hash chain,<br/>integrity check"]
    RAW --> LOAD --> DET --> VAL --> OUT
    DET --> REP --> OUT
    OUT --> UI --> HUM --> LOG
    TER --> LLM --> PRICE --> HUM
```

Rules that hold everywhere: no LLM ever computes an amount; every amount links back to the source file and line; measured (M) and estimated (E) figures are labelled; "encaissé" is simulated in the demo and says so.

## 2. Build: how the team and the agents worked

```mermaid
flowchart TD
    subgraph PM["Method (set up before 10:00, not product code)"]
        CU["ClickUp: one task = one branch = one PR<br/>journal markers, checklists"]
        GARDE["git hooks: no secrets, no force,<br/>one heavy build per machine"]
    end
    subgraph R["Research 10:30–12:00 (Amar + Claude Opus 5.5 director)"]
        A1["Forensics agents x2<br/>numbers re-computed from raw CSV"]
        A2["Field-ops agent<br/>interviews vs data"]
        A3["Business ideas · CTO · UX agents"]
        A4["Simulated investor committee<br/>5 public profiles, 10 concepts scored"]
        QA1["QA numbers agent<br/>reconciles conflicting figures"]
        A1 --> QA1
        A2 --> QA1
        A3 --> A4
        QA1 --> A4
    end
    DEC["Human choice (Amar, multiple choice):<br/>Recette, first hand of Cyprien's 'bras droit'"]
    subgraph B["Build 12:00–13:30 (parallel)"]
        D["Data agent<br/>Python pipeline + tests"]
        F["App agent<br/>Next.js + API routes + tests"]
        CTR["JSON contract<br/>data/out/recette"]
        D --> CTR --> F
    end
    RT["Red-team QA agent<br/>15 actions traced to raw lines,<br/>found 1 blocker + 6 majors"]
    FIX["Root-cause fixes,<br/>each locked by a failing-then-passing test"]
    VER["Verifier agent<br/>PR vs task acceptance criteria"]
    DEP["Vercel preview -> production<br/>public URL, checked logged-out"]
    PM --> R --> DEC --> B --> RT --> FIX --> VER --> DEP
    FIX -. re-run .-> RT
```

- **Models & roles:** Claude Opus 5.5 orchestrates and writes code through specialised sub-agents (data, app, QA, verifier); Claude Haiku 5.5 (AI Gateway) only structures the technician's dictation at runtime; all money maths is deterministic Python/TypeScript.
- **Parallelism:** research agents ran side by side, then the data and app agents built in parallel against a frozen JSON contract; Cyprien and Amar each ran their own sessions on separate ClickUp tasks and branches.
- **Verification:** every figure is reproduced by `python3 data/recette/build.py`; a red-team agent tried to break numbers, API and replay (future-data leak, injected amounts) before shipping.
