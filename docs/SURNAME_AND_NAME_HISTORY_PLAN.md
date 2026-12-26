# Character surname and full-name history plan

## Purpose

Give each character a durable record of how their name has changed over time. This is an identity/continuity feature, not a second timeline and not a replacement for the character's current name fields.

The history must cover more than surnames. A character may change or use different first, middle, and last names; a complete display name; a nickname; or an alias. The record should make it possible to understand what the character was called at a particular point without overwriting the name currently used by the application.

## Historical entry

Each entry represents one transition and stores:

- **Previous name**: a snapshot of first name, middle name, last name, display name, nickname, and alias before the change.
- **New name**: the corresponding snapshot after the change.
- **Effective date or year**: optional. Unknown dates remain unknown; do not invent them when migrating older data.
- **Reason**: a short explanation such as marriage, divorce, adoption, legal change, personal choice, concealment, or correction. The list should remain extensible rather than forcing every change into a fixed set of categories.
- **Notes**: optional free text for context that does not fit the reason field.
- **Entry identity and ordering**: stable IDs and a predictable chronological order so entries can be edited or removed without confusing one change with another.

A partial name snapshot is valid. For example, a surname-only change should not require the user to re-enter the character's first and middle names. The interface should show the complete resulting name where possible while preserving which fields actually changed.

## Behaviour and data integrity

1. The current character-name fields remain the source of truth for the character's present-day display.
2. Adding a history entry records a before/after snapshot; it must not silently overwrite the current name. Changing the current name and recording its history should be an explicit, coordinated operation through the application's existing save pipeline.
3. Historical entries can be edited and deleted. Editing history must not alter the current name unless the user separately chooses to do so.
4. Preserve existing legacy previous-name and surname-history data during migration. Convert what can be represented, retain the original legacy fields for compatibility, and never fabricate missing dates, full names, reasons, or relationships.
5. Search should find characters by current names and by names recorded in their history, where the application has character search.
6. Import, export, backup, and restore must retain the structured history.

## Scope boundaries

- This is character identity history, not career history.
- Do not add a separate character timeline. In Story Manager, the existing **Events** system remains the source of truth for story chronology. A name-history entry may carry its effective date for identity lookup, but it does not become a plot event.
- Do not add religion, rank/title history, or movement/location history as part of this feature.
- Family relationships and family statistics remain separate systems. A relationship may explain a name change in notes, but the name-history feature should not become a family-tree feature.

## Implementation sequence

1. Keep the versioned nameHistory data model and migration helper idempotent.
2. Integrate a structured editor into the character identity area, using the application's existing persistence and mutation pipeline.
3. Support add, edit, delete, and chronological display of entries.
4. Include historical name parts in character search where applicable.
5. Verify import/export, backup/restore, and legacy-data compatibility.
6. Add regression tests for migration, partial snapshots, ordering, editing/deletion, and the rule that editing history does not silently change the current name.

## Acceptance criteria

The feature is complete when a user can record and maintain a character's former and current name snapshots, including first/middle/last/display names and nicknames/aliases, with optional dates, reasons, and notes; find the character using a former name; and round-trip the data through the application's import/export and backup workflows without losing legacy information.

## Hollow Manager considerations

Place this under **character identity**, not under the career section. Hollow Manager may continue to maintain its existing academic and career records independently. Its current previous-name values should be migrated into undated former-name history entries without deleting the original values until compatibility is verified.

The character form should make surname-only changes quick to enter, while still allowing any of the other name components to change. Avoid coupling a name change to a career transition, degree, institution, or employment record.
