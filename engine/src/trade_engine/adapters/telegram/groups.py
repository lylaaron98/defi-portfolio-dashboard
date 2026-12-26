"""Reads the Telegram groups the owner picks, signed in as them, on their own computer.

A bot only sees groups it was added to, so this uses the owner's own account. Every request goes
through `_call` below, which refuses anything that isn't on a short list of ways to read. So nothing
here can send, mark as read, join, leave or change a thing, whatever the code around it asks for.

Channels are left out. Telegram wants an app that shows one to show its adverts too.
"""

import asyncio
import json
import logging
import struct
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from itertools import cycle
from typing import Any, ClassVar, Self
from urllib.parse import urlsplit

from telethon import TelegramClient, errors, events, utils
from telethon.sessions import StringSession
from telethon.tl import functions, types

from trade_engine.groups import (
    KEPT_EACH,
    MOST_GROUPS,
    Group,
    GroupError,
    GroupFeed,
    GroupMessage,
    GroupSource,
)
from trade_engine.settings import SettingsError
from trade_engine.sign_ins import save_sign_in, sign_in_file

APP_ID = "TELEGRAM_APP_ID"
APP_HASH = "TELEGRAM_APP_HASH"
_FILE = "telegram-groups"
_HOW = "docs/telegram-groups.md says how."
_AGAIN = "Run `npm run telegram`, in web, to sign in again."

READING = frozenset(
    {
        functions.help.GetConfigRequest,
        functions.users.GetUsersRequest,
        functions.updates.GetStateRequest,
        functions.updates.GetDifferenceRequest,
        functions.updates.GetChannelDifferenceRequest,
        functions.messages.GetDialogsRequest,
        functions.messages.GetHistoryRequest,
    }
)
SIGNING_IN = READING | {
    functions.auth.SendCodeRequest,
    functions.auth.SignInRequest,
    functions.account.GetPasswordRequest,
    functions.auth.CheckPasswordRequest,
}
SIGNING_OUT = frozenset({functions.auth.LogOutRequest})

# Telegram can hold back what's said in a big group, so each is also looked at in turn. That
# shows the connection still works too.
_LOOK_EVERY = 60.0
_LONGEST_ANSWER = 30.0
_TRIES = 3

# What the library writes can name a group, so none of it is shown.
_SILENT = logging.getLogger(f"{__name__}.library")
_SILENT.addHandler(logging.NullHandler())
_SILENT.propagate = False


class NotReading(Exception):
    """Something asked for more than reading."""


class _Client(TelegramClient):  # type: ignore[misc]
    def __init__(self, keys: "_Keys", session: str, allowed: frozenset[type]) -> None:
        self._may = allowed
        super().__init__(
            StringSession(session or None),
            keys.id,
            keys.hash,
            device_model="My computer",
            system_version="1",
            app_version="1",
            base_logger=_SILENT,
            receive_updates=allowed is READING,
            sequential_updates=True,
            flood_sleep_threshold=0,
            raise_last_call_error=True,
        )

    async def _call(self, sender: Any, request: Any, *args: Any, **more: Any) -> Any:
        for each in request if isinstance(request, list | tuple) else [request]:
            if type(each) not in self._may:
                raise NotReading(f"{type(each).__name__} isn't allowed.")
        return await super()._call(sender, request, *args, **more)


@dataclass(frozen=True, slots=True)
class _Keys:
    id: int
    hash: str

    def __repr__(self) -> str:
        return "Keys(hidden)"

    @classmethod
    def load(cls, env: Mapping[str, str]) -> "_Keys":
        id_, hash_ = env.get(APP_ID, "").strip(), env.get(APP_HASH, "").strip()
        if not (id_ or hash_):
            raise SettingsError(f"Telegram isn't set up. {_HOW}")
        if not (id_.isascii() and id_.isdigit() and hash_.isalnum()):
            raise SettingsError(f"Check {APP_ID} and {APP_HASH} in .env. {_HOW}")
        return cls(int(id_), hash_)


@dataclass(frozen=True, slots=True)
class _Picked(Group):
    """`access` is what Telegram wants to see before it shows a big group. Small ones have none."""

    access: int | None

    @property
    def peer(self) -> Any:
        if self.access is None:
            return types.InputPeerChat(-self.id)
        return types.InputPeerChannel(utils.resolve_id(self.id)[0], self.access)


