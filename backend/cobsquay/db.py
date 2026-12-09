"""SQLite 连接与迁移。"""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

DEFAULT_DB = "data/cobsquay.sqlite"


def db_path() -> str:
    return os.environ.get("COBSQUAY_DB", DEFAULT_DB)


def ensure_data_dir(path: str) -> None:
    parent = Path(path).parent
    parent.mkdir(parents=True, exist_ok=True)


def connect() -> sqlite3.Connection:
    path = db_path()
    ensure_data_dir(path)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@contextmanager
def immediate_transaction(timeout: float = 10.0) -> Iterator[sqlite3.Connection]:
    """BEGIN IMMEDIATE：写事务一开始就取 RESERVED 锁，把并发抢写串行化。

    配合 busy_timeout，两个沙箱会话同时抢同一缓冲时，后到者在锁上等待，
    锁释放后其读到的就是已提交的最新裁定，从而保证「同一缓冲只成一笔正式」。
    """
    conn = connect()
    conn.execute(f"PRAGMA busy_timeout={int(timeout * 1000)}")
    try:
        conn.isolation_level = None  # 由我们显式管理 BEGIN/COMMIT
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.execute("COMMIT")
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        raise
    finally:
        conn.close()


def _column_names(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def apply_column_migrations(conn: sqlite3.Connection) -> None:
    """对既有库做幂等加列（新库的 SCHEMA 已含这些列）。"""
    additions = {
        "telemetry_feeds": [("sample_code", "TEXT")],
        "refuse_frames": [("status", "TEXT NOT NULL DEFAULT 'final'"), ("race_id", "TEXT")],
        "lineperf_samples": [
            ("source", "TEXT"),
            ("ref_key", "TEXT"),
            ("side", "TEXT"),
            ("admitted", "INTEGER NOT NULL DEFAULT 1"),
        ],
    }
    for table, cols in additions.items():
        existing = _column_names(conn, table)
        if not existing:
            continue  # 表尚不存在，SCHEMA 建表时已带列
        for name, decl in cols:
            if name not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS frame_versions (
    id INTEGER PRIMARY KEY,
    magic_hex TEXT UNIQUE NOT NULL,
    label TEXT NOT NULL,
    registered INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS berths (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    lane TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry_feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    berth_id INTEGER NOT NULL REFERENCES berths(id),
    hoist_label TEXT NOT NULL,
    raw_hex TEXT NOT NULL,
    payload_preview TEXT NOT NULL,
    stuffed_hex TEXT NOT NULL,
    created_by TEXT NOT NULL,
    sample_code TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sandbox_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_id INTEGER REFERENCES telemetry_feeds(id),
    frame_hex TEXT NOT NULL,
    decode_ok INTEGER NOT NULL,
    slip_error TEXT,
    cobs_error TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS formal_hoist_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_id INTEGER NOT NULL REFERENCES telemetry_feeds(id),
    berth_id INTEGER NOT NULL REFERENCES berths(id),
    hoist_label TEXT NOT NULL,
    sequence_no INTEGER NOT NULL,
    payload_hex TEXT NOT NULL,
    frame_version_id INTEGER REFERENCES frame_versions(id),
    committed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(berth_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS refuse_frames (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    frame_hex TEXT NOT NULL,
    reason_code TEXT NOT NULL,
    reason_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'final',
    race_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lineperf_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    berth_id INTEGER NOT NULL REFERENCES berths(id),
    bps REAL NOT NULL,
    budget_bps REAL NOT NULL,
    stable INTEGER NOT NULL,
    kit_green INTEGER NOT NULL DEFAULT 0,
    source TEXT,
    ref_key TEXT,
    side TEXT,
    admitted INTEGER NOT NULL DEFAULT 1,
    sampled_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hoist_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    actor TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 刀12 · 双沙箱同缓冲争用裁定：一场争用一行 race，两侧各一行 claim，
-- 裁定结论一行 verdict，是正式册 / 拒帧廊 / 线速灯面的同源真相。
CREATE TABLE IF NOT EXISTS contention_races (
    race_id TEXT PRIMARY KEY,
    sample_code TEXT NOT NULL,
    buffer_key TEXT NOT NULL,
    feed_id INTEGER NOT NULL REFERENCES telemetry_feeds(id),
    berth_id INTEGER NOT NULL REFERENCES berths(id),
    hoist_label TEXT NOT NULL,
    baseline_count INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    winner_side TEXT,
    opened_epoch_ms REAL NOT NULL,
    actor TEXT NOT NULL DEFAULT 'quay01',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT
);

CREATE TABLE IF NOT EXISTS contention_claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    race_id TEXT NOT NULL REFERENCES contention_races(race_id),
    side TEXT NOT NULL,
    side_label TEXT NOT NULL,
    session_id TEXT,
    frame_hex TEXT,
    arrival_seq INTEGER NOT NULL,
    arrived_epoch_ms REAL NOT NULL,
    state TEXT NOT NULL DEFAULT 'received',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(race_id, side)
);

CREATE TABLE IF NOT EXISTS contention_verdicts (
    race_id TEXT PRIMARY KEY REFERENCES contention_races(race_id),
    sample_code TEXT NOT NULL,
    buffer_key TEXT NOT NULL,
    rule TEXT NOT NULL DEFAULT 'first_arrival_wins',
    winner_side TEXT NOT NULL,
    loser_side TEXT NOT NULL,
    winner_claim_id INTEGER NOT NULL,
    loser_claim_id INTEGER NOT NULL,
    formal_entry_id INTEGER NOT NULL,
    formal_before INTEGER NOT NULL,
    formal_after INTEGER NOT NULL,
    formal_delta INTEGER NOT NULL,
    refuse_id INTEGER NOT NULL,
    latency_ms REAL NOT NULL,
    latency_budget_ms REAL NOT NULL,
    within_budget INTEGER NOT NULL,
    decided_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_contention_claims_race ON contention_claims(race_id, arrival_seq);
CREATE INDEX IF NOT EXISTS idx_refuse_race ON refuse_frames(race_id);
CREATE INDEX IF NOT EXISTS idx_lineperf_ref_key ON lineperf_samples(ref_key);
"""


def migrate(conn: sqlite3.Connection | None = None) -> None:
    own = conn is None
    if own:
        conn = connect()
    assert conn is not None
    # 先给「旧库已存在」的表补齐新列：否则 SCHEMA 末尾引用新列的 CREATE INDEX
    # 会在旧表上报 no such column（新库此时尚无表，迁移函数自动跳过）。
    apply_column_migrations(conn)
    conn.executescript(SCHEMA)
    # SCHEMA 对旧表是 IF NOT EXISTS 空操作；再跑一次确保列迁移幂等收口。
    apply_column_migrations(conn)
    if own:
        conn.commit()
        conn.close()