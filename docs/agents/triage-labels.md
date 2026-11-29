# Triage Labels

The skills speak in terms of five canonical triage roles. This repo triages with the software factory's `agent:*` labels instead, so this file maps each role to the label to apply. The [README](../../README.md#software-factory) lists every `agent:*` label and the workflow it starts.

| Label in mattpocock/skills | Label in our tracker                                    | What applying it does                                                                                     |
| -------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `needs-triage`             | `agent:explore`                                         | `agent-explore.yml` reads the issue, comments its findings, closes duplicates, hands easy calls on        |
| `needs-info`               | `needs-a-human`                                         | Starts nothing. A person answers the open questions before work goes on                                   |
| `ready-for-agent`          | `agent:implement`, or `agent:implement-spec` for a spec | `agent-implement.yml` builds the issue and opens a draft PR; the spec workflow cuts it into tickets first |
| `ready-for-human`          | `needs-a-human`                                         | Starts nothing. A person does the work                                                                    |
| `wontfix`                  | `wontfix`                                               | Starts nothing                                                                                            |

`agent:explore`, `agent:implement`, `agent:review` and `agent:implement-spec` each start a GitHub Actions run as soon as they land, so apply one only when the user asks for that step. The workflows set `agent:in-progress`, `agent:exploring`, `agent:queued`, `agent:awaiting-merge` and `agent:blocked` themselves; never apply those by hand.

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.
