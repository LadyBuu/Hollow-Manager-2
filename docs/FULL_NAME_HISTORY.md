# Full name history integration

The shared `CharacterNameHistory` helper is loaded by the application shell. It defines a versioned `nameHistory` record with complete before/after name snapshots and nullable year/date fields. It intentionally does not write current character-name fields: those remain owned by each application's existing character mutation pipeline.

## Compatibility and migration

`CharacterNameHistory.migrate(character)` is idempotent. It accepts an existing `nameHistory`, converts Currents-style `surnameHistory` entries into surname snapshots, and preserves flat `previousNames` as undated former-name records. Original legacy properties are not removed. Do not infer missing dates, full names, or reasons.

## Remaining integration work

The model is loaded and the compatible record is retained by the character data layer. The full editor must use the application's existing save/command pipeline, expose before/after name snapshots, and keep historical edits separate from current-name edits. Story Manager search includes historical name parts; its Events feature remains independent. Hollow's existing previous-name inputs remain backward compatible until replaced by the structured editor. Currents' existing surname-history commands remain authoritative for surname changes until their identity-tab UI is extended to use the general record.
