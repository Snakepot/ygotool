"""卡牌条件筛选（纯函数，便于离线测试）。

字段口径：
- kind: 怪兽/魔法/陷阱（卡框）
- subtype: 怪兽种类（通常/效果/融合/同步/超量/连接/灵摆/仪式/调整/二重/反转/同盟/灵魂/卡通/特殊召唤）
  ——只作用于怪兽；「仪式」不会把仪式魔法算进来
- subtype_mode: or（任选，默认）/ and（全选）
- magic_type: 魔法种类（通常/装备/速攻/仪式/永续/场地）
- trap_type: 陷阱种类（通常/永续/反击）
- attribute/race: 属性/种族
- level: 等级/阶级（超量用同一数值）
- link: Link 值（连接怪兽）
- atk_min/max, def_min/max: 攻守区间（仅怪兽）
- pscale_min/max: 灵摆刻度区间（仅灵摆卡）
- limit: forbidden/limited/semi/none（禁限状态，需调用方提供 status 字段）
- q: 卡名包含
"""
from __future__ import annotations


def _scales(c: dict) -> list[int]:
    return [s for s in (c.get("lscale"), c.get("rscale")) if s is not None]


def apply_filter(rows: list[dict], *, kind: str = "", subtype: str = "",
                 subtype_mode: str = "or",
                 magic_type: str = "", trap_type: str = "",
                 attribute: str = "", race: str = "",
                 level: int | None = None, link: int | None = None,
                 atk_min: int | None = None, atk_max: int | None = None,
                 def_min: int | None = None, def_max: int | None = None,
                 pscale_min: int | None = None, pscale_max: int | None = None,
                 limit: str = "", q: str = "", limit_n: int = 200) -> tuple[list[dict], int]:
    """返回 (命中列表(最多 limit_n), 命中总数)。"""
    subs = [s for s in (subtype or "").split(",") if s]
    out: list[dict] = []
    for c in rows:
        if kind and c.get("kind") != kind:
            continue
        if subs:
            # 怪兽种类只作用于怪兽（「仪式」不能被仪式魔法命中）
            if c.get("kind") != "怪兽":
                continue
            card_sub = c.get("sub") or ()
            if subtype_mode == "and":
                if not all(s in card_sub for s in subs):
                    continue
            elif not any(s in card_sub for s in subs):
                continue
        if magic_type:
            if c.get("kind") != "魔法" or magic_type not in (c.get("sub") or ()):
                continue
        if trap_type:
            if c.get("kind") != "陷阱" or trap_type not in (c.get("sub") or ()):
                continue
        if attribute and c.get("attr") != attribute:
            continue
        if race and c.get("race") != race:
            continue
        is_monster = c.get("kind") == "怪兽"
        if level is not None:
            if not is_monster or c.get("level") != level:
                continue
        if link is not None:
            if not is_monster or c.get("link") != link:
                continue
        if atk_min is not None or atk_max is not None:
            if not is_monster:
                continue
            atk = c.get("atk") or 0
            if atk_min is not None and atk < atk_min:
                continue
            if atk_max is not None and atk > atk_max:
                continue
        if def_min is not None or def_max is not None:
            if not is_monster:
                continue
            df = c.get("def") or 0
            if def_min is not None and df < def_min:
                continue
            if def_max is not None and df > def_max:
                continue
        if pscale_min is not None or pscale_max is not None:
            sc = _scales(c)
            if not sc:
                continue
            if pscale_min is not None and not any(s >= pscale_min for s in sc):
                continue
            if pscale_max is not None and not any(s <= pscale_max for s in sc):
                continue
        if limit and c.get("status") != limit:
            continue
        if q and q not in (c.get("name") or ""):
            continue
        out.append(c)

    if q:
        out.sort(key=lambda c: (0 if c["name"] == q else (1 if c["name"].startswith(q) else 2)))
    total = len(out)
    return out[:limit_n], total
