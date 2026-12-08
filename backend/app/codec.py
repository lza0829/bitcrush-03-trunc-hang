# -*- coding: utf-8 -*-
"""CrushFrame 编解码：BCF1 + u32be 长度 + 载荷 + u32be CRC32。"""
from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

MAGIC = b"BCF1"


class DecodeError(Exception):
    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(f"{code}: {message}")


@dataclass
class Frame:
    payload: bytes
    crc: int

    @property
    def text(self) -> str:
        try:
            return self.payload.decode("utf-8")
        except UnicodeDecodeError:
            return self.payload.hex()


def encode(payload: bytes) -> bytes:
    return MAGIC + struct.pack(">I", len(payload)) + payload + struct.pack(
        ">I", zlib.crc32(payload) & 0xFFFFFFFF
    )


def decode(buf: bytes) -> Frame:
    if len(buf) < 12:
        raise DecodeError("截断", "帧短于最小长度")
    if buf[:4] != MAGIC:
        raise DecodeError("坏魔数", "魔数不是 BCF1")
    (n,) = struct.unpack(">I", buf[4:8])
    if n > 1_048_576:
        raise DecodeError("长度越界", "声明长度超过 1MiB 上限")
    need = 8 + n + 4
    if len(buf) < need:
        raise DecodeError("截断", f"需要 {need} 字节，实到 {len(buf)}")
    if len(buf) > need:
        raise DecodeError("尾多余", "帧后仍有多余字节")
    payload = buf[8 : 8 + n]
    (crc,) = struct.unpack(">I", buf[8 + n : need])
    expect = zlib.crc32(payload) & 0xFFFFFFFF
    if crc != expect:
        raise DecodeError("坏校验", "CRC 不匹配")
    # 内层嵌套：若载荷以 BCF1 开头则递归校验，越界必须拒识
    if payload.startswith(MAGIC):
        try:
            decode(payload)
        except DecodeError as e:
            raise DecodeError("内层" + e.code, f"内层帧：{e.message}") from e
    return Frame(payload=payload, crc=crc)
