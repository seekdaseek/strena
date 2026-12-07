# AUDIT strena, Dec 7 2026 ~15:55 UTC (Claude, review chat)

## PASS
- Fresh clone of ffb646d, npm test: 25 pass, 0 fail. Last 4 commits authored seekdaseek with the noreply address.
- Server binds 127.0.0.1 only (server/main.js), so the cf-connecting-ip rate-limit key cannot be spoofed from outside the tunnel.
- RPC pass-through is a method allowlist with batches of at most 5. CSP is strict (self only, frame-ancestors none, form-action none).
- Gift key derivation is domain-bound, SIWS-style, with a host check and a different-domain test. The phishing note is in the README.
- Deploy check fails loudly against a keyless server (per build chat; not re-run here).

## FAIL (fix now)
F1 Close sanity rule hides real Monday moves (NVDAx: Friday close 138.63 vs ~130.4 now, so the close was hidden). Compare the 16:00 ET close with pegwatch's onchain xStock price at the close time (within 15 min, divided by the scaled-UI multiplier), not with the current price. Test with the NVDAx Dec 4-7 case: the close must show.
F2 STRENA_TRACE logs every request header. Make sure it is unset in /opt/strena/.env, and have the deploy check assert it is off in production.

## PENDING
- Real mainnet gift: disposable giver F1AMftyEXY7YFL73cuqZrVi4cRFm4Gtoejufm3m1QKnk is unfunded. The minimum proof is one $5 gift through claim and Send, about 0.1 SOL; the full set of 4 needs about 0.35 SOL.
- Weekend card capture Dec 12-13. signMessage determinism and Seed Vault on device are untested.
