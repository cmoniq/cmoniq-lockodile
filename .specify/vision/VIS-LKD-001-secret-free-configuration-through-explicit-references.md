---
title: "VIS-LKD-001 — Secret-free configuration through explicit references"
draft_state: ai-generated
verified: 2026-12-17
ai_reason: "Written from the vision statement that the developer approved on 2026-12-17, but not yet reviewed as a page."
---

# VIS-LKD-001 — Secret-free configuration through explicit references

## Statement

lockodile eliminates plaintext secrets from configuration files by resolving explicit secret references on demand and verifying secret availability. When lockodile verifies secret availability, lockodile shall not print or otherwise disclose resolved secret values.
