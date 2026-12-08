import React, { useEffect, useState } from 'react'

const tabs = [
  '工作台',
  '编码页',
  '解码页',
  '样例库',
  '试跑记录',
  '内存与耗时',
  '服务概况',
]

async function api(path, opts) {
  const r = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  if (!r.ok) {
    const t = await r.text()
    throw new Error(t || r.statusText)
  }
  const ct = r.headers.get('content-type') || ''
  if (ct.includes('application/json')) return r.json()
  return r.text()
}

function Badge({ tone, children }) {
  return <span className={`badge ${tone || ''}`}>{children}</span>
}

function GateTable({ gates }) {
  if (!gates) return null
  const rows = Object.entries(gates).map(([name, g]) => ({
    name,
    pass: g.通过,
    detail:
      g.说明 ||
      (g.上限字节 != null
        ? `实际 ${g.实际字节} / 上限 ${g.上限字节}`
        : g.上限毫秒 != null
          ? `实际 ${g.实际毫秒} ms / 上限 ${g.上限毫秒} ms`
          : `实际 ${g.实际} / 上限 ${g.上限}`),
  }))
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>检查项</th>
            <th>结果</th>
            <th>说明</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.pass ? <Badge tone="ok">通过</Badge> : <Badge tone="bad">未过</Badge>}</td>
              <td>{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function App() {
  const [tab, setTab] = useState('工作台')
  const [hex, setHex] = useState('')
  const [plain, setPlain] = useState('hello-bitcrush')
  const [decodeOut, setDecodeOut] = useState(null)
  const [encodeOut, setEncodeOut] = useState(null)
  const [samples, setSamples] = useState([])
  const [batch, setBatch] = useState(null)
  const [history, setHistory] = useState([])
  const [status, setStatus] = useState(null)
  const [limits, setLimits] = useState([])
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function refreshSide() {
    try {
      const [s, h, lim, last] = await Promise.all([
        api('/api/status'),
        api('/api/history'),
        api('/api/limits'),
        api('/api/batch/last'),
      ])
      setStatus(s)
      setHistory(h.记录 || [])
      setLimits(lim.条目 || [])
      if (!last.空) setBatch(last)
    } catch (e) {
      /* 旁路刷新失败不挡主操作 */
    }
  }

  useEffect(() => {
    refreshSide()
    api('/api/samples')
      .then((j) => setSamples(j.条目 || []))
      .catch(() => {})
  }, [])

  async function wrap(fn) {
    setBusy(true)
    setErr('')
    setMsg('')
    try {
      await fn()
      await refreshSide()
    } catch (e) {
      setErr(String(e.message || e))
    } finally {
      setBusy(false)
    }
  }

  function feedGood() {
    return wrap(async () => {
      const j = await api('/api/sample/good', { method: 'POST', body: '{}' })
      setHex(j.十六进制 || '')
      setDecodeOut({
        成功: true,
        状态文案: j.状态文案,
        载荷文本: j.载荷文本,
        总字节: j.总字节,
      })
      setMsg('已放入合法样例，可到解码页查看。')
      setTab('解码页')
    })
  }

  function doEncode() {
    return wrap(async () => {
      const j = await api('/api/encode', {
        method: 'POST',
        body: JSON.stringify({ text: plain }),
      })
      setEncodeOut(j)
      setHex(j.十六进制 || '')
      setMsg('编码完成，十六进制已同步到解码页输入框。')
    })
  }

  function doDecode() {
    return wrap(async () => {
      const j = await api('/api/decode', {
        method: 'POST',
        body: JSON.stringify({ hex }),
      })
      setDecodeOut(j)
      setMsg(j.成功 ? '解码成功。' : '这段数据被拒绝识别。')
    })
  }

  function loadSamples() {
    return wrap(async () => {
      const j = await api('/api/samples')
      setSamples(j.条目 || [])
      setMsg(`样例库共 ${j.数量} 条。`)
    })
  }

  function runBatch() {
    return wrap(async () => {
      const j = await api('/api/batch/run', { method: 'POST', body: '{}' })
      setBatch(j)
      setMsg(j.整批通过 ? '整批试跑通过。' : '整批试跑未全部通过，请看明细。')
      setTab('内存与耗时')
    })
  }

  function clearBatch() {
    return wrap(async () => {
      await api('/api/batch/clear', { method: 'POST', body: '{}' })
      setBatch(null)
      setMsg('已清空最近试跑结果。')
    })
  }

  function clearHistory() {
    return wrap(async () => {
      await api('/api/history/clear', { method: 'POST', body: '{}' })
      setHistory([])
      setMsg('解码历史已清空。')
    })
  }

  return (
    <div className="shell">
      <h1 className="brand">畸码</h1>
      <p className="sub">
        把二进制帧送进来解码。合法帧要读出正确内容；异常帧要明确拒绝，服务不能挂掉，内存和耗时也要落在限额内。
      </p>

      <nav className="nav">
        {tabs.map((t) => (
          <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>

      {err && <p className="bad">{err}</p>}
      {msg && <p className="flash">{msg}</p>}

      {tab === '工作台' && (
        <div className="panel">
          <h2>从这里开始</h2>
          <p className="lead">
            先生成一段合法帧确认解码正常，再对内置异常样例整批试跑。三件事要同时成立：内容对、不崩、限额内。
          </p>
          <div className="row">
            <button className="act" type="button" disabled={busy} onClick={feedGood}>
              生成合法样例
            </button>
            <button className="act ghost" type="button" disabled={busy} onClick={runBatch}>
              跑异常样例整批
            </button>
            <button className="act ghost" type="button" disabled={busy} onClick={loadSamples}>
              刷新样例库
            </button>
          </div>
          <div className="kpi">
            <div>
              <span>合法样例次数</span>
              <b>{status?.合法样例次数 ?? '—'}</b>
            </div>
            <div>
              <span>解码次数</span>
              <b>{status?.解码次数 ?? '—'}</b>
            </div>
            <div>
              <span>整批试跑次数</span>
              <b>{status?.试跑次数 ?? '—'}</b>
            </div>
            <div>
              <span>最近是否有试跑</span>
              <b>{status?.有最近试跑 ? '有' : '无'}</b>
            </div>
          </div>
        </div>
      )}

      {tab === '编码页' && (
        <div className="panel">
          <h2>把文本收成帧</h2>
          <p className="lead">输入一段普通文本，生成可送到解码页验证的十六进制帧。</p>
          <input
            type="text"
            value={plain}
            onChange={(e) => setPlain(e.target.value)}
            placeholder="载荷文本"
          />
          <div className="row">
            <button className="act" type="button" disabled={busy} onClick={doEncode}>
              生成帧
            </button>
          </div>
          {encodeOut && (
            <dl className="dl">
              <dt>载荷文本</dt>
              <dd>{encodeOut.载荷文本}</dd>
              <dt>总字节</dt>
              <dd>{encodeOut.总字节}</dd>
              <dt>十六进制</dt>
              <dd>
                <div className="hex-line">{encodeOut.十六进制}</div>
              </dd>
              <dt>提示</dt>
              <dd>{encodeOut.提示}</dd>
            </dl>
          )}
        </div>
      )}

      {tab === '解码页' && (
        <div className="panel">
          <h2>读一段十六进制</h2>
          <p className="lead">粘贴完整帧的十六进制。成功则显示载荷；失败则显示拒绝原因，不应让服务挂掉。</p>
          <textarea
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            placeholder="例如：42434631…"
          />
          <div className="row">
            <button className="act" type="button" disabled={busy} onClick={doDecode}>
              开始解码
            </button>
            <button className="act ghost" type="button" disabled={busy} onClick={feedGood}>
              填入合法样例
            </button>
          </div>
          {decodeOut && (
            <>
              <p>
                {decodeOut.成功 ? (
                  <Badge tone="ok">{decodeOut.状态文案 || '成功'}</Badge>
                ) : (
                  <Badge tone="bad">{decodeOut.状态文案 || '已拒绝'}</Badge>
                )}
              </p>
              <dl className="dl">
                {decodeOut.成功 ? (
                  <>
                    <dt>载荷文本</dt>
                    <dd>{decodeOut.载荷文本}</dd>
                    <dt>载荷字节</dt>
                    <dd>{decodeOut.载荷字节}</dd>
                    <dt>校验码</dt>
                    <dd>{decodeOut.校验码}</dd>
                    <dt>总字节</dt>
                    <dd>{decodeOut.总字节}</dd>
                  </>
                ) : (
                  <>
                    <dt>类别</dt>
                    <dd>{decodeOut.类别}</dd>
                    <dt>说明</dt>
                    <dd>{decodeOut.说明}</dd>
                    <dt>总字节</dt>
                    <dd>{decodeOut.总字节}</dd>
                  </>
                )}
              </dl>
            </>
          )}
        </div>
      )}

      {tab === '样例库' && (
        <div className="panel">
          <h2>内置异常样例</h2>
          <p className="lead">这些样例用来试跑：应当被拒绝识别，且不能拖垮服务。</p>
          <div className="row">
            <button className="act ghost" type="button" disabled={busy} onClick={loadSamples}>
              刷新列表
            </button>
            <button className="act" type="button" disabled={busy} onClick={runBatch}>
              跑异常样例整批
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>标题</th>
                  <th>说明</th>
                  <th>字节</th>
                  <th>文件</th>
                </tr>
              </thead>
              <tbody>
                {samples.length === 0 && (
                  <tr>
                    <td colSpan={4}>还没有样例，点刷新列表。</td>
                  </tr>
                )}
                {samples.map((s) => (
                  <tr key={s.文件名}>
                    <td>{s.标题}</td>
                    <td>{s.说明}</td>
                    <td>{s.字节数}</td>
                    <td>{s.文件名}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === '试跑记录' && (
        <div className="panel">
          <h2>最近一次整批明细</h2>
          <p className="lead">每条样例的处理结果。异常样例若显示“误判为成功”，整批不算过。</p>
          <div className="row">
            <button className="act" type="button" disabled={busy} onClick={runBatch}>
              重新试跑
            </button>
            <button className="act ghost" type="button" disabled={busy} onClick={clearBatch}>
              清空试跑结果
            </button>
            <a className="act ghost" href="/api/batch/export.txt" style={{ textDecoration: 'none', display: 'inline-block' }}>
              导出文本摘要
            </a>
            <a className="act ghost" href="/api/batch/export.csv" style={{ textDecoration: 'none', display: 'inline-block' }}>
              导出表格
            </a>
          </div>
          {!batch && <p className="lead">还没有试跑结果。</p>}
          {batch && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>样例</th>
                    <th>结果</th>
                    <th>原因</th>
                  </tr>
                </thead>
                <tbody>
                  {(batch.明细 || []).map((row) => (
                    <tr key={row.文件名}>
                      <td>{row.标题}</td>
                      <td>
                        {row.结果 === '已拒绝' ? (
                          <Badge tone="ok">{row.结果}</Badge>
                        ) : (
                          <Badge tone="bad">{row.结果}</Badge>
                        )}
                      </td>
                      <td>{row.原因}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 style={{ marginTop: '1.4rem' }}>解码历史</h2>
          <p className="lead">工作台与解码页留下的近期记录，方便对照。</p>
          <div className="row">
            <button className="act ghost" type="button" disabled={busy} onClick={clearHistory}>
              清空解码历史
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>来源</th>
                  <th>成败</th>
                  <th>说明</th>
                  <th>摘要</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 && (
                  <tr>
                    <td colSpan={5}>暂无历史。</td>
                  </tr>
                )}
                {history.map((h, i) => (
                  <tr key={`${h.时间}-${i}`}>
                    <td>{h.时间}</td>
                    <td>{h.来源}</td>
                    <td>
                      {h.成败 === '成功' ? (
                        <Badge tone="ok">{h.成败}</Badge>
                      ) : (
                        <Badge tone="warn">{h.成败}</Badge>
                      )}
                    </td>
                    <td>{h.说明}</td>
                    <td>{h.载荷摘要 || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === '内存与耗时' && (
        <div className="panel">
          <h2>限额是否守住</h2>
          <p className="lead">
            功能对了还不够：整批试跑时进程不能异常退出，内存增量和耗时也要落在限额内。
          </p>
          <div className="row">
            <button className="act" type="button" disabled={busy} onClick={runBatch}>
              跑异常样例整批
            </button>
          </div>
          {!batch && <p className="lead">请先跑一次整批。</p>}
          {batch && (
            <>
              <div className="kpi">
                <div>
                  <span>已拒绝</span>
                  <b className="ok">{batch.已拒绝}</b>
                </div>
                <div>
                  <span>误判成功</span>
                  <b className={batch.误判成功 ? 'bad' : 'ok'}>{batch.误判成功}</b>
                </div>
                <div>
                  <span>进程异常</span>
                  <b className={batch.进程异常 ? 'bad' : 'ok'}>{batch.进程异常}</b>
                </div>
                <div>
                  <span>耗时</span>
                  <b>{batch.耗时毫秒} ms</b>
                </div>
                <div>
                  <span>内存增量</span>
                  <b>{batch.内存增量可读 || `${batch.内存增量字节} B`}</b>
                </div>
                <div>
                  <span>整批结论</span>
                  <b className={batch.整批通过 ? 'ok' : 'bad'}>
                    {batch.整批通过 ? '通过' : '未过'}
                  </b>
                </div>
              </div>
              <GateTable gates={batch.门槛} />
            </>
          )}

          <h2 style={{ marginTop: '1.4rem' }}>固定限额说明</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>要求</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                {limits.map((l) => (
                  <tr key={l.名称}>
                    <td>{l.名称}</td>
                    <td>{l.要求}</td>
                    <td>{l.说明}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === '服务概况' && (
        <div className="panel">
          <h2>当前服务</h2>
          <p className="lead">计数只作现场对照，不替代整批试跑结论。</p>
          <dl className="dl">
            <dt>服务名</dt>
            <dd>{status?.服务名 || '畸码'}</dd>
            <dt>说明</dt>
            <dd>{status?.说明 || '—'}</dd>
            <dt>合法样例次数</dt>
            <dd>{status?.合法样例次数 ?? '—'}</dd>
            <dt>编码次数</dt>
            <dd>{status?.编码次数 ?? '—'}</dd>
            <dt>解码次数</dt>
            <dd>{status?.解码次数 ?? '—'}</dd>
            <dt>整批试跑次数</dt>
            <dd>{status?.试跑次数 ?? '—'}</dd>
            <dt>解码历史条数</dt>
            <dd>{status?.历史条数 ?? '—'}</dd>
          </dl>
          <div className="row">
            <button className="act ghost" type="button" disabled={busy} onClick={() => wrap(refreshSide)}>
              刷新概况
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