class TelegramGroups(GroupSource):
    name: ClassVar[str] = "Telegram"

    def __init__(self, keys: _Keys, session: str, groups: Sequence[_Picked]) -> None:
        self._keys, self._session = keys, session
        self.groups: Sequence[_Picked] = groups

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        keys = _Keys.load(env)
        session, groups = _load(env)
        if not session:
            raise SettingsError("Telegram isn't signed in. Run `npm run telegram`, in web.")
        if not groups:
            raise SettingsError("No Telegram group is picked. Run `npm run telegram`, in web.")
        return cls(keys, session, groups)

    @classmethod
    def set_up(
        cls,
        env: Mapping[str, str],
        ask: Callable[[str], str],
        ask_hidden: Callable[[str], str],
        say: Callable[[str], None],
    ) -> None:
        keys = _Keys.load(env)
        session, before = _load(env)

        async def work() -> None:
            known = session if session and await _still_works(keys, session) else ""
            async with _connected(keys, known, SIGNING_IN) as client:
                if not known:
                    await _sign_in(client, ask, ask_hidden, say)
                    # Whoever signs in now may be someone else, with other groups.
                    _save(env, client.session.save(), ())
                picked = await _pick(client, before, ask, say)
                _save(env, client.session.save(), picked)
            if picked:
                say("Saved. If the app is open, stop it and start `npm run local` again.")
            else:
                say("No group is picked, so none will show.")

        _run(work())

    @classmethod
    def sign_out(cls, env: Mapping[str, str], say: Callable[[str], None]) -> None:
        file = sign_in_file(env, _FILE)
        if not file.exists():
            say("Telegram wasn't signed in here.")
            return

        async def work(session: str) -> None:
            async with _connected(_Keys.load(env), session, SIGNING_OUT) as client:
                await client(functions.auth.LogOutRequest())

        try:
            _run(work(_load(env)[0]))
        except (GroupError, SettingsError):
            say("Telegram couldn't be told. End it in Telegram, under Settings, Devices.")
        file.unlink(missing_ok=True)
        say("Signed out, and the sign-in on this computer is deleted.")

    def follow(self, feed: GroupFeed) -> None:
        _run(self._follow(feed))

    async def _follow(self, feed: GroupFeed) -> None:
        picked = {group.id: group for group in self.groups}
        small = [group.id for group in self.groups if group.access is None]

        # Telegram sends a signed-in app everything that's new. Only a picked group's gets past.
        async def arrived(event: Any) -> None:
            if message := _read(event.message, picked.get(event.chat_id)):
                feed.put(message)

        async def changed(event: Any) -> None:
            if message := _read(event.message, picked.get(event.chat_id)):
                feed.change(message)

        async def deleted(event: Any) -> None:
            # Small groups share their numbers, and Telegram doesn't say which one it was.
            groups = small if event.chat_id is None else [event.chat_id]
            feed.remove([each for each in groups if each in picked], event.deleted_ids)

        async with _connected(self._keys, self._session, READING) as client:
            client.add_event_handler(arrived, events.NewMessage())
            client.add_event_handler(changed, events.MessageEdited())
            client.add_event_handler(deleted, events.MessageDeleted())
            await client(functions.updates.GetStateRequest())
            for group in self.groups:
                await _look(client, group, feed)
            feed.working()
            ended = client.disconnected
            for group in cycle(self.groups):
                done, _ = await asyncio.wait({ended}, timeout=_LOOK_EVERY)
                if done:
                    return
                await _look(client, group, feed)


async def _look(client: _Client, group: _Picked, feed: GroupFeed) -> None:
    request = functions.messages.GetHistoryRequest(
        peer=group.peer,
        offset_id=0,
        offset_date=None,
        add_offset=0,
        limit=KEPT_EACH,
        max_id=0,
        min_id=0,
        hash=0,
    )
    try:
        answer = await asyncio.wait_for(client(request), _LONGEST_ANSWER)
    except (errors.ForbiddenError, errors.BadRequestError):
        feed.lose(group)
        return
    people = {utils.get_peer_id(each): each for each in [*answer.users, *answer.chats]}
    found = []
    for message in answer.messages:
        if isinstance(message, types.Message):
            message._finish_init(client, people, None)
            found.append(_read(message, group))
    feed.fill(group, [each for each in found if each])


