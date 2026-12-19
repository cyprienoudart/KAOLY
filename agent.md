# How AI built Recette, and how AI runs it

Blue: data, code and tools. Purple: AI. Green: a person. Both charts in one picture: [`pitch/agent.png`](pitch/agent.png).

## 1 · Built by AI

<img src="pitch/agent-built.png" alt="T3 Code orchestrates the AI accounts; every pull request goes to GitHub, back to T3 when changes are needed, live on Vercel when green" width="760">

- **T3 Code is the orchestrator.** It runs on several machines and a server, and is connected to every account: two Claude Max, one Claude Ultra, Antigravity (Gemini) and Groq. The pilot drives it; ClickUp holds the tasks and the journal.
- **Everything goes to GitHub.** Each piece of work becomes a pull request with automatic checks (verifier agent, CI, `garde.sh`).
- **Changes needed?** The pull request goes back to T3 Code to be fixed.
- **Green?** It is merged and live on Vercel.

<details><summary>Same chart in Mermaid</summary>

```mermaid
flowchart LR
    P["The pilot"] --> T3["T3 Code<br/>the orchestrator<br/>machines + a server"]
    CU["ClickUp<br/>tasks, journal"] <--> T3
    subgraph SUBS["Connected accounts"]
        CL1["Claude Max"]
        CL2["Claude Max"]
        CL3["Claude Ultra"]
        AG["Antigravity<br/>Gemini"]
        GQ["Groq"]
    end
    T3 <--> CL1 & CL2 & CL3 & AG & GQ
    CL1 & CL2 & CL3 & AG & GQ --> GH["GitHub<br/>pull request + checks"]
    GH -. "changes needed" .-> T3
    GH -- "green" --> VC["Merged<br/>live on Vercel"]
    classDef data fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#6d28d9,color:#0f172a
    classDef human fill:#dcfce7,stroke:#15803d,color:#0f172a
    class CU,GH,VC data
    class T3,CL1,CL2,CL3,AG,GQ ai
    class P human
    style SUBS fill:#f8fafc,stroke:#6d28d9
```

</details>

## 2 · Powered by AI

<img src="pitch/agent-run.png" alt="Exports and customer messages go through code, then the AI brain and its verifier, then to a person who validates before anything is sent" width="900">

- **What comes in.** Brévane's Paris and Lyon exports, and the messages customers send.
- **Code.** Cleans the data, applies the business rules and computes every euro.
- **AI brain.** Claude and Groq draft a reply or a contract from the customer's file; a verifier checks that no figure is invented.
- **People.** The card reaches the right desk; a person validates or dismisses it, and only then is it sent. Every dismissal teaches the brain.

<details><summary>Same chart in Mermaid</summary>

```mermaid
flowchart LR
    subgraph IN["What comes in"]
        A["Paris and Lyon<br/>exports"]
        MSG["Customer<br/>message"]
    end
    subgraph CODE["Code"]
        B["Clean data<br/>business rules<br/>every euro computed"]
    end
    subgraph BRAIN["AI brain"]
        D["Drafts a reply<br/>or a contract<br/>Claude, Groq"] --> E["Verifier<br/>no invented figure"]
    end
    subgraph DESK["People"]
        F["Card at the<br/>right desk"] --> G["Validated<br/>or dismissed"] --> SENT["Sent"]
    end
    A --> B
    B --> D
    MSG --> D
    E --> F
    G -. "learns" .-> D
    classDef data fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#6d28d9,color:#0f172a
    classDef human fill:#dcfce7,stroke:#15803d,color:#0f172a
    class A,MSG,B,F,SENT data
    class D,E ai
    class G human
    style IN fill:#f8fafc,stroke:#1d4ed8
    style CODE fill:#f8fafc,stroke:#1d4ed8
    style BRAIN fill:#f8fafc,stroke:#6d28d9
    style DESK fill:#f8fafc,stroke:#15803d
```

</details>

Full technical chart: [`pitch/orchestration.md`](pitch/orchestration.md).

Every step of the backend with the real figures, generated from `data/out/`: [`pitch/coulisses.html`](pitch/coulisses.html) (`python3 pitch/coulisses.py`).
