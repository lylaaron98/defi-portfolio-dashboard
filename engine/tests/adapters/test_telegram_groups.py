"""Reading Telegram groups through its real library, with a stand-in for Telegram behind it.

Everything is SYNTHETIC. The stand-in takes the place of the connection, so each request still goes
through the lock that only lets reading past.
"""

import asyncio
import json
import os
import stat
from collections.abc import Callable, Collection, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from telethon import errors
from telethon.crypto import AuthKey
from telethon.sessions import StringSession
from telethon.tl import functions, types

from trade_engine.adapters.telegram import groups as module
from trade_engine.adapters.telegram.groups import READING, SIGNING_IN, SIGNING_OUT, TelegramGroups
from trade_engine.groups import GroupError, GroupFeed, GroupMessage
from trade_engine.settings import SettingsError

SENT = datetime(2026, 1, 4, 19, tzinfo=UTC)
PHOTO = types.ChatPhotoEmpty()
SMALL = types.Chat(
    id=7, title="SYNTHETIC small", photo=PHOTO, participants_count=3, date=SENT, version=1
)
BIG = types.Channel(
    id=8, title="SYNTHETIC big 📈", photo=PHOTO, date=SENT, access_hash=88, megagroup=True
)
OPEN = types.Channel(
    id=9,
    title="SYNTHETIC open",
    photo=PHOTO,
    date=SENT,
    access_hash=99,
    megagroup=True,
    username="made_up",
)
NEWS = types.Channel(
    id=10, title="SYNTHETIC channel", photo=PHOTO, date=SENT, access_hash=1, broadcast=True
)
LEFT = types.Chat(
    id=11,
    title="SYNTHETIC left",
    photo=PHOTO,
    participants_count=0,
    date=SENT,
    version=1,
    left=True,
)
WRITER = types.User(id=5, first_name="SYNTHETIC", last_name="Writer", access_hash=1)
SMALL_ID, BIG_ID, OPEN_ID = -7, -1000000000008, -1000000000009


def said(id_: int, text: str = "SYNTHETIC words", chat: Any = SMALL, **more: Any) -> Any:
    peer = types.PeerChat(chat.id) if isinstance(chat, types.Chat) else types.PeerChannel(chat.id)
    more.setdefault("from_id", types.PeerUser(WRITER.id))
    return types.Message(id=id_, peer_id=peer, message=text, date=SENT, **more)


class Service:
    """Answers what the library asks, and remembers it."""

    def __init__(self) -> None:
        self.asked: list[Any] = []
        self.history: dict[int, list[Any]] = {7: [], 8: [], 9: []}
        self.failures: dict[type, list[Exception]] = {}
        self.signed_in = True
        self.password = False
        self.auth_key = AuthKey(bytes(range(256)))
        self.on_history: Callable[[], None] = lambda: None
        self.disconnected: asyncio.Future[None]

    def send(self, request: Any, ordered: bool = False) -> Any:
        future = asyncio.get_running_loop().create_future()
        while isinstance(request, functions.InvokeWithoutUpdatesRequest):
            request = request.query
        self.asked.append(request)
        try:
            future.set_result(self._answer(request))
        except Exception as error:
            future.set_exception(error)
        return future

    def _answer(self, request: Any) -> Any:
        if waiting := self.failures.get(type(request)):
            raise waiting.pop(0)
        match request:
            case functions.updates.GetStateRequest():
                if not self.signed_in:
                    raise errors.AuthKeyUnregisteredError(request)
                return types.updates.State(pts=1, qts=0, date=SENT, seq=1, unread_count=0)
            case functions.updates.GetDifferenceRequest():
                return types.updates.DifferenceEmpty(date=SENT, seq=1)
            case functions.users.GetUsersRequest():
                if not self.signed_in:
                    raise errors.AuthKeyUnregisteredError(request)
                return [WRITER]
            case functions.messages.GetDialogsRequest():
                chats = [SMALL, BIG, OPEN, NEWS, LEFT]
                last = [said(1, chat=chat) for chat in chats]
                return types.messages.Dialogs(
                    dialogs=[
                        types.Dialog(
                            peer=each.peer_id,
                            top_message=1,
                            read_inbox_max_id=0,
                            read_outbox_max_id=0,
                            unread_count=0,
                            unread_mentions_count=0,
                            unread_reactions_count=0,
                            unread_poll_votes_count=0,
                            notify_settings=types.PeerNotifySettings(),
                        )
                        for each in last
                    ],
                    messages=last,
                    chats=chats,
                    users=[WRITER],
                )
            case functions.messages.GetHistoryRequest():
                self.on_history()
                id_ = getattr(request.peer, "chat_id", None) or request.peer.channel_id
                return types.messages.Messages(
                    messages=self.history[id_], topics=[], chats=[SMALL, BIG, OPEN], users=[WRITER]
                )
            case functions.auth.SendCodeRequest():
                kind = types.auth.SentCodeTypeApp(length=5)
                return types.auth.SentCode(type=kind, phone_code_hash="SYNTHETIC")
            case functions.auth.SignInRequest():
                if request.phone_code != "12345":
                    raise errors.PhoneCodeInvalidError(request)
                if self.password:
                    raise errors.SessionPasswordNeededError(request)
                self.signed_in = True
                return types.auth.Authorization(user=WRITER)
            case functions.auth.LogOutRequest():
                self.signed_in = False
                return types.auth.LoggedOut()
        raise AssertionError(f"Nothing answers {type(request).__name__}.")


