# Verification 3 remediation

Both independent lanes failed `2349e3ead9d02ed9cf74d35530d0db8e428ddbd9` against `7875a831261fefd03280ca3910ee531ab16d00a8`. Their approved-preview comparisons were checkpointed.

## Verifier gaps

GAP: [legacy-pending-approval] The legacy card hides “The follow-up is on hold pending migration approval” inside the collapsed disclosure on both pending and answered cards. The comparison commit keeps the condition in the visible choice.

GAP: [legacy-approval-wording] Exact scope and saved cards ("Preserve conditions that affect the choice in the visible text") — The four phrasings named in REMEDIATION-2 now stay visible. Other common ways of saying "wait for approval" are still moved into the collapsed disclosure on old saved cards, both pending and answered.

## User decision and task

Collin selected **Keep old wording visible** on card `78685515-6c95-4f18-a911-f4f70a7d564a` after this defect survived two attempts. R3-1 removes keyword and paragraph-gap inference. An older option keeps its complete original wording in either card state unless its saved scope is a complete, separately identifiable trailing five-field block. New structured cards retain their scope disclosure. Group placement and approval authorization continue to use their existing evidence.

## Reproduction and validation

An isolated Chromium probe seeded the same saved offer in pending and answered states. It checked the actual public chat projection and visible option on the 390×844 thread page. The fixture used the exact sentence “The follow-up is on hold pending migration approval.”

| Source | Exit | Pending and answered |
|---|---|---|
| Main, `7875a831261fefd03280ca3910ee531ab16d00a8` | 0 | Condition visible, no disclosure, original option intact |
| Prior candidate, `2349e3ead9d02ed9cf74d35530d0db8e428ddbd9` | 1 | Condition hidden, one collapsed disclosure, original option intact in the payload |
| Remediation candidate | 0 | Condition visible, no disclosure, original option intact |

Local probe and logs: `/tmp/wc-short-r3.ilAL3Q/probe.cjs`, `main.log`, `prior.log`, and `candidate.log`. The retained scenario fixture covers the reported alternate phrasings, plain paragraphs, and prose interleaved between labelled fields in both card states. It also covers separated canonical fields and the absence of new approval evidence.

The combined four scenario files and named Spec viewer commands passed 301 tests with zero failures or skips. They cover all nine Check Once Built rows and existing ordinary questions, plan/fix consent, exact mockup approval and current package roadmap confirmation. Independent verification runs before the full suite.
