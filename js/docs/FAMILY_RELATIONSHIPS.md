# Family relationships

Hollow Manager stores family links separately from the general social graph.

## Data model

The canonical family collection is `data.parentChildEdges`. Each record describes one directional parent-to-child relationship:

```json
{
  "id": "family-edge-id",
  "parentId": "parent-character-id",
  "childId": "child-character-id",
  "parentType": "adoptive",
  "parentRole": "mother",
  "startYear": null,
  "endYear": null,
  "status": "ongoing",
  "notes": "",
  "source": "hollow"
}
```

- `parentId` and `childId` refer to character IDs in Hollow.
- `parentType` describes the nature of the parent relationship. Built-in values include biological, adoptive, step, foster, guardian, unknown, and other. Unknown/custom values are preserved.
- `parentRole` describes the parent's role, such as mother, father, parent, or guardian.
- `startYear` and `endYear` are optional integer years.
- `status` is normally ongoing or ended.
- `notes` stores relationship-specific context.
- `source` records provenance when the edge was imported or created.

The edge is directional. A child-parent relationship is not stored a second time in reverse. Sibling links can be derived from shared parent edges.

## Separation from social relationships

`data.social.relationships` remains the general social graph. Friendships, rivalries, professional connections, romance, and other social ties remain there. Family edges are not copied into that collection by the child-generation workflow.

This distinction is intentional: a familial relationship is not just another label on a general social connection, and the general social graph must not be used as the source of truth for family structure.

## Migration from parentIds

Data version 36 migrates each legacy `character.parentIds` reference into a `parentChildEdges` record.

Legacy `parentIds` did not contain relationship type, parent role, dates, or notes. The migration therefore uses:

- `parentType: "unknown"`
- `parentRole: "parent"`
- `startYear: null`
- `endYear: null`
- `status: "ongoing"`
- `source: "legacy-parentIds"`

The migration does not guess that an old link was biological or infer a mother/father role. Existing `parentIds` arrays are retained for a compatibility period and are still read as a fallback. They are no longer written as the authoritative relationship record when a new child is generated.

The migration is idempotent: an existing edge with the same parent and child prevents a duplicate. Existing `parentChildEdges` records and all `social.relationships` are preserved.

## Editing relationships

Open a character detail panel, switch to the Social tab, and use **Manage** in the Family Relationships section. The editor supports adding, editing, and removing parent-child edges, including type, role, dates, status, and notes.

Generated children receive biological parent edges because the child generator derives inherited physical traits from the selected parents. The parent role is populated from the character's recorded gender where it is recognised; otherwise it remains the neutral value `parent`.

## Backups and imports

The full application JSON export includes `parentChildEdges` as an optional section. Older backups without that section remain valid and are migrated from `parentIds` when loaded.

A single-character JSON export remains a form-level fragment and does not create or replace family relationships.

### Story Organiser character/family transfer

Hollow recognises Story Organiser's `hollow-blades` export by its application marker and routes it to a separate additive import preview. This is not the full-backup restore flow.

- Only `data.characters` and `data.parentChildEdges` are read.
- Characters are matched by saved Hollow ID, then saved Story source ID, then a unique exact name. Ambiguous names are left unselected.
- New characters and selected matches are imported through CharacterCRUD, preserving Hollow-only fields that Story does not supply.
- Story source IDs are retained in `character.externalIds.story`; other source identifiers are merged rather than replaced.
- Family links are imported only when both endpoint characters were selected and successfully matched/created. Their Story edge IDs are retained in `edge.externalIds.story`.
- Imports are additive. Omitted characters, fields, and family links are not interpreted as deletions.
- Hollow's teams, academy, classes, missions, tournaments, social graph, and other application domains are not touched.

The Story import preview is separate from **Restore JSON backup**. Never send a Story character/family transfer through the full-dataset restore pipeline.