@pytest.fixture
def service(monkeypatch: pytest.MonkeyPatch) -> Iterator[Service]:
    service = Service()

    async def connect(client: Any) -> None:
        service.disconnected = asyncio.get_running_loop().create_future()
        client._loop = asyncio.get_running_loop()
        client._sender = service
        client.session.set_dc(2, "149.154.167.51", 443)
        client.session.auth_key = service.auth_key
        service.client = client  # type: ignore[attr-defined]

    async def disconnect(client: Any) -> None:
        pass

    monkeypatch.setattr(module._Client, "connect", connect)
    monkeypatch.setattr(module._Client, "disconnect", disconnect)
    yield service


@pytest.fixture
def env(tmp_path: Path) -> dict[str, str]:
    return {
        "DATA_DIR": str(tmp_path),
        "TELEGRAM_APP_ID": "123",
        "TELEGRAM_APP_HASH": "0123456789abcdef",
    }


def saved(env: dict[str, str]) -> Path:
    return Path(env["DATA_DIR"]) / "sign-ins" / "telegram-groups.json"


class Person:
    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.told: list[str] = []
        self.hidden: list[str] = []

    def ask(self, question: str) -> str:
        self.told.append(question)
        return self.answers.pop(0)

    def ask_hidden(self, question: str) -> str:
        self.hidden.append(question)
        return self.answers.pop(0)

    def set_up(self, env: dict[str, str]) -> str:
        TelegramGroups.set_up(env, self.ask, self.ask_hidden, self.told.append)
        return "\n".join(self.told)


def picked(env: dict[str, str], numbers: str = "1,2,3") -> TelegramGroups:
    Person("+6500000000", "12345", numbers).set_up(env)
    return TelegramGroups.from_settings(env)


def follow(service: Service, source: TelegramGroups, *turns: Callable[[], None]) -> GroupFeed:
    """Follow through one look at every group, then the turns, then lose the connection."""
    feed = GroupFeed(lambda: source)
    left = [lambda: None] * (len(source.groups) - 1) + [*turns]

    def on_history() -> None:
        if left:
            left.pop(0)()
        if not left and not service.disconnected.done():
            asyncio.get_running_loop().call_later(0.05, service.disconnected.set_result, None)

    service.on_history = on_history
    source.follow(feed)
    return feed


def test_signing_in_and_picking(service: Service, env: dict[str, str]) -> None:
    service.signed_in = False
    person = Person("+6500000000", "12345", "1, 2")
    told = person.set_up(env)
    assert "SYNTHETIC small" in told
    assert "SYNTHETIC left" not in told
    # Only its name is given, above the list to pick from.
    assert told.index("SYNTHETIC channel") < told.index("Your groups")
    assert "12345" not in told
    assert len(person.hidden) == 1
    assert [group.name for group in TelegramGroups.from_settings(env).groups] == [
        "SYNTHETIC small",
        "SYNTHETIC big 📈",
    ]
    if os.name != "nt":
        assert stat.S_IMODE(saved(env).stat().st_mode) == 0o600


def test_picking_again_doesnt_ask_for_a_new_code(service: Service, env: dict[str, str]) -> None:
    service.signed_in = False
    picked(env, "1")
    person = Person("0", "2,x", "3")
    told = person.set_up(env)
    assert "*   1  SYNTHETIC small" in told
    assert person.hidden == []
    assert [group.id for group in TelegramGroups.from_settings(env).groups] == [OPEN_ID]


