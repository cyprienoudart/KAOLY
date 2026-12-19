# How AI built Recette, and how AI runs it

<img src="pitch/agent.png" alt="Left: how AI built the project. Right: how AI runs the app, from Brévane's exports to a human decision" width="560">

<details><summary>Same charts in Mermaid</summary>

```mermaid
flowchart LR
    subgraph BUILT["1 · Built by AI"]
        direction TB
        P["The pilot"] --> CU["ClickUp<br/>tasks, journal"]
        CU --> T3["T3 Code<br/>machines + a server"]
        T3 --> M["Master thread<br/>hands out tasks"]
        M --> S["One session per task<br/>Opus 5.5, 4 accounts"]
        S --> DL["Delegates<br/>Gemini (Antigravity)<br/>and Sonnet"]
        DL --> V["Checks<br/>verifier, CI, garde.sh"]
        V --> GH["GitHub<br/>one pull request per task"]
        GH --> MG["Merge"]
        MG --> VC["Vercel<br/>live app"]
    end
    subgraph RUN["2 · Powered by AI"]
        direction TB
        A["Paris and Lyon exports"] --> B["Clean data"]
        B --> C["Business rules"]
        C --> D["AI brain<br/>Claude in batch, Groq live"]
        D --> E["Verifier:<br/>no invented figure"]
        E --> F["Card at the right desk"]
        F --> G["Human validates<br/>or dismisses"]
        G --> H["The brain learns<br/>from dismissals"]
        H -.-> D
    end

    BUILT ~~~ RUN
    classDef data fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#6d28d9,color:#0f172a
    classDef human fill:#dcfce7,stroke:#15803d,color:#0f172a
    class CU,T3,V,GH,MG,VC,A,B,C,F data
    class M,S,DL,D,E,H ai
    class P,G human
    style BUILT fill:#ffffff,stroke:#94a3b8
    style RUN fill:#ffffff,stroke:#94a3b8
```

</details>

Blue: data, code and tools. Purple: AI. Green: a person.

## 1 · Built by AI

1. **The pilot.** One person decides the scope and settles every open question.
2. **ClickUp.** The single source of truth: one task per piece of work, with its checklist and a journal of every decision and result.
3. **T3 Code.** Runs the AI threads on several machines and a server at once.
4. **Master thread.** Hands out the tasks to free sessions and relays their questions to the pilot.
5. **One session per task.** Claude Opus 5.5, spread over 4 Claude accounts, takes one task from start to merge.
6. **Delegates.** Research and long reads go to Gemini (Antigravity), routine edits to Sonnet.
7. **Checks.** A verifier agent, the CI and the `garde.sh` hook must all pass; nothing dangerous gets through.
8. **GitHub.** One branch and one pull request per task.
9. **Merge.** Only on green checks.
10. **Vercel.** Every merge goes live.

## 2 · Powered by AI

1. **Paris and Lyon exports.** Brévane's own files, as they are: invoices, visits, contracts, mails, calls.
2. **Clean data.** Both sites in one format, duplicates removed, every line traceable to its file.
3. **Business rules.** Code finds the money left behind (unbilled visits, unpaid invoices, quotes, renewals) and the messages nobody answered, and computes every euro.
4. **AI brain.** Claude in batch, Groq live: reads the message and the customer's file, then drafts the reply. It never computes an amount.
5. **Verifier: no invented figure.** Code checks that every number, date and reference in the draft exists in the file; otherwise the draft is flagged.
6. **Card at the right desk.** Billing, collections, contracts or the CEO each see only their cards, with the proof.
7. **Human validates or dismisses.** Nothing leaves without a click; every decision is written to a tamper-evident journal.
8. **The brain learns.** A dismissal with its reason becomes an instruction for the next drafts.

Full technical chart: [`pitch/orchestration.md`](pitch/orchestration.md).
