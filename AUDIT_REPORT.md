# Moonlit Anime audit report (29 December 2026)

## Health assessment
The build, typecheck and server tests passed before any change, and the visual design is consistent.
The serious problems were in behaviour: two data-loss paths, silent load failures and weak dialog handling.
**This was a targeted audit, not an exhaustive one.** The brief's definition of done is not met (see "Not done").

## FIXED & VERIFIED
| Issue | Fix | Evidence |
|---|---|---|
| Delete then Undo re-created only the title; cascaded ratings, rewatches, history and list entries were lost | `server/src/libraryTrash.js` snapshots and restores all linked rows; `POST /api/anime/restore` | `library-undo-tests.mjs`, browser check |
| Signed-in user query omitted `profile_meta_json`, so the profile editor could start blank and save blanks over real data | Column added in `auth.js` | Server test |
| Discover and Insights blank, Tiers endless skeleton, Social misleading empty lists on load failure | Shared `LoadError` with Retry | Browser checks, `screenshots/errors-*.png` |
| Watchlist showed "no posters match" on load failure | Empty state suppressed | Screenshot |
| Tab escaped dialogs; page scroll could stay locked | `hooks/useDialogLayer.ts` (SheetModal, CommandMenu) | Browser checks fail on the original, pass now |
| `/api/calendar` requested twice on first load | Wait for the feed before fetching | Browser check |
| Tab labels and search placeholder cut off on phones | Icons hidden on narrow screens; shorter placeholder | `screenshots/` |
| Unlabelled form fields (6 axe findings, now 0) | `SettingsField` associates its label | axe re-scan |
| Faint text contrast (30 failing elements, now 12) | `--text-subtle-rgb` token for slate-500 | axe re-scan |
| `interest-cohort` console error | Header value removed | Console log re-scan |

## FIXED BUT NOT FULLY VERIFIED
- "Watch now" reset episode progress to 1. Fixed from code reading; no dedicated test.
- Single-key shortcuts are blocked under any modal, including tutorial and onboarding. The browser check covers only the detail view, where the original already behaved correctly.
- Cached data is cleared across accounts. Found by code reading; the leak was **not reproduced** (the original passes the same check), so treat this as hardening.
- Escape now closes only the top sheet in any stack. Only palette-over-detail was tested, which already worked before.

## IDENTIFIED — NOT FIXED
By priority:
1. Bulk delete has a confirmation but no undo.
2. 12 elements still fail contrast: white text on violet buttons (Discover), tier-list "Dropped" labels, the Add button label.
3. Offline or cached Discover data is shown after a failed refresh with no "out of date" notice.
4. Watchlist header still reads "0 titles" when the load failed. Account page load errors are still silent. Media Center shows an error but relies on its Refresh button.
5. The full library is fetched at startup; likely to matter for large libraries (not measured with one).
6. Fonts load from Google's servers, which affects offline and self-hosted installs.
7. A few targets are under 32px (see `axe-and-layout-*.json`).

## Not done
Line-by-line review of most of the codebase (including most backend routes, migrations, integrations and dependencies), security review, design-token consolidation, animation audit, performance optimisation, testing every button/form/shortcut, live Plex/Jellyfin/Sonarr/Radarr/AniList, PostgreSQL, real devices, Safari and Firefox.

## Tests and measurements
- `npm test` (server, includes the new undo tests): passed. Client typecheck and production build: passed.
- `tests/ui_checks.py` (Chromium): 16/16 passed. On the original: 5 of the 12 checks that ran passed.
- Layout: no horizontal overflow at 360, 430, 820, 1366, 1920 or 2560px on eight routes, before or after.
- JavaScript (all chunks, uncompressed): 1,132 KB before, 1,134 KB after. CSS: 108 KB both.
- Scrolling (`recordings/`, after only): phone viewport worst frame 42–52ms; laptop 67–425ms. These come from headless software rendering with no baseline, so they do not show real-device smoothness. Discover on laptop is worth profiling.

## Needs manual verification
Undo with rewatch history and notes on your own data; PostgreSQL restore; media integrations; touch drag on the tier list.

## Limits of the new undo
Snapshots are held in server memory for up to 10 minutes (the toast is much shorter) and are lost on restart. They assume a single server process.

## Screenshots
Demo data with generated posters. Web fonts were unreachable, so fallback fonts appear.
`screenshots/before` and `screenshots/after` hold phone and laptop views.
