# -*- coding: utf-8 -*-
"""简单内存账：解码历史、最近试跑、服务计数。"""
from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S")


@dataclass
class DecodeLog:
    时间: str
    来源: str
    成败: str
    说明: str
    载荷摘要: str = ""
    字节数: int = 0


@dataclass
class AppState:
    解码历史: deque = field(default_factory=lambda: deque(maxlen=80))
    最近试跑: dict[str, Any] | None = None
    合法样例次数: int = 0
    解码次数: int = 0
    试跑次数: int = 0
    编码次数: int = 0

    def 记解码(self, row: DecodeLog) -> None:
        self.解码历史.appendleft(row)
        self.解码次数 += 1

    def 清空试跑(self) -> None:
        self.最近试跑 = None

    def 快照(self) -> dict[str, Any]:
        return {
            "合法样例次数": self.合法样例次数,
            "编码次数": self.编码次数,
            "解码次数": self.解码次数,
            "试跑次数": self.试跑次数,
            "历史条数": len(self.解码历史),
            "有最近试跑": self.最近试跑 is not None,
        }


STATE = AppState()
