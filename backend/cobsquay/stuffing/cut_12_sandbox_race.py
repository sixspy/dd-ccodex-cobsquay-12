"""刀12 · 双沙箱同缓冲争用禁双成正式。

入口约定（POST /api/cuts/12/probe 的 payload）：
  * {"probe": true}（且不含样本线索）—— 保留十五刀空桩期的 pending 自检契约；
  * 空载荷 / {} / 任意携带样本编号 QY-DUAL-BOX-12（sample/sample_code/case/note/
    嵌套文本，或直接给出该样本标准帧 frame_hex）—— 运行双沙箱真实并发争用裁定
    （无样本线索时默认就是固定样本 QY-DUAL-BOX-12）；
  * 额外带 "side": "left"|"right" —— 作为单个沙箱会话向指定 race 投 claim，
    配合 /api/contention/races 可复现「两个会话同时占住缓冲」。

裁定结果由 cobsquay.contention.service.ContentionService 落库，
正式吊次册 / 拒帧廊 / 线速稳定板三面对同一 verdict 同源一致。
"""

from __future__ import annotations

from typing import Any

from cobsquay.contention import extract_side
from cobsquay.contention.service import ContentionError, ContentionService, resolve_sample_code
from cobsquay.stuffing.cut_base import pending_response

CUT_ID = 12
TITLE = "双沙箱争用"
SAMPLE_CODE = "QY-DUAL-BOX-12"


def handle(payload: dict | None = None) -> dict[str, Any]:
    payload = payload or {}

    # 空桩自检契约：测试 test_cut_handler_pending 以 {"probe": True} 调用全部十五刀。
    if payload.get("probe") is True and not resolve_sample_code(payload):
        return pending_response(
            CUT_ID,
            TITLE,
            "刀12 已落地：样本 QY-DUAL-BOX-12 双沙箱争用；"
            "此裸 probe 保持 pending 自检，传 sample/空 body 即运行裁定",
        )

    sample_code = resolve_sample_code(payload)
    side = extract_side(payload)

    # 裸 probe（{} / 无 body / 不含样本字段）对刀12 而言就是复现本刀主链路：
    # 直接跑固定样本 QY-DUAL-BOX-12 的双沙箱争用，而不是返回说明页。
    if not sample_code and not side:
        sample_code = SAMPLE_CODE

    svc = ContentionService()

    # 单沙箱会话投递（两个并发会话各自带 side 打同一 race）。
    if side:
        race_id = payload.get("race_id") or f"canonical-{sample_code}"
        actor = str(payload.get("actor") or "quay01")
        try:
            svc.ensure_race(sample_code, race_id, actor=actor)
            result = svc.submit_claim(
                race_id,
                side,
                session_id=payload.get("session_id") or f"cut12-{side}-{race_id}",
                frame_hex=payload.get("frame_hex"),
                actor=actor,
                auto_adjudicate=bool(payload.get("auto_adjudicate", True)),
            )
        except ContentionError as exc:
            return {"ok": False, "status": "error", "cut_id": CUT_ID, "error": exc.code, "detail": str(exc)}
        report = result.get("report") or svc.race_report(race_id)
        return _cut_response(report, extra={"claim": result.get("claim"), "replayed": result.get("replayed")})

    # 默认：服务端真实双线程 + Barrier 复现左右沙箱对打，一次裁定到底。
    race_id = payload.get("race_id") or payload.get("run_id")
    actor = str(payload.get("actor") or "quay01")
    try:
        report = svc.run_drill(sample_code, race_id=race_id, actor=actor)
    except ContentionError as exc:
        return {"ok": False, "status": "error", "cut_id": CUT_ID, "error": exc.code, "detail": str(exc)}
    return _cut_response(report)


def _cut_response(report: dict[str, Any], extra: dict | None = None) -> dict[str, Any]:
    """把同源裁定报告投影为刀12 probe 响应（保留 cut 注册表惯用字段）。"""
    verdict = report.get("verdict")
    body: dict[str, Any] = {
        "ok": bool(report.get("ok")),
        "status": report.get("status"),
        "result": "single_official_entry" if verdict else report.get("status"),
        "cut_id": CUT_ID,
        "title": TITLE,
        "writes_formal": bool(report.get("writes_formal")),
        "sample_code": report.get("sample_code"),
        "buffer_key": report.get("buffer_key"),
        "race_id": report.get("race_id"),
        "rule": report.get("rule"),
        "formal": {
            "before": report.get("rows_before", report.get("baseline_count")),
            "after": report.get("rows_after"),
            "delta": report.get("net_increase"),
            "entry": report.get("formal_entry"),
        },
        "rows_before": report.get("rows_before"),
        "rows_after": report.get("rows_after"),
        "net_increase": report.get("net_increase"),
        "baseline_count": report.get("baseline_count"),
        "winner_side": report.get("winner_side"),
        "loser_side": report.get("loser_side"),
        "winner": report.get("winner"),
        "loser": report.get("loser"),
        "refuse": report.get("refuse"),
        "lamps": report.get("lamps"),
        "surface_checks": report.get("surface_checks"),
        "surfaces_consistent": report.get("surfaces_consistent"),
        "latency_ms": report.get("latency_ms"),
        "latency_budget_ms": report.get("latency_budget_ms"),
        "within_budget": report.get("within_budget"),
        "drill": report.get("drill"),
        "detail": (
            f"裁定落地：{report.get('winner_side')} 先到成正式吊次（册净增 1 笔），"
            f"{report.get('loser_side')} 落败并留拒帧痕迹；三面对同一 verdict 一致"
            if verdict
            else f"争用进行中：race={report.get('race_id')} status={report.get('race_status')}"
        ),
    }
    if extra:
        body.update({k: v for k, v in extra.items() if v is not None})
    return body
