# AI orchestration — Recette (Brévane 2.0)

Two diagrams: how the **product** turns Brévane's raw exports into human-validated actions, and how the **team** built it with AI agents. No prompts, only roles and checks. Solid boxes run on `main` today; dashed boxes marked *in progress* are on an open branch or PR and are not live yet.

## 1. Product: from raw files to a validated action

```mermaid
flowchart LR
    RAW["data/raw/<br/>Paris exports (Sage, Sellsy)<br/>Lyon exports (EBP, Excel)<br/>rate card, contract terms, interviews"]

    subgraph PY["Deterministic Python (data/recette, stdlib, pytest)"]
        LOAD["charge.py: one clean layer<br/>schema check, duplicates dropped,<br/>customer ids merged → qualite.json"]
        PRICE["grille.py + chiffrage.py<br/>2026 rate card and contract terms<br/>parsed from the data room"]
        DET["detecteurs.py<br/>R-BON unbilled visits · R-REL overdue<br/>R-CTX disputes · R-REN renewals<br/>R-DEV quotes · R-GAR warranties<br/>R-DON data fixes (duplicate accounts,<br/>Lyon initials)"]
        ACT["actions.py → actions.json<br/>each action + file/line proof"]
        ROUTE["equipes.py → equipes.json<br/>each action routed to the real<br/>team and job that handles it"]
        BRIEF["brief.py → brief.json<br/>CEO: at most 3 decisions,<br/>sorted by stake"]
        HIST["fuites · tresorerie · rejeu<br/>measured history, cash projection,<br/>month-by-month replay"]
        RAP["rappels.py → rappels.json<br/>dated 'you forgot' reminders<br/>(no page reads it yet)"]
    end

    subgraph ENG["Catch-up engine (data/cerveau, data/moteur)"]
        CERV["cerveau: role and rules (cerveau.md)<br/>+ documents picked per task by key,<br/>under a token budget → system prompt"]
        STOCK["build.py: mail / Teams / call ingestion,<br/>rule-based type and job, linked facts,<br/>euros at stake → rattrapage.json + playbook.json"]
        LOT["lot.py: batch LLM pass<br/>Gemini 2.5 Flash by default<br/>type, urgency, draft reply<br/>(in progress: not run on the stock yet)"]
        VERIF["verificateur.py<br/>every number, id, date, time and job<br/>in the draft must exist in the facts"]
    end

    subgraph APP["Next.js on Vercel (app/)"]
        UI["Ce matin · File du jour (filter by team and job)<br/>Action (proof) · Rejeu · Journal"]
        TER["Terrain (375 px)<br/>browser speech-to-text fr-FR"]
        DIC["/api/dictee: LLM (lib/llm.ts) only splits<br/>the dictation into client / parts / duration;<br/>amount priced by code"]
        LIVE["/rattrapage: the stock, each event<br/>with its job and euros at stake<br/>/api/moteur: one event or a pasted mail,<br/>LLM + same check, in TypeScript"]
        EXP["/api/export<br/>Sage / EBP import file"]
        BD["/bras-droit: the brief's decisions<br/>with proof links, team cards<br/>opening the filtered queue"]
        RD["Spoken CEO briefing,<br/>reminder pop-ups in the replay<br/>(in progress)"]
    end

    HUM["Human decision<br/>Valider / Écarter with reason"]
    LOG["Append-only journal<br/>Upstash Redis, SHA-256 hash chain,<br/>integrity check (/api/journal/verifier)"]

    RAW --> LOAD --> DET --> ACT --> ROUTE --> BRIEF
    ROUTE --> UI
    PRICE --> DET
    LOAD --> HIST
    LOAD --> RAP
    ACT --> UI --> HUM --> LOG
    HIST --> UI
    TER --> DIC --> HUM
    UI --> EXP --> LOG
    CERV --> STOCK
    LOAD --> STOCK --> LIVE --> HUM
    STOCK -.-> LOT -.-> VERIF
    LIVE --> VERIF
    BRIEF --> BD --> HUM
    BD --> UI
    BRIEF -.-> RD
    RAP -.-> RD
    RD -.-> HUM

    classDef encours stroke-dasharray: 5 5,stroke:#888,color:#555
    class LOT,RD encours
```

