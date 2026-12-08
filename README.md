# bitcrush · 畸码

系统与底层 · 操作系统/内核 · 畸形字节流解码靶场。

- 前端 http://127.0.0.1:7990
- 接口 http://127.0.0.1:12990

本地冒烟：

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
$env:语料目录 = (Resolve-Path ..\fuzz\corpus).Path
.\.venv\Scripts\uvicorn app.main:app --port 12990
```

另开终端：`cd frontend && npm i && npm run dev`
