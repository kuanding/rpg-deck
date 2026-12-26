# Shared RPG + Nautilus backup format

One JSON file moves between RPG Deck and Nautilus (embedded or
standalone). Both apps export and import exactly this envelope:

```json
{
  "format": "rpg-nautilus",
  "formatVersion": 1,
  "app": "rpg-deck",
  "schemaVersion": 17,
  "appVersion": "3.56.0",
  "exportedAt": "2026-12-21T00:00:00.000Z",
  "rpg": {
    "cards": [],
    "checkins": {},
    "daily": {
      "2026-12-21": { "mood": ["tired"], "mind": "", "grateful": ["My family are okay"],
        "thingId": "t1", "step": "Write one paragraph", "todoId": "",
        "moved": "little", "movedNote": "", "done": true }
    },
    "things": [{ "id": "t1", "title": "My book", "cardId": "",
      "createdAt": "2026-12-21", "doneAt": "" }],
    "focus": "t1",
    "settings": {},
    "onboarded": true
  },
  "nautilus": {
    "version": 1,
    "selectedDate": "2026-12-21",
    "settings": {},
    "journals": {
      "2026-12-21": { "title": "", "blocks": [], "notes": "",
        "rolledOverFrom": null, "titleCustomized": false,
        "createdAt": "2026-12-21T00:00:00.000Z" }
    },
    "mappingRules": {},
    "filter": "all",
    "hintDismissed": false
  }
}
```

- `rpg.cards[]` carry their journal/history, links and archive state;
  `rpg.checkins` carry self-ratings. `nautilus.journals{}` blocks may
  carry `rpg:{cardId,kind,auto}`, `lineageId` and `todoJournal` flags;
  `nautilus.mappingRules{}` maps todo signatures to cards.
- `rpg.daily{}` (since 3.54.0) is the daily check-in by date: `mood`
  (awesome, ok, tired, stressed, bothered, worried), up to 3 `grateful`
  lines, free text in `mind`, the tiny `step`, and `moved` (none, little, lot, done, or empty
  = not answered). `todoId` is the `lineageId` of the starred todo.
  `rpg.things[]` are what is being moved, optionally linked to a card;
  `rpg.focus` is the current one. Files without `daily` import normally
  and leave the check-ins already on the device untouched.
- Either section may be absent/null in a file; the importing app uses
  the section it owns. Standalone Nautilus preserves an imported `rpg`
  section untouched and re-exports it, so round-tripping through
  Nautilus never loses cards. RPG Deck likewise always exports both.
- Validation: `format` must be `rpg-nautilus` when present,
  `formatVersion` must be 1 (newer versions are rejected, not guessed),
  `rpg.cards` must be an array and `nautilus.journals` an object when
  present. Contents are then normalized field by field as before.
- Backward compatible imports: legacy RPG backups (cards at top level,
  optional nested `nautilus`), legacy Nautilus backups (journals at top
  level), and private seeds. Legacy files may contain `rpg.session`
  (the removed card-session queue); it is accepted and ignored, and
  cards, checkins and Nautilus data import normally. Exports never
  write `session`. Exports are always the shared envelope,
  named `rpg-nautilus-backup-YYYY-MM-DD.json` from both apps.

Structure limits (9 Roles, 3 Purposes per Role, 3 Games per Purpose)
are an app rule, not a format constraint: files may contain
over-limit decks, which import whole and are flagged in the app
rather than trimmed.
