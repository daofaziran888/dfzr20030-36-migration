"""版本交接恢复台账：记录旧页恢复时使用的资源版本与实际请求，供验收核对。"""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/ops", tags=["版本交接"])

# 进程内台账：验收脚本在两轮结束后读取核对。
RECOVERY_LOG: list[dict[str, Any]] = []


class RecoveryRecord(BaseModel):
    # 发起恢复的标签页原来运行的构建版本（旧版本）。
    from_version: str = Field(min_length=1)
    # 恢复实际完成登记所用的资源版本（旧版本续办或新版本接管）。
    used_version: str = Field(min_length=1)
    module: str = "accident"
    case_no: str = ""
    request_id: str = ""
    # 恢复过程中实际发出的请求（方法 + 路径 + 状态码）。
    requests: list[dict[str, Any]] = Field(default_factory=list)
    # 恢复过程中失败的静态资源请求（URL 列表）。
    static_failures: list[str] = Field(default_factory=list)
    # 失败静态资源中已通过交接恢复的数量；未恢复数 = 两者之差。
    recovered_static_failures: int = 0
    note: str = ""


@router.post("/recovery-log")
def append_recovery_log(record: RecoveryRecord) -> dict[str, Any]:
    item = record.model_dump()
    item["logged_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    RECOVERY_LOG.append(item)
    return {"ok": True, "count": len(RECOVERY_LOG)}


@router.get("/recovery-log")
def list_recovery_log() -> dict[str, Any]:
    return {"items": RECOVERY_LOG, "total": len(RECOVERY_LOG)}
