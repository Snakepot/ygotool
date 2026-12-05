"""回归测试：tools 的精确度/片段标签/渲染/禁限逻辑（离线，不联网、不读真实 DB）。

运行：python -m unittest discover -s tests -v
"""
import sqlite3
import unittest

from agent.tools import (ToolRuntime, _labeled_snippet, _matched_sentence,
                         _mod_exact)


def _entry(**kw):
    base = {"id": "0", "cn_name": "卡", "types": "[怪兽]", "snippet": ""}
    base.update(kw)
    return base


class TestModExact(unittest.TestCase):
    def test_range_not_exact(self):
        self.assertFalse(_mod_exact("3星", "把1只3星以下的怪兽送去墓地"))
        self.assertFalse(_mod_exact("3星", "把1只3星以上的怪兽送去墓地"))
        self.assertFalse(_mod_exact("3星", "把1只3星以内的怪兽送去墓地"))

    def test_exact_ok(self):
        self.assertTrue(_mod_exact("3星", "把1只3星怪兽送去墓地"))
        self.assertTrue(_mod_exact("水属性", "从手卡把1只水属性怪兽送去墓地"))
        self.assertFalse(_mod_exact("3星", "把1只怪兽送去墓地"))


class TestLabeledSnippet(unittest.TestCase):
    def test_with_reason(self):
        s = _labeled_snippet({"reason": "cost", "snippet": "从卡组把1只3星怪兽送去墓地"})
        self.assertTrue(s.startswith("[cost] "))

    def test_without_reason_no_crash(self):
        # search_by_effect 结构化条目没有 reason 字段：不得 None + str 崩溃
        self.assertEqual(_labeled_snippet({"snippet": "从卡组把1只怪兽送去墓地"}),
                         "从卡组把1只怪兽送去墓地")
        self.assertEqual(_labeled_snippet({}), "")


class TestMatchedSentence(unittest.TestCase):
    def test_pick_best_sentence(self):
        text = ("这张卡得到以下效果。●2种类以上：对方场上的怪兽发动的效果无效化。"
                "那张卡回到卡组。")
        s = _matched_sentence(text, {"效果无效化", "效果", "发动"})
        self.assertIn("2种类以上", s)


class TestRenderList(unittest.TestCase):
    def test_labels_and_legend(self):
        modern = [
            _entry(id="1", cn_name="基路伯", types="[怪兽] 天使/暗",
                   snippet="从卡组把1只3星怪兽送去墓地", reason="cost", tier=2),
            _entry(id="2", cn_name="愚蠢的埋葬", types="[魔法]",
                   snippet="从卡组把1只怪兽送去墓地", reason="effect", tier=0),
        ]
        out = ToolRuntime._render_list(
            "search_by_action", modern, [], {"phrase": "从卡组把3星怪兽送去墓地"})
        self.assertIn("片段前缀", out)          # 图例
        self.assertIn("[cost] 从卡组把1只3星怪兽送去墓地", out)
        self.assertIn("★", out)
        self.assertIn("愚蠢的埋葬", out)

    def test_small_list_full_render(self):
        modern = [_entry(id=str(i), cn_name=f"卡{i}", tier=2,
                         snippet=f"片段{i}", reason="effect") for i in range(40)]
        out = ToolRuntime._render_list(
            "search_by_action", modern, [], {"phrase": "x"})
        self.assertEqual(out.count("\n- "), 40)   # ≤60 张全量渲染
        self.assertNotIn("其余", out)

    def test_big_list_capped(self):
        modern = [_entry(id=str(i), cn_name=f"卡{i}", tier=2,
                         snippet=f"片段{i}", reason="effect") for i in range(100)]
        out = ToolRuntime._render_list(
            "search_by_action", modern, [], {"phrase": "x"})
        self.assertTrue("其余" in out and "见左栏" in out)


class FakeStore:
    def __init__(self, conn):
        self._conn = conn

    def connect(self):
        return self._conn


class TestActionReasonFilter(unittest.TestCase):
    """search_by_action 的 reason 过滤：cost / effect / trigger 各自只命中对应段。"""

    def setUp(self):
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        conn.execute("CREATE TABLE cards(cid INT, id INT, cn_name TEXT, sc_name TEXT,"
                     " types TEXT, desc TEXT, pdesc TEXT)")
        conn.execute("INSERT INTO cards VALUES(1,100,'触发卡','','[怪兽]',"
                     "'自己卡组的卡被效果送去墓地的场合才能发动。','')")
        conn.execute("INSERT INTO cards VALUES(2,200,'cost卡','','[怪兽]',"
                     "'从卡组把1只3星怪兽送去墓地才能发动。','')")
        self.rt = ToolRuntime(FakeStore(conn))

    def _names(self, reason):
        modern, uncertain = self.rt.search_by_action("从卡组送去墓地", reason=reason)
        return [c["cn_name"] for c in modern + uncertain]

    def test_trigger_only(self):
        self.assertIn("触发卡", self._names("trigger"))
        self.assertNotIn("cost卡", self._names("trigger"))

    def test_cost_only(self):
        self.assertIn("cost卡", self._names("cost"))
        self.assertNotIn("触发卡", self._names("cost"))

    def test_none_returns_both(self):
        names = self._names(None)
        self.assertIn("触发卡", names)
        self.assertIn("cost卡", names)


class TestLimitStatus(unittest.TestCase):
    def setUp(self):
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        conn.execute("CREATE TABLE cards(id INT, cid INT)")
        conn.executemany("INSERT INTO cards VALUES(?,?)", [(100, 1), (200, 2)])
        self.rt = ToolRuntime(FakeStore(conn))
        self.rt._id2cid = {100: 1, 200: 2}
        # 模拟 client.get_limits() 归一后的结构
        self.rt._lim_cache = {
            "cn": {"date": "2026-10-01", "forbidden": {1}, "limited": set(),
                   "semi_limited": {2}},
            "ja": {"date": "2026-10-01", "forbidden": set(), "limited": {1},
                   "semi_limited": {2}},
            "en": {"date": "2026-10-19", "forbidden": set(), "limited": set(),
                   "semi_limited": set()},
        }

    def test_forbidden_and_semi(self):
        self.assertEqual(self.rt.limit_status(100, "cn"), "禁卡")
        self.assertEqual(self.rt.limit_status(200, "cn"), "准限制")
        self.assertEqual(self.rt.limit_status(200, "ja"), "准限制")
        self.assertEqual(self.rt.limit_status(100, "ja"), "限制")
        self.assertEqual(self.rt.limit_status(100, "en"), "无限制")

    def test_unsupported_lang(self):
        # 不支持的语言必须明确拒绝，不能静默返回「无限制」（否则模型会编造韩文等）
        self.assertIn("不支持的语言", self.rt.limit_status(100, "ko"))

    def test_lang_alias(self):
        self.assertEqual(self.rt.limit_status(100, "jp"), "限制")  # jp → ja

    def test_unknown_card(self):
        self.assertEqual(self.rt.limit_status(999, "cn"), "无限制")

    def test_cid_of(self):
        self.assertEqual(self.rt._cid_of(100), 1)
        self.assertEqual(self.rt._cid_of(200), 2)
        self.assertIsNone(self.rt._cid_of(999))


if __name__ == "__main__":
    unittest.main()