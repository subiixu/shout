# Shout

**You built it. Now tell people.**

Shout turns a finished feature into what you need to share it: a post for X, a LinkedIn post, an Instagram caption, App Store and Google Play "What's new" text when the app is on a store, a landing page section and 3 to 5 screenshots. Pick something Nayo merged (or describe it yourself), tick what you want, and Nayo makes the launch kit. You check it, copy it and post it yourself. Shout never posts anything.

It opens as a tab in each project. Each kit is listed on the left, newest first. Screenshots are taken from the app running on this Mac with made-up demo data only, never real accounts or real people's data.

Kits are written to `.araniko/plugins/shout/kits/`, which is kept out of git: they're drafts, and the screenshots are big.

Turning it on writes `.araniko/plugins/shout/project.md` and `project.json` (what the app is, how to run it, where demo data comes from and which stores it's on), one marked note in the agent notes, two marked lines in `.gitignore`, and `.araniko/plugins/shout.md`. Turning it off removes them all but leaves your kits in place.
