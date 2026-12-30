# Trading with the other Deckhand app

Both Android and web use the same Playgroup service. A signed-in player opens a connected friend’s profile and chooses **Profile actions → Request trade** or starts from a shared binder. Each offer has its own note, card list and revision. A counteroffer reverses the roles. Accepted offers with the same friend share a balance. Each player finishes each offer in their own app.

Use **Cancel trade** to withdraw your own proposal or cancel an accepted offer before either player finishes. Choose **Decline** on an incoming proposal. The tab closes when no other offers with that friend need attention. If the other app is offline, Deckhand queues the cancellation. A conflicting change on the other server may reopen the offer for review.

## Sharing

Existing and new accounts share Wants with accepted friends on the other Deckhand app by default. Friends can see unfiled manual Wants and cards on lists set to **Friends**. To keep a card private, put it only on a **Private** list. Cards requested automatically by a deck stay hidden.

The profile switch has been removed. The previous setting recorded only opt-ins, so the new default also applies to accounts that previously had sharing off. An older client can still turn sharing off. That choice persists across restarts, and the Wants endpoint returns 404 immediately. The other server may retain a previous response in memory for up to five minutes.

Matches to the local player’s Wants are computed locally from cards their friend shares. Automatic suggestions check the first four binders and up to 2,000 lines. Select another shared binder in the offer editor to browse it directly. The picker shows up to 50 matching printings at a time. Search by card name to narrow the results.

## Peer protocol

Use the existing pinned peer, HTTP Message Signatures and signed friendship request ID. Check version 1 and both `friends-v1` and the relevant capability in `GET /federation/v1/info`. The contract and examples live in the shared federation repository under `docs/trades-v1.md` and `examples/playgroup/`.

| Signed POST below /federation/v1 | Capability | Maximum request | Result |
| --- | --- | --- | --- |
| /players/trades | trades-v1 | 4 KiB | Up to 100 recent trades led here for this pair |
| /players/trade | trades-v1 | 64 KiB | The receiving home processes a proposal, withdrawal, cancellation, line removal or finish |
| /players/trade-update | trades-v1 | 64 KiB | The initiating home acknowledges the newest known revision |
| /players/wants | wants-v1 | 4 KiB | Up to 2,000 entries when enabled, with a completeness flag |

Each request carries the authenticated actor, target handle and exact accepted friendship ID. A missing friendship yields 403. An unknown trade or another pair’s trade yields 404. Version conflicts yield 409 with the current trade. A proposal has up to 60 lines on each side, quantities 1 through 99 and a message of up to 500 characters. The signed trade payload contains no prices, binder locations, condition, purchase history or account credentials.

## Delivery and recovery

The recipient’s home orders changes. Proposals and actions wait in SQLite in order per friendship. Retries reuse the event ID with a fresh signature. An unchanged finish may retry against a newer revision when the partner finished first. Only the initiating player’s own outstanding proposals can receive updates. Updates cannot add or substitute cards.

Accepting never moves cards. Finishing checks current spare inventory, resolves incoming printings with the local catalog service and updates the player’s library and history in one database transaction. If an outgoing card is no longer spare after a queued finish, the player can restore availability and retry Finish. No second trade is required. Unfriending closes outstanding trades and clears pending deliveries. Completed library history remains local.

Run `node --test --test-name-pattern=trades-v1 tests/accounts.test.mjs` to exercise signed messages, a simulated outage, recovery after restart, competing finishes and stock changes without contacting real players. The browser test is in `tests/browser/trade-history.spec.mjs`, and the Android counteroffer check is in `TradeUiTest.kt`.
