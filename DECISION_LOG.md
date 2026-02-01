# Decision Log: Feedback Insight Engine

## Purpose
This log documents architectural and product decisions made during the 4-hour MVP build. Each decision includes the tradeoff considered and why the choice was made — useful for the architecture overview in the assignment submission.

---

## Cloudflare Product Choices

### 1. Workers (not Pages)

**Decision:** Use Cloudflare Workers as the compute layer.

**Alternatives considered:**
- **Pages:** Static site with edge functions
- **Workers:** Full serverless compute with bindings

**Choice:** Workers

**Why (Product Reasoning):**
- Workers have first-class bindings to D1 and Workers AI — the two other products we need
- Pages is optimized for static assets + light edge logic; our app is API-heavy with server-rendered HTML
- Workers allow a single deployment artifact (no separate frontend build)
- For a PM tool prototype, having everything in one place reduces cognitive overhead and deployment complexity

---

### 2. D1 (not KV or R2)

**Decision:** Use D1 as the storage layer.

**Alternatives considered:**
- **KV:** Key-value store, eventually consistent
- **R2:** Object storage for blobs
- **D1:** SQLite-based relational database

**Choice:** D1

**Why (Product Reasoning):**
- Feedback aggregation requires `GROUP BY`, `COUNT()`, `AVG()` — relational queries that KV can't do
- We need to query by theme, sort by priority score, filter by source — all trivial in SQL
- D1's SQL interface is familiar to most developers; reduces learning curve
- KV would require client-side aggregation (slower, more code, harder to explain)
- R2 is for unstructured blobs; our data is structured records

**Tradeoff accepted:** D1 is still in beta and has size limits. Acceptable for MVP with <1000 records.

---

### 3. Workers AI (not external LLM API)

**Decision:** Use Workers AI for feedback classification.

**Alternatives considered:**
- **External API (OpenAI, Anthropic):** More capable models, requires API key management
- **Workers AI:** Native binding, runs on Cloudflare's infrastructure

**Choice:** Workers AI

**Why (Product Reasoning):**
- Native binding means no API key to manage or expose
- Demonstrates use of 3 Cloudflare products (assignment asks for 2-3)
- Latency is lower — no round-trip to external provider
- Llama 3.1 8B is sufficient for simple classification tasks
- Shows "dogfooding" Cloudflare's own AI offering

**Tradeoff accepted:** Workers AI models are less capable than GPT-4/Claude. For theme classification with a hardcoded rubric, this is acceptable.

---

### 4. No Workflows (kept simple)

**Decision:** Do NOT use Cloudflare Workflows for this MVP.

**Alternatives considered:**
- **Workflows:** Multi-step orchestration with retries and state
- **Inline processing:** Classify immediately on POST

**Choice:** Inline processing (no Workflows)

**Why (Product Reasoning):**
- Workflows add complexity: separate deployment, state management, debugging
- Our use case is simple: ingest → classify → store (3 steps, <2 seconds)
- Workflows shine for long-running jobs, retries, human-in-the-loop — not needed here
- 4-hour constraint means minimizing moving parts
- Can mention "would add Workflows for production scale" in architecture doc

**When Workflows WOULD make sense:**
- If classification took >30 seconds (model timeout)
- If we needed retry logic for failed AI calls
- If we added Slack/Discord notification steps

---

## Architectural Pattern Choices

### 5. Single Table (not normalized)

**Decision:** Store raw + enriched feedback in one `feedback` table.

**Alternatives:**
- **Normalized:** `feedback_raw` + `feedback_analysis` with foreign key
- **Single table:** All fields in one row, nullable enriched fields

**Choice:** Single table

**Why (Product Reasoning):**
- Fewer tables = fewer migrations = faster iteration
- Nullable `theme`, `urgency`, `impact` fields naturally show "pending analysis" state
- JOINs add query complexity for no benefit at this scale
- Dashboard queries are simpler: one SELECT with GROUP BY

---

### 6. Compute-on-Read (not stored rollups)

**Decision:** Aggregate theme counts at read time via SQL, not pre-computed.

**Alternatives:**
- **Stored rollups:** Increment `theme_counts` table on each insert
- **Compute-on-read:** `SELECT theme, COUNT(*) GROUP BY theme` on each request

**Choice:** Compute-on-read

**Why (Product Reasoning):**
- Eliminates rollup drift bugs (counts getting out of sync)
- Always shows fresh data — no stale cache issues
- At <100 items, query time is <10ms — no performance concern
- Simpler to explain: "frequency is just SQL COUNT, fully deterministic"
- Can note "would use rollups at 10k+ items" as a scaling consideration

---

### 7. Hardcoded Theme Taxonomy (not dynamic)

**Decision:** Use 6 fixed themes: `performance`, `reliability`, `dx`, `pricing`, `docs`, `other`.

**Alternatives:**
- **Dynamic themes:** Let LLM generate theme names freely
- **Hardcoded taxonomy:** LLM must choose from predefined list

**Choice:** Hardcoded taxonomy

**Why (Product Reasoning):**
- Enables deterministic aggregation — `GROUP BY theme` produces consistent buckets
- Dynamic themes cause fragmentation: "perf", "performance", "slow", "latency" would be separate
- Auditable rubric: stakeholders can see exactly what categories exist
- Easier to build dashboard UI with known theme set
- Supports the product goal: "transparent, evidence-backed insights"

**Tradeoff accepted:** Might miss nuance. Mitigated by having `other` as catch-all.

---

### 8. Server-Rendered HTML (not SPA)

**Decision:** Render dashboard HTML directly from Worker, no separate frontend.

**Alternatives:**
- **SPA (React/Vue):** Separate frontend calling API
- **Server-rendered:** HTML string built in Worker

**Choice:** Server-rendered

**Why (Product Reasoning):**
- Single deployment artifact — no frontend build step
- Faster initial load — no JS bundle to download and execute
- Easier to iterate — change HTML in same file as API
- For a PM internal tool, polish matters less than speed-to-insight
- Demonstrates Workers can serve full pages, not just APIs

---

## Summary: Cloudflare Products Used

| Product | Purpose | Why This Product |
|---------|---------|------------------|
| **Workers** | Compute, routing, HTML rendering | Native bindings to D1/AI; single deployment; API + UI in one |
| **D1** | Structured feedback storage | SQL aggregation (COUNT, GROUP BY); relational queries |
| **Workers AI** | Theme classification | Native binding; no API key; demonstrates Cloudflare ecosystem |

This satisfies the assignment requirement: "Using 2-3 other Cloudflare Developer Platform products is strongly preferred."

---

## Future Considerations (Out of Scope for MVP)

If this were a production tool, I would consider:

1. **Workflows** — For retry logic on AI failures, async processing at scale
2. **Queues** — To decouple ingestion from analysis (handle traffic spikes)
3. **KV** — For caching aggregated insights (if read traffic >> write traffic)
4. **Durable Objects** — For real-time collaboration on feedback triage

These are intentionally omitted to keep the 4-hour MVP minimal and explainable.
