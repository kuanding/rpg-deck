# RPG Deck

A local-first daily index-card deck for your **Role, Purpose and Games**.
Flip a small deck each morning — who you want to be, why it matters, and the
games you are playing — then check cards off as you live them.

One public page for everyone; **each person's data stays in their own
browser**. No account, no server, no analytics, no build step.

## Features

- **Today** — flip through your daily cards (tap / Space to flip, swipe or
  ← → to move, `D` to mark done), with a daily progress bar.
- **Deck** — create, edit, delete and reorder cards. Each card has a title,
  category, rating (0–9), front prompt, back (evidence / next step),
  obstacle and an if–then plan. Cards can be "daily" or parked.
- **Print** — print your deck on A4 and cut it out: wallet cards
  85 × 55 mm (8/page), notebook inserts 92 × 135 mm (4/page), or large
  cards 98 × 141 mm (4/page). Front-only or double-sided (backs are
  mirrored for "flip on long edge").
- **Local data** — stored in IndexedDB on the device. Export/import a JSON
  backup to move between devices or keep a copy.
- **5 languages** — English, 繁體中文， 日本語， 한국어, ไทย. Follows the
  system language by default; override in Settings. Your card text is
  never translated.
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
the `CACHE` version string at the top of `sw.js` (e.g. `rpg-deck-v2`) so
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
  Personal decks never leave the visitor's browser.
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
