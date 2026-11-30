# Coach memory

WorkoutPal uses three memory layers while keeping SQLite as the immediate source of truth.

1. **Working memory** is the bounded current-session chat context. It is not a separate durable record.
2. **Episodes** are append-only records written once after a successful assistant reply. They preserve the turn text, source message IDs, salience, and consolidation state.
3. **Facts** are user-editable durable memories. Explicit “remember/correct/forget” requests may update facts during live chat. Inferred details first become candidates during end-of-session consolidation.

An inferred candidate is promoted only after repeated independent episode evidence or sufficiently strong combined confidence. Promotion creates `coach_fact_evidence` links so a fact remains traceable to its source episodes. Facts carry confidence and half-open validity dates (`validFrom <= asOf < validTo`); changed facts close the old validity window instead of rewriting history.

Retrieval checks both facts and episodes. It filters facts for validity at the request time, ranks facts by lexical similarity times confidence, and ranks episodes by similarity, 30-day recency decay, and salience. The request contains a trace of every scored candidate and whether it was injected. This makes retrieval inspectable without exposing another owner's data.

All episode, candidate, fact, and evidence writes are owner-scoped, sync through the durable outbox, and are deleted by the coaching-data deletion flow. The Memories screen distinguishes trusted facts from candidates that Coach is still learning. Users can always add, edit, or delete facts offline.

Privacy rules remain strict: coaching and workout-history sharing require explicit consent; live prompts treat user content as untrusted; no secrets enter prompts, logs, or tables; Supabase RLS and composite owner foreign keys prevent cross-owner reads and evidence links.
