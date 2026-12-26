# RPG Deck

A local-first index-card deck for your **Role, Purpose and Games**, with
the original Nautilus day planner as Today. Plan the day, link todos to
the Games/Purposes they serve, then self-rate how you lived each Game
today and journal the evidence. Purpose and Role scores derive from
their Games. There is no fixed daily set, no completion checkbox, and
no finish line.

One public page for everyone; **each person's data stays in their own
browser**. No account, no server, no analytics, no build step.

## Features

- **About & credits in Settings** — links to the RPG Deck and
  Nautilus GitHub repositories and live pages, Nautilus credit
  (original concept by Tom Barys; static & Logseq adaptation by
  Mick Huang), version with localized last-updated date, and
  MIT License.

- **Daily check-in** — at the top of Today: how am I right now, up to
  three things I'm grateful for, and one thing to move today with a tiny
  step. The step becomes a starred todo; in the evening "Did it move?"
  takes one tap. Everything is optional, and there are no streaks.
- **Looking Back** — in My Life: what I was grateful for, how far things
  moved, and how I felt, over 3 days, 2 weeks, a month or everything.

- **Guided start** — new users answer four short questions (who do you
  want to be, why does it matter, what could you do again and again,
  what is one small step today) with ideas to tap or their own words.
  The answers become linked Role, Purpose and Game cards plus one todo
  on Today. Open it again any time from Settings → Help.

- **Structure limits 9 / 3 / 3** — at most **9 Roles**, **3 Purposes per
  Role**, and **3 Games per Purpose**. Counters show everywhere
  (Roles 6/9, Purposes 2/3, Games 3/3); Add/Attach controls disable when
  full with a localized explanation. Archived cards are hidden and do
  not count toward limits. Existing over-limit data (e.g. an imported
  deck) is **never deleted or trimmed**: it is flagged "Over limit",
  additions that would grow it further are blocked, and detach /
  archive / merge remain available until it is back within
  the limit.
- **No importance rating** — there is no manual or calculated importance
  score anywhere. Only **daily self-rating + journal** drive ordering.
  A legacy `rating` field on old cards is preserved in storage/export
  but never shown or used.
- **Today = original Nautilus + evening rating** — Mick's original
  Nautilus day planner is the whole Today surface (no card session, no
  extra tab): type todos with duration/fixed-time/progress/urgent
  syntax, link any todo to a Role/Purpose/Game (linked todos rank and
  schedule first, fixed events keep their time), and rate Games 0–9 in
  the evening strip below. Embedded Nautilus hides its duplicate brand,
  topbar import/export, site credit, edition nav and hint lines (Today
  button, settings gear/drawer, syntax card, legend, notes and copy
  summary stay; standalone Nautilus is unchanged).
- **Add todo from a card** — every Role/Purpose/Game detail has an
  "Add today's todo" input: type the action (duration/time syntax
  works) and it lands in today's Nautilus auto-linked to that card,
  with a remembered mapping rule and an "added" journal entry on the
  card. Feedback offers **Go to Today**; duplicates already on Today
  are detected instead of added twice.
- **Self-rating + 2-day rotation** — rate Games **“How did I live this
  today?”** (0–9) in the evening strip or Game detail, with journal
  evidence. A Game updated by rating/journal/edit rests 2 calendar
  days (cooling), then returns as waiting; lists sort by last update,
  oldest first, so updated cards sink to the bottom. Purpose/Role
  scores derive mean-of-means from their Games; their journals are for
  reflection. Legacy direct Purpose/Role ratings are preserved in
  storage/export but never shown or used.
- **Why/Use/Example help everywhere** — hovering, keyboard-focusing or
  touching any control, field, card, todo or link chip highlights it
  (subtly dimming surrounding cards/rows) and shows a localized
  Why/Use/Example tooltip, in the RPG shell and inside Nautilus, so no
  tutorial is necessary. Escape/scroll dismisses; a short guided tour
  remains in Settings → Help.
- **Accessibility** — larger base/minimum type (scaling up on
  high-resolution displays), stronger contrast, 44px touch targets,
  visible focus rings, tablist arrow-key navigation, drawer focus
  trap/return, 200% zoom reflow (page scrolls instead of clipping),
  reduced-motion and forced-colors support.
- **Viewport-fit, left/right UI** — Role/Purpose/Game each use the same
  left-list/right-detail layout; mobile stacks list above detail. The
  page itself does not scroll on ordinary heights; long lists scroll
  inside their panels, and short viewports / large text / zoom fall
  back to normal page scrolling instead of clipping.
- **RPG tab — Role / Purpose / Game card views** — three sub-tabs view
  the three card types. **Role** lists every Role (max 9) on the left
  with Purposes counter (n/3), derived score and last update; the right
  side shows the selected Role, its Purposes (max 3), then a Purpose's
  Games (max 3) as title+meta+copy rows, with counters, over-limit
  flags and journal/reflection. Archived cards live in Settings, not
  here. Roles are locked to needs-attention / last-update order (no
  sort control; the Role summary line only warns when full/over
  limit). Click a list card to select it — no prev/next stepping.
- **Purpose view** — same left/right layout as Role: every Purpose
  card on the left, oldest update first (click to select); the
  selected Purpose detail on the right with
  “Why this matters / difference I want to make”, derived score,
  last update, linked Role and Game chips (click to switch to that
  card's view), append-only journal, copy, archive, inline edit with
  autosave, and picker add for Roles/Games. Mobile stacks list above
  detail. Archived Purposes are in Settings. Add Purpose from the
  header; links are many-to-many within the 3-per-Role and
  3-per-Purpose limits.
- **Game view** — same left/right layout as Role/Purpose: every Game
  card on the left, oldest update first (click to select),
  self score, relative last update, **waiting/cooling** state (updated
  Games rest 2 calendar days) and unattached badges; the selected Game
  detail on the right with direct 0–9 self-rating, linked Purpose
  chips, append-only journal, copy, archive, inline edit with
  autosave, and picker add. Rating or journaling sinks the card to the
  bottom while selection, focus and scroll stay at the top with the
  next waiting Game. Mobile stacks list above detail. Archived Games
  are in Settings.
  Updating a Game moves it to the bottom immediately. The ordering
  score only breaks last-update ties: (9 − recent self-rating average)
  + journal-staleness bonus; Purpose/Role scores derive mean-of-means
  from Games.
- **Journal (append-only)** — every Role, Purpose and Game card keeps
  its own dated journal. Add new entries in detail, hierarchy
  and the card editor; existing entries are read-only, never edited or
  deleted. Latest entry is on top, entry text on the left and
  date/time on the right (smaller below on narrow screens). Count
  badges and search (shown when a journal has more than 3 entries)
  remain. Journal text is shown
  exactly as written in every UI language. Meaningful card changes are
  recorded in the same stream as dated Card update entries — field
  old → new values (title/category/Why/front/back/obstacle/if–then),
  link/unlink on both cards, archive/restore, creation, and self-rating
  changes. Typing autosaves coalesce into one entry per blur/editing
  session, not one per keystroke. History labels localize; your old/new
  text does not.
- **Archive only, no per-card delete** — cards are archived instead of
  deleted. Archived cards are viewed, edited, copied and restored in
  Settings → Advanced → Archived cards, and do not clutter Role/Purpose/Game
  lists, pickers, hierarchy, rotation, print, or limits. (Settings
  still has a separate privacy erase for all browser data.)
- **Copy card as Markdown** — the ⧉ icon on card detail and list rows
  copies export date/time, type/title, Why/front/back/obstacle/if–then,
  linked Role/Purpose/Game names, dated self-ratings, and journal +
  card-update history entries in chronological order, ready to paste
  into an LLM.
- **Print** — A4 wallet cards 85 × 55 mm (8/page), notebook inserts
  92 × 135 mm (4/page), or large cards 98 × 141 mm (4/page),
  all live cards or Games only, front-only or double-sided (backs
  mirrored for "flip on long edge"). Archived cards never print.
- **Local data, one shared backup file** — IndexedDB on the device.
  Export/import uses the shared `rpg-nautilus` JSON envelope (see
  `DATA_FORMAT.md`): one file carries cards/journal/checkins/settings
  plus Nautilus journals/blocks/mappings/rules, and the same file
  imports into RPG Deck or standalone Nautilus. Legacy RPG and legacy
  Nautilus backups still import.
- **5 UI languages; your text is never translated** — English, 繁體中文，
  日本語， 한국어, ไทย. The UI follows the system language by default;
  override in Settings. **Only the UI is translated.** User card and
  journal text stays exactly as written in every UI language — there is
  no card/journal auto-translation, no consent dialog, and no external
  translation service. Only untouched bundled example-deck cards may
  show their bundled text in the UI language; editing one makes its
  text yours and it then stays as written. Legacy per-language texts
  from older versions are preserved in storage/export, unused.
- **"Not yours yet" highlight** — any card still containing
  default/example/empty fields gets a subtle amber border and a
  count badge ("3 not yours yet") in Role/Purpose/Game lists,
  hierarchy rows, linked chips, picker options, the Cards view and
  card detail. Editing fields to real values lowers the count; the
  border and badge clear when every relevant field is yours.
  Traditional Chinese tooltips use plain language a 12-year-old can
  follow, with short concrete examples and hotkeys preserved.
- **Theme** — follows the system light/dark setting; override in
  Settings, where theme and language share one panel
  and Print / Archived cards / Your data / Help are collapsed
  sections (all controls, archived restore, export/import, print
  and guide replay included).
- **Keyboard shortcuts** — press `?` for localized help; `1–6` tabs, `Ctrl/Cmd+K` command palette, `n/e/f`, `j/k`, `Alt+0–9` rating.
- **Responsive + PWA** — phone, tablet and desktop; installable and works
  offline after the first load.

## Deploy to GitHub Pages

1. Create a new GitHub repository (public), e.g. `rpg-deck`.
2. Upload **the contents of this folder** to the repository root
   (so `index.html` sits at the top level). Drag-and-drop upload on
   github.com works; no build step is needed.
3. In the repository, go to **Settings → Pages**.
4. Under "Build and deployment", choose **Deploy from a branch**,
   branch `main`, folder `/ (root)`, and save.
5. After a minute your app is live at
   `https://<your-username>.github.io/rpg-deck/`

Share that one URL with anyone — every visitor gets their own private deck
in their own browser.

### Updating

Replace the changed files in the repository. If you change app code, bump
the `CACHE` version string at the top of `sw.js` (e.g. `rpg-deck-v3-0-0`) so
returning visitors pick up the new version promptly.

## Run locally

Any static file server works, e.g.:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening `index.html` as a `file://` URL will not work fully, because the
locale files are fetched and the service worker needs http(s).)

