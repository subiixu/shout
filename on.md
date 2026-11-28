# Turn on Shout

Goal: Nayo knows how to make a launch kit here, Shout has its folder, and kits are never committed. Don't make a kit now.

1. Look at the project and write `.araniko/plugins/shout/project.md`: what the app is and who it's for, how to run it locally, where it can get demo data (seed scripts, fixtures, a demo mode, Storybook), and which stores it's on.
2. Write `.araniko/plugins/shout/project.json`: `{"kind": "web" | "ios" | "android" | "mobile" | "desktop" | "other", "stores": ["app-store", "google-play"], "run": "<command>", "demo_data": "<how, or null>"}`. The tab uses `stores` to show or hide the store rows.
3. Add to the agent notes, between `<!-- plugin:shout -->` and `<!-- /plugin:shout -->`:

   ```
   When a Shout brief asks for a launch kit, use the `make-launch-kit` skill. Shout only writes into `.araniko/plugins/shout/`. Never post anything, and never put real people's data in a screenshot.
   ```

4. Add to `.gitignore`, between `# plugin:shout` and `# /plugin:shout`:

   ```
   .araniko/plugins/shout/kits/
   .araniko/plugins/shout/demo/
   ```

5. List every file added or changed in `.araniko/plugins/shout.md`.

Done when `project.md` and `project.json` match the project, both blocks are in place and the record is written.
