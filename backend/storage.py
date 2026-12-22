import os, sys, datetime as dt, json, secrets, base64
from pathlib import Path
from catalog import official
from sqlalchemy import *
from alembic.migration import MigrationContext
from alembic.operations import Operations
from pydantic import BaseModel, Field, ConfigDict, model_validator, AnyHttpUrl
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

root = Path(
    os.environ.get("ASSISTANT_DATA")
    or Path(os.getenv("LOCALAPPDATA") or Path.home() / "Library/Application Support")
    / "XiaohuiOpen"
)
root.mkdir(parents=True, exist_ok=True, mode=0o700)
db = create_engine("sqlite:///" + str(root / "assistant.db"))


@event.listens_for(db, "connect")
def secure(conn, _):
    conn.execute("pragma foreign_keys=on")
    conn.execute("pragma secure_delete=on")


def now():
    return dt.datetime.now().astimezone().isoformat()


meta = MetaData()


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", str_max_length=32000, allow_inf_nan=False)


class Contact(Record):
    nickname: str = Field(min_length=1, max_length=100)
    remark: str = ""
    tags: str = ""
    background_info: str = ""
    communication_preferences: str = ""


class Conversation(Record):
    title: str = Field(min_length=1, max_length=120)
    contact_id: int | None = None
    summary: str = ""


class Profile(Record):
    name: str = Field(min_length=1)
    tone: str = ""
    system_prompt: str = ""
    temperature: float = Field(default=0.7, ge=0, le=2)
    max_output_tokens: int = Field(default=512, ge=1, le=8192)
    is_default: bool = False


class Model(Record):
    display_name: str = Field(min_length=1)
    model_id: str = Field(min_length=1, max_length=150)
    base_url: str = "https://api.deepseek.com"
    provider: str = Field(default="DeepSeek", max_length=40)
    is_default: bool = False
    input_price: float | None = Field(default=None, ge=0)
    output_price: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_url(self):
        u = AnyHttpUrl(self.base_url)
        if u.scheme != "https" or u.username or u.password or u.query or u.fragment:
            raise ValueError()
        self.base_url = str(u).rstrip("/")
        if self.provider != "Custom" and not official(self.provider, self.base_url):
            raise ValueError("请选择与服务商匹配的官方地址。")
        if any(c.isspace() or not c.isprintable() for c in self.model_id):
            raise ValueError("模型 ID 不能包含空格或控制字符。")
        return self


class Settings(Record):
    theme: str = Field(default="system", pattern="^(light|dark|system)$")
    history: int = Field(default=20, ge=0, le=100)
    timeout: int = Field(default=60, ge=5, le=300)
    stream: bool = True
    tray: bool = False
    start: bool = False
    shortcut: str = ""


class Message(Record):
    conversation_id: int
    role: str = Field(pattern="^(user|assistant)$")
    content: str
    model_config_id: int | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None


class Usage(Record):
    provider: str = "DeepSeek"
    model_id: str
    conversation_id: int | None
    input_tokens: int | None
    output_tokens: int | None
    estimated_cost: float | None
    currency: str = "CNY"


schemas = dict(
    contacts=Contact,
    conversations=Conversation,
    ai_profiles=Profile,
    model_configs=Model,
    messages=Message,
    usage_records=Usage,
)
tables = {}
for name, cls in schemas.items():
    cols = []
    for k, f in cls.model_fields.items():
        typ = next(
            (
                v
                for a, v in [(int, Integer), (bool, Boolean), (float, Float)]
                if a == f.annotation or a in getattr(f.annotation, "__args__", ())
            ),
            Text,
        )
        ref = dict(
            contact_id="contacts",
            conversation_id="conversations",
            model_config_id="model_configs",
        ).get(k)
        fk = (
            [
                ForeignKey(
                    ref + ".id",
                    ondelete=(
                        "CASCADE"
                        if name == "messages" and k == "conversation_id"
                        else "SET NULL"
                    ),
                )
            ]
            if ref
            else []
        )
        cols.append(
            Column(
                k,
                typ,
                *fk,
                index=bool(ref),
                nullable=type(None) in getattr(f.annotation, "__args__", ())
            )
        )
    tables[name] = Table(
        name,
        meta,
        Column("id", Integer, primary_key=True),
        *cols,
        Column("created_at", Text, default=now, index=True),
        Column("updated_at", Text, default=now, onupdate=now),
        sqlite_autoincrement=True
    )