## Privacy notes

- The repository and website contain only code plus a generic example deck.
  Personal decks stay in the visitor's browser. Nothing is sent anywhere:
  there is no card/journal translation service and no analytics.
- Browsers may evict site data under storage pressure, and Safari clears
  data for sites not visited in 7 days (installing to the home screen
  avoids this). Encourage users to export a JSON backup occasionally.
- Moving to a new device or domain = export on the old one, import on the
  new one. Data is tied to the site's origin.

## Project layout

```
index.html              app shell
css/styles.css          responsive layout, themes, print styles
js/app.js               app logic (vanilla JS, no dependencies)
js/theme-init.js        applies saved theme/language before first paint
locales/*.json          UI strings + example deck per language
nautilus/               original Nautilus day planner (embedded in Today;
                        copied from github.com/kuanding/Nautilus html/,
                        plus a per-todo Role/Purpose/Game link chip,
                        Why/Use/Example tooltips and accessibility layer)
manifest.webmanifest    PWA manifest
sw.js                   service worker (offline cache)
icons/                  app icons
```

## License

MIT — do what you like with it.

## Version 2.0 changes

- Inline editing in Today: edit the current card while flipping, live
  preview on the card, autosave with a visible Saving… / Saved ✓ time
  status, Cancel changes restores the pre-edit version.
- Per-language card text (`card.texts[locale]`, schema v2; v1 data and
  backups migrate automatically, example cards recognised and seeded with
  all five bundled translations).
- Card translation on language switch: on-device Translator API first,
  MyMemory online fallback only with consent (Settings → Card translation:
  ask / allow online / on-device only / off), local cache, stale detection,
  hand-editable translations, clear-machine-translations button.
- Print and Deck views show the current language version.

## Version 2.1 changes

- Guided tour (coach marks): a 6-step first-time tour highlights
  click-to-edit, flipping, Prev/Next + check-in, language settings and
  printing. Skip / Back / Next, dots, Esc or backdrop tap to dismiss;
  shown once (remembered locally) and replayable any time from
  Settings → Help → Replay guided tour.
- Click-to-edit on the card itself: clicking the title, category, rating,
  front, back, obstacle or if–then text in Today opens the inline editor
  focused on that field (Enter/F2/Space when the text is focused).
  Clicking empty space on the card — or the new Flip button / Space —
  flips it, so editing and flipping don't fight. Empty front/back text
  shows a "click to add" placeholder.
- Field tooltips explain the purpose of every field — title, category,
  front, back, Why this matters, obstacle, if–then, links, archive,
  self-rating, journal/reflection, session order/scope, role sort, and
  the Settings/print fields — in the inline editor, card dialog, card
  detail, and on the card face itself. Hover or keyboard focus on
  desktop, tap on touch; Escape dismisses, and the tooltip is associated
  with the focused control for screen readers. All tooltip text is
  localized in the five UI languages; card/journal text is never
  translated.

## Version 2.2 changes

- Automatic next card on completion: marking a card **Done today** (button
  or `D`) briefly shows a ✓ confirmation, then advances to the next
  *unfinished* daily card — wrapping around the deck and skipping cards
  already done. A toast with **Undo** lets you take the completion back
  (before or after the advance; undo returns you to that card).
