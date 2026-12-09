# cobsquay 十五刀（填充帧 · 仅 stuffing 线）

默认行为：`POST /api/cuts/{id}/probe` 返回 `pending`，不写正式吊次册。

| 刀号 | 切口 | 说明 |
| --- | --- | --- |
| 1 | END缺失 | END 字节缺失禁出正式吊次 |
| 2 | ESC半截 | ESC 半截禁推进填充游标 |
| 3 | 双END空帧 | 双 END 空帧禁计有效吊次 |
| 4 | 填充回绕 | 填充回绕声称禁并入确认窗 |
| 5 | 内嵌END未转义 | 载荷内嵌 END 未转义禁吞并 |
| 6 | COBS码点越界 | COBS 码点越界禁解析 |
| 7 | 帧尾垃圾 | 帧尾垃圾禁并入正式册 |
| 8 | 交错ESC双写 | 交错 ESC 序列禁双写正式区 |
| 9 | 版本未登记 | 版本未登记禁升册 |
| 10 | 填充长度谎称 | 填充长度谎称禁跳游标 |
| 11 | 断在ESC边界 | 断在 ESC 边界禁半转义入册 |
| 12 | 双沙箱争用 | 双沙箱争用禁双成正式 |
| 13 | 吊次日志半写恢复 | 吊次日志半写恢复禁丢已确认序 |
| 14 | 线速预算越阈齐套绿 | 线速预算越阈禁标齐套绿 |
| 15 | 拒帧廊混读假绿 | 拒帧廊混读假绿 |

## 刀12 落地说明（cobsquay-12 · 样本 QY-DUAL-BOX-12）

主链路：**双沙箱争用禁双成正式**。实现位于 `backend/cobsquay/contention/`，
入口仍为 `POST /api/cuts/12/probe`（注册表约定不变；裸 `{"probe": true}` 保留 pending 自检；
空 body / `{}` 或任意携带 `QY-DUAL-BOX-12` 线索的载荷都运行本样本裁定）。

- 样本：`fixtures/contention_samples.json` 的 `QY-DUAL-BOX-12`，缓冲为
  `HOIST-BETA::QY-DUAL-BOX-12`（feed #112 / 泊位 B-B1 乙一泊位），开抢前册面行数记入
  `contention_races.baseline_count`。
- 裁定核心：`ContentionService` 用 `BEGIN IMMEDIATE` + `busy_timeout` 把并发 claim 串行化，
  服务器到达序 `arrival_seq` 决定先到者；裁定在**单个事务**内完成
  「正式册仅一笔 + 拒帧廊痕迹定稿 + 线速灯标记 + verdict」。
- 甲路径（结局账）：一场争用 `formal_hoist_entries` 净增恰为 1（`contention_verdicts.formal_delta=1`），
  落败侧写 `refuse_frames`（reason_code=`sandbox_contention_lost`）。
- 乙路径（时序）：第二位到达者先在独立事务写 `refuse_frames.status='draft'` 草稿
  （`contention_races.status='draft_logged'`），此时正式册行数不变；
  `adjudicate` 落地后草稿同一条记录定稿为 `adjudicated`，只承认 `arrival_seq=1` 一路。
- 当班选定不许改口：`contention_verdicts.race_id` 主键 + claim `UNIQUE(race_id,side)`，
  重复演练/重复 claim/重复裁定一律回放同一结论，不新增正式行。
- 三面同源：争用裁定面（cut12 响应 / `/api/contention/state`）、正式吊次册
  （`/api/hoist/formal`）、拒帧廊（`/api/refuse/list`）、线速稳定板灯组
  （`/api/lineperf/board` 的 `contention_lamps` 与 `source='contention_cut12'` 采样行）
  全部从同一 verdict 派生；`surface_checks` 五项全 true 才报 `surfaces_consistent`。
- 第二轴：落册延迟 = 首条 claim 到达 → 裁定提交，预算 `latency_budget_ms=2000`，
  实测通常 < 100ms；响应与页面均带 `within_budget`。
- 主链路加固：`HoistService.commit_formal` 捕获并发升册的 `UNIQUE(berth_id,sequence_no)`
  冲突，落败会话改为结构化 `contention_lost` 响应并留拒痕，不再抛未处理 500。

复现与验证（必须真实运行，不得只看源码）：

```bash
PYTHONPATH=backend .venv/bin/pytest -q                      # 含 tests/test_cut_12_dual_box.py（真实并发）
COBSQUAY_DB=/tmp/cobs12.sqlite PYTHONPATH=backend \
  .venv/bin/uvicorn cobsquay.app:app --port 14811
.venv/bin/python scripts/verify_cut12_live.py \
  http://127.0.0.1:14811 /tmp/cobsquay12-live-result.json # 30 项真实 HTTP 检查
```

页面：登录、吊次遥测投喂（#112 样本徽标）、正式吊次册（刀12 裁定面板 + 胜出行徽标）、
拒帧廊（草稿/已裁定状态列）、线速稳定板（双沙箱争用灯组，只一路绿）、填充帧沙箱（刀12 按钮）。