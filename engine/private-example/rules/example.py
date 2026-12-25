"""SYNTHETIC: the test rule. It proves that the engine works, and isn't a suggestion to trade.

It buys when a minute closes above VWAP. It sells when one closes below, or near the end of the
session. To write your own, copy this file to `rules` in your private folder under a new name.
Your own rules never go here, because this folder is public. See docs/trading-rules.md.
"""

from datetime import timedelta

from trade_engine.rule import Action, Minute, Rule

NEAR_THE_END = timedelta(minutes=5)


class VwapTestRule(Rule):
    def decide(self, minute: Minute) -> Action:
        time_left = minute.levels.session.closes - minute.known_at
        vwap = minute.levels.vwap
        if minute.holding:
            below = vwap is not None and minute.close < vwap
            return Action.SELL if below or time_left <= NEAR_THE_END else Action.WAIT
        above = vwap is not None and minute.close > vwap
        return Action.BUY if above and time_left > NEAR_THE_END else Action.WAIT