def test_a_wrong_code_can_be_typed_again_but_not_for_ever(
    service: Service, env: dict[str, str]
) -> None:
    service.signed_in = False
    assert "That isn't the code." in Person("+6500000000", "", "12345", "1").set_up(env)
    service.signed_in = False
    with pytest.raises(GroupError, match="three times"):
        Person("+6500000000", "1", "2", "3").set_up(env)


def test_a_password_is_asked_for_hidden(
    service: Service, env: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    service.signed_in, service.password = False, True
    tried: list[str] = []
    real = module._Client.sign_in

    async def sign_in(client: Any, phone: str, code: str = "", password: str = "") -> Any:
        if not password:
            return await real(client, phone, code=code)
        tried.append(password)
        if password != "right":  # noqa: S105
            raise errors.PasswordHashInvalidError(None)
        service.signed_in = True

    monkeypatch.setattr(module._Client, "sign_in", sign_in)
    person = Person("+6500000000", "12345", "wrong", "right", "1")
    assert "wrong" not in person.set_up(env)
    assert tried == ["wrong", "right"]
    assert len(person.hidden) == 3


@pytest.mark.parametrize(
    ("settings", "problem"),
    [
        ({"TELEGRAM_APP_ID": "", "TELEGRAM_APP_HASH": ""}, "isn't set up"),
        ({"TELEGRAM_APP_ID": "abc"}, "Check TELEGRAM_APP_ID"),
        ({"TELEGRAM_APP_HASH": ""}, "Check TELEGRAM_APP_ID"),
        ({}, "isn't signed in"),
    ],
)
def test_it_says_what_is_missing(
    env: dict[str, str], settings: dict[str, str], problem: str
) -> None:
    with pytest.raises(SettingsError, match=problem) as caught:
        TelegramGroups.from_settings(env | settings)
    assert "abcdef" not in str(caught.value)


def test_picking_none_turns_it_off(service: Service, env: dict[str, str]) -> None:
    Person("+6500000000", "12345", "").set_up(env)
    with pytest.raises(SettingsError, match="No Telegram group is picked"):
        TelegramGroups.from_settings(env)


def test_signing_out_ends_it_there_and_here(service: Service, env: dict[str, str]) -> None:
    picked(env)
    said_: list[str] = []
    TelegramGroups.sign_out(env, said_.append)
    assert isinstance(service.asked[-1], functions.auth.LogOutRequest)
    assert not saved(env).exists()
    TelegramGroups.sign_out(env, said_.append)
    assert said_[-1] == "Telegram wasn't signed in here."


@pytest.mark.parametrize("content", ["{", "{}", '{"session": "1x", "groups": []}'])
def test_a_damaged_sign_in_is_explained_and_can_be_removed(
    env: dict[str, str], content: str
) -> None:
    saved(env).parent.mkdir()
    saved(env).write_text(content)
    with pytest.raises(SettingsError, match="damaged"):
        TelegramGroups.from_settings(env)
    told: list[str] = []
    TelegramGroups.sign_out(env, told.append)
    assert "Devices" in told[0]
    assert not saved(env).exists()


def test_messages_are_read_with_who_wrote_them_and_where(
    service: Service, env: dict[str, str]
) -> None:
    page = types.WebPage(
        id=1,
        url="https://example.com/a",
        display_url="example.com/a",
        hash=0,
        title="SYNTHETIC page",
    )
    service.history[7] = [
        said(4, "SYNTHETIC  one\n\n\x07two "),
        types.MessageService(
            id=3, peer_id=types.PeerChat(7), date=SENT, action=types.MessageActionPinMessage()
        ),
    ]
    service.history[8] = [said(5, chat=BIG, from_id=types.PeerChannel(8))]
    service.history[9] = [said(6, "SYNTHETIC", OPEN, media=types.MessageMediaWebPage(webpage=page))]
    found = {each.id: each for each in follow(service, picked(env)).latest()}
    assert sorted(found) == [4, 5, 6]
    assert found[4].text == "SYNTHETIC one\n\ntwo"
    assert found[4].writer == "SYNTHETIC Writer"
    assert (found[4].link, found[4].seen_at) == (None, None)
    # An admin who writes as the group has no name of their own.
    assert (found[5].writer, found[5].link) == ("", "https://t.me/c/8/5")
    assert found[6].link == "https://t.me/made_up/6"
    assert (found[6].page, found[6].page_title) == ("https://example.com/a", "SYNTHETIC page")


@pytest.mark.parametrize(
    ("words", "entity", "page"),
    [
        ("example.com/b", types.MessageEntityUrl(0, 13), "https://example.com/b"),
        (
            "here",
            types.MessageEntityTextUrl(0, 4, "https://example.com/c"),
            "https://example.com/c",
        ),
        ("here", types.MessageEntityTextUrl(0, 4, "javascript:alert(1)"), None),
        ("here", types.MessageEntityTextUrl(0, 4, "http://example.com"), None),
        ("here", types.MessageEntityTextUrl(0, 4, "https://bank.com@example.com"), None),
        ("here", types.MessageEntityTextUrl(0, 4, "https://[oops"), None),
        ("here", types.MessageEntityBold(0, 4), None),
    ],
)
def test_only_a_safe_link_is_kept(
    service: Service, env: dict[str, str], words: str, entity: Any, page: str | None
) -> None:
    service.history[7] = [said(1, words, entities=[entity])]
    [message] = follow(service, picked(env, "1")).latest()
    assert message.page == page


class Recorder(GroupFeed):
    def __init__(self, open_source: Any) -> None:
        super().__init__(open_source)
        self.seen: list[Any] = []

    def put(self, message: GroupMessage) -> None:
        self.seen.append(message.text)
        super().put(message)

    def remove(self, groups: Collection[int], ids: Collection[int]) -> None:
        self.seen.append((groups, ids))
        super().remove(groups, ids)


def document(*attributes: Any) -> Any:
    file = types.Document(
        id=1,
        access_hash=1,
        file_reference=b"",
        date=SENT,
        mime_type="",
        size=1,
        dc_id=1,
        attributes=list(attributes),
    )
    return types.MessageMediaDocument(document=file)


@pytest.mark.parametrize(
    ("media", "text"),
    [
        (types.MessageMediaPhoto(), "A picture"),
        (document(types.DocumentAttributeFilename("SYNTHETIC.pdf")), "A file: SYNTHETIC.pdf"),
        (document(types.DocumentAttributeVideo(duration=1, w=1, h=1)), "A video"),
        (document(types.DocumentAttributeAudio(duration=1)), "A recording"),
        (document(types.DocumentAttributeAnimated()), None),
    ],
)
def test_something_without_words_says_what_it_is(
    service: Service, env: dict[str, str], media: Any, text: str | None
) -> None:
    service.history[7] = [said(1, "", media=media)]
    found = [each.text for each in follow(service, picked(env, "1")).latest()]
    assert found == ([text] if text else [])


def test_only_picked_groups_get_past_as_messages_arrive(
    service: Service, env: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(module, "_LOOK_EVERY", 0.05)
    source = picked(env, "1,2")
    service.history[7] = [said(1), said(2)]
    entities = {5: WRITER, SMALL_ID: SMALL, BIG_ID: BIG, OPEN_ID: OPEN}
    private = types.Message(
        id=50, peer_id=types.PeerUser(5), message="SYNTHETIC private", date=SENT
    )

    def arrive() -> None:
        client: Any = service.client  # type: ignore[attr-defined]

        async def send() -> None:
            for update in (
                types.UpdateNewMessage(said(3, "SYNTHETIC new"), 1, 1),
                types.UpdateNewMessage(private, 1, 1),
                types.UpdateNewChannelMessage(said(51, "SYNTHETIC not picked", OPEN), 1, 1),
                types.UpdateNewChannelMessage(said(52, "SYNTHETIC big", BIG), 1, 1),
                types.UpdateEditMessage(said(2, "SYNTHETIC changed"), 1, 1),
                types.UpdateDeleteMessages([1], 1, 1),
            ):
                update._entities = entities
                await client._dispatch_update(update)

        service.history[7] = [said(3, "SYNTHETIC new"), said(2, "SYNTHETIC changed")]
        service.history[8] = [said(52, "SYNTHETIC big", BIG)]
        service.task = asyncio.ensure_future(send())  # type: ignore[attr-defined]

    feed = Recorder(lambda: source)
    seen = feed.seen
    looks = iter([lambda: None, arrive])

    def on_history() -> None:
        next(looks, lambda: None)()
        if len(seen) >= 4 and not service.disconnected.done():
            service.disconnected.set_result(None)

    service.on_history = on_history
    source.follow(feed)
    assert seen == ["SYNTHETIC new", "SYNTHETIC big", "SYNTHETIC changed", ([SMALL_ID], [1])]
    assert {each.text for each in feed.latest()} == {
        "SYNTHETIC new",
        "SYNTHETIC big",
        "SYNTHETIC changed",
    }
    assert feed.state == "on"


def test_a_group_that_shuts_the_owner_out_doesnt_stop_the_rest(
    service: Service, env: dict[str, str]
) -> None:
    source = picked(env, "1,2")
    service.failures[functions.messages.GetHistoryRequest] = [errors.ChannelPrivateError(None)]
    service.history[8] = [said(1, chat=BIG)]
    service.on_history = lambda: service.disconnected.set_result(None)
    feed = GroupFeed(lambda: source)
    source.follow(feed)
    assert feed.lost == {"SYNTHETIC small"}
    assert [each.group.id for each in feed.latest()] == [BIG_ID]


@pytest.mark.parametrize(
    ("error", "problem", "final", "wait"),
    [
        (errors.FloodWaitError(None, capture=600), "a break of 10 min", False, 600),
        (errors.AuthKeyUnregisteredError(None), "signed this computer out", True, 0),
        (errors.SessionRevokedError(None), "signed this computer out", True, 0),
        (errors.ApiIdInvalidError(None), "TELEGRAM_APP_HASH", True, 0),
        (ConnectionError("SYNTHETIC secret"), "can't be reached", False, 0),
        (errors.ServerError(None, "SYNTHETIC secret"), "refused", False, 0),
    ],
)
def test_problems_are_put_in_words(
    service: Service,
    env: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    problem: str,
    final: bool,
    wait: float,
) -> None:
    async def at_once(_: float) -> None:
        pass

    source = picked(env, "1")
    monkeypatch.setattr("telethon.client.users.asyncio.sleep", at_once)
    service.failures[functions.updates.GetStateRequest] = [error] * 6
    with pytest.raises(GroupError, match=problem) as caught:
        source.follow(GroupFeed(lambda: source))
    assert (caught.value.final, caught.value.wait) == (final, wait)
    assert "secret" not in str(caught.value)


def test_everything_it_asks_for_is_reading(service: Service, env: dict[str, str]) -> None:
    service.signed_in = False
    source = picked(env)
    assert {type(each) for each in service.asked} <= SIGNING_IN
    service.asked.clear()
    follow(service, source)
    assert service.asked
    assert {type(each) for each in service.asked} <= READING


ME = types.InputPeerSelf()
CHANGES = [
    lambda client: client.send_message(ME, "SYNTHETIC"),
    lambda client: client.send_read_acknowledge(ME, max_id=1),
    lambda client: client.delete_messages(ME, [1]),
    lambda client: client.edit_message(ME, 1, "SYNTHETIC"),
    lambda client: client.forward_messages(ME, [1], ME),
    lambda client: client(functions.channels.JoinChannelRequest(types.InputChannel(8, 88))),
    lambda client: client(functions.channels.LeaveChannelRequest(types.InputChannel(8, 88))),
    lambda client: client(functions.account.UpdateStatusRequest(offline=False)),
    lambda client: client(
        [functions.updates.GetStateRequest(), functions.auth.ResetAuthorizationsRequest()]
    ),
    lambda client: client(functions.InvokeWithoutUpdatesRequest(functions.auth.LogOutRequest())),
]


@pytest.mark.parametrize("allowed", [READING, SIGNING_IN, SIGNING_OUT])
@pytest.mark.parametrize("change", CHANGES)
def test_nothing_can_be_sent_or_changed(
    service: Service, change: Callable[[Any], Any], allowed: frozenset[type]
) -> None:
    async def work() -> None:
        async with module._connected(module._Keys(1, "a"), "", allowed) as client:
            await change(client)

    with pytest.raises(module.NotReading):
        asyncio.run(work())
    assert not [each for each in service.asked if type(each) not in allowed]


def test_the_lists_of_what_is_allowed_only_grow_on_purpose() -> None:
    names = sorted(each.__name__ for each in SIGNING_IN | SIGNING_OUT)
    assert names == [
        "CheckPasswordRequest",
        "GetChannelDifferenceRequest",
        "GetConfigRequest",
        "GetDialogsRequest",
        "GetDifferenceRequest",
        "GetHistoryRequest",
        "GetPasswordRequest",
        "GetStateRequest",
        "GetUsersRequest",
        "LogOutRequest",
        "SendCodeRequest",
        "SignInRequest",
    ]
    assert not {"SignInRequest", "LogOutRequest"} & {each.__name__ for each in READING}


def test_the_saved_sign_in_holds_no_name_or_number_of_the_owner(
    service: Service, env: dict[str, str]
) -> None:
    picked(env, "1")
    content = json.loads(saved(env).read_text())
    assert set(content) == {"session", "groups"}
    assert "6500000000" not in saved(env).read_text()
    assert StringSession(content["session"]).auth_key.key == service.auth_key.key
