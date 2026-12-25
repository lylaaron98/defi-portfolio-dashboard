"""SYNTHETIC: the test rule for options. It proves that the engine works, and isn't a suggestion.

It buys a call when a minute closes above VWAP, or a put when one closes below, always the strike
nearest the share's price and expiring the same day. It sells when the share crosses back. The
engine sells anything left before the session ends. See docs/option-tests.md.
"""

from trade_engine.instruments import OptionType
from trade_engine.rule import Action, Answer, BuyOption, Minute, Rule


class VwapOptionsTestRule(Rule):
    trades_options = True

    def __init__(self) -> None:
        self.wanted = OptionType.CALL

    def decide(self, minute: Minute) -> Answer:
        vwap = minute.levels.vwap
        if vwap is None or minute.close == vwap:
            return Action.WAIT
        now = OptionType.CALL if minute.close > vwap else OptionType.PUT
        if minute.holding:
            return Action.WAIT if now is self.wanted else Action.SELL
        self.wanted = now
        return BuyOption(now)
