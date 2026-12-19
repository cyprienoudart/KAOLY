# How the agents work: from a raw line to a human-validated action

[`pitch/orchestration.md`](pitch/orchestration.md) draws the whole system. This page explains it: the path one piece of data takes until a human signs an action, and how the team of AI agents built that path. It describes `main` only; anything still on an open pull request is marked *in progress* and drawn dashed. No prompt text and no secret is quoted here.

## 1. The path of one piece of data

```mermaid
flowchart TD
    RAW["Raw exports<br/>data/raw: Paris (Sage, Sellsy), Lyon (EBP, Excel),<br/>mails, Teams, calls, contracts, rate card"]
    LOAD["charge.py: one clean layer<br/>schema check, duplicates dropped,<br/>customer ids merged → qualite.json"]
    RULES["Deterministic rules<br/>detecteurs.py: R-BON, R-REL, R-DEV, R-REN, R-GAR, R-CTX, R-DON<br/>playbook.json: event type, job and team per mailbox / keyword"]
    STOCK["Stock of events<br/>moteur/build.py: unanswered mails, Teams, calls<br/>with linked facts and euros at stake → rattrapage.json"]
    subgraph BRAIN["Brain: one LLM call, then a code check"]
        CTX["Context<br/>cerveau.md + documents picked per task,<br/>under a token budget"]
        LLM["LLM (lib/llm.ts, moteur/llm.py)<br/>reads text only: type, urgency, draft"]
        VER["Verifier (code)<br/>every number, id, date, time and job<br/>of the draft must exist in the facts"]
        CTX --> LLM --> VER
    end
    CARD["Card at the right job<br/>File du jour (rule actions) · Rattrapage (events)<br/>amount, proof file + line, draft, model name"]
    HUM{"Human<br/>Valider / Écarter with a reason"}
    LOG["Journal<br/>append-only, SHA-256 hash chain,<br/>integrity check"]
    LEARN["Learned instruction<br/>a reasoned discard becomes a rule<br/>added to the next prompt<br/>(in progress, PR #19)"]

    RAW --> LOAD --> RULES
    RULES --> CARD
    RULES --> STOCK --> CTX
    VER -- passes --> CARD
    VER -- rejects --> CARD
    CARD --> HUM --> LOG
    LOG -.-> LEARN -.-> CTX

    classDef encours stroke-dasharray: 5 5,stroke:#888,color:#555
    class LEARN encours
```

Two lanes share the same clean layer. **Money actions** (bons to bill, invoices to chase, quotes, renewals, warranties, disputes, data fixes) are found by Python rules alone: no LLM touches them. **Catch-up events** (a mail, a Teams message or a call nobody answered) are typed and routed by playbook rules, then an LLM drafts the reply and code checks it. Either way, nothing reaches a customer without a human click.

## 2. The steps, one by one

### Raw exports
- **In:** the data room as given, copied untouched in `data/raw/` (Paris and Lyon use different tools and formats).
- **What happens:** nothing; this folder is never edited, only re-copied.
- **Out:** the files every later step cites by file and line.

### Clean layer
- **In:** `data/raw/data/*` and its `SCHEMA.json`.
- **What happens:** each file is checked against the schema (missing column, wrong separator, unreadable cell, unknown value: the build stops and names the line); exact duplicates are dropped and counted; duplicate customer ids are merged; Lyon technician initials are resolved to a staff id only when unambiguous.
- **Out:** typed records for every later step, and `data/out/qualite.json` (what was dropped, merged or flagged).
- **Code:** `data/recette/charge.py`. **Tests:** `data/recette/test_charge.py` (`test_doublon_exact_ecarte_et_compte`, `test_ids_clients_en_double_fusionnes`, `test_colonne_manquante_echoue`, `test_cellule_illisible_nomme_la_ligne`, `test_qualite_compte_tout`).

