---
id: "SPEC-002"
title: "Client onboarding"
slug: "client-onboarding"
schemaVersion: "1.26.0"
profile: workflow
created: "2026-12-28"
updated: "2026-12-28"
---

# SPEC-002: Client onboarding

## Context & Goal

A new client can work on the agreed start date: the accounts exist, billing is ready and the client has been welcomed.

## Workflow

```yaml
trigger:
  kind: event
  when: A client has signed the agreement.
  startedBy: owner
  runKey:
    describe: A short name for the client, for example north-bakery.
corrections:
  rejected: { ask: owner, question: What has to change before the client is set up? }
  stopped: { do: Start a correction once the cause is fixed. }
  failed: { ask: owner, question: Which accounts have to be removed first? }
  wrong: { ask: owner, question: Which part has to be repeated? }
people:
  owner: { kind: person, name: Robin Example }
  finance: { kind: person, name: Sam Example }
  runner: { kind: agent }
systems:
  agreement-archive:
    allow: [read]
    signIn: true
    access: { check: The folder of signed agreements opens., fixedBy: owner }
    section: Agreement archive
  client-workspace:
    allow: [read, act]
    signIn: true
    access: { check: The page for new accounts opens., fixedBy: owner }
    section: Client workspace
  billing:
    allow: [prepare, act]
    signIn: true
    access: { check: The page for new customers opens., fixedBy: finance }
    section: Billing
  mail:
    allow: [prepare, act]
    signIn: true
    access: { check: A draft can be saved in the sender's mailbox., fixedBy: owner }
    section: Mail
inputs:
  signed-agreement:
    from: { system: agreement-archive }
    due: Before the run starts.
    missing: { ask: owner, question: There is no signed agreement. Where is it? }
    late: { do: Wait. The run starts only after the agreement is signed. }
    doubtful: { ask: owner, question: The signed copy differs from the offer. Which one counts? }
    empty: cannot-happen
  people-list:
    from: { person: owner }
    due: Two working days after the start.
    missing: { ask: owner, question: Who at the client gets an account? }
    late: { do: Wait for the list. }
    doubtful: { ask: owner, question: One address looks wrong. Is it right? }
    empty: { ask: owner, question: The list is empty. Is the client set up without accounts? }
steps:
  read-agreement:
    kind: read
    does: Read the scope and the start date from the agreement.
    owner: runner
    uses: [agreement-archive]
    needs: [signed-agreement]
    leaves: [client-sheet]
  list-accounts:
    kind: prepare
    does: List the accounts and rights to create.
    owner: runner
    after: [read-agreement]
    needs: [client-sheet, people-list]
    leaves: [account-list]
  approve-accounts:
    kind: approval
    does: Decide whether these accounts are created.
    owner: owner
    after: [list-accounts]
    needs: [account-list]
    changes: list-accounts
    shown: [The account list with rights]
    phrase: create accounts for {key}
    refused: close
    silence: Wait. No account is created.
  create-accounts:
    kind: act
    does: Create the accounts in the client workspace.
    owner: runner
    uses: [client-workspace]
    after: [{ step: approve-accounts, answer: approved }]
    needs: [account-list]
    leaves: [created-accounts]
    alreadyDone: The workspace lists an account for every address.
    rehearsal: Create one account in the test workspace.
  prepare-billing:
    kind: prepare
    does: Fill in the customer record without saving it as active.
    owner: runner
    uses: [billing]
    after: [read-agreement]
    needs: [client-sheet]
    leaves: [customer-draft]
  approve-billing:
    kind: approval
    does: Decide whether the customer record becomes active.
    owner: finance
    after: [prepare-billing]
    needs: [customer-draft]
    changes: prepare-billing
    shown: [The customer record, The billing address]
    phrase: activate billing for {key}
    refused: continue
    silence: Ask finance again on the next working day.
  activate-billing:
    kind: act
    does: Make the customer record active.
    owner: finance
    uses: [billing]
    after: [{ step: approve-billing, answer: approved }]
    needs: [customer-draft]
    alreadyDone: The customer record shows the state active.
    rehearsal: Use the test customer.
  ask-billing-details:
    kind: prepare
    does: Write down what finance needs before billing can start.
    owner: runner
    after: [{ step: approve-billing, answer: refused }]
    leaves: [billing-questions]
  draft-welcome:
    kind: prepare
    does: Save the welcome mail as a draft.
    owner: runner
    uses: [mail]
    after: [create-accounts]
    needs: [created-accounts]
    leaves: [welcome-draft]
  approve-welcome:
    kind: approval
    does: Decide whether the welcome mail is sent.
    owner: owner
    after: [draft-welcome]
    needs: [welcome-draft]
    changes: draft-welcome
    shown: [The mail text, The recipients]
    phrase: send welcome to {key}
    refused: continue
    silence: Wait. Nothing is sent.
  send-welcome:
    kind: act
    does: Send the welcome mail.
    owner: runner
    uses: [mail]
    after: [{ step: approve-welcome, answer: approved }]
    needs: [welcome-draft]
    alreadyDone: The sent folder holds the welcome mail to these recipients.
    rehearsal: Send it to the owner's own address, marked as a test.
  call-in-person:
    kind: prepare
    does: Note that the owner welcomes the client by phone.
    owner: owner
    after: [{ step: approve-welcome, answer: refused }]
```

## Rollback

Remove the accounts that this run created and set the customer record to inactive. A welcome mail cannot be taken back; the owner calls the client.

## Scope Boundaries

### In Scope

- Accounts, the customer record and the welcome for one client.

### Out of Scope

- The offer and the agreement.

## Acceptance Criteria

- **AC-001:** Every person on the list has an account with the agreed rights, and nobody else has one.
- **AC-002:** The customer record is active, or finance has the list of open questions.
- **AC-003:** The client was welcomed by mail or by phone.
