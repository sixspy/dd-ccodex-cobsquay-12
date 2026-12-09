"""十五刀注册表：挂载 POST，默认 pending；刀12 已落地双沙箱争用裁定。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from cobsquay import cut_registry
from cobsquay.routes_auth import require_user

router = APIRouter(prefix="/api/cuts", tags=["cuts"])


@router.get("/")
def list_all(_user=Depends(require_user)):
    return {"items": cut_registry.list_cuts()}


@router.post("/{cut_id}/probe")
def probe_cut(cut_id: int, body: dict[str, Any] | None = None, _user=Depends(require_user)):
    # 透传原始载荷：刀12 需要 sample/side/race_id 等字段，Pydantic 窄模型会丢弃它们。
    return cut_registry.run_cut(cut_id, body)
