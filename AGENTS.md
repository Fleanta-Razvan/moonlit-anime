# Moonlit Anime — Repository Rules & Workflow

## Automatic Push to `alpha` Branch Rule

- **After every coding session**, automatically stage, commit, and push the updated code to the `alpha` branch on GitHub (`origin/alpha`).
- Before pushing:
  1. Ensure the active branch is `alpha` (do **not** push directly to `main` unless explicitly requested).
  2. Verify no secrets, credentials, `.env` files, `*.db` / `*.sqlite` databases, `homelab.config.json`, or `data/` files are included in the commit.
  3. Write a clear commit message summarizing what was added, fixed, or changed during the session (and note whether tests/builds were run or if work is still in progress).
  4. Never force-push (`git push --force`) or rewrite shared history on `alpha` or `main`.
  5. Keep `IMPLEMENTATION_STATUS.md` and `MEDIA_INTEGRATION_IMPLEMENTATION.md` updated accurately with verified results vs pending items.
