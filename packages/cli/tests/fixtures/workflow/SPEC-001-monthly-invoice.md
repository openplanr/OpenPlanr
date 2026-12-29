---
id: "SPEC-001"
title: "Monthly invoice"
slug: "monthly-invoice"
schemaVersion: "1.26.0"
profile: workflow
created: "2026-12-28"
updated: "2026-12-28"
---

# SPEC-001: Monthly invoice

## Context & Goal

One client gets one invoice each month: a fixed retainer and the hosting cost of that month. The hosting cost is billed in another currency, so the invoice names the exchange rate and its date.

## Workflow

```yaml
trigger:
  kind: schedule
  when: First working day of the month after the billed month. A later start is fine.
  startedBy: owner
  runKey:
    describe: The billed month, for example 2031-04.
    pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$"
corrections:
  rejected: { do: Start a correction for the same month and give the reason of the no. }
  stopped: { do: Start a correction once the cause is fixed. }
  failed: { ask: owner, question: What has to be put right before a correction starts? }
  wrong: { ask: owner, question: Does the client need a corrected invoice or a credit note? }
people:
  owner: { kind: person, name: Robin Example }
  runner: { kind: agent }
systems:
  usage-console:
    allow: [read]
    signIn: true
    access: { check: The cost page of the account opens., fixedBy: owner }
    section: Usage console
  rate-list:
    allow: [read]
    signIn: false
    section: Exchange rates
  mail:
    allow: [prepare, act]
    signIn: true
    access: { check: A draft can be saved in the sender's mailbox., fixedBy: owner }
    section: Mail
inputs:
  hosting-cost:
    from: { system: usage-console }
    due: The third day of the following month.
    missing: { ask: owner, question: The console shows no cost for the month. How do we go on? }
    late: { ask: owner, question: The month is not closed in the console. Wait or stop? }
    doubtful: { ask: owner, question: The page marks the figure as estimated. Use it? }
    empty: { do: Keep the line with zero and say so at the approval stop. }
  exchange-rate:
    from: { system: rate-list }
    due: The last day of the billed month.
    missing: { do: Use the last rate published before the month's last day and note its date. }
    late: { do: Use the last rate published before the month's last day and note its date. }
    doubtful: { ask: owner, question: The rate list looks wrong. Which rate applies? }
    empty: cannot-happen
  retainer:
    from: { fixed: The monthly retainer named in the private source file. }
    missing: cannot-happen
    late: cannot-happen
    doubtful: cannot-happen
    empty: cannot-happen
steps:
  read-cost:
    kind: read
    does: Read the hosting cost of the billed month.
    owner: runner
    uses: [usage-console]
    needs: [hosting-cost]
    leaves: [cost-note]
  read-rate:
    kind: read
    does: Read the exchange rate for the month's last day.
    owner: runner
    uses: [rate-list]
    needs: [exchange-rate]
    leaves: [rate-note]
  make-invoice:
    kind: prepare
    does: Calculate the lines and make the invoice as a PDF.
    owner: runner
    after: [read-cost, read-rate]
    needs: [cost-note, rate-note, retainer]
    leaves: [invoice-pdf]
  draft-mail:
    kind: prepare
    does: Save a mail draft with the invoice attached.
    owner: runner
    uses: [mail]
    after: [make-invoice]
    needs: [invoice-pdf]
    leaves: [mail-draft]
  approve-invoice:
    kind: approval
    does: Decide whether the invoice goes to the client.
    owner: owner
    after: [draft-mail]
    needs: [rate-note, invoice-pdf, mail-draft]
    changes: make-invoice
    shown: [The PDF, The total and the exchange rate with its date, Every line that is zero, The recipient]
    phrase: approve invoice {key}
    refused: close
    silence: Wait. Nothing is sent.
  send-invoice:
    kind: act
    does: Send the mail draft to the client.
    owner: owner
    uses: [mail]
    after: [{ step: approve-invoice, answer: approved }]
    needs: [mail-draft]
    alreadyDone: The sent folder holds a mail with this invoice number.
    rehearsal: Send the draft to the owner's own address, marked as a test.
  file-copy:
    kind: prepare
    does: Put a copy of the PDF in the yearly folder.
    owner: runner
    after: [send-invoice]
    needs: [invoice-pdf]
    optional: true
```

## Rollback

Before the mail is sent, delete the draft and the PDF. After it is sent, the owner sends a credit note.

## Scope Boundaries

### In Scope

- One invoice for one client and one month.

### Out of Scope

- Watching whether the invoice is paid.

## Acceptance Criteria

- **AC-001:** The total equals the retainer plus the converted hosting cost.
- **AC-002:** The invoice names the exchange rate and its date.
- **AC-003:** The mail went to the recipient that the owner approved, once.
