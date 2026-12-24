# 5. The data plug-in, with a sample source

Step 2: download past prices

- **Build:** the one interface that every price source must follow: list instruments, fetch past prices, and say what it offers, such as whether it has bid and ask. The source is picked by a setting. Write the first adapter for a small made-up file, covering a few days of shares and options.
- **Done when:**
  - One shared set of tests runs against any adapter, and the sample source passes it.
  - A check fails the build if any code outside the adapters folder mentions a provider.
- **Depends on:** 3 and 4.
- **Role:** data-engineer.
