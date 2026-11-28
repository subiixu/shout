# Turn off Shout

Goal: the blocks and files Shout added are gone, the user's launch kits stay, and the project still builds.

1. Read `.araniko/plugins/shout.md`.
2. Remove the note between `<!-- plugin:shout -->` and `<!-- /plugin:shout -->` in the agent notes, and the lines between `# plugin:shout` and `# /plugin:shout` in `.gitignore`, markers included.
3. Delete `.araniko/plugins/shout/project.md` and `.araniko/plugins/shout/project.json`.
4. **Leave `.araniko/plugins/shout/kits/` in place.** The user's launch copy is theirs.
5. Delete `.araniko/plugins/shout.md`.

Done when the blocks are gone and the project still builds.
