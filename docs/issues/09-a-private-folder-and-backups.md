# 9. A private folder and backups

Step 2: download past prices

- **Build:** a private folder outside the repository for real trading rules, account settings and wallet addresses, found through one setting, `PRIVATE_DIR`. The repository holds only made-up examples of each file. Then add one command that backs up the database, the originals and the private folder, and one that restores them. Keep the last seven copies.
- **Done when:**
  - The engine refuses to start if the private folder is inside the repository.
  - With no private folder, everything still runs on the examples, so the checks on GitHub never need it.
  - A restore into an empty setup gives the same number of prices and the same results.
  - Deleting a source also lists the backups that still hold its data, because Massive’s terms cover those copies too.
- **Depends on:** 4 and 6.
- **Role:** backend-engineer, with security-reviewer.
- **Owner first:** choose the two folders. An external drive is best for the backups.
