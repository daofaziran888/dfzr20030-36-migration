"""事故登记领域服务：字段、状态和动作来自业务配置，数据处理骨架由基类复用。"""
from __future__ import annotations

from typing import Any

from app.services.base import BaseModuleService
from app.store import store


class AccidentService(BaseModuleService):
    MODULE = "accident"
    ENTITY = "事故案件"
    OPERATION_TERM = "提交确认"
    ACTION_HOLD = None
    LIST_FIELDS = ["案件编号", "发生时间", "发生地点", "路面状况", "事故类型", "报案人", "登记员"]
    REQUIRED_FIELDS = ["案件编号", "发生时间", "发生地点"]
    STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
    ACTION_RULES = {"提交确认": "待确认", "提交事故案件": "已确认", "撤回记录": "已撤回"}
    NEGATIVE_ACTIONS = ["撤回记录"]

    def _create_entry(self, values: dict[str, Any]):
        # 案件编号是事故登记的自然键：同一编号重复登记（例如回包丢失后重发）
        # 必须返回已存在的实际记录，保证按编号查询永远只有一条。
        case_no = str(values.get("案件编号") or "").strip()
        if case_no:
            for row in store.rows(self.MODULE):
                if str(row.get("案件编号", "")).strip() == case_no:
                    return row, [], True
        return super()._create_entry(values)