Rules that hold everywhere: no LLM ever computes an amount (every euro comes from Python or TypeScript code reading `data/out/`); every amount links back to its source file and line; an LLM output is shown only after the code check passes, and the provider and model are shown next to it; nothing is sent to a customer without a human click.

## 2. Build: how the team and the agents worked

```mermaid
flowchart TD
    subgraph R["Research (Amar + Claude Opus 5.5 as director)"]
        A1["Forensics agents<br/>figures re-computed from raw CSV"]
        A2["Field-ops agent<br/>interviews vs data"]
        A3["Business, CTO and UX agents<br/>+ simulated investor committee"]
        QA1["QA numbers agent<br/>reconciles conflicting figures"]
        A1 --> QA1
        A2 --> QA1
        A3 --> QA1
    end
    DEC["Human choice (pilot Cyprien, Amar):<br/>Recette, first module of the 'bras droit'"]

    subgraph ORG["Orchestration"]
        CU["ClickUp: tasks, checklists,<br/>journal markers ([START] … [RESULT])"]
        MASTER["Master thread (T3)<br/>launches sessions, relays<br/>questions to the pilot, never codes"]
        S1["Session = one task = one thread<br/>= one worktree = one branch = one PR"]
        SUB["Sub-agents via delegate_task<br/>Sonnet: code and reviews<br/>Gemini: research, large docs<br/>Opus: hard problems"]
        CU --> MASTER --> S1 --> SUB
    end

    subgraph BUILD["Parallel build against a JSON contract"]
        D["data/ sessions<br/>Python rules + pytest"]
        CTR["data/out/*.json<br/>shared contract"]
        F["app/ sessions<br/>Next.js pages, API routes, tests"]
        D --> CTR --> F
    end

    subgraph CHECK["Verification loop"]
        GARDE["garde.sh hook: no push to main,<br/>no force push, no blanket git add,<br/>one heavy build per machine"]
        PRE["pre-commit<br/>gitleaks, private keys,<br/>large files"]
        CI["CI checks.sh on every PR<br/>secret patterns + gitleaks, pytest,<br/>data/out rebuilt from code,<br/>lint, tests, next build"]
        RT["Red-team QA agent<br/>actions traced to raw lines"]
        VER["Verifier agent<br/>PR vs the task's 'done when'"]
    end

    SHIP["finir.sh: squash merge on green checks<br/>→ Vercel production → ClickUp complete"]

    R --> DEC --> ORG --> BUILD --> CHECK --> SHIP
    RT -. root-cause fix + regression test .-> BUILD
```

- **Models & roles:** Claude Opus 5.5 directs each session and writes code, delegating to cheaper sub-agents (Sonnet for routine code and reviews, Gemini for research and large documents). At runtime one interface (`app/lib/llm.ts`, `data/moteur/llm.py`; Gemini 2.5 Flash by default, provider and model set by environment) only reads text: it splits the technician's dictation and drafts catch-up replies. All money maths is deterministic code.
- **Parallelism:** Cyprien and Amar each run several sessions at once, one ClickUp task per session, coordinated by a single master thread; data and app sessions build in parallel against the `data/out/` JSON contract; locks (`prendre.sh`, `garde.sh`) keep two sessions off the same task or the same heavy build.
- **Verification:** every figure is rebuilt by `python3 data/recette/build.py` and CI fails if `data/out/` differs from what the code produces; LLM drafts go through a code check that rejects any number, id, date or job absent from the facts; a red-team agent traced actions back to raw lines, and each bug it found was fixed at the root with a test that fails without the fix.
