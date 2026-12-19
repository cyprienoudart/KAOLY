# Recette — Brévane 2.0

> **One-line pitch:** Recette is the first module of Brévane's "right hand": every morning it turns Brévane's own exports into a ranked queue of cash actions (unbilled visits, overdue invoices, unsent quotes, expiring contracts, unclaimed warranties, disputes to decide), each proven down to the source line, signed by a human and written to a tamper-evident journal.

| Field | Details |
|---|---|
| **Team Name** | `KAOLY` |
| **Builders (2)** | Cyprien Oudart — [@cyprienoudart](https://github.com/cyprienoudart) · Amar Idinarene — [@Amaridi](https://github.com/Amaridi) |
| **Live Frontend / App URL (1-Click Testable)** | **[https://kaoly-recette-rho.vercel.app](https://kaoly-recette-rho.vercel.app)** |
| **Demo Link** | Video: *coming before 17:15* |
| **AI Agent Orchestration Chart** | Section 5 below, [`pitch/orchestration.md`](pitch/orchestration.md) and [`agent.md`](agent.md) |
| **Written Overview (PDF, 3 pages)** | [`pitch/apercu.pdf`](pitch/apercu.pdf) |

> **Judge 1-Click Access:** no login required. Open the URL, everything is public.
>
> **What the live URL shows:** production is frozen at commit `0d5a9b9` (Vercel deployment limit reached; the pilot chose not to switch host). Sections 2 and 3 say what is live; item 7 of section 2 lists what is merged on `main` but not on the live URL.

---

## 1. The Problem & Who This Is Built For

- **Target users:** Marion, CEO under court safeguard (needs cash without hiring or capex > 10 k€); the billing, collections and contracts staff who act on each line; the Lyon field technician who still writes paper reports.
- **What the data shows** (all measured, see `data/out/recette/fuites.json`):
  - "We bill everything we do" is false: **613 Lyon visits** were completed and never billed (**129.9 k€ excl. VAT** over ~23 months). Paris fell from 8.3 % to 0.7 % unbilled once technicians used the field app.
  - Fixed-term contracts are lost **90.8 %** of the time without a renewal proposal, **36.2 %** with one; **72** expire by 01/03/2027 (95,880 € excl. VAT/yr).
  - Dunning does not change payment: **91.4 %** of reminded invoices are paid within 6 months vs **91.1 %** without reminders, and **no** invoice unpaid after 180 days was ever paid.
- **Why dashboards fail:** nobody is hired to read them. Brévane needs the next action, its amount, its proof and a one-click decision.

## 2. What We Built

1. A deterministic Python pipeline reads Brévane's 20 raw files (Paris and Lyon formats, mails, Teams, calls, contracts, warranties), cleans them in one layer (schema check, exact duplicates dropped, duplicate customer ids merged, Lyon technician initials resolved, report in `data/out/qualite.json`) and runs six money rules: **R-BON** unbilled visits, **R-REL** overdue invoices, **R-DEV** quotes to send or follow up, **R-REN** expiring contracts, **R-GAR** unclaimed manufacturer warranties, **R-CTX** disputes over 180 days; plus **R-DON**, 0 € data fixes for the data team (duplicate customer accounts to close in their CRM, Lyon slips signed with shared initials).
2. Each action is ranked by **the euros the action itself brings** (measured rates), not by gross amount. The morning page keeps **cash due** (bons, dunning) apart from **probable sales** (quotes, renewals) and never adds HT to TTC; warranties are counted apart; disputes carry 0 € of expected cash and are routed to the CFO (Directeur administratif et financier) as a decision.
3. The web app shows the queue, the proof of every line ("why this amount?"), a replay "if Recette had run since December 2024", and a mobile dictation screen that closes and prices a field report.
4. A human validates or dismisses (with a reason); every decision is appended to a SHA-256 hash-chained journal (Upstash Redis) with a one-click integrity check. If Redis is not connected the app says so with a red banner ("Journal non connecté") and keeps decisions in the browser only.
5. Each action is routed to the team (Cash, Contrats et clients, Données) and the job that handles it (`data/out/recette/equipes.json`); the queue filters by team and by job with its totals, and the bon export is limited to the filter.
6. **Rattrapage:** a rule-based catch-up engine reads the mails, Teams messages and calls, routes each unanswered event to its job with the euros at stake (`data/out/moteur/rattrapage.json`); `/api/moteur` drafts a reply for one event (or a pasted mail) through the LLM, and a code check shows any number, id, date or job of the draft that is absent from the facts.
7. **Merged on `main`, not on the live URL (frozen at `0d5a9b9`):** the R-DON tab in the queue, the spoken morning brief, the "you forgot" reminders on the replay, the rules page (`/regles`) and the growth page (`/croissance`, contract proposals for the customers without a contract), the desktop and 375 px passes. Live today: Ce matin, File du jour, Bras droit (`/bras-droit`), Rattrapage, Rejeu, Terrain, Journal. The engine's LLM batch pass over the whole stock (`data/moteur/lot.py`) has not been run yet.

## 3. Test it in 60 Seconds

1. Open **[Ce matin](https://kaoly-recette-rho.vercel.app)**: cash due vs probable sales, the 3 actions to sign first, the detected → validated → billed → collected funnel, the replay.
2. Open **[File du jour](https://kaoly-recette-rho.vercel.app/file)** and filter by team, job or type (bon, relance, devis, renouvellement, garantie, contentieux); click any action: amount, source file and line, contract, draft. Try *Valider*, then see it in **[Journal](https://kaoly-recette-rho.vercel.app/journal)** and click *Vérifier l'intégrité*.
3. Open **[Rejeu](https://kaoly-recette-rho.vercel.app/rejeu)** (measured volumes, labelled estimates) and **[Terrain](https://kaoly-recette-rho.vercel.app/terrain)** on a phone: *Exemple* loads a real Lyon report and prices it without any LLM; live dictation needs a working LLM key (an explicit error is shown if it is unavailable, no bon is created).

**Precomputed data, not hard-coded results:** the JSON files in `data/out/` are pre-processed indexes served by the app. They are regenerated from `data/raw/` by `python3 data/recette/build.py` (about 30 s on a laptop, Python stdlib only); the app footer shows the generation time and the source files (`meta.json`). Tests: `python3 -m pytest data` and `cd app && npm test`.

## 4. Business Value & Bigger Vision

- **For Brévane:** stop the Lyon unbilled-visit leak (69.8 k€ excl. VAT in the last 12 months) and send the 72 renewal proposals; offer: 4,900 € set-up (below the court threshold), 390 €/month, 4 % of cash collected **only** where it would not have come in without Recette. Exit after 8 weeks if targets are missed.
- **Beyond Brévane:** any multi-site field-service SME runs the same exports (accounting, CRM, work orders); the rules and the proof model carry over, and Recette is the first module of a wider "right hand" for every manager.

## 5. AI Workflow Visual Flowchart

```mermaid
flowchart LR
    RAW["1. 20 raw Brévane files"] --> RES["2. Research agents<br/>forensics, field ops, ideas,<br/>simulated investor committee"]
    RES --> DEC["3. Human choice<br/>Recette + JSON contract"]
    DEC --> DATA["4a. Data agent<br/>Python rules + tests"]
    DEC --> APP["4b. App agent<br/>Next.js + API + tests"]
    DATA --> QA["5. Red-team QA + verifier<br/>numbers traced to raw lines"]
    APP --> QA
    QA --> SHIP["6. Vercel production<br/>public URL"]
```

- **Models & roles:** Claude Opus 5.5 directs and codes through specialised sub-agents; at runtime, `openai/gpt-oss-120b` on Groq (`MOTEUR_LLM=openai`) structures the dictated text and drafts the live catch-up replies, and Claude Haiku 5.5 (`MOTEUR_LLM=claude-cli`) drafts in batch; every draft is checked by code; no LLM computes money.
- **Orchestration:** parallel research agents, then data and app sessions building against the `data/out/` JSON contract; one master thread launches the sessions, one ClickUp task = one session = one branch = one PR, merged only on green CI. Full chart: [`pitch/orchestration.md`](pitch/orchestration.md).
- **Verification:** every figure reproduces from `python3 data/recette/build.py`, checked by `python3 -m pytest data` and the CI rebuild of `data/out`.
- **How AI built it, and how AI runs it:** [`agent.md`](agent.md): two horizontal charts in one image: T3 Code orchestrating the AI accounts up to Vercel, and Brévane's data up to the human who validates.

## 6. Architecture, External APIs & Credits

- **Hosted infrastructure:** Vercel (Next.js 16, App Router), Upstash Redis for the hash-chained journal.
- **External APIs:** one LLM interface (`app/lib/llm.ts`) for dictation parsing and the live catch-up engine. Production runs Groq through the OpenAI-compatible provider (`MOTEUR_LLM=openai`, `MOTEUR_BASE_URL`, `MOTEUR_CLE`, `MOTEUR_MODELE=openai/gpt-oss-120b`); the batch pass (`data/moteur/llm.py`) runs Claude Haiku 5.5 through `claude -p` (`MOTEUR_LLM=claude-cli`). Anthropic (`MOTEUR_LLM=anthropic`) is also wired; the Gemini provider is still the code default but is not used (its key returned 402); output budget `MOTEUR_JETONS_MAX` (4000 by default); provider and model are shown next to every output; browser Web Speech API (fr-FR) for speech-to-text, no key.
- **Sponsor tools:** none.
- **Open-source credits:** Next.js, React, Tailwind CSS, AI SDK, Zod, @upstash/redis, Fontsource (Archivo, Atkinson Hyperlegible, IBM Plex Mono), pytest.
