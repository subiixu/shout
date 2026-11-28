---
name: make-launch-kit
description: Use when a Shout brief asks for a launch kit (or another version of a piece, new screenshots or demo data for one) in a project with the Shout plugin on.
---

# Make a launch kit

Goal: the kit's folder holds posts, store text and screenshots for one finished feature, in the format below, so the Shout tab can show them. Nothing is posted anywhere.

The brief gives you the kit id, its folder (`.araniko/plugins/shout/kits/<kit-id>/`), the feature (an Inbox item's title, ref, url and text, or the user's own description), the pieces ticked, and the voice, audience and note. `.araniko/plugins/shout/project.md` and `project.json` say what the app is, how to run it, where demo data comes from and which stores it's on.

## Steps

1. Write `status.json` (`working`, `reading`) first.
2. Read the change: the PR's diff and description, or find the feature from the description. Note what the user can now do, in their words, and where it is in the app.
3. Write each piece in the `voice`, for the `audience`. Plain language, no hype words, no made-up numbers or quotes. Stay under each limit. One clear thing per post. Hashtags only on Instagram, at most 3. Store text says what's new from the user's side.
4. Screenshots (if asked), **demo data only**:
   - Use the project's own seed data, fixtures, demo mode or Storybook first (`project.json` says which).
   - If there's none, make a throwaway demo data set in `.araniko/plugins/shout/demo/` (made-up names, `example.com` emails, round amounts) and run the app against a temporary local database. Never sign into a real account, never point at production, and never use a local database that holds real-looking data.
   - Web: Playwright at 1440×900 and 390×844, device scale 2. If the project doesn't have Playwright, run it from a temporary folder; don't add it to the project. iOS or Android: the simulator if one is installed, otherwise skip.
   - 3 to 5 shots, each showing the feature, with a one-line caption.
   - Look at every shot before saving. If anything looks like real personal data, drop it.
   - If the app won't start or there's no safe data, skip screenshots, say why in `skipped`, and finish the rest.
5. Write `kit.json` and `kit.md`, set `ready` (or `failed` with the reason in plain words). Change nothing outside `.araniko/plugins/shout/`.

Update `status.json` at each step (`reading`, `writing`, `screenshots`, `checking`), adding to `steps`.

## Follow-up briefs

- **"Another version of the <piece> in launch kit <id>"**: add one new text to that piece's `versions` in `kit.json` (and to `kit.md`). Change nothing else.
- **"Make screenshots again"** for a kit: redo step 4 and replace `shots` in `kit.json`; leave the text pieces alone.
- **"Add demo data"**: add a demo data set the project can use for screenshots (seed script, fixtures or demo mode, made-up data only), say how in `project.json`'s `demo_data`, and record any file you added in `.araniko/plugins/shout.md`.

## The kit's folder (the format the Shout tab reads)

`.araniko/plugins/shout/kits/<kit-id>/`, where `<kit-id>` is `YYYY-MM-DD-<slug>` made by the tab (with `-2`, `-3` if taken). Use the id from the brief as it is.

- `status.json`, written first and updated at each step:

  ```json
  {"state": "working" | "ready" | "failed",
   "step": "reading" | "writing" | "screenshots" | "checking",
   "steps": [{"step": "reading", "at": "<ISO>", "note": "<plain words>"}],
   "error": "<plain words, for failed>",
   "skipped": [{"piece": "shots", "why": "<plain words>"}]}
  ```

- `kit.json`, written when the text is done and again at the end:

  ```json
  {"version": 1, "id": "...", "feature": {"title": "...", "source": "PR #142"},
   "voice": "Plain", "audience": "...", "made_at": "<ISO>",
   "pieces": [{"key": "x", "title": "X post", "limit": 280, "versions": ["..."], "tip": "Post it with the first two screenshots."}],
   "shots": [{"file": "shots/01-rent-split.png", "caption": "...", "width": 1179, "height": 2556, "where": "iPhone 16 simulator"}]}
  ```

  Piece keys and limits: `x` 280, `linkedin` 3000, `instagram` 2200, `app-store` 4000, `google-play` 500, `landing` (no limit; heading, two lines and a button label as plain text). Count characters as people see them. Only the pieces the brief ticked.

- `kit.md`: the same text, readable on its own.
- `shots/NN-<what>.png`: full-size PNGs.

Done when `status.json` says `ready` (or `failed` with a reason), `kit.json` parses and matches the format, and nothing outside `.araniko/plugins/shout/` changed.
