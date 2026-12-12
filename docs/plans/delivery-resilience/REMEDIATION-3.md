# Verification 3 remediation

Both providers checked `e9394fe79263daf157898ade488cbbffb1e55f01`. Claude passed under report receipt `26c16f3a-b338-4255-b07c-4d665a648e97`. GPT reported a required fix under receipt `be8cc34b-3a94-4132-85e0-1ebab8ebd452`. Both reports were enrolled together in `delivery-resilience-verify3-checkpoint`. Both providers passed all 330 focused browser cases. The machine picker reproduced the comparison commit's provider-name guard failure. The comparison commit is `90c8beafbaec339d408874c2dde23b67ce53844a`.

## Finding

GAP: Spec 2, initialized lead recovery — After roster recovery from a dropped ready notice, the hub returned HTTP 202 for both a Claude completion replayed from the offline spool and a verified Codex structured completion. It recorded neither delivery, and the first user input stayed queued in both cases. Both events lacked the top-level launch identity required by the hub’s completion gate. The Claude bridge carried the exact identity in nested evidence, and the machine removed the acknowledged spool file. The same Claude spool path delivered the input when the normal ready notice arrived. [Hub gate](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9d4d035212ac-verifier-6/viewer/app/sessions.js:2712) · [Claude probe](/tmp/wc-1000/3c9e30b7bc21/wc-scratch-A6RYye/probe-offline.log) · [Codex probe](/tmp/wc-1000/3c9e30b7bc21/wc-scratch-A6RYye/probe-structured-result.log) · [Normal-ready control](/tmp/wc-1000/3c9e30b7bc21/wc-scratch-A6RYye/probe-offline-control.log)

## Repair

The lead approved the two newly exercised transport paths under message `ccad18f7-6cdc-4dd8-a9e9-3c64334195a9`. The earlier direct-first and retired-launch ordering probes passed. The focused repair at `cb116070714e62c095bccea903d548e8ac5e282f` carries the launch identity through the offline bridge when the saved connector, caller and pane agree. Replay ignores an explicitly retired launch before advancing the completion sequence. An owned structured completion carries the current launch identity when the machine proves the provider turn on the current pane.

The three real machine/hub startup checks passed. The direct control, offline bridge, and bound structured provider cases each release the first exact queued input once. The offline case consumes a real bridge spool file, ignores a retired launch, and records the genuine completion. The structured case records the completion receipt and the exact user input after the test terminal supplies its provider receipt.

The separately approved missing-transcript and verifier replacement work remains in its own follow-ups. The required synchronous report read and established report settlement stay within the existing intake contract.