### Rules: detectors and playbook
- **In:** the clean records, the 2026 rate card and contract terms parsed from the data room (`grille.py`, `chiffrage.py`).
- **What happens:** seven money rules (R-BON unbilled visits, R-REL overdue invoices, R-DEV quotes, R-REN expiring contracts, R-GAR unclaimed warranties, R-CTX disputes over 180 days, R-DON data fixes) each produce actions with a line-level proof, ranked by the euros the action itself brings (rates measured in the history), and routed to the job listed in the staff file. For messages, `data/moteur/playbook.json` holds one rule per event type (mailbox, keywords, ids cited) and the job that handles it on each site.
- **Out:** `data/out/recette/actions.json` (1,526 actions), `equipes.json`, `brief.json`; the playbook as published to the app in `data/out/moteur/playbook.json`.
- **Code:** `data/recette/detecteurs.py`, `actions.py`, `equipes.py`; `data/moteur/evenements.py`. **Tests:** `data/recette/test_recette.py` (`test_regle_devis`, `test_regle_garantie`, `test_file_triee_par_euros_attendus`, `test_chaque_action_a_un_poste_existant`, `test_rejeu_meme_detecteur_que_la_file`); `data/moteur/test_moteur.py` (`test_chaque_type_a_un_poste_de_salaries`, `test_prototype_classe_comme_a_la_main`).

### Stock of events
- **In:** mails, Teams messages and call logs, the playbook, invoices and quotes.
- **What happens:** every message is ingested and typed by rule; those still unanswered in the last 30 days form the stock. Each event gets its file (contract, visits, invoice, quote, thread) and, when the facts prove it, the euros at stake, recomputed from the sources.
- **Out:** `data/out/moteur/rattrapage.json`: 111,686 events ingested, 685 in the 30-day stock, 55 of them with a proven amount (fields `volumes.evenements`, `evenements`, `euros_en_jeu`).
- **Code:** `data/moteur/build.py`, `evenements.py`, `dossier.py`. **Tests:** `test_stock_sans_reponse_dans_la_fenetre`, `test_euros_en_jeu_recalcules_depuis_les_sources`, `test_chaque_evenement_du_stock_a_un_type`.

