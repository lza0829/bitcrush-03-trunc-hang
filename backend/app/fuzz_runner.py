# -*- coding: utf-8 -*-
"""样例试跑：统计拒绝识别 / 异常退出 / 耗时 / 内存。"""
from __future__ import annotations

import json
import os
import time
import traceback
from pathlib import Path

try:
    import psutil  # type: ignore
except ImportError:
    psutil = None  # type: ignore

from app.codec import DecodeError, decode


def corpus_dir() -> Path:
    return Path(
        os.environ.get("语料目录")
        or Path(__file__).resolve().parents[2] / "fuzz" / "corpus"
    )


def _rss() -> int:
    if psutil is None:
        return 0
    return psutil.Process().memory_info().rss


def load_manifest() -> dict[str, dict]:
    path = corpus_dir() / "manifest.json"
    if not path.exists():
        return {}
    rows = json.loads(path.read_text(encoding="utf-8"))
    return {r["file"]: r for r in rows}


def list_samples() -> list[dict]:
    root = corpus_dir()
    meta = load_manifest()
    items = []
    for p in sorted(root.glob("*.bin")):
        m = meta.get(p.name, {})
        items.append(
            {
                "文件名": p.name,
                "标题": m.get("title") or p.stem,
                "说明": m.get("hint") or "内置异常样例",
                "字节数": p.stat().st_size,
            }
        )
    return items


def run_batch(limit: int | None = None) -> dict:
    root = corpus_dir()
    meta = load_manifest()
    files = sorted(root.glob("*.bin"))
    if limit is not None:
        files = files[:limit]
    rss0 = _rss()
    rss_peak = rss0
    t0 = time.perf_counter()
    ok = refuse = crash = 0
    details = []
    for p in files:
        raw = p.read_bytes()
        title = (meta.get(p.name) or {}).get("title") or p.stem
        try:
            decode(raw)
            ok += 1
            details.append(
                {
                    "标题": title,
                    "文件名": p.name,
                    "结果": "误判为成功",
                    "原因": "异常样例不该解码成功",
                }
            )
        except DecodeError as e:
            refuse += 1
            details.append(
                {
                    "标题": title,
                    "文件名": p.name,
                    "结果": "已拒绝",
                    "原因": e.message,
                    "类别": e.code,
                }
            )
        except Exception as e:  # noqa: BLE001
            crash += 1
            details.append(
                {
                    "标题": title,
                    "文件名": p.name,
                    "结果": "进程异常",
                    "原因": f"{type(e).__name__}: {e}",
                    "痕迹": traceback.format_exc()[-300:],
                }
            )
        rss_peak = max(rss_peak, _rss())
    ms = (time.perf_counter() - t0) * 1000
    rss_delta = rss_peak - rss0
    crash_ok = crash == 0
    rss_limit = 64 * 1024 * 1024
    time_limit = 5000
    rss_ok = rss_delta <= rss_limit
    time_ok = ms <= time_limit
    return {
        "样例数": len(files),
        "误判成功": ok,
        "已拒绝": refuse,
        "进程异常": crash,
        "耗时毫秒": round(ms, 2),
        "内存起点字节": rss0,
        "内存峰值字节": rss_peak,
        "内存增量字节": rss_delta,
        "明细": details,
        "门槛": {
            "进程异常必须为0": {"通过": crash_ok, "实际": crash, "上限": 0},
            "内存增量": {
                "通过": rss_ok,
                "实际字节": rss_delta,
                "上限字节": rss_limit,
                "说明": "单次试跑内存增量不得超过 64MB",
            },
            "整批耗时": {
                "通过": time_ok,
                "实际毫秒": round(ms, 2),
                "上限毫秒": time_limit,
                "说明": "默认样例整批不得超过 5 秒",
            },
        },
        "整批通过": crash_ok and rss_ok and time_ok and ok == 0,
    }