- Finishing the last card shows an all-done summary ("{done} of {total}
  daily cards completed") with **Review cards** (flip back through the
  deck) and **Restart today** (clear today's done marks, with confirm).
- Settings → Today → **Automatically go to the next unfinished card**
  toggles tap-a-rating auto-advance (on by default; Save & next always
  advances regardless; the choice is stored locally and
  included in backups). With it off, marking done stays on the card.
- Editing is respected: auto-advance never fires from editing itself.
  Pressing Done deliberately while the inline editor is open flushes
  (autosaves) the editor first, then completes and advances. Un-marking a
  done card never advances. The confirmation animation honours
  `prefers-reduced-motion` (shorter, no pop).

## Version 2.3 changes

- **Roles view**: a new Roles tab lists every Role card (category
  "Role" in any language version) with its rating shown prominently —
  rank, ★ n / 9, and a 9-segment bar — **sorted by rating descending
  by default**. Sort controls: rating high → low, rating low → high,
  name A → Z, or manual (Deck) order; the choice persists locally and
  in export/import backups (`settings.roleSort`).
- Inline rating editing in the list: slider, − / + steppers, and Clear
  rating. The score and bar update immediately; the list re-sorts only
  after the adjustment settles (and never while focus is in the rating
  controls), with the moved role briefly highlighted. Unrated roles
  sort last in both rating directions; equal ratings keep Deck order.
- Daily/parking badge on each role; clicking a daily role opens it in
  Today, a parked role opens in the editor. "+ Add role" starts a new
  Role card (parked by default). Summary line: role count, rated count,
  average rating.
- Example deck gains two parked example Roles (★ 8 and ★ 7) alongside
  the daily ★ 9, so the sorted list is visible immediately; existing
  decks are untouched. Guided tour gains a Roles step (6 steps), and
  all new strings are localized in the five UI languages.

## Version 2.5 changes

- **Role → Purpose → Game hierarchy navigation** in the Roles tab: role
  chips + prev/next toggle (rating order), attached purposes for the
  selected role, tap a purpose to drill into its games, breadcrumb/back,
  counts, search, and unattached purposes/games with one-tap Attach.
- Explicit many-to-many links (`links.roleIds` on Purpose cards,
  `links.purposeIds` on Game cards; schema 3, backward compatible).
  Attach/detach checklists in the card editor and inline editor;
  migration from bundled template indices and exact `Role: X` /
  `Purpose: X` text mentions; stale links pruned on delete/import;
  merge imports remap colliding ids inside links. The example deck gains
  a second purpose attached to two roles and its game, demonstrating the
  hierarchy.
- **Journal entries on every card** (Role/Purpose/Game and any other):
  dated entries (date and text only), add/edit/delete, quick-add
  under today's card, visible in drill-down and the editor, count badges,
  latest-entry previews, per-card journal search, empty states.
- Journal text follows the UI language with the same on-device-first /
  consent-before-online translation and local cache as card text; the
  original entry is always preserved and hand-edited translations are
  never auto-overwritten. Journals are local-only and included in
  export/import backups.
- All new UI strings localized in English, 繁體中文, 日本語, 한국어, ไทย;
  guided tour gains a journal step and the Roles step explains the
  hierarchy. Print output is unchanged.

## Version 2.6 changes

- **Notion-identical rating calculation**: Game ratings are manual inputs;
  Purpose rating = mean of linked Games' ratings; Role rating = mean of
  linked Purposes' calculated ratings. This matches the Notion schema
  inspected 2026-12-20: Games `rating (1-10)` is a number property,
  Purpose `Rating (1-10)` is an average rollup over linked Games (with
  `a. rating` formula `prop("Rating (1-10)")`), and Role `rating` is an
  average rollup over linked Purposes' `a. rating`.
- Role/Purpose rating fields are read-only in editors and on the card face,
  with the formula and rated/total child counts shown. Game ratings can be
  edited inline in Today, in the card editor, and with − / + in the Games
  hierarchy; parents and sorting recalculate immediately.
- Unrated children are excluded from means; no rated children (or no
  children) = unrated, sorted last. Multi-parent children count in each
  parent. Exact means drive sorting; display is one decimal place.
- Schema 4 export/import. Older backups migrate automatically; any legacy
  manual rating stored on a Role/Purpose card is ignored for display and
  sorting and cleared when that card is next saved.

## Version 2.7 changes

- **Completion replaced by daily self-rating + journal**: Today no longer
  has Done/completion. Each daily card prompts “How did I live this
  today?” with a 0–9 self-rating and optional journal (mood/progress then
  available; removed in 2.7.1), saved together. Save auto-advances to the next unrated card
  (skipped-for-now cards return after the others), with Undo; Skip for now,
  edit/clear today's rating, all-rated average/distribution summary,
  Review and Restart are included. Progress = self-rated today.
- Self-rating is separate from importance rating everywhere it is labelled:
  Game importance remains manual and Purpose/Role importance remains the
  Notion mean-of-means; self-rating never changes those calculations or
  sorting. Latest self-rating badges show in Deck, Roles and hierarchy.
- Schema 5: `checkins[date].selfRatings[cardId] = {rating,
  journalEntryId, updatedAt}` plus `skipped[]`. Today's journal entry is
  linked (`kind: "daily-self-rating"`, `dateKey`, `selfRating`) and updated
  in place on re-save instead of duplicated. Legacy `reviewed`/`done`
  completion history is preserved in storage and export/import (including
  merge imports with id remapping) but no longer drives UI or progress.
  Restart clears today's self-ratings/skips, keeps journal entries, and
  reuses today's entry if the same card is rated again.
- **No-scroll redesign**: viewport-fit app shell (`100dvh`), compact
  header/tabs, one-screen Today on mobile and card/self-rating side-by-side
  on desktop, collapsible journal history sheet, editor drawer/sheet,
  Roles Hierarchy/All modes with internal-scroll panels, Deck list and
  Settings panels scroll internally. Short-height/large-text/zoom fallback
  restores page scrolling rather than clipping. Guide, tooltips and
  Settings wording updated in all five languages.

## Version 2.7.1 changes

- Journal is now date and text only: mood and progress % controls and
  display were removed from Today, card editor, hierarchy, and journal
  lists. Legacy mood/progress values in existing data/backups are
  preserved in storage and export, but are not shown or edited; new
  entries do not set them.

## Version 2.8 changes

- **Needs Attention view**, sorted automatically with no human labels:
  score = (importance − recent self-rating average, last 30 days, up to
  7 ratings) + min(days since latest journal / 30, 2) × importance / 9.
  Never journaled counts as the full staleness value before weighting;
  weighting by importance keeps low-importance cards from dominating by
  silence alone. Transparent per-row breakdown (importance, self-rating
  average/count, journal age, gap + bonus = score), All/Roles/Purposes/
  Games filter persisted in settings/backups, click opens Today/editor,
  inline journal quick-add, formula panel and tooltip, guided-tour step.
- No recent self-rating = provisional score (importance + journal bonus)
  flagged “needs first self-rating”, with a no-data explanation; cards
  without an importance rating sort last. Ties break by importance,
  journal quietness, then Deck order. List scrolls internally in the
  viewport-fit shell. All strings localized in the five languages;
  service-worker cache `rpg-deck-v2-9`.

## Version 2.9 changes

- **Open-ended sessions replace the fixed daily set**: Today no longer
  limits you to daily cards (or any number such as 6). Sessions include
  **all cards by default**, ordered by Needs Attention, with order choices
  (Attention / Importance / Role → Purpose → Game / Deck / Shuffle) and
  scope choices (All / Daily only / Games / Roles / Purposes). Go through
  as many as you feel like; Skip, End session any time, session summary
  (seen / self-rated / skipped / journal count / average / distribution),
  Resume later, Go through again, New session, and Review are included.
  Progress is session counts with no denominator or all-done pressure.
- Session queue, position and counts persist in local storage and in
  export/import backups (schema 6; older backups migrate automatically
  and start a fresh all-cards session). Changing order/scope starts a new
  queue; opening any card from Roles/Attention inserts it into the
  session if needed. Daily/parking remains only as a preference for
  Daily-only sessions and print scope.
- Guided tour, tooltips and all new strings localized in the five
  languages; service-worker cache `rpg-deck-v2-9`.

## Version 2.9.1 changes

- **Needs Attention derivation fix**: Purpose/Role recent self-rating is
  now derived mean-of-means from child cards (Purpose = mean of child
  Games' recent self-rating averages; Role = mean of child Purposes'
  derived values; only children with recent 30-day data count), shown in
  the breakdown as “derived from N child card(s)”. A direct recent
  self-rating on a Purpose/Role is used only when no child has data.
  Their journal recency is the latest journal among the card itself and
  its descendants, so self-rating/journaling a Game moves its whole chain
  instead of leaving Role/Purpose pinned on a provisional score forever.
- **Scored before provisional**: cards with a real (direct or derived)
  recent self-rating rank first by score; provisional no-data cards
  (flagged “needs first self-rating”) rank after them by provisional
  score; cards without importance still wait at the bottom.
- **Self-rate in place**: every Game row in Needs Attention has a 0–9
  control that saves today's self-rating without requiring a journal or
  making the card daily, so a surfaced parked Game can get data in place.
  Role/Purpose rows need no manual control (derived).
- **Games is the default Attention filter** (All/Roles/Purposes still
  available), so one Role → Purpose → Game chain no longer appears three
  times at the top by default. An existing stored filter choice is
  respected (a stored “All” from before cannot be distinguished from a
  deliberate choice); fresh state and imported backups without a stored
  filter get Games.
- Formula panel, tooltips, guide and all strings updated in the five
  languages; service-worker cache `rpg-deck-v2-9-1`.

## Version 3.0.0 changes

- **Importance rating removed.** No manual Game rating, no calculated
  Purpose/Role mean, no Importance session order or rating sorts. Only
  daily self-rating + journal drive ordering (Needs Attention, Roles
  sort, hierarchy, session order). Legacy `rating` values and old
  rating-based settings are preserved/migrated (settings fall back to
  Needs Attention) but never shown or used. Schema 7.
- **Structure limits 8 / 4 / 2**: max 8 Roles, 4 Purposes per Role,
  2 Games per Purpose, enforced on create, category change, link
  attach (editor checkboxes, inline editor, Attach buttons, Add
  buttons) with counters (Roles n/8, Purposes n/4, Games n/2) and
  localized full/over-limit messages in all five languages. Archived
  cards (new editor toggle) are hidden and do not count. Over-limit
  imports/existing data are kept whole and flagged; only growth is
  blocked, detach/archive/merge/delete always work. The bundled
  example deck now has 13 cards within the limits (a second Purpose
  under the first Role, 2 Games each).
- **Needs Attention without importance**: score = (9 − recent
  self-rating average) + journal-staleness bonus (max 2). Derived
  Purpose/Role self-rating (mean-of-means from children), descendant
  journal recency, in-row Game self-rating and the Games default
  filter are preserved. Provisional no-data score assumes the midpoint
  4.5 + staleness in one unified ranking, so neglected no-data cards
  outrank scored cards near 0 while known low self-ratings still
  outrank the unknown.
- **Card/journal translation removed** (supersedes v2.0): only the UI
  is translated. No Translator API, no MyMemory, no consent dialog,
  banner, translation settings or cache; CSP `connect-src` is now
  `'self'` only. User card/journal text displays exactly as written
  (source/original) in every UI language and editing writes the
  original text; untouched bundled example cards may still show
  bundled UI-language text. Legacy localized texts are preserved in
  storage/export, unused.
- Roles sort options are now Needs Attention / self-rating low→high /
  journal quietest / name / manual. Guide, tooltips and all strings
  updated in the five languages; service-worker cache `rpg-deck-v3-0-0`.


## Version 3.1.0 changes

- **Left/right Today layout**: tablet/desktop show the card on the left
  with self-rating, the action bar and journal history in a right-hand
  column (journal opens inline in that column, not as a bottom sheet).
- **One-line mobile bars**: session controls (order / scope / End), the
  Prev / Flip / Edit / Skip / Next action bar, the 0–9 self-rating row
  and Save/Clear are each a single thumb-reachable line; the optional
  journal text area is collapsible (open by default on wider screens or
  when today's entry already has text). Attention-row self-rating and
  action rows get the same one-line treatment.
- No data-model change (schema stays 7); limits 8/4/2, no importance
  rating, and UI-only translation are unchanged. Service-worker cache
  `rpg-deck-v3-1-0`.

## Version 3.2.0 changes

- **Roles page rebuilt full-width left/right**: the old Roles grid
  auto-placed the header/toolbar/chips into an implicit second column,
  so controls overlapped (+ Add role over Sort), roles sat in one narrow
  left column with empty space on the right, and the selected role's
  detail fell below the fold. Now the header is one line (title +
  Roles n/8 count, search, sort, Add role), the left column holds mode
  toggle, ← Role / Role → and the full-width role list, and the right
  column shows the selected role detail + purposes/games + journal
  (two-column purpose/game rows on wide screens). Left and right scroll
  independently; the page does not scroll on ordinary desktop/tablet
  heights. Mobile stacks: title/Add, search/sort, wrapping role chips,
  then the scrolling detail. Attention/Deck also widen to the same
  shell and their grids are pinned to one explicit column; Deck cards
  go two-column on wide screens.
- **"Full" is not "over limit"**: Roles 8/8 now reads "Roles 8/8 · Full";
  "Over limit" appears only above 8 Roles. Purpose/Game over-limit stays
  flagged on those cards and no longer leaks into the Roles count.
- No data-model change (schema stays 7). Service-worker cache
  `rpg-deck-v3-2-0`.

## Version 3.2.1 changes

- **Roles search box removed**: with at most 8 roles there is nothing to
  search. The header reclaims the space — one line with title + Roles
  n/8 count, sort, and Add role; the left/right layout is unchanged.
  The hierarchy text filter and its locale/tooltip strings are gone;
  journal search remains.
- No data-model change (schema stays 7). Service-worker cache
  `rpg-deck-v3-2-1`.

## Version 3.2.2 changes

- **"Needs first self-rating" no longer sticks after rating**: journal
  daily-self-rating entries now count as a self-rating source in Needs
  Attention (legacy/imported decks may carry the rating only there, while
  the card badge already read it), a direct recent self-rating on a
  Role/Purpose counts beside its derived child values, and tapping a
  number in Today persists the rating immediately (Save then stores the
  optional journal and advances). Save/clear/undo re-render Attention.
- **Stale is not "first"**: a card rated before but not within 30 days is
  flagged "needs a new self-rating" （需要再次自評）, distinct from
  never-rated "needs first self-rating"; the summary counts both.
- No data-model change (schema stays 7). Service-worker cache
  `rpg-deck-v3-2-2`.

## Version 3.3.0 changes

- **2-day rotation, every card gets a turn**: waiting cards come first
  in the session queue and Needs Attention. A card directly updated by
  self-rating or journal within the last 2 calendar days cools down —
  out of the default Needs Attention queue, below all waiting cards in
  Attention and in explicit-order sessions — and returns 2 calendar
  days after its update date (updated Monday, back Wednesday). If every
  card is cooling, the soonest to return come first so the deck is
  never empty. Opening a card directly (Roles/Attention/Deck) always
  works. Descendant updates do not cool a Purpose/Role, so parents
  still get their own turn while Games rotate.
- **Waiting/cooling counts** on Today and in the Attention summary;
  each Attention row shows last updated / return date in plain language.
- **“Today self” badge removed** （今天自我）: self-rating badges now use
  one plain label, and there is no today-self filter.
- No data-model change (schema stays 7). Service-worker cache
  `rpg-deck-v3-3-0`.


## Version 3.3.1 changes

- Fixed Today rotation: resumed/imported queues are replenished with all
  waiting cards, tapping a self-rating saves and advances to the next
  waiting card (journal focus cancels the brief auto-advance), Save is
  labelled Save & next, Next/Skip wrap through waiting cards, and rated
  cards cool down out of the queue. When no cards wait, the soonest
  cooling card is next.
- Roles hierarchy: a selected Role lists its Purposes as clickable rows
  above its journal; clicking a Purpose lists its Games (max 2) above
  the Purpose journal, with breadcrumb/back navigation. Removed the
  duplicate Edit role button.

## Version 3.3.2 changes

- Fixed Today still not advancing when the resumed current card was
  already rated today and cooling down (e.g. a Role rated 6,
  33 waiting / 7 cooling): on load/import/resume, if the current card
  is cooling and waiting cards exist, Today now opens on the first
  waiting card instead of keeping the cooling card. Explicitly opening
  a cooling card from Roles/Attention/Deck still works.
- **Save & next is never disabled** and always advances — with a rating,
  with journal text only, or with no change at all. Tapping the same
  rating again also advances. Next/Prev/Skip stay enabled during the
  brief rating-feedback pause and interrupt it instead of dead-ending.
- Storage writes no longer block rotation: rating/save/skip update the
  UI and advance without waiting for IndexedDB to finish.
- Regression test `tests/rotation-regression.mjs` reproduces the
  screenshot state (pre-rated cooling current card, 33 waiting /
  7 cooling) and asserts resume target, enabled controls, Next/Prev,
  Save & next, same-rating tap, Skip, and Next-during-feedback.
- Service-worker cache `rpg-deck-v3-3-2` (forced update).

## Version 3.4.0 changes

- **Games are the default rating queue**: Today defaults to Games only
  (scope selector still offers All / Roles / Purposes / Daily only for
  review). Existing data/backups without the new marker migrate once to
  Games, including filtering a resumed session queue to Games; after
  that, an explicit scope choice (including All) is preserved.
- **Purpose/Role are derived + reflection, not rated directly**: opening
  a Purpose/Role in Today or the hierarchy shows its derived
  mean-of-means score from its Games and an optional reflection journal
  (Save reflection & next), with no 0–9 rating buttons. Badges likewise
  show the derived score. Legacy direct Purpose/Role self-ratings are
  preserved in storage/export but never shown or used in calculations.
- **2-day rotation applies to Games only**; Purpose/Role reflection
  never cools a parent out of an explicit review queue. Needs Attention
  remains Games by default, with Purpose/Role derived.
- Schema 8 (`settings.gamesDefaultV34` migration marker; reflection
  journal entries use `kind: "reflection"`). Guide, tooltips and all new
  strings localized in the five languages; service-worker cache
  `rpg-deck-v3-4-0`. Regression tests:
  `tests/games-default-regression.mjs` and updated
  `tests/rotation-regression.mjs`.

## Version 3.4.1 changes

- **Done/cooling state instead of repeating rated-today Games**: when
  no Games are waiting (e.g. 16 rated today, 0 waiting, 20 Games
  cooling), Today no longer auto-presents a cooling Game. It shows
  "All Games are resting", the next return date and how many Games
  return then, session summary/average/distribution, **Review cooling
  cards** (explicit opt-in only) and **End session**. Resume /
  Go-through-again / New-session loop buttons are hidden in this state.
- Auto-advance, Save & next, Next/Prev and Skip stop at the done state
  and never cycle cooling Games unless review mode was explicitly
  chosen. Explicitly opening a cooling Game from Roles/Attention/Deck
  still allows editing/rating it; saving then returns to done.
- Rotation counts are labelled Games only ("0 Games waiting · 20 Games
  cooling down") in Today progress and the Attention summary, so the
  cooling count is unambiguous whatever the session scope/filter.
- New strings localized in en / zh-TW / ja / ko / th; service-worker
  cache `rpg-deck-v3-4-1`. Regression test
  `tests/done-cooling-regression.mjs` reproduces the screenshot state
  (16 rated today, 4 updated yesterday, waiting 0 / cooling 20) and
  asserts done summary, next-return date/count, Next/Skip not cycling,
  explicit review opt-in, explicit open/edit, and End session.

## Version 3.5.0 changes

- **Purpose cards gain a dedicated “Why this matters / difference I want
  to make” field** (`whyMatters`, schema 9). It is shown on the card
  front under the title in Today, in RPG hierarchy rows and Purpose
  detail, in RPG Cards, and on printed Purpose card fronts. Click the text
  in Today to edit inline, or use the Purpose-only field in the inline
  editor / card editor; empty Purpose cards show a localized prompt.
- The field is part of card text export/import. Older backups without
  it migrate to an empty value; untouched bundled example Purpose cards
  gain localized example text. User-entered text is never translated —
  only the label/prompt UI is localized in en / zh-TW / ja / ko / th.
- Service-worker cache `rpg-deck-v3-5-0`. Regression test
  `tests/why-matters-regression.mjs` covers old-backup migration,
  commit/export round-trip, Today/Deck/hierarchy/print display, Game
  cards hiding the field, and template seeding.

## Version 3.6.0 changes

- **Needs Attention and the Today session queue sort by last update
  date/time ascending** — never-updated cards first, then the oldest
  update. The attention score is now only the tie-breaker for equal
  timestamps.
- Self-rating (Today or Attention row), journal add/edit, and card
  edits (text, links, active/archive) stamp a precise `updatedAt`
  timestamp (schema 10; older backups keep their stored timestamps,
  and cards with no update record stay “never updated” instead of
  being stamped at load). An updated card moves to the **bottom**
  immediately, and each Attention row shows the update date **and
  time**.
- Fixed the Attention self-rating row wrapping **9** onto a second
  line: the label plus 0–9 now share one grid row.
- Formula explanation and strings updated in en / zh-TW / ja / ko /
  th; service-worker cache `rpg-deck-v3-6-0`. Regression test
  `tests/last-update-sort-regression.mjs` covers never/oldest-first
  order, session-queue order, rating/journal/edit sinking to the
  bottom, date+time display, and the one-line rating row.

## Version 3.7.0 changes

- **Move up/down arrows removed from Deck.** The Deck tab now lists
  cards in **Role → Purpose → Game hierarchy** — each Role followed by
  its Purposes and their Games, then unattached Purposes/Games and any
  other cards — with **archived cards last** in the same hierarchy.
  Each row has **Edit only**.
- **Manual-order UI removed**: the Roles "Manual order (Deck order)"
  sort and the Today session "Deck order" option are gone, with their
  strings in all five languages. Legacy settings migrate automatically
  (manual Roles sort → Needs Attention; Deck session order →
  hierarchy, including a resumed session). The stored `card.order`
  field is **preserved in data/export** and only breaks ties between
  siblings; nothing is deleted.
- Deck intro and guided-tour text updated in en / zh-TW / ja / ko / th;
  service-worker cache `rpg-deck-v3-7-0`. Regression test
  `tests/deck-hierarchy-regression.mjs` covers hierarchy order,
  archived-last, Edit-only rows, legacy setting migration, and
  preserved stored order.


## Version 3.8.0 changes

- **Daily/parking （每日/停車） removed entirely.** No daily/parking
  badges, no editor toggle, no Today "Daily only" scope, and no print
  "Daily cards only" scope (print is now all live cards or Games only).
  With a limited deck, the 2-day cooldown plus last-update sorting
  already gives every Game its turn, so a frequency/preference field
  added complexity with little value.
- **All live Games rotate** regardless of any legacy flag; archived
  cards stay excluded from sessions/hierarchy/Attention/print until
  restored from Deck. The legacy `card.active` field is **preserved in
  storage/export** but never shown or used, and legacy Daily-only
  session/settings scopes migrate to Games (schema 11).
- Strings removed/updated in en / zh-TW / ja / ko / th;
  service-worker cache `rpg-deck-v3-8-0`. Regression test
  `tests/no-daily-parking-regression.mjs` covers legacy migration,
  preserved `active`, all-live-Games rotation, archived exclusion,
  print scope, and the removed UI/strings.

## Version 3.9.0 changes

- **Roles / Attention / Deck merged into one RPG tab.** Tabs are now
  **Today / RPG / Print / Settings**. The RPG tab keeps Roles on the
  left and swaps the right panel between **Structure** (selected Role →
  Purposes → Games, clickable hierarchy, Why this matters, journal /
  reflection, derived/self scores, last-update and waiting/cooling
  indicators), **Attention** (oldest-update-first ordering, filters,
  formula, direct Game self-rating and journal quick-add), and
  **Cards** (all cards in hierarchy order, unattached badges, archived
  last with Restore, Open/Edit, Add role / Add card).
- Add/attach/edit/archive/delete, structure limits 8 / 4 / 2, journal,
  and attention ordering are preserved. Legacy `roles` / `attention` /
  `deck` destinations and saved panel names migrate to the matching
  RPG panel (schema 12; `settings.rpgMode` is remembered in backups).
- Guided tour, strings and tooltips updated in en / zh-TW / ja / ko /
  th; service-worker cache `rpg-deck-v3-9-0`. Regression test
  `tests/rpg-tab-regression.mjs` covers the four tabs, three panels,
  legacy migration, hierarchy/why/journal, Attention self-rating, and
  archived/unattached Cards.

## Version 3.10.0 changes

- **Corrected RPG sub-tabs: Role / Purpose / Game card views.** The
  Structure / Attention / Cards modes are replaced by three views of
  the card types themselves. Role keeps the left list + hierarchy
  detail; Purpose lists all Purpose cards with Why this matters,
  derived score, last update, linked Role/Game chips, journal and
  archive/restore; Game lists all Game cards oldest-update-first with
  waiting/cooling, linked Purpose chips, direct self-rating, journal
  and archive/restore. Unattached and archived cards stay visible in
  their type view; archived Roles and other-category cards sit under
  the Role list. Add Role/Purpose/Game is contextual per view, within
  the 8 / 4 / 2 limits.
- Today rating queue and last-update sorting are unchanged. Legacy
  Structure/Cards settings open Role; legacy Attention opens the card
  type its filter was showing (Games by default). Schema 13;
  `settings.rpgMode` is `role` / `purpose` / `game` in backups.
- Guide, strings and tooltips updated in en / zh-TW / ja / ko / th
  (328 keys each); service-worker cache `rpg-deck-v3-10-0`.
  `tests/rpg-tab-regression.mjs` covers the three card views, legacy
  migration, linked chips, why/journal, Game self-rating and
  archived/unattached visibility; all regressions pass.


## Version 3.12.0 changes

- **Link pickers show every option.** The Role/Purpose/Game link
  lists in the card dialog and inline editor no longer cap at 240px
  with a hidden inner scroll (which showed only 5 of 8 Roles).
  Options are compact rows, two columns on desktop and one clear
  column on mobile; the dialog/editor scrolls as a whole with a
  visible scrollbar and sticky Save/Cancel actions.
- Service-worker cache `rpg-deck-v3-10-1`.
  `tests/link-list-regression.mjs` covers all 8 Roles and all
  Purpose options rendering, plus the no-truncation CSS.

- **Print moved into Settings.** The Print section in Settings keeps the same A4
  layouts (wallet / notebook / large), scope and sides options;
  legacy `print` destinations open Settings at that section, and
  the guided tour points there.

- **Role / Purpose / Game are individual top tabs.** Final tab
  structure: **Today / Role / Purpose / Game / Settings** (Print is
  a Settings section). Linked Role ↔ Purpose ↔ Game chips jump to
  that card in its own tab; links edit from either side — Role
  chooses Purposes, Purpose chooses Roles and Games, Game chooses
  Purposes — many-to-many within the 8 / 4 / 2 limits. Legacy
  `rpg` / `roles` / `attention` / `deck` destinations migrate to
  the matching tab.

## Version 3.13.0 changes

- **Click a card to view it.** Card rows in Role / Purpose / Game no
  longer carry View / Edit / Journal buttons. Clicking a Purpose or
  Game opens its detail panel; clicking a hierarchy Purpose/Game opens
  that card's detail in the Role view. Title, Why this matters, front,
  back, obstacle and if–then edit inline in the detail (autosaved on
  change), links edit there too, and the journal lives in the detail.
  Open in Today / Archive / Restore also moved into the detail.
- Fixed duplicated labels: zh-TW app title is now 「RPG 卡片」 (was
  「RPG RPG 卡片」), and Purpose rows show `Games n/2` once.
- Left Role list widened (340–430px) with title on one line and a
  simplified one-line meta (score · Purposes n/4 · journal count ·
  last update), so English words no longer split mid-word.
- Service-worker cache `rpg-deck-v3-13-0`.
  `tests/click-detail-regression.mjs` covers click-to-detail, inline
  fields, journal in detail, removed row buttons and the label fixes.

## Version 3.14.0 changes

- Limit counts (`Roles 8/8`, `Purposes 4/4`, `Games 2/2`) no longer
  appear in card lists or detail headers. They remain only in editor
  link lists and in disabled Add/Attach explanations when a limit is
  full.
- Last update in lists/detail is short relative text only — Today,
  Yesterday, N days ago, or Never updated (plus Waiting/Cooling for
  Games). The exact timestamp is available as the element tooltip.
- Service-worker cache `rpg-deck-v3-14-0`.

## Version 3.15.0 changes

- **Add-card picker.** Adding a Purpose to a Role, a Game to a Purpose,
  Roles/Games from a Purpose detail, or Purposes from a Game detail now
  opens a picker: **+ Add new on top, above the search bar**, then the
  existing cards, searchable by title/front/why. Existing options show
  Linked / Full / Archived state; full and archived options are disabled,
  clicking an available one links it (many-to-many, 8/4/2 limits kept).
  Add new creates the card already linked to its parent. The Purpose/Game
  tab Add buttons open the same picker over existing cards.
- **Focus/scroll after updates.** An updated card re-sorts to the bottom,
  but the viewport stays at the top of the list/queue and focus goes to
  the next waiting card for rating (Today, Purpose and Game lists) —
  never scrolling/focusing down to the updated card or bottom controls.
- Service-worker cache `rpg-deck-v3-15-0`.
  `tests/picker-focus-regression.mjs` covers picker order/search/linked/
  full/archived/add-new linking and the no-scroll-to-bottom focus rule.

## Version 3.16.0 changes

- **Field-purpose tooltips everywhere.** Every field now explains what
  it is for, in the current UI language (en / zh-TW / ja / ko / th):
  title, category, front, back, Why this matters, obstacle, if–then,
  links, archive, self-rating, journal/reflection and journal search,
  session order/scope, role sort, theme, language, auto-advance, print
  layout/scope/sides, import mode/file, picker search/add, and the
  add/restore/open/close actions. They appear in the inline editor,
  card dialog, card detail, hierarchy, picker, Settings, and on the
  Today card face. Hover, keyboard focus, or touch shows them; Escape
  dismisses; the tooltip is tied to the focused control with
  `aria-describedby` for screen readers, and long explanations stay
  on-screen. No new visible clutter — labels are unchanged.
- Service-worker cache `rpg-deck-v3-16-0`.
  `tests/field-tooltips-regression.mjs` covers locale parity for every
  tooltip key, field coverage in HTML/generated markup, and the
  hover/focus/touch/Escape/aria behavior.

## Version 3.18.0 changes

- **Reliable autosave in card detail — no Save button.** Editing a Game
  (or Role/Purpose) detail autosaves while typing (600 ms debounce) and
  flushes immediately on blur / click-outside, navigation, closing the
  detail, tab hide, and page unload. A sticky status bar shows
  **Unsaved changes → Saving… → Saved ✓ HH:MM:SS**; on storage error it
  shows **Save failed** with a Retry button and keeps the draft. Saved
  fields survive reload and are included in JSON export. The Today
  inline editor shows the same status (Ctrl/Cmd+S flushes and stays
  open; Done editing closes, Cancel changes reverts).
- Field-purpose tooltips (3.16) are included in this build.
- Service-worker cache `rpg-deck-v3-18-0`.
  `tests/detail-save-regression.mjs` covers debounce/blur flush, dirty
  and saved status, error retry, persistence/reload/export, and the
  no-Save-button status bar.

## Version 3.19.0 changes

- **Expanded field tooltips.** Every field tooltip now follows
  **Why / Use / Example** in en / zh-TW / ja / ko / th, with a generic
  concrete example, so the tutorial is optional. Tooltips are wider,
  preserve line breaks, and stay longer on touch.
- **Archive only.** Per-card Delete and journal edit/delete are gone.
  Archived cards are managed in Settings → Advanced → Archived cards (view/edit/
  copy/restore) and excluded from Role/Purpose/Game lists and pickers.
- **Append-only journal.** Existing entries are read-only. Saving a
  new Today journal/reflection appends a new entry; re-saving the same
  text does not duplicate it, changed text appends another entry.
  Journal layout is latest on top, text left, date/time right.
- **Copy card as Markdown** (⧉ in detail and lists) with clipboard
  fallback and Copied feedback.
- Service-worker cache `rpg-deck-v3-19-0`.
  `tests/archive-copy-journal-regression.mjs` covers archived-in-
  Settings, Markdown contents/order, clipboard capture, and append-only
  journal behavior; field-tooltip tests require Why/Use/Example lines.

## Version 3.20.0 changes

- **Purpose tab mirrors the Role left/right layout.** Left: Purpose
  list, oldest update first, with prev/next stepping. Right: selected
  Purpose detail — Why this matters, derived score, linked Role/Game
  chips, append-only journal, copy, archive, inline edit with
  autosave, and picker add. Mobile stacks list above detail. Game tab
  layout is unchanged.
- Service-worker cache `rpg-deck-v3-20-0`.
  `tests/purpose-layout-regression.mjs` covers oldest-first order,
  auto-select, prev/next wrap, detail contents, archive reselect,
  HTML/CSS structure, and unchanged Game rendering.

## Version 3.21.0 changes

- **Game tab mirrors the Role/Purpose left/right layout.** Left: Game
  list, oldest update first, with prev/next stepping, self score,
  relative last update and waiting/cooling state. Right: selected Game
  detail — 0–9 self-rating, linked Purpose chips, append-only journal,
  copy, archive, inline edit with autosave, and picker add. Mobile
  stacks list above detail. After rating/journaling, the updated card
  sinks to the bottom while selection, focus and scroll stay at the
  top with the next waiting Game.
- Service-worker cache `rpg-deck-v3-21-0`.
  `tests/game-layout-regression.mjs` covers oldest-first order,
  auto-select, prev/next wrap, detail contents, archive reselect,
  rating sinking with top selection, and HTML/CSS/locale structure.

## Version 3.22.0 changes

- **Card update history in journals.** Every meaningful card change is
  appended to that card's journal stream with date/time: creation,
  title/category/Why/front/back/obstacle/if–then old → new, link/unlink
  (recorded on both linked cards), archive/restore, and self-rating
  changes. Detail/inline typing autosaves coalesce into one history
  entry per blur/editing session instead of one per keystroke.
- History is stored structured (schema 14) so labels localize in
  en/zh-TW/ja/ko/th while user old/new text stays untranslated.
  Existing journals are preserved; export/import carries history, and
  merge import remaps history link targets. Copy-as-Markdown includes
  journal and card history chronologically. Latest entry stays on top,
  text left, date/time right.
- Service-worker cache `rpg-deck-v3-22-0`.
  `tests/card-history-regression.mjs` covers coalescing, old/new text,
  bidirectional link history, archive/restore, self-rating dedupe,
  journal UI/search, Markdown order, round-trip and merge remapping.

## Version 3.23.0 changes

- **Default/example fields are visibly marked.** Fields still using
  bundled example text, an untitled placeholder, or an empty value show
  an amber tint with a dotted underline and a localized
  “Default — not yours yet” badge/legend. The marking appears on the
  Today card face, in detail/inline/dialog editors, in Role/Purpose/Game
  list previews, hierarchy rows, linked chips, the add-card picker, and
  print. Category is not marked: Role/Purpose/Game is the card's real
  structural type.
- Tracking is **per field** (schema 15, `card.defaultFields`): editing
  one example field makes only that field normal; untouched example
  fields stay marked. Existing example cards are recognised field by
  field, including example cards edited in only some fields; empty and
  untitled fields are marked dynamically. Export/import preserves the
  marking. Tooltips append a localized Why/Use/Example explanation when
  a marked field is hovered/focused.
- Service-worker cache `rpg-deck-v3-23-0`.
  `tests/default-value-regression.mjs` covers template inference,
  per-field editing, empty/untitled marking, detail/list/face rendering,
  editor refresh, locale parity, CSS variables, and round-trip.

## Version 3.24.0 changes

- **Today is the Nautilus day plan** (clean-room reimplementation of the
  Nautilus behaviour; no Nautilus code copied): text blocks parsed for
  duration (`45m`), urgent (`!!!`), fixed events (`14:00-15:00`),
  progress and `DONE`; spiral day view; day notes (autosave); date
  navigation; unfinished todos carry over with a stable `lineageId`;
  Nautilus backup JSON import (duplicates skipped) and day-summary copy.
  The card self-rating session remains below in a collapsed
  “Card session” section, plus an evening self-rating strip on Today.
- **Todo → Game/Purpose mapping.** Each flexible todo has a mapping chip
  opening the picker (**Add new on top**, search below; existing Games
  first, then Purposes; Add new creates a Game and maps the todo).
  One primary mapping per todo; unmapped is a first-class state with an
  Unmapped filter. Mapping remembers a rule by description signature, so
  the same todo auto-maps next time (chip shows “auto”; unmap removes
  the rule). **Mapped flexible todos rank and schedule above unmapped
  ones**; fixed events keep their time. Spiral segments are coloured by
  ancestor Role (events yellow, unmapped blue, free pale, urgent outlined).
- **Mapped todo journal evidence.** Mapping/adding a mapped todo,
  starting it (`DOING`), and completing it each append a dated journal
  entry to the mapped Game/Purpose card (completion includes duration).
  Entries are deduped per lineage + event across carry-over, preserved
  in export/import (schema 16), and included in copy-as-Markdown.
- Schema 16 adds `state.nautilus` (journals, settings, mapping rules);
  old backups/seeds import unchanged. Service-worker cache
  `rpg-deck-v3-24-0`. `tests/nautilus-today-regression.mjs` covers
  parsing/scheduling order, picker, rules, carry lineage, journal
  dedupe, filters, spiral/legend rendering, and round-trip.

## Version 3.25.0 changes

- **Today is the original Nautilus**, not the 3.24 clean-room planner:
  `nautilus/` is Mick's Nautilus `html/` (index/app/styles/translations,
  canonical/og removed, credit kept) embedded as a same-origin iframe
  in Today, with the evening self-rating strip and the collapsed card
  session below it. The only addition inside Nautilus is a per-todo
  **link chip** (`+ Link`, or `Role/Purpose/Game · title ×` when
  linked; task blocks only, and only when embedded — standalone
  Nautilus is unchanged).
- **Todo → Role/Purpose/Game link.** Chip click opens the RPG picker
  (**Add new on top**, search below, Games/Purposes/Roles grouped,
  Unlink when linked; Add new creates a Game and links it). Linking
  remembers a description-signature rule (`description|duration|urgent`)
  so the same todo auto-links next time (chip shows “auto”; unlink
  deletes the rule), including carried-over todos (stable `lineageId`,
  link and journal flags carry). **Linked flexible todos schedule and
  overflow above unlinked ones** (urgent first within each group);
  fixed events keep their time. The block list itself keeps the user's
  drag order — ranking applies to the schedule/overflow, not list order.
- **Journal evidence.** Linking/adding a linked todo, starting it
  (`DOING` typed, or spiral progress advance), and completing it
  (toggle, progress to 100%, or `DONE` typed) each append a dated
  journal entry to the linked card, deduped per lineage + event across
  carry-over. Un-completing clears the completed flag, so completing
  again journals again. Entries are in copy-as-Markdown and backups.
- **Data bridge.** Nautilus keeps its own `nautilus-static-v1`
  localStorage store and mirrors into `state.nautilus` (schema 16,
  incl. mapping rules and Nautilus theme/language/showDone settings)
  for the RPG export/import backup. On first load, existing standalone
  Nautilus data on the same origin wins and mirrors in; an empty store
  is seeded from `state.nautilus` before the iframe loads. Importing a
  backup that carries Nautilus writes the store and reloads the frame;
  a backup without it leaves Nautilus days untouched. Chip titles stay
  correct after card renames/archives via a cards index sent to
  Nautilus (memory only there).
- **Nautilus visual system across the whole app**: canvas/paper/ink
  colours, teal accent, serif headings, 22px panel radii and soft
  shadow from `nautilus/styles.css` adapted into `css/styles.css`
  (light + dark variables, contrast-checked). RPG layout, functions
  and data are unchanged; Today scrolls inside its own view so the
  page itself stays no-scroll on ordinary viewports.
- Service-worker cache `rpg-deck-v3-25-0`, precaching the `nautilus/`
  files. `tests/nautilus-today-regression.mjs` covers the iframe/CSP,
  child normalize/carry/schedule ranking, Role rules, grouped picker,
  postMessage bridge, seed vs standalone-wins, journal dedupe and
  re-complete, evening strip, and locale parity.

## Version 3.26.0 changes

- **UI consolidation/simplification only** — no function, data, schema
  (still 16), locale-key or PWA changes. Header tagline and footer
  removed.
- **Today**: Nautilus is primary. The date/progress header, session
  Order/Cards dropdowns, top End session and progress track are gone;
  the card session stays collapsed below Nautilus and the evening
  strip, locked in code to **Games + needs-attention/last-update**
  (stored `sessionOrder`/`sessionScope`/`roleSort` values are
  preserved in settings/export, harmlessly unused). Inside the
  session: no Flip button (tap the card), no Edit button (click a
  field), no Skip button (Next), no keyboard hint line; the summary
  keeps one summary line + average (duplicate stats/distribution
  removed) and only **Review cooling cards / Resume / End session**
  actions. Self-rating and derived panels drop their help paragraphs
  (and the low/high scale labels); rating, journal, save and clear
  stay. Underlying skip/new-session/restart/stepping functions remain
  harmlessly for internal/legacy callers.
- **Role/Purpose/Game**: Role sort dropdown removed (locked to
  attention/last-update), prev/next stepping buttons and list hints
  removed (click the list), Purpose/Game summary lines removed, Role
  summary is over-limit/full warning only. Detail drops derived-help
  paragraphs and **Open in Today** buttons (detail and hierarchy),
  hierarchy rows are title+meta+copy only (no why/front/latest-journal
  preview), and the breadcrumb is gone. Add, archive/restore, copy,
  journal, links picker, autosave and default-value marking stay.
- **Journal/picker labels**: journal add label and picker search label
  are screen-reader-only (placeholder remains); journal search still
  appears only above 3 entries, append-only unchanged; picker keeps
  Add new on top with search below.
- **Settings**: theme, language and auto-advance share one panel
  (long auto-advance body removed); Print, Archived cards, Your data
  and Help are collapsed `<details>` sections with their long bodies
  and the privacy paragraph removed (tooltips remain). All controls
  stay, including archived restore, export/import, print, guide
  replay and the version line. Legacy Print/archived navigation opens
  the matching section.
- **Embedded Nautilus**: framed detection adds `html.embedded`, hiding
  the duplicate brand, topbar import/export buttons, site credit,
  edition nav, interaction note, work-notes hint and copy-summary
  hint. Today button, settings gear/drawer, syntax card, legend,
  work notes, copy summary, original layout/theme and link chips
  stay; standalone Nautilus is unchanged.
- **Guide/CSS**: the flip tour step points at the flip card (and the
  session step at the card-session section; starting the tour opens
  the collapsed session so targets are visible). Panel/header spacing
  tightened and all `<details>` summaries share one style.
- Service-worker cache `rpg-deck-v3-26-0`. New
  `tests/ui-simplify-regression.mjs` asserts removed IDs absent,
  preserved controls present, the locked queue, and the embedded
  Nautilus CSS/JS hooks; existing tests that asserted removed
  controls were updated.

## Version 3.26.1 changes

- **Click-through fixes only** — no function, data, schema (still 16)
  or locale-key changes. Found by real-browser verification at phone
  (390px) and desktop (1280px) widths with a full 8-Role seed.
- **`[hidden]` guard**: author display rules (`button` inline-flex,
  the desktop Settings grid) overrode the `hidden` attribute, so
  hidden controls rendered visibly — detail **Retry**, picker
  **Unlink**, summary **Review cooling / End session** in states
  where they should be hidden, the empty toast action, and the whole
  Settings view bleeding below Today/Role/Purpose/Game on desktop.
  `[hidden]{display:none !important}` now wins everywhere.
- **Picker rows**: options in the scrolling picker list could shrink
  below their content height, so long titles/front text overlapped
  neighbouring rows. Picker options and group headings are now
  `flex:none` and the list scrolls instead.
- **Nautilus link chip**: on narrow rows a long chip title squeezed
  the todo text to a few characters per line. The text column now
  keeps a minimum width (140px, 110px on small screens) and the chip
  ellipsizes instead.
- Service-worker cache `rpg-deck-v3-26-1`. New
  `tests/clickthrough-fixes-regression.mjs` asserts the three CSS
  fixes and the version bump.

## Version 3.27.0 changes

- **Theme/CSS + locale audit** (en / zh-TW / ja / ko / th, light/dark,
  mobile/desktop; live site was still 3.25.0, local 3.26.1) — no
  function, data, schema (still 16) or locale-key changes.
- **One theme + language**: RPG Settings and the embedded Nautilus
  drawer now sync theme and language both ways over the postMessage
  bridge (`rpg-nautilus-preferences`, echo-guarded); parent
  preferences seed the embed before first paint. Standalone Nautilus
  keeps its own settings.
- **Locale typography**: per-language font stacks (PingFang/JhengHei,
  Hiragino/Yu, Apple SD/Malgun, Thonburi/Leelawadee + Noto fallbacks),
  Thai line-height, no negative heading letter-spacing or uppercase
  micro-labels outside Latin scripts, in both stylesheets.
- **Wrapping over truncation**: tabs, Today/self action bars, summary
  and mode buttons, add actions, picker rows, journal timestamps and
  the evening strip wrap long en/th labels instead of
  ellipsis-clipping them; long Why/Use/Example tooltips scroll
  instead of clipping mid-sentence.
- **Nautilus embed**: muted text darkened for contrast
  (`#73807b` 3.65:1 → `#55665f` 5.39:1 on canvas, matching the RPG
  shell); settings fields/storage actions/drawer wrap and scroll on
  narrow screens; the embedded settings gear stays in the topbar
  flow on mobile instead of fixed over content.
- Service-worker cache `rpg-deck-v3-27-0`. New
  `tests/theme-locale-regression.mjs` asserts RPG + Nautilus locale
  parity/placeholders, the preferences bridge, locale CSS, wrapping,
  tooltip scroll and the contrast fix.

## Version 3.28.0 changes

- **Shared data structure** — RPG Deck and Nautilus now export/import
  the same single `rpg-nautilus` formatVersion 1 file
  (`rpg-nautilus-backup-YYYY-MM-DD.json`, schema 17; see
  `DATA_FORMAT.md`). Standalone Nautilus preserves the `rpg` section
  untouched on round-trip; legacy backups/seeds still import; unknown
  future format versions are rejected.
- Service-worker cache `rpg-deck-v3-28-0`. New
  `tests/shared-format-regression.mjs`.

## Version 3.29.0 changes

- **Card session removed from Today** — Today is now only the original
  Nautilus day planner plus the evening self-rating strip; no extra
  tab. Flip card, Prev/Next, inline Today editor, session summary,
  auto-advance setting and their code/locales/CSS are deleted. Game
  detail rating/journal, evening rating, last-update sort and the
  2-day cooling rotation are unchanged. Exports no longer write
  `rpg.session`; legacy backups containing it import with the session
  ignored and cards/checkins/Nautilus intact.
- **Why/Use/Example tooltips across Today/Nautilus** — every Nautilus
  control/field (date nav, syntax, block input/drag/done/delete, link
  chip/unlink, add block, completed/overflow, now/spiral/legend, work
  notes, copy summary, all settings drawer fields) plus parent
  onboarding/dialog/settings summaries, localized in
  en/zh-TW/ja/ko/th, on hover, keyboard focus and touch, with
  highlight + subtle surrounding dim, `aria-describedby`, Escape and
  scroll dismissal, and no visible clutter.
- **Accessibility review (shell + Nautilus)** — base type 17px scaling
  to 18/20px on high-resolution displays, minimum text raised,
  contrast strengthened, 44px touch targets, visible focus rings,
  tablist arrow/Home/End keys, settings-drawer focus trap and focus
  return, 200% zoom reflow, reduced-motion and forced-colors rules.
- **Add todo from card detail** — Role/Purpose/Game details create
  today's Nautilus todo auto-linked to the card (mapping rule +
  journal "added" entry, duplicate guard, Go to Today feedback).
- Service-worker cache `rpg-deck-v3-29-0`. Session-era tests updated;
  new `tests/today-nautilus-only-regression.mjs`,
  `tests/accessibility-regression.mjs` and
  `tests/card-todo-regression.mjs`.

## Version 3.30.0 changes

- **UI review fixes** — one "Today" (pill removed; topbar button only
  when viewing another day), type rebalanced (date heading smaller,
  labels/body up, base 16px scaling 17/18px), block grid columns match
  the 44px targets so the checkbox no longer overlaps todo text,
  save-state wraps instead of clipping, NOW card uses the theme paper
  color (readable in dark), spiral labels get a collision pass and
  stay inside the viewBox, calmer panel spacing.
- Service-worker cache `rpg-deck-v3-30-0`; new
  `tests/ui-review-regression.mjs`.


## Version 3.31.0 changes

- **Weekday-only date heading** — Nautilus heading is just e.g.
  “Monday”; the date input retains the full date and copied summaries
  still use the full date.
- **Compact Cards view back on Today** — below Nautilus and the
  evening strip, one flip card at a time through
  Role → Purpose → Game, with Previous/Next, Open card, Game
  self-rating and append-only journal. No session dropdowns, summary
  or extra tab restored.
- Service-worker cache `rpg-deck-v3-31-0`; new
  `tests/cards-view-regression.mjs`.

## Version 3.32.0 changes

- **Embedded settings gear overlays the corner** — embedded Nautilus
  no longer reserves an empty topbar row for the gear. The topbar is
  a compact absolute corner cluster (gear, plus back-to-Today when
  viewing another day) with 44px targets; the NOW card and page
  heading keep clearance so nothing is covered, and the duplicate
  mobile gear is hidden when embedded. Standalone Nautilus keeps
  its full topbar; the settings drawer is unchanged.
- Service-worker cache `rpg-deck-v3-32-0`; new
  `tests/embedded-gear-regression.mjs`.

## Version 3.33.0 changes

- **Click-through fixes (real-browser verification)** — guided-tour
  card no longer trapped under the highlighted target/header
  (stacking context removed; backdrop 70 < highlight 71 < card 73),
  card-detail add-todo no longer throws in Nautilus
  (`ensureJournal` returns rollover meta, not the journal), spiral
  labels paint in a top layer with a canvas halo and 34px same-side
  separation, embedded back-to-Today appears on phones
  (the ≤620px standalone hide no longer wins when embedded), a
  parent import is no longer overwritten by the Nautilus frame's
  beforeunload save, and the Purpose-tab default selection no longer
  hijacks the Role view drill-down (hiding the Role journal), and
  long todos no longer clip to one line after a re-render while
  Today was hidden.
- Service-worker cache `rpg-deck-v3-33-0`; new
  `tests/clickthrough-v333-regression.mjs`.

## Version 3.34.0 changes

- **Cards gets its own tab** — tab order is now
  **Today / Cards / Role / Purpose / Game / Settings**. The flip-card
  front/back view moved out of the bottom of Today; Today is only the
  Nautilus day planner plus the evening self-rating strip.
- **Settings is an icon tab** — a gear icon with a localized
  aria-label and the existing Why/Use/Example tooltip, no visible text.
- Service-worker cache `rpg-deck-v3-34-0`; Cards/Today regressions
  updated for the new tab order and icon-only Settings.

## Version 3.35.0 changes

- **Keyboard shortcuts + command palette** — `1–6` / `Alt+1–6` tabs,
  `g` then `t/c/r/p/g/s`, `?` localized shortcut help, `Ctrl/Cmd+K`
  command palette searching cards and actions, `/` search, `n` new,
  `e` edit, `f` flip, `j/k` and arrows move, `Home/End`, `c` copy
  Markdown, `t` add todo, `Shift+A` archive/restore, `Alt+0–9` rate
  current Game, `Ctrl/Cmd+S` save/flush, `Ctrl/Cmd+Enter` submit,
  `Esc` close. Single-key shortcuts pause while typing; embedded
  Nautilus forwards tab/help/palette/save keys to the shell and
  supports `n`, `j/k`, `/` for todos.
- Service-worker cache `rpg-deck-v3-35-0`.


## Version 3.36.0 changes

- **Hotkeys in tooltips** — each control tooltip now appends its
  localized shortcut (tabs, flip, copy, archive, rating, search,
  save, close, todo/journal submit, Nautilus add/move), so users do
  not need to open the `?` help overlay first; `?` remains available.
- **Settings gear inline** — the icon tab stretches to the same row
  height and baseline as the text tabs on desktop and mobile.
- Service-worker cache `rpg-deck-v3-36-0`.

## Version 3.37.0 changes

- **Mobile click-through fixes (real headless-Chrome phone check at
  390/360/320px, light+dark, English+繁體中文)** — Nautilus no longer
  forces a 320px minimum width inside its iframe (at a 320px shell the
  frame is ~296px, so Today overflowed sideways and the next-day arrow
  wrapped/clipped); the Role header summary wraps instead of running
  under the "+ Add role" button; Game self-rating buttons go 5-per-row
  on phones instead of squeezing 0–9 into ~20px targets; archived-card
  Restore no longer breaks mid-word ("Res/tore").
- Service-worker cache `rpg-deck-v3-37-0`; new
  `tests/mobile-clickthrough-v337-regression.mjs`.

## Version 3.38.0 changes

- **Tabs first** — visible RPG Deck header branding removed; the
  document title and screen-reader heading remain.
- **Settings About & credits box** — localized in en/zh-TW/ja/ko/th,
  with links to RPG Deck and Nautilus on GitHub, both live pages,
  and the MIT License; discloses Nautilus credit (original concept
  by Tom Barys; static & Logseq adaptation by Mick Huang) and the
  app version and localized last-updated date (`APP_UPDATED`,
  bumped with `APP_VERSION` each release).
- Service-worker cache `rpg-deck-v3-38-0`; new
  `tests/about-credits-regression.mjs`.

## Version 3.39.0 changes

- **Archived-row selector fix** — the v3.37 archived Restore rule also
  matched the row's main button, overriding its flex shrink and pushing
  archived rows past the phone viewport; it now excludes
  `.hierarchy-main`. Verified by re-running the mobile click-through.
- Service-worker cache `rpg-deck-v3-39-0`.

## Version 3.41.0 changes

- Hotkey context priority: in Cards/Role/Purpose/Game/Today, arrows and
  j/k move within the current content even when a tab button has focus;
  tab switching stays on 1–6, Alt+1–6, or g-then-letter (arrow tab
  navigation remains in Settings). Cards face no longer double-steps.
  Typing fields keep Alt shortcuts, picker arrows navigate options, and
  embedded Nautilus arrows/Alt+1–6 behave consistently.
- Unlink simplified to a compact × before each linked chip/row (44px target, tooltip/aria explains).
- Service-worker cache `rpg-deck-v3-41-0`.

## Version 3.40.0 changes

- **Discoverable unlink** — every linked chip/row in Role, Purpose
  and Game detail, Cards view, and linked picker options now has an
  explicit **× Unlink** button with a localized Why/Use/Example
  tooltip and `Shift+U` hotkey. No confirmation; both cards stay
  and `setLink` journals the unlink on both cards. This is the fix
  for over-limit Purposes: unlink the extra Game right on its chip.
- Service-worker cache `rpg-deck-v3-40-0`.

## Version 3.42.0 changes

- **Structure limits changed to 9 / 3 / 3** — at most **9 Roles** per
  user, **3 Purposes per Role**, and **3 Games per Purpose**.
  Enforcement, add-card picker full states, link editors, tooltips,
  guide text and localized limit messages (en/zh-TW/ja/ko/th) all use
  the new limits. Existing over-limit data is preserved whole and
  flagged (for example a Role that already has 4 Purposes); growth
  past the limit stays blocked, while unlink/archive/merge remain
  available. A Purpose with 3 Games is now within the limit.
- Service-worker cache `rpg-deck-v3-42-0`;
  `tests/structure-limits-regression.mjs` covers the new caps, picker
  full states, and over-limit preservation.

## Version 3.43.0 changes

- **Card-level "not yours yet" highlight** — cards containing any
  default/example/empty field show a subtle amber border plus a
  localized count badge in lists, hierarchy rows, linked chips,
  picker options, Cards view and detail (live while editing);
  both clear once all relevant fields are real.
- **Plain-language Traditional Chinese tooltips** — all RPG Deck
  and embedded Nautilus zh-TW Why/Use/Example tooltips rewritten
  short and concrete for a 12-year-old and adults, no jargon,
  hotkeys (\`?\`, \`1–6\`, \`Ctrl/Cmd+K\`, \`j/k\`, \`e\`, Enter, Tab)
  preserved; `tests/zh-tooltip-plain-regression.mjs` guards shape,
  length, jargon and hotkeys.
- Mobile click-through fixes preserved in source, including the
  Nautilus date-nav one-line phone layout
  (`tests/mobile-clickthrough-v337-regression.mjs`).
- Service-worker cache `rpg-deck-v3-43-0`.

## Version 3.44.0 changes

- **Compact linked-card indicator in Today** — a Nautilus todo row
  now shows only a 44px kind dot (R/P/G, colored per kind; dashed +
  when unlinked, small ring when auto-linked, greyed when archived)
  instead of the full card name, so todo text keeps its space on
  desktop and mobile. Click/tap the dot (or Alt+L in the row) to
  expand the full card name with Open card / Change link / Unlink:
  an anchored popover on desktop, a bottom sheet on mobile. Escape
  or outside tap closes and returns focus; the full name stays in
  the aria-label and hover title.
- Service-worker cache `rpg-deck-v3-44-0`;
  `tests/compact-link-indicator-regression.mjs` covers the dot,
  popover/sheet, open-card bridge and locale keys.

## Version 3.45.0 changes

- **Card edits no longer lost on immediate tab/browser close** —
  root cause: edits waited for the 600ms autosave debounce, then an
  async IndexedDB open+transaction in the unload flush that often
  never completed. Now every keystroke commits and writes a
  synchronous localStorage write-ahead mirror, every save mirrors
  before touching IndexedDB, load picks the newest copy by
  `savedAt`, `pagehide` flushes (mobile swipe-close), and other
  tabs adopt a newer mirror when they have no unsaved draft.
- Service-worker cache `rpg-deck-v3-45-0`;
  `tests/persistence-mirror-regression.mjs` covers the mirror.

## Version 3.46.0 changes

- **No TODO prefix for todos added from cards** — plain text typed
  in a Role/Purpose/Game card detail now lands on Today exactly as
  written; Nautilus already treats plain text as a task. Optional
  syntax (duration like `45m`, a time range, `DOING`, urgent tag)
  still works and is kept as typed, and a leading `DONE`/`CANCELED`
  is still stripped so the new todo starts open.
- Service-worker cache `rpg-deck-v3-46-0`;
  `tests/card-todo-regression.mjs` covers the plain-text add.

## Version 3.47.0 changes

- **Simplified Chinese (zh-CN) UI** — full RPG Deck locale
  (`locales/zh-CN.json`, all 322 keys incl. template cards) and
  Nautilus dictionary (157 keys), with mainland vocabulary
  (设置/文件/保存/导入/链接…) and plain-language 为什么/怎么用/例子
  tooltips a 12-year-old can follow. Language picker in both apps;
  system detection maps Hans/CN/SG/MY/bare `zh` to zh-CN and
  Hant/TW/HK/MO to zh-TW, so Simplified readers are no longer
  served Traditional or English. zh-CN font stacks (PingFang SC /
  Microsoft YaHei / Noto Sans SC) in both stylesheets; locale
  precached by the service worker. Card/journal text is still
  never translated.
- Service-worker cache `rpg-deck-v3-47-0`; parity tests now cover
  en/zh-TW/zh-CN/ja/ko/th in both dictionaries, and
  `tests/zh-tooltip-plain-regression.mjs` guards the zh-CN
  tooltip shape and vocabulary.

## Version 3.48.0 changes

- **Narrow-screen action toast** — at ≤420px the toast (e.g. the
  card-todo "added to Today" message with a long card title) stacks
  its text over the action button at full width with rounded
  corners, instead of squeezing both into a tall pill that covered
  most of a 320px screen and blocked taps beneath it for 6 seconds.
  Found by the v3.47.0 click-through audit (desktop/390px/320px).
- Service-worker cache `rpg-deck-v3-48-0`;
  `tests/toast-mobile-regression.mjs` guards the stacking rule.

## Version 3.49.0 changes

- **Simplified Chinese audit** — mainland vocabulary throughout the
  RPG zh-CN locale and Nautilus zh-CN dictionary: 归档 (not 封存),
  恢复 (not 还原), 当前， 备份文件， 提交， 更改， 引导， 记录 (not 日志),
  打印， 存储空间， 排程→安排， 实时， 剪贴板/粘贴， 插件， 空格键，
  邮件， 标记， 任务块； English leaks (journal/to-do/chip) and
  jargon （推导/冷却/琥珀色） replaced with plain words. Placeholders
  and key parity unchanged; no Traditional characters found.
- Service-worker cache `rpg-deck-v3-49-0`;
  `tests/zh-tooltip-plain-regression.mjs` now guards mainland
  vocabulary across both zh-CN dictionaries.

## Version 3.50.0 changes

- **Guided start for new users** — the welcome screen explains Role,
  Purpose and Game in plain words with one example, has a language
  selector, and leads with "Find mine": four short questions with ideas
  from 8 life areas (`start.areas` in every locale), or your own words.
  Unsure users get three questions to think about.
- The answers become linked cards and one small todo for today, followed
  by a summary and how a day works. Cards are added to the deck, never
  replacing it; a card with the same title is reused; 9/3/3 applies.
- Unfinished answers survive a refresh (`rpg-deck:start-draft` in
  localStorage, not part of backups).
- After the guided start or "Start empty", Today holds only your own
  todos, not Nautilus's demo ones. Existing Nautilus plans always win.
- "Help me find my role" is in Settings → Help and on an empty Role tab.
  Untouched example cards can then be archived in one tap, with Undo.
- The tour is 4 plain steps instead of 5. Tabs and shortcuts are off
  during the first steps, and hover tips wait for a real pointer
  movement after a view change (app and Nautilus).
- Service-worker cache `rpg-deck-v3-50-0`;
  `tests/onboarding-regression.mjs` guards the flow.

## Version 3.51.0 changes

- **Updates arrive reliably** — a new version could be saved from old
  files the browser still held (GitHub Pages allows reuse for 10
  minutes), leaving people on an old release, for example with the old
  8/4/2 limits. The service worker now always asks the server.
- An untouched page refreshes itself when a new version is ready; a page
  in use shows "A new version is ready" with a Refresh button. An app
  left open checks again whenever you return to it.
- Service-worker cache `rpg-deck-v3-51-0`;
  `tests/update-regression.mjs` guards this.

## Version 3.52.0 changes

- **Settings in four groups** — Language and theme, Backup, Help, and
  Advanced (archived cards, printing, restoring the examples, deleting
  all data). About stays at the bottom. Nothing was removed.
- **Calmer cards** — "not yours yet" marks show only where a card is
  edited, and only until the first change; then the whole card is yours.
  Lists, linked chips, the picker, the Cards tab, prints and new cards
  no longer show amber marks or counts. Stored data is unchanged.
- Service-worker cache `rpg-deck-v3-52-0`;
  `tests/calm-settings-regression.mjs` guards both.

## Version 3.53.0 changes

- **Do first, edit second** — on every card, today's todo (and rating,
  for Games) comes before the text fields. Title, why and front stay in
  view; back, obstacle and if-then plan share one "More" group that
  shows how many are filled in and stays open between cards.
- **Evening review folds away by day** — "How did today go?" is one line
  until 17:00, then opens by itself. A row rated there keeps its place,
  so a score can be seen and corrected (it used to vanish at once).
- **Cards tab is now My Life** — Today is the to-do list; My Life is where
  every Role, Purpose and Game card is read and reflected on, one at a
  time. Previous, Flip and Next share one row under the card.
- **Plainer words** — Ready / Resting instead of Waiting / Cooling down,
  "Change links" instead of an instruction, and no "No changes" bar.
- Stored data is unchanged. Service-worker cache `rpg-deck-v3-53-0`;
  `tests/do-first-regression.mjs` guards this.

## Version 3.54.0 changes

- **Daily check-in on Today** — mood words, up to three grateful lines,
  and one thing to move with today's tiny step. "Done" folds it to one
  line. The step is a normal todo marked ★ at the top of the planner; an
  unfinished one carried over is reworded, so stars never pile up. The
  thing can be linked to a Game.
- **"Did it move?" in the evening** — Not yet, A little, A lot or
  Finished, plus what moved. Ticking the ★ todo counts as "A little". If
  an evening is missed, the next check-in asks first.
- **My Life → Looking Back** — Grateful, Progress and How I felt over
  3 days, 2 weeks, a month or all. Progress compares with the same time
  before, groups steps by thing, and lists other finished todos. Days
  are counted from the first check-in.
- **Backups** include all of it. Older backups still open and leave
  existing check-ins alone; so does restoring the example deck. Mood and
  gratitude are never part of "Copy end-of-day summary".
- "Delete all my data" now also removes the copy kept for the planner.
- Service-worker cache `rpg-deck-v3-54-0`; `tests/daily-regression.mjs`
  guards this.

## Version 3.55.0 changes

- **Three independent boxes in the daily check-in** — How am I right
  now, I'm grateful for, and One thing I'll move today. Each saves by
  itself a moment after typing and shows "Saved"; there is no button to
  press, and every field is optional.
- **Room to write how you feel** — an open text box that is always there
  and keeps paragraphs; the mood words are optional extras.
- The check-in folds from its title or "Fold away", and starts folded
  when reopened with all three filled in.
- Service-worker cache `rpg-deck-v3-55-0`; `tests/daily-regression.mjs`
  guards this.

## Version 3.56.0 changes

- **Move a task to another day** — press → on a task in Today (or
  `Alt+M` / `Option+M` while in the row) and choose Tomorrow, Weekend or
  Next Monday; each choice shows its date. A message with Undo follows.
  On phones → takes the place of ×, and Delete is inside the same menu.
- The task keeps its card link and history, and unfinished lines indented
  under it go along. From a later day it can also come back to Today.
- Unfinished tasks are carried only when a day arrives. Looking at a
  future day no longer copies tasks into it, and a day that was planned
  but never opened no longer hides the tasks before it.
- When the starred step was moved to a later day, a different step typed
  in the check-in becomes a new todo.
- `Option+L` (card link) now works on a Mac.
- Service-worker cache `rpg-deck-v3-56-0`;
  `tests/move-task-regression.mjs` guards this.
