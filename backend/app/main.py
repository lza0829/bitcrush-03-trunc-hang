# -*- coding: utf-8 -*-
from __future__ import annotations

import binascii
import csv
import io

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from app.codec import DecodeError, decode, encode
from app.fuzz_runner import list_samples, run_batch
from app.store import STATE, DecodeLog, _now

app = FastAPI(title="畸码", version="0.2.0")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)


class HexIn(BaseModel):
    hex: str = Field(..., description="连续十六进制，可含空格")


class TextIn(BaseModel):
    text: str


def _fmt_bytes(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n / (1024 * 1024):.2f} MB"


@app.get("/api/health")
def health():
    return {"ok": True, "name": "bitcrush", "服务": "畸码"}


@app.get("/api/status")
def status():
    snap = STATE.快照()
    snap["服务名"] = "畸码"
    snap["说明"] = "帧编解码与异常样例试跑"
    return snap


@app.post("/api/encode")
def api_encode(body: TextIn):
    raw = encode(body.text.encode("utf-8"))
    STATE.编码次数 += 1
    return {
        "十六进制": raw.hex(),
        "总字节": len(raw),
        "载荷文本": body.text,
        "提示": "可将十六进制拿到解码页验证",
    }


@app.post("/api/decode")
def api_decode(body: HexIn):
    try:
        raw = binascii.unhexlify(body.hex.replace(" ", "").replace("\n", ""))
    except binascii.Error as e:
        raise HTTPException(400, f"十六进制无法解析：{e}") from e
    try:
        fr = decode(raw)
        STATE.记解码(
            DecodeLog(
                时间=_now(),
                来源="解码页",
                成败="成功",
                说明="字段齐全",
                载荷摘要=fr.text[:80],
                字节数=len(raw),
            )
        )
        return {
            "成功": True,
            "状态文案": "解码成功",
            "载荷文本": fr.text,
            "载荷字节": len(fr.payload),
            "校验码": fr.crc,
            "总字节": len(raw),
        }
    except DecodeError as e:
        STATE.记解码(
            DecodeLog(
                时间=_now(),
                来源="解码页",
                成败="已拒绝",
                说明=f"{e.code}：{e.message}",
                字节数=len(raw),
            )
        )
        return {
            "成功": False,
            "状态文案": "已拒绝识别",
            "类别": e.code,
            "说明": e.message,
            "总字节": len(raw),
        }


@app.get("/api/history")
def api_history():
    return {
        "条数": len(STATE.解码历史),
        "记录": [row.__dict__ for row in list(STATE.解码历史)],
    }


@app.post("/api/history/clear")
def api_history_clear():
    STATE.解码历史.clear()
    return {"ok": True, "说明": "解码历史已清空"}


@app.get("/api/samples")
def api_samples():
    return {"条目": list_samples(), "数量": len(list_samples())}


@app.post("/api/batch/run")
def api_batch_run():
    result = run_batch()
    STATE.最近试跑 = result
    STATE.试跑次数 += 1
    # 可读摘要字段
    result["内存增量可读"] = _fmt_bytes(result["内存增量字节"])
    result["内存峰值可读"] = _fmt_bytes(result["内存峰值字节"])
    return result


@app.get("/api/batch/last")
def api_batch_last():
    if not STATE.最近试跑:
        return {"空": True, "说明": "还没有跑过异常样例试跑"}
    return STATE.最近试跑


@app.post("/api/batch/clear")
def api_batch_clear():
    STATE.清空试跑()
    return {"ok": True, "说明": "最近试跑结果已清空"}


@app.get("/api/batch/export.txt", response_class=PlainTextResponse)
def api_batch_export():
    b = STATE.最近试跑
    if not b:
        return PlainTextResponse("尚无试跑结果可导出。\n", media_type="text/plain; charset=utf-8")
    lines = [
        "畸码 · 异常样例试跑摘要",
        f"样例数：{b['样例数']}",
        f"已拒绝：{b['已拒绝']}",
        f"误判成功：{b['误判成功']}",
        f"进程异常：{b['进程异常']}",
        f"耗时毫秒：{b['耗时毫秒']}",
        f"内存增量：{_fmt_bytes(b['内存增量字节'])}",
        f"整批通过：{'是' if b['整批通过'] else '否'}",
        "",
        "明细：",
    ]
    for row in b.get("明细") or []:
        lines.append(
            f"- {row.get('标题')}｜{row.get('结果')}｜{row.get('原因', '')}"
        )
    return PlainTextResponse("\n".join(lines) + "\n", media_type="text/plain; charset=utf-8")


@app.get("/api/batch/export.csv")
def api_batch_export_csv():
    b = STATE.最近试跑
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["标题", "文件名", "结果", "原因", "类别"])
    if b:
        for row in b.get("明细") or []:
            w.writerow(
                [
                    row.get("标题", ""),
                    row.get("文件名", ""),
                    row.get("结果", ""),
                    row.get("原因", ""),
                    row.get("类别", ""),
                ]
            )
    return PlainTextResponse(
        buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=bitcrush-batch.csv"},
    )


@app.get("/api/limits")
def api_limits():
    return {
        "条目": [
            {
                "名称": "进程异常",
                "要求": "必须为 0",
                "说明": "异常样例试跑时服务进程不得异常退出",
            },
            {
                "名称": "内存增量",
                "要求": "不超过 64 MB",
                "说明": "单次整批试跑内存增量上限",
            },
            {
                "名称": "整批耗时",
                "要求": "不超过 5000 毫秒",
                "说明": "默认内置样例整批耗时上限",
            },
            {
                "名称": "误判成功",
                "要求": "必须为 0",
                "说明": "异常样例不得被当成合法帧",
            },
        ]
    }


@app.post("/api/sample/good")
def api_sample():
    raw = encode("hello-bitcrush".encode("utf-8"))
    fr = decode(raw)
    STATE.合法样例次数 += 1
    STATE.记解码(
        DecodeLog(
            时间=_now(),
            来源="工作台样例",
            成败="成功",
            说明="内置合法样例",
            载荷摘要=fr.text,
            字节数=len(raw),
        )
    )
    return {
        "十六进制": raw.hex(),
        "载荷文本": fr.text,
        "总字节": len(raw),
        "状态文案": "合法样例已生成",
    }
