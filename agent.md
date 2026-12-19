# How Recette's AI works

<img src="pitch/agent.png" alt="From Brévane's exports to a human decision" width="280">

<details><summary>Same chart in Mermaid</summary>

```mermaid
flowchart TD
    A["Paris and Lyon exports"] --> B["Clean data"]
    B --> C["Business rules"]
    C --> D["AI brain<br/>(Claude, Groq)"]
    D --> E["Verifier:<br/>no invented figure"]
    E --> F["Card at the right desk"]
    F --> G["Human validates<br/>or dismisses"]
    G -.-> H["The brain learns<br/>(in progress)"]
    H -.-> D

    classDef data fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#6d28d9,color:#0f172a
    classDef human fill:#dcfce7,stroke:#15803d,color:#0f172a
    classDef soon fill:#ede9fe,stroke:#6d28d9,color:#0f172a,stroke-dasharray:5 5
    class A,B,C,F data
    class D,E ai
    class G human
    class H soon
```

</details>

Blue: data and code. Purple: AI. Green: a person.

1. **Paris and Lyon exports.** Brévane's own files, as they are: invoices, visits, contracts, mails, calls.
2. **Clean data.** Both sites in one format, duplicates removed, every line traceable to its file.
3. **Business rules.** Code finds the money left behind (unbilled visits, unpaid invoices, quotes, renewals) and the messages nobody answered, and computes every euro.
4. **AI brain (Claude, Groq).** Reads the message and the customer's file, then drafts the reply. It never computes an amount.
5. **Verifier: no invented figure.** Code checks that every number, date and reference in the draft exists in the file; otherwise the draft is flagged.
6. **Card at the right desk.** Billing, collections, contracts or the CEO each see only their cards, with the proof.
7. **Human validates or dismisses.** Nothing leaves without a click; every decision is written to a tamper-evident journal.
8. **The brain learns** *(in progress)*. A dismissal with its reason becomes an instruction for the next drafts.

**How we built it.** A master AI thread hands out tasks; each AI session takes one task, one branch, one pull request; automatic checks and a verifier agent must pass before anything goes live on Vercel. Full technical chart: [`pitch/orchestration.md`](pitch/orchestration.md).
