# RPG Deck

A local-first daily index-card deck for your **Role, Purpose and Games**.
Flip a small deck each morning — who you want to be, why it matters, and the
games you are playing — then self-rate how you lived each card today and
optionally journal about it. There is no completion checkbox.

One public page for everyone; **each person's data stays in their own
browser**. No account, no server, no analytics, no build step.

## Features

- **Today** — flip through your daily cards (tap / Space to flip, swipe or
  ← → to move). For each card, answer **“How did I live this today?”**
  with a **daily self-rating (0–9)** and an optional journal entry, then
  **Save rating & journal** (`S`; number keys choose the rating). Saving
  auto-advances to the next unrated card with an Undo toast (toggle in
  Settings → Today); **Skip for now** leaves a card unrated and brings it
  back after the others. Today's rating/journal can be edited or cleared.
  Progress counts cards self-rated today; when all are rated, a summary
  shows the average, 0–9 distribution, journal count, Review and Restart.
  Daily self-rating is deliberately separate from **importance rating**:
  importance (manual on Games, calculated means for Purpose/Role) drives
  hierarchy sorting, while self-rating records how today went. Latest
  self-rating badges appear in Deck/Roles/hierarchy beside importance.
  **Click any text on the card** (title, front, back, obstacle, if–then) —
  or tap **✎ Edit** / press `E` — to edit it in a drawer/sheet, focused on
  that field, with live preview and autosave. Clicking empty space (or the
  Flip button) flips. A guided tour points this out; replay it from
  Settings → Help.
- **Viewport-fit UI** — on ordinary phone/tablet/desktop heights the page
  itself does not scroll: compact header/tabs, card + self-rating/journal
  controls on one screen (side-by-side on desktop), sticky/grid action row,
  journal history in a collapsible sheet, card editor as a drawer, and
  Roles/Deck long lists scroll only inside their panels. Roles has
  Hierarchy / All-roles modes. Short viewports, large text and zoom fall
  back to normal page scrolling instead of clipping.
- **Roles** — every Role card in one list, each showing its calculated
  rating prominently (★ n.n / 9 plus a 9-segment bar), **sorted by rating,
  highest first** by default. Sort instead by rating low → high, name,
  or manual Deck order (the choice is remembered and included in backups).
  Ratings use the same calculation as Mick's Notion RPG: **Games have the
  only manual rating; a Purpose rating is the arithmetic mean of its linked
  Games' ratings; a Role rating is the arithmetic mean of its linked
  Purposes' ratings** (a mean of means, not weighted by Game count).
  Unrated children are excluded; a Purpose/Role with no rated children —
  including no children — is unrated and sorts last. A multi-parent
  Purpose/Game counts once in each parent. Sorting uses the exact mean;
  display rounds to one decimal. Daily roles open in Today; parked roles
  open in the editor. A card counts as a Role when its category says so in
  any language version.
- **Hierarchy** — toggle between **Roles** (chips or ← Role / Role →,
  sorted by rating), see the **Purposes attached to the selected role**,
  then tap a purpose to see its **Games** (breadcrumb + back navigation,
  counts at each level, search across all three). Links are explicit and
  many-to-many: a Purpose attaches to Role(s), a Game attaches to
  Purpose(s) — tick/untick them in the card editor or the inline editor,
  or use Attach on the unattached purposes/games lists. Older backups
  migrate automatically (bundled example links, plus exact
  `Role: X` / `Purpose: X` title mentions in card text); links survive
  export/import, including merge imports where ids are remapped.
- **Journal** — every Role, Purpose and Game card keeps its own dated
  journal. Quick-add below today's card without leaving the flip flow, or
  in the Roles drill-down and the card editor; multiple entries, edit /
  delete, journal count badges and a
  latest-entry preview in lists, and search within a card's journal.
  Entries follow the UI language under the same translation consent/cache
  rules as card text, with the original always preserved. Local only,
  included in export/import backups.
- **Needs Attention** — an automatically sorted list, **no labels, tags or
  pins to maintain**. Score = (importance − average self-rating over the
  last 30 days, up to the 7 most recent) + journal bonus, where journal
  bonus = min(days since latest journal / 30, 2) × importance / 9 (never
  journaled counts as 2 before weighting, so low-importance cards cannot
  climb just by being quiet). Every row shows the transparent breakdown:
  importance, recent self-rating average/count, last journal, gap + bonus
  = score. Filter All / Roles / Purposes / Games (remembered, in backups);
  tap a card to open it in Today or the editor, or quick-add a journal
  entry inline. With no recent self-rating the score is provisional
  (importance + journal bonus) and flagged “needs first self-rating”;
  cards without an importance rating wait at the bottom.
- **Deck** — create, edit, delete and reorder cards. Each card has a title,
  category, manual Game importance rating (0–9; Purpose/Role importance ratings are calculated; daily self-rating is separate), front prompt, back (evidence / next step),
  obstacle and an if–then plan. Cards can be "daily" or parked.
- **Print** — print your deck on A4 and cut it out: wallet cards
  85 × 55 mm (8/page), notebook inserts 92 × 135 mm (4/page), or large
  cards 98 × 141 mm (4/page). Front-only or double-sided (backs are
  mirrored for "flip on long edge").
- **Local data** — stored in IndexedDB on the device. Export/import a JSON
  backup to move between devices or keep a copy.
- **5 languages, cards included** — English, 繁體中文， 日本語， 한국어, ไทย.
  Follows the system language by default; override in Settings. **Card text
  follows the UI language too**: each card stores a version per language,
  the original is always preserved, and switching language translates any
  missing versions and caches them locally. Example-deck cards use the
  bundled translations. Your own cards are translated on-device when the
  browser supports the Translator API (Chrome); otherwise the app asks
  before sending card text to the free MyMemory online service — you can
  choose "on-device only" or "off" in Settings → Card translation. Any
  translation can be edited by hand (it then counts as yours and is never
  auto-overwritten); editing a card marks its other-language versions as
  possibly out of date and offers retranslation.
- **Theme** — follows the system light/dark setting; override in Settings.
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
the `CACHE` version string at the top of `sw.js` (e.g. `rpg-deck-v2-8`) so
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
  Personal decks stay in the visitor's browser, with one explicit exception:
  if (and only if) the visitor allows online card translation, card text is
  sent to `api.mymemory.translated.net` to be translated. On-device
  translation and bundled example translations send nothing.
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
manifest.webmanifest    PWA manifest
sw.js                   service worker (offline cache)
icons/                  app icons
```

## License

MIT — do what you like with it.

## Version 2.0 changes

- Inline editing in Today: edit the current card while flipping, live
  preview on the card, autosave, Cancel restores the pre-edit version.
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
- Tooltips on key controls (tabs, Prev/Flip/Edit/Done/Next, editable card
  text, Add card, Print, language): hover or keyboard focus on desktop,
  a brief tooltip alongside the tap on touch. All tour and tooltip text
  is localized in the five UI languages.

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
  toggles auto-advance (on by default; the choice is stored locally and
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
  service-worker cache `rpg-deck-v2-8`.
