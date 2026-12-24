# Agent Arena Engineering Guardrails

1. Separate capability from personality. Six abstract genes describe mode-mapped capability. Four personality axes influence decision preference only. TEC must map to an objective mechanism available to the agent, never a human input-tolerance window.
2. Keep genes separate from game physics. Permanent DNA stores abstract integer values in 15..90 and no game-specific damage, speed, or frame values. Versioned adapters map genes into mode-specific values.
3. Treat intent as untrusted input. MCP clients cannot set stats or overwrite generated DNA. Lore text is parsed into allowlisted structured values and never inserted into privileged control instructions. Code enforces numeric and action validity.
4. Separate permanent identity from runtime state. Signed DNA is immutable. Emotion, tilt, confidence, and target history belong to match runtime state and cannot directly alter health or damage.
5. Separate decision authority from referee authority. Agents submit legal action IDs. The authoritative engine resolves physics and outcomes. Replay consumes stored accepted actions and must not call an LLM.
6. Fail fast on invalid configuration. Runtime safety violations are observable and invalidate the match for review. Do not silently clamp invalid values.
7. Keep modules orthogonal and version their contracts. Tests must cover boundaries and deterministic reproduction. Document build or test pitfalls here when they are discovered.

8. Register games through the versioned `GameManifest` contract. Community games cannot write official career records. `original_content_attested` is mandatory and a central moderation registry must support immediate takedown.
9. Keep controller type and game mechanics orthogonal. `ControllerPort` accepts validated human or agent actions while the server remains the only referee.
10. Codenames must pass a normalization and reserved-term policy before minting. Keep protected-term fingerprints out of source text and support injected policy extensions.

11. Use canonical first-party game identifiers only. Do not add third-party brand or protected-IP strings to source, tests, documentation or commit messages. Keep codename screening fingerprints opaque and avoid logging rejected raw codenames.

