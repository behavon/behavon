# Subject-Oriented (SOP) document editor

A document editor example that builds the separation of concerns and composition (Correspondence, Merge, Override) of Subject-Oriented Programming (SOP) with Behavon's parent Weaving Models. Three Subjects that do not know each other are left unchanged, and each Weaving Model composes them differently.

The code is shared with the Korean example: [document.ts](./document.ts) re-exports `editing-subject.ts`, `versioning-subject.ts`, `readonly-subject.ts` and `document.ts` from `../../ko/subject-oriented-editor/`, and [document-view.tsx](./document-view.tsx) provides the English React view.

## Problem and design choice

Directly coupling editing, versioning, and locking makes storage policy changes spread across features. Compose three independent Subjects in a parent Weaving Model that defines version-on-save and lock blocking. The Weaving Model composes policy through one DocumentPort without changing the three Subjects. Wiring saved to record stores Hello! as v2; the lock guard blocks edits. The lock applies to operations through this Port.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `subject-oriented-editor` · **Tier**: Showcase · Domain theme · **Topic**: Editors and role composition
- **When to read**: When composing independent editing, versioning, and locking Subjects through a DocumentPort that defines version-on-save and lock blocking
- **Keywords**: `#Architecture & benchmarks` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Composes three independent Subjects (Editing, Versioning, ReadOnly) via a parent Weaving Model using Correspondence, Merge, and Override.
2. **APIs used** — `useModel`, `usePort`, `useConnect`, `useSignal`, `useSlot`, `useSnapshot`
3. **Prerequisites** — [Basic: Child Model observation (useModel)](../basic-model-hierarchy/), [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/), [Grid row-delta event wiring](../grid-events/)
4. **Run and observe** — Click 'Append text' and then 'Save' so the saved Signal merges with the versioning Slot to record v2. Click 'Lock read-only' and then 'Append text' to see Override block the edit and record 'edit' under blocked attempts. Click 'Unlock' and then 'Restore v1' to revert the content and record a new version.
5. **Try changing** — Challenge: Swap `createFullDocument` (version on save) for `createAuditOnEditDocument` (version on every edit) without touching any Subject Model.
6. **Related examples** — [Role-Oriented (ROP) dynamic bank context](../role-oriented-bank/), [MVP vs MVVM vs MVA architecture comparison](../mv-patterns/), [Library circulation & Undo/Redo history](../library-circulation/)

## What it shows

- **Independent Subjects** (they do not know each other at all)
  - `EditingSubject`: body editing, saving and the dirty state. Saving emits the `saved` Signal.
  - `VersioningSubject`: version numbers and change history. The `record` Signal and the `recordSlot` Slot each add one version.
  - `ReadOnlySubject`: the read-only lock state and a record of blocked attempts.
- **Weaving Models** (they compose the same Subjects differently without changing them)
  - `FullDocument`: makes the states of the three Subjects correspond in one `DocumentView` (Correspondence). With `useConnect(editing.saved, versioning.recordSlot)` it merges version recording into saving (Merge), and uses `readOnly.guard` so that while locked `edit`/`save`/`revert` are blocked and recorded (Override).
  - `DraftDocument`: composes only `EditingSubject` and `VersioningSubject`, without `ReadOnlySubject`.
  - `AuditOnEditDocument`: uses the same three Subjects with a different Merge policy that records a version on every `edit` instead of on save.
- The factories `createFullDocument`, `createDraftDocument` and `createAuditOnEditDocument` wrap the Subject lifetimes. The returned `dispose()` disposes the Weaving Model and the Subjects in the reverse order of creation.

## Behavon API boundaries

Behavon does not provide implicit method interception or automatic symmetric merging of class-level fields. So a Weaving Model must encapsulate the Subject instances and expose them only through its own `Port`; otherwise the Override rule could be bypassed.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Subject-Oriented (SOP) document editor' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Append text' and then 'Save': content Hello!, version v2. The saved Signal is wired to the versioning Slot.
2. Click 'Lock read-only' and then 'Append text': content stays Hello!, version stays v2, and blocked attempts includes edit.
3. Click 'Unlock' and then 'Restore v1': content returns to Hello and the restored content is recorded as v3, preserving the earlier versions.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [document.ts](./document.ts) | Re-exports everything from the four Korean source files below. |
| [document-view.tsx](./document-view.tsx) | The English `DocumentEditorPanel` React component. |
| [document.test.ts](./document.test.ts) | English test suite covering `FullDocument`, `DraftDocument`, and `AuditOnEditDocument`. |
| [document-view.test.tsx](./document-view.test.tsx) | Checks editing, saving, and read-only lock override on screen. |

The Korean folder holds the shared source, the screen, and the Korean tests:

| File | Role |
| --- | --- |
| [editing-subject.ts](../../ko/subject-oriented-editor/editing-subject.ts) | The `EditingSubject` Model and `EditingPort` (`view`, `edit`, `save`, `saved`) |
| [versioning-subject.ts](../../ko/subject-oriented-editor/versioning-subject.ts) | The `VersioningSubject` Model, `VersioningPort` (`view`, `record`, `recordSlot`, `withVersion`) and the `VersionEntry` type |
| [readonly-subject.ts](../../ko/subject-oriented-editor/readonly-subject.ts) | The `ReadOnlySubject` Model and `ReadOnlyPort` (`view`, `lock`, `unlock`, `recordBlocked`, `guard`) |
| [document.ts](../../ko/subject-oriented-editor/document.ts) | The Weaving Models `FullDocument`, `DraftDocument` and `AuditOnEditDocument`, `DocumentPort` (`view`, `edit`, `save`, `revert`, `lock`, `unlock`) and the three factories |
| [document-view.tsx](../../ko/subject-oriented-editor/document-view.tsx) | The `DocumentEditorPanel` React component (Korean text). It takes a `DocumentPort` and shows the body, the version, the lock state, the version history with restore buttons, and blocked attempts. |
| [document.test.ts](../../ko/subject-oriented-editor/document.test.ts) | Checks for `FullDocument` correspondence, version recording on save, blocking while locked and restoring after unlocking; for `DraftDocument` version recording on save; and for `AuditOnEditDocument` a version on every edit, no duplicate on save, and blocking while locked. |
| [document-view.test.tsx](../../ko/subject-oriented-editor/document-view.test.tsx) | Checks on screen that adding text and saving gives `v2`, and that adding text is blocked after locking. |

## Caveats

- `revert(version)` with a version that does not exist does nothing and records nothing.
- `revert` in `AuditOnEditDocument` records a version but does not save, so the document stays dirty. `revert` in `FullDocument` edits and then saves.
- `DocumentEditorPanel` needs a `DocumentPort`, so it works only with `FullDocument` and `AuditOnEditDocument`. `DraftDocument` has no `lock` or `revert`.

## Usage

```ts
const { doc, dispose } = createFullDocument("doc-1", "v1 text")
doc.edit("v2 draft")
doc.save() // version 2 is recorded
dispose()
```
