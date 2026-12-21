# openspec-integration Specification

## Purpose

Defines how Spec Screen uses Fission-AI OpenSpec as its real workflow engine, exposes Brainstorm and Execute as stage aliases, and enforces evidence and documentation drift gates before archiving.

## Requirements

### Requirement: Real OpenSpec CLI execution
Spec Screen SHALL create each workflow change with the Fission-AI OpenSpec CLI and SHALL validate generated artifacts before approval.

#### Scenario: Create a workflow change
- **WHEN** a user starts a Brainstorm run
- **THEN** the server creates a real OpenSpec change under an isolated workspace and records its change id

#### Scenario: Reject invalid planning artifacts
- **WHEN** OpenSpec strict validation reports an issue for a proposal
- **THEN** Propose fails with an OpenSpec validation error and does not mark the proposal ready

### Requirement: Brainstorm and Execute stage aliases
Spec Screen SHALL map OpenSpec explore to Brainstorm and OpenSpec apply to Execute in its workflow API and user interface.

#### Scenario: Show the stage mapping
- **WHEN** a user opens a workflow run or the OpenSpec integration panel
- **THEN** the UI displays `explore → Brainstorm` and `apply → Execute`

### Requirement: Verification evidence hook enforcement
Spec Screen SHALL load the OpenSpec `change.apply.completed` lifecycle hook and SHALL require runner-generated verification evidence before Archive is allowed.

#### Scenario: Record passing evidence
- **WHEN** Execute passes its static, OpenSpec, and task-completion checks
- **THEN** the runner writes `verification.json` with status passed and the current bundle id

#### Scenario: Block archive without evidence
- **WHEN** verification evidence is missing, failed, or bound to a different bundle id
- **THEN** Archive is rejected and the change remains open

### Requirement: Documentation drift gate
Spec Screen SHALL compare project documentation with implemented routes and SHALL reject Archive while documentation drift remains.

#### Scenario: Block archive with remaining drift
- **WHEN** the final drift check reports one or more items
- **THEN** Archive is rejected with an error naming the remaining drift

#### Scenario: Archive through OpenSpec after clean checks
- **WHEN** verification evidence passes, OpenSpec tasks are complete, and drift is zero
- **THEN** the server runs the OpenSpec archive command and records the archived path and spec merge result
