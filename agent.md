# How AI built Recette, and how AI runs it

<img src="pitch/agent.png" alt="Top: how AI built the project. Bottom: how AI runs the app, from Brévane's exports to a human decision, and a contract drafted from a customer message" width="900">

<details><summary>Same charts in Mermaid</summary>

```mermaid
flowchart TB
    subgraph BUILT["1 · Built by AI"]
        direction LR
        P["The pilot"] --> CU["ClickUp<br/>tasks, journal"]
        CU --> M["Master thread<br/>hands out tasks"]
        M --> PAR
        subgraph PAR["In parallel"]
            direction TB
            S1["T3 sessions<br/>machines + a server"]
            S2["Claude Opus 5.5<br/>4 accounts"]
            S3["Delegates<br/>Gemini (Antigravity)<br/>and Sonnet"]
        end
        PAR --> CHK["Checks<br/>verifier, CI, garde.sh"]
        CHK --> GH["GitHub<br/>one PR per task"]
        GH --> VC["Merged on green<br/>live on Vercel"]
    end
    subgraph RUN["2 · Powered by AI"]
        direction LR
        A["Paris and Lyon<br/>exports"] --> B["Clean data<br/>business rules"]
        B --> D["AI brain<br/>Claude batch, Groq live"]
        D --> E["Verifier<br/>no invented figure"]
        E --> F["Card at the<br/>right desk"]
        F --> G["Human validates<br/>or dismisses"]
        G -.-> H["Brain learns<br/>from dismissals"]
        H -.-> D
        subgraph CASE["Case: a contract from a message (in progress)"]
            direction LR
            C1["Customer<br/>message"] --> C2["Prefilled<br/>contract"] --> C3["Checked"] --> C4["Validated"] --> C5["Sent"]
        end
    end
    BUILT ~~~ RUN

    classDef data fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#6d28d9,color:#0f172a
    classDef human fill:#dcfce7,stroke:#15803d,color:#0f172a
    class CU,CHK,GH,VC,A,B,F,C1,C5 data
    class M,S1,S2,S3,D,E,H,C2,C3 ai
    class P,G,C4 human
    style BUILT fill:#ffffff,stroke:#94a3b8
    style RUN fill:#ffffff,stroke:#94a3b8
    style PAR fill:#f8fafc,stroke:#6d28d9
    style CASE fill:#f8fafc,stroke:#94a3b8,stroke-dasharray:4 4
```

</details>

Blue: data, code and tools. Purple: AI. Green: a person. Dashed: in progress.

## 1 · Built by AI

1. **The pilot.** One person decides the scope and settles every open question.
2. **ClickUp.** Runs the organisation: one task per piece of work, with its checklist and a journal of every decision and result.
3. **Master thread.** Hands out the tasks to free sessions and relays their questions to the pilot.
4. **In parallel.** T3 Code sessions run on several machines and a server, one per task, on Claude Opus 5.5 over 4 accounts; research and long reads go to Gemini (Antigravity), routine edits to Sonnet.
5. **Checks.** A verifier agent, the CI and the `garde.sh` hook must all pass.
6. **GitHub.** Holds the code: one branch and one pull request per task.
7. **Merged on green, live on Vercel.** Every merge goes to production.

## 2 · Powered by AI

1. **Paris and Lyon exports.** Brévane's own files, as they are: invoices, visits, contracts, mails, calls.
2. **Clean data, business rules.** Both sites in one format; code finds the money left behind and the messages nobody answered, and computes every euro.
3. **AI brain.** Claude in batch, Groq live: reads the message and the customer's file, then drafts the reply. It never computes an amount.
4. **Verifier: no invented figure.** Code checks that every number, date and reference in the draft exists in the file.
5. **Card at the right desk.** Billing, collections, contracts or the CEO each see only their cards, with the proof.
6. **Human validates or dismisses.** Nothing leaves without a click; every decision is written to a tamper-evident journal.
7. **The brain learns.** A dismissal with its reason becomes an instruction for the next drafts.

**Case: a contract from a message** *(in progress)*. A customer asks for a contract; the brain prefills it from the file, code checks every price and date, a person validates it, then it is sent.

Full technical chart: [`pitch/orchestration.md`](pitch/orchestration.md).
