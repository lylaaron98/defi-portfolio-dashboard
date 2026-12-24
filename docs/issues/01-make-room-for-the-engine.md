# 1. Make room for the engine

Step 1: set up the engine

- **Build:** an `engine` folder for the Python simulator beside the existing `web` folder, with its own tests. Add a local database that only your computer can reach, one command for each common job, a free check that runs on pull requests, and the rules in `AGENTS.md`, which every agent reads. Block merging and pushing to `main` in Claude Code’s settings. Copy these issues into `docs/issues/`. The app itself doesn’t change.
- **Done when:**
  - `make check` passes for the engine, and the app’s own checks still pass.
  - The engine refuses to start in any mode except `paper`.
  - `.env`, downloaded data and backups can’t be committed by accident.
  - No workflow needs an API key or a paid service.
- **Depends on:** nothing.