def _read(message: Any, group: Group | None) -> GroupMessage | None:
    """None for one from anywhere else, or without anything to read, such as a sticker."""
    if group is None or not isinstance(message, types.Message):
        return None
    text = _tidy(message.message) or _describe(message.media)
    if not text:
        return None
    writer = message.sender
    # An admin can write as the group itself.
    named = writer is not None and message.sender_id != group.id
    page, title = _page(message)
    return GroupMessage(
        group=Group(group.id, group.name),
        id=message.id,
        writer=_tidy(utils.get_display_name(writer)) if named else "",
        text=text,
        sent_at=min(message.date, datetime.now(UTC)),
        link=_address(message),
        page=page,
        page_title=title,
    )


def _describe(media: Any) -> str:
    match media:
        case types.MessageMediaPhoto():
            return "A picture"
        case types.MessageMediaPoll():
            return f"A poll: {_tidy(media.poll.question.text)}"
        case types.MessageMediaDocument(document=types.Document(attributes=attributes)):
            kinds = {type(each) for each in attributes}
            if kinds & {types.DocumentAttributeSticker, types.DocumentAttributeAnimated}:
                return ""
            if types.DocumentAttributeVideo in kinds:
                return "A video"
            if types.DocumentAttributeAudio in kinds:
                return "A recording"
            names = [getattr(each, "file_name", "") for each in attributes]
            return f"A file: {_tidy(''.join(names))}" if any(names) else "A file"
    return ""


def _address(message: Any) -> str | None:
    """Telegram only has addresses for messages in big groups."""
    if not isinstance(message.peer_id, types.PeerChannel):
        return None
    username = getattr(message.chat, "username", None)
    return f"https://t.me/{username or f'c/{message.peer_id.channel_id}'}/{message.id}"


def _page(message: Any) -> tuple[str | None, str]:
    """The page it links to, and its title if Telegram has one."""
    if isinstance(message.media, types.MessageMediaWebPage) and isinstance(
        message.media.webpage, types.WebPage
    ):
        page = message.media.webpage
        if address := _safe(page.url):
            return address, _tidy(page.title or "")
    for entity, words in message.get_entities_text():
        if isinstance(entity, types.MessageEntityTextUrl):
            words = entity.url
        elif not isinstance(entity, types.MessageEntityUrl):
            continue
        if address := _safe(words if "://" in words else f"https://{words}"):
            return address, ""
    return None, ""


def _safe(address: str) -> str | None:
    """A link of any other kind could run code when it's clicked."""
    try:
        parts = urlsplit(address)
        fine = parts.scheme == "https" and "." in (parts.hostname or "") and not parts.username
    except ValueError:
        return None
    return address if fine and address.isprintable() and " " not in address else None


def _tidy(text: str) -> str:
    """Plain text that keeps its lines."""
    lines = ("".join(c if c.isprintable() else " " for c in line) for line in text.splitlines())
    return "\n".join(" ".join(line.split()) for line in lines).strip()


async def _still_works(keys: _Keys, session: str) -> bool:
    try:
        async with _connected(keys, session, SIGNING_IN) as client:
            await client(functions.updates.GetStateRequest())
    except (errors.UnauthorizedError, errors.AuthKeyError):
        return False
    return True


async def _sign_in(
    client: _Client,
    ask: Callable[[str], str],
    ask_hidden: Callable[[str], str],
    say: Callable[[str], None],
) -> None:
    say("This signs in to Telegram as you, on this computer only. It can read, and nothing else.")
    say("Type the code here and nowhere else. Nobody else ever needs it.")
    phone = ask("Your phone number, with its country code, such as +65: ")
    if not phone:
        raise GroupError("Stopped. Nothing was saved.")
    await client.send_code_request(phone)
    say("Telegram has sent a code to your Telegram app.")

    def hidden(what: str) -> str:
        # The library takes an empty answer for a request to start again.
        return ask_hidden(f"{what} (it stays hidden as you type): ").strip() or "0"

    async def until_right(
        try_one: Callable[[], Awaitable[Any]], wrong: type[Exception], again: str
    ) -> None:
        for _ in range(_TRIES):
            try:
                await try_one()
                return
            except wrong:
                say(again)
        raise GroupError("That didn't match three times. Wait a while, then start again.")

    try:
        await until_right(
            lambda: client.sign_in(phone, code=hidden("The code")),
            errors.PhoneCodeInvalidError,
            "That isn't the code.",
        )
    except errors.SessionPasswordNeededError:
        await until_right(
            lambda: client.sign_in(phone=phone, password=hidden("Your Telegram password")),
            errors.PasswordHashInvalidError,
            "That isn't the password.",
        )
    say("Signed in.")