### Brain: context, LLM, verifier
- **Context.** `data/cerveau/cerveau.md` states the role, the direction set by the CEO and the rules (no number, date or id outside the file; no commitment the 2026 terms do not grant; nothing sent without a human). For each task a table picks the company documents, interviews and real outgoing mails (for tone) that it needs, under a token budget that keeps room for the event's file. The playbook's system prompt is derived from it, never written twice. **Code:** `data/cerveau/contexte.py` → `data/out/cerveau/contexte.json`. **Tests:** `data/cerveau/test_cerveau.py` (`test_every_task_starts_with_cerveau_md_and_fits_the_budget_with_room_for_the_file`, `test_playbook_system_prompt_is_derived_from_cerveau_md`, `test_tone_examples_are_real_outgoing_mails_with_their_id`).
- **LLM.** One interface per language, same contract: the facts go in, a JSON object comes out under a strict schema (type limited to the playbook's types, urgency 1–3, draft, prepared action). The provider is chosen by environment (`MOTEUR_LLM`, `MOTEUR_MODELE`, `MOTEUR_BASE_URL`): Gemini 2.5 Flash by default on `main`, `claude-haiku-5-5` through the Claude CLI or the Anthropic API, or any OpenAI-compatible endpoint such as Groq. The provider and model are stored with every output and shown on the card. *In progress (PR #37, #39):* the batch pass over the whole stock on `claude-haiku-5-5`, the live engine on Groq `gpt-oss-120b`, token counts per call; until then the batch has not run (`modele: null` in `rattrapage.json`) and stock cards say they were classed by rules. **Code:** `app/lib/llm.ts`, `data/moteur/llm.py`, `data/moteur/lot.py` (batch, resumable, recomputed when the prompt hash changes). **Tests:** `app/lib/llm.test.ts`, `data/moteur/test_verificateur.py` (`test_fournisseur_choisi_par_variable`, `test_lot_reprend_sans_rappeler_ce_qui_est_fait`, `test_lot_recalcule_si_le_prompt_change`).
- **Verifier.** Plain code reads every text field of the draft and extracts numbers (French formats compared by value), ids, dates, times and job titles; anything absent from the event's facts or the staff file is a rejection, shown in red on the card. A type that disagrees with the rule goes to a human. **Code:** `data/moteur/verificateur.py`, its TypeScript twin in `app/lib/moteur.ts`. **Tests:** `data/moteur/test_verificateur.py` and `app/lib/moteur.test.ts` (`a number absent from the dossier is rejected`, `an invented id is rejected`, `a job title outside the playbook is rejected`).

### Card at the right job
- **In:** an action from the rules, or an event with its draft and check.
- **What happens:** `/file` lists actions filtered by team and job with their totals; `/action/<id>` shows the amount, the computation and the source file and line. `/rattrapage` shows the stock per job with the euros at stake; `/api/moteur` runs the brain live on one event or on a mail pasted in the page.
- **Code:** `app/components/FileDuJour.tsx`, `DetailAction.tsx`, `CarteEvenement.tsx`, `app/app/api/moteur/route.ts`. **Tests:** `app/lib/file.test.ts`, `app/lib/titre.test.ts` (cash due and probable sales never mixed, HT never added to TTC).

### Human decision and journal
- **In:** a click on *Valider* or *Écarter* (a reason is required to discard), or *injonction* / *perte* for a dispute.
- **What happens:** the server takes the amount from `data/out`, never from the browser, checks the transition (no export before validation, no cash before export), and appends the entry to an Upstash Redis list where each entry's hash covers the previous one. *Vérifier l'intégrité* replays the chain. Without Redis the app says so in red and keeps decisions in the browser only.
- **Code:** `app/app/api/journal/route.ts`, `app/lib/journal-regles.ts`, `app/lib/journal-chain.ts`. **Tests:** `app/lib/journal-regles.test.ts` (`the amount is the server's, whatever the client sends`, `set aside and loss need a reason`), `app/lib/journal-chain.test.ts` (`an edited amount breaks at that link`, `a deleted entry breaks the chain`).

### Learned instruction (in progress, PR #19)
- A discard with a reason on an engine event becomes an instruction, read from the same journal and added to the prompt of every later call, so the next draft follows it. Not on `main` yet.

## 3. How the agents built it

- **Master thread.** One pinned T3 thread, titled `master`, for both machines: it reads the ClickUp queue, launches one session per task, answers the sessions' questions or carries them to the pilot as multiple-choice, and never writes code (`.claude/agents/master.md`).
- **Sessions.** Each session is one T3 thread running Claude Opus 5.5. It takes one ClickUp task through `tools/clickup/prendre.sh` (a lock that stops two sessions, even on two machines, from taking the same task), opens its own worktree and branch with `tools/git/tache.sh`, and logs every step in the task's comments (`[START]`, `[DECISION]`, `[RESULT]` with the exact command and commit). Routine code and reviews go to Claude Sonnet sub-agents, research and large documents to Gemini, hard problems to Opus or Gemini Carbon, all through `delegate_task`.
- **One task = one branch = one pull request.** The branch name carries the code zone (`data`, `app`, `pitch`, `outils`); commits and PR titles carry the task id `CU-<id>`. `data/` and `app/` sessions work in parallel against the `data/out/` JSON contract.
- **Verifier agent.** Before a merge, `.claude/agents/verificateur.md` reads the PR against the task's "done when" checklist, its scope, the source of every figure and its tests, and answers READY, TO FIX, REGRESSION or GOING IN CIRCLES (redoing or undoing recent work).
- **garde.sh.** A hook on every agent command (`tools/git/garde.sh`, tested by `garde.test.sh`) refuses a push to `main`, a force push, a blanket `git add`, dependency installs without notice and a second heavy build on the same machine.
- **CI.** `tools/ci/checks.sh` runs on every PR as the required `checks` status: secret patterns and gitleaks, `python3 -m pytest data`, a rebuild of `data/out/` that must match what is committed, then type-check, lint, tests and `next build` of the app.
- **Merge and deploy.** `tools/git/finir.sh fusion` squash-merges only on green `checks`, a mergeable branch and no "do not merge" line; `main` deploys to Vercel production, and the task moves to complete in ClickUp.