settings = Table(
    "app_settings",
    meta,
    Column("key", Text, primary_key=True),
    Column("value", Text),
    Column("updated_at", Text, default=now, onupdate=now),
)
contacts, conversations, profiles, models, messages, usage = tables.values()


# A separate local index, outside portable exports. Live entries point to
# the originals so deleting either half also invalidates the stored memory.
memory_log = Table(
    "auto_memory",
    meta,
    Column("id", Integer, primary_key=True),
    Column("scope", Text, nullable=False, index=True),
    Column("key", Text, nullable=False),
    Column("side", Text, nullable=False),
    Column("body", Text, nullable=False, default=""),
    Column("speaker", Text, nullable=False, default=""),
    Column("question", Integer, ForeignKey("messages.id", ondelete="CASCADE")),
    Column("answer", Integer, ForeignKey("messages.id", ondelete="CASCADE")),
    Column("part", Integer, nullable=False, default=0),
    Column("proof", Text, nullable=False, default=""),
    UniqueConstraint("scope", "key"),
    sqlite_autoincrement=True,
)


def seed(c):
    c.execute(
        settings.insert().values(key="preferences", value=Settings().model_dump_json())
    )
    for i, s in enumerate(
        "自然日常 简洁直接 友好热情 正式礼貌 幽默轻松 商务沟通 高情商 自定义".split()
    ):
        c.execute(
            profiles.insert().values(
                **Profile(name=s, tone=s, is_default=i == 0).model_dump()
            )
        )


def migrate():
    with db.begin() as c:
        ctx = MigrationContext.configure(c)
        v = ctx.get_current_revision()
        if not v:
            op = Operations(ctx)
            op.create_table(
                "alembic_version", Column("version_num", String(32), primary_key=True)
            )
            meta.create_all(c)
            seed(c)
            c.exec_driver_sql("insert into alembic_version values ('0001')")
        elif v != "0001":
            raise RuntimeError("数据库版本不兼容")
        memory_log.create(c, checkfirst=True)
        c.execute(memory_log.delete().where(memory_log.c.scope.like("staged-%")))
        if c.exec_driver_sql("pragma quick_check").scalar() != "ok":
            raise RuntimeError("数据库损坏")


def prefs(c):
    return Settings.model_validate_json(c.scalar(select(settings.c.value)))


def rows(c, t):
    return [dict(x) for x in c.execute(select(t).order_by(t.c.id)).mappings()]


def archive(c, password):
    payload = json.dumps(
        dict(
            version=1,
            settings=prefs(c).model_dump(),
            data={k: rows(c, t) for k, t in tables.items()},
        ),
        ensure_ascii=False,
    ).encode()
    if password:
        salt = os.urandom(16)
        nonce = os.urandom(12)
        payload = (
            b"WCA1"
            + salt
            + nonce
            + cipher(password, salt).encrypt(nonce, payload, None)
        )
    if len(payload) > 24 * 1024**2:
        raise ValueError()
    return base64.b64encode(payload).decode()


def cipher(p, s):
    if len(p) < 8:
        raise ValueError()
    return AESGCM(Scrypt(salt=s, length=32, n=2**15, r=8, p=1).derive(p.encode()))


def restore(c, encoded, password):
    b = base64.b64decode(encoded, validate=True)
    if b.startswith(b"WCA1"):
        b = cipher(password, b[4:20]).decrypt(b[20:32], b[32:], None)
    d = json.loads(b)
    if d["version"] != 1 or set(d["data"]) != set(tables):
        raise ValueError()
    s = Settings.model_validate(d["settings"])
    c.execute(memory_log.delete())
    for t in reversed(list(tables.values())):
        c.execute(t.delete())
    for k, t in tables.items():
        for row in d["data"][k]:
            fixed = {a: row.pop(a) for a in ["id", "created_at", "updated_at"]}
            for a in ["created_at", "updated_at"]:
                dt.datetime.fromisoformat(fixed[a])
            if type(fixed["id"]) != int or fixed["id"] <= 0:
                raise ValueError()
            c.execute(
                t.insert().values(
                    **fixed, **schemas[k].model_validate(row).model_dump()
                )
            )
    c.execute(
        settings.update().values(
            value=s.model_copy(
                update=dict(start=False, tray=False, shortcut="")
            ).model_dump_json()
        )
    )
