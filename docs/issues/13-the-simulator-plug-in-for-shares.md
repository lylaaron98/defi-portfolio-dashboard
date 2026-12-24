# 13. The simulator plug-in, for shares

Step 3: simulate on past data

- **Build:** an interface for any simulator, and the first adapter, using NautilusTrader’s last stable version. Each trade a rule asks for goes through a small safety gate first, which checks trade size and the daily loss limit and uses no AI. The rule acts on a finished minute, and never fills at a price from before its decision. Run it in the project’s container, so it works whatever computer you have.
- **Done when:**
  - The test rule runs over two years of QQQ and SPY shares.
  - Running it twice gives the same result.
  - A deliberately cheating rule, which reads the next minute, is caught by a test.
  - The daily loss limit stops trading for the day.
- **Depends on:** 8, 11 and 12.
- **Role:** quant-engineer, with security-reviewer if the safety gate changes.
- **If it doesn’t fit:** stop and report. LEAN is the backup, and the interface stays the same.