async def _pick(
    client: _Client,
    before: Sequence[_Picked],
    ask: Callable[[str], str],
    say: Callable[[str], None],
) -> Sequence[_Picked]:
    groups, channels = await _groups(client)
    if channels:
        say("These are channels. They can't be shown, as Telegram wants its adverts beside them:")
        for name in channels:
            say(f"      {name}")
    if not groups:
        say("You aren't in any groups.")
        return ()
    say("Your groups. A star marks what's picked now:")
    now = {group.id for group in before}
    for number, group in enumerate(groups, start=1):
        say(f"  {'*' if group.id in now else ' '} {number:>3}  {group.name}")
    for _ in range(_TRIES):
        answer = ask(f"Which to show, such as 1,3 (up to {MOST_GROUPS}, or nothing for none): ")
        numbers = answer.replace(",", " ").split()
        if all(each.isascii() and each.isdigit() for each in numbers):
            chosen = sorted({int(each) for each in numbers})
            if len(chosen) <= MOST_GROUPS and all(1 <= each <= len(groups) for each in chosen):
                return [groups[each - 1] for each in chosen]
        say("Use numbers from the list, with commas between them.")
    raise GroupError("Nothing was changed.")


async def _groups(client: _Client) -> tuple[list[_Picked], list[str]]:
    """The groups the owner is in, and the names of the channels."""
    groups, channels = [], []
    async for dialog in client.iter_dialogs(ignore_migrated=True):
        chat = dialog.entity
        if isinstance(chat, types.Chat | types.Channel) and not chat.left:
            big = isinstance(chat, types.Channel)
            if big and not chat.megagroup:
                channels.append(_name(chat))
            elif big or not chat.deactivated:
                access = chat.access_hash if big else None
                groups.append(_Picked(utils.get_peer_id(chat), _name(chat), access))
    return groups, channels


def _name(chat: Any) -> str:
    return " ".join(_tidy(chat.title).split()) or "A group without a name"


@asynccontextmanager
async def _connected(keys: _Keys, session: str, allowed: frozenset[type]) -> AsyncIterator[_Client]:
    client = _Client(keys, session, allowed)
    try:
        await client.connect()
        yield client
    finally:
        await client.disconnect()


def _run(work: Any) -> None:
    """Do it, or say what went wrong. Telegram's errors can repeat what was sent, so none shows."""
    try:
        asyncio.run(work)
    except errors.FloodError as error:
        wait = float(getattr(error, "seconds", 0) or 60)
        minutes = max(1, round(wait / 60))
        raise GroupError(f"Telegram asked for a break of {minutes} min.", wait=wait) from None
    except (errors.UnauthorizedError, errors.AuthKeyError):
        raise GroupError(f"Telegram has signed this computer out. {_AGAIN}", final=True) from None
    except (errors.ApiIdInvalidError, errors.ApiIdPublishedFloodError):
        problem = f"Telegram refused {APP_ID} and {APP_HASH}. Check them in .env."
        raise GroupError(problem, final=True) from None
    except errors.PhoneNumberInvalidError:
        raise GroupError("Telegram doesn't know that phone number.") from None
    except errors.PhoneCodeExpiredError:
        raise GroupError("That code is too old. Start again for a new one.") from None
    except errors.RPCError as error:
        raise GroupError(f"Telegram refused ({type(error).__name__}).") from None
    except (OSError, TimeoutError) as error:
        raise GroupError(f"Telegram can't be reached ({type(error).__name__}).") from None


def _load(env: Mapping[str, str]) -> tuple[str, Sequence[_Picked]]:
    try:
        saved = json.loads(sign_in_file(env, _FILE).read_text(encoding="utf-8"))
        groups = [
            _Picked(int(each["id"]), str(each["name"]), each["access"]) for each in saved["groups"]
        ]
        session = str(saved["session"])
        StringSession(session)
    except FileNotFoundError:
        return "", ()
    except (ValueError, KeyError, TypeError, struct.error):
        raise SettingsError(
            "The saved Telegram sign-in is damaged. Run `npm run telegram:out`, then"
            " `npm run telegram`, in web."
        ) from None
    return session, groups


def _save(env: Mapping[str, str], session: str, groups: Sequence[_Picked]) -> None:
    content = {"session": session, "groups": [asdict(group) for group in groups]}
    save_sign_in(sign_in_file(env, _FILE), content)
