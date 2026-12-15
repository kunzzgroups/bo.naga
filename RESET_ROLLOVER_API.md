# Reset turnover **and rollover** — backend change request

**Status:** waiting for backend. The BO frontend already sends the new field (User Management → row **Reset**, and the bulk Turnover Reset there).

## Today

`POST /admin/member/reset-turnover`

```json
{ "brandId": 1, "memberIds": ["308"], "reason": "Customer request" }
```

Waives the remaining **promotion turnover** on the members' active claims. Rollover, bet history and balances are kept.
Reply: `{ "status": "success", "data": { "changedClaims": 2 } }`

## Requested

Add one optional field to the same endpoint:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `includeRollover` | boolean | `false` | When `true`, also clear the remaining **rollover** requirement on the same claims. |

```json
{ "brandId": 1, "memberIds": ["308"], "reason": "Customer request", "includeRollover": true }
```

When `includeRollover` is `true`:

- On each of the members' **active** promotion claims, set the remaining rollover to 0 the same way turnover is waived today (current rollover ≥ required rollover, or required rollover = current), so the claim counts as rollover-complete.
- Keep everything else as it is today: actual bet history, wallet balances, bonus amounts, claim status rules, brand check, the 1–100 member limit, the required reason (1–500 chars), and the audit record (please log `includeRollover` with the reason).
- Default `false` keeps the old behaviour, so the Turnover Reset page (`member-turnover-reset.html`, which does not send the field) is unchanged.

Reply — please add the rollover count:

```json
{ "status": "success", "data": { "changedClaims": 2, "changedRolloverClaims": 2 } }
```

The frontend reads `changedRolloverClaims`. If it is missing it tells the operator: "Rollover was not changed - the backend has not added rollover reset yet." So once this field comes back, the message switches to "Rollover cleared for N claim(s)." with no frontend change.

## How to check

1. Pick a test member with an active claim that has turnover and rollover left (Promotion Log shows both).
2. User Management → that member's **Reset** → enter a reason → confirm.
3. Promotion Log: both remaining turnover and remaining rollover are 0; the User Management Turnover and Rollover columns show "Reached".
