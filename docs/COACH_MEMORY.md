# Coach memory

WorkoutPal uses three memory layers while keeping SQLite as the immediate source of truth.

See [the architecture reference](ARCHITECTURE.md#memory-lifecycle) for the implemented pipeline, confidence formula, evidence limitations, and data flows.

1. **Working memory** is the bounded current-session chat context. It is not a separate durable record.
2. **Episodes** are append-style records written once after a successful assistant reply, with mutable consolidation/archive metadata. They preserve the turn text, source message IDs, salience, and consolidation state.
3. **Facts** are user-editable durable memories. Explicit “remember/correct/forget” requests may update facts during live chat. Inferred details first become candidates during end-of-session consolidation.

Consolidation extracts from the whole session and assigns inferred saves a fixed confidence of 0.65 and the first unconsolidated episode as evidence. Exact normalized category/text groups are promoted by an existing fact, explicit candidate, at least two unique episodes, or combined confidence of at least 0.90. Confidence can accumulate from candidates sharing an episode; independent support is not guaranteed. Promotion creates `coach_fact_evidence` provenance links. Facts support optional confidence and half-open validity dates (`validFrom <= asOf < validTo`), but explicit updates currently edit facts in place; automatic historical supersession is not implemented.

Ranked retrieval checks both facts and episodes. It filters facts for validity at request time, ranks facts by lexical similarity times confidence, and ranks episodes by similarity, 30-day recency decay, and salience. The helper computes all candidate scores, but the request sends only injected trace rows. Evidence counts are metadata, not claim verification against linked episodes. A separate priority-fact selection checks active status without temporal filtering.

All episode, candidate, fact, and evidence writes are owner-scoped, sync through the durable outbox, and are deleted by the coaching-data deletion flow. The Memories screen distinguishes trusted facts from candidates that Coach is still learning. Users can always add, edit, or delete facts offline.

Coaching requires explicit consent; client context respects sharing toggles, live prompts treat user content as untrusted, and Supabase RLS and composite owner foreign keys prevent cross-owner reads and evidence links. Server-side tools do not yet enforce individual workout-history/check-in sharing toggles. Keep credentials out of prompts, logs, and tables.
