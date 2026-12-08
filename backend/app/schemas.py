"""通用接口契约；模块字段由领域服务持有，不再为每个模块复制一份模型类。"""
from __future__ import annotations

from typing import Any, Generic, TypeVar

from pydantic import BaseModel, Field

T = TypeVar("T")


class PageResult(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int = 1
    size: int = 20


class ActionResult(BaseModel):
    ok: bool
    message: str
    entry: dict[str, Any] | None = None
    # 命中幂等/自然键去重时为 True：返回的是已存在的实际记录，而不是新建。
    deduplicated: bool = False


class EntryPayload(BaseModel):
    values: dict[str, Any] = Field(default_factory=dict)
    remark: str | None = None
    # 客户端生成的登记请求标识：回包丢失后重发同一标识不会重复建档。
    request_id: str | None = None


class ActionPayload(BaseModel):
    action: str
    remark: str | None = None
