"""回归测试：卡牌条件筛选（纯函数，离线）。"""
import unittest

from web.filtering import apply_filter


def card(**kw):
    base = {
        "id": 1, "cid": 1, "name": "测试卡", "types": "[怪兽|效果]",
        "kind": "怪兽", "sub": {"怪兽", "效果"}, "attr": "暗", "race": "恶魔",
        "level": 4, "link": None, "lscale": None, "rscale": None,
        "atk": 1800, "status": "none",
    }
    base["def"] = 1200
    base.update(kw)
    return base


ROWS = [
    card(id=1, name="青眼白龙", sub={"怪兽", "通常"}, attr="光", race="龙",
         level=8, atk=3000, **{"def": 2500}),
    card(id=2, name="栗子球", attr="暗", race="恶魔", level=1, atk=300, **{"def": 200}),
    card(id=3, name="异色眼灵摆龙", sub={"怪兽", "效果", "灵摆"}, attr="暗", race="龙",
         level=7, lscale=4, rscale=4, atk=2500, **{"def": 2000}),
    card(id=4, name="解码语者", sub={"怪兽", "效果", "连接"}, attr="暗", race="电子界",
         level=None, link=3, atk=2300, **{"def": None}),
    card(id=5, name="死者苏生", types="[魔法]", kind="魔法", sub={"魔法", "通常"},
         attr="", race="", level=None, atk=None, **{"def": None}),
    card(id=6, name="神之宣告", types="[陷阱|反击]", kind="陷阱", sub={"陷阱", "反击"},
         attr="", race="", level=None, atk=None, **{"def": None}),
    card(id=7, name="超融合", types="[魔法|速攻]", kind="魔法", sub={"魔法", "速攻"},
         attr="", race="", level=None, atk=None, **{"def": None}, status="forbidden"),
    card(id=8, name="仪式魔法", types="[魔法|仪式]", kind="魔法", sub={"魔法", "仪式"},
         attr="", race="", level=None, atk=None, **{"def": None}),
    card(id=9, name="仪式怪兽", types="[怪兽|仪式]", kind="怪兽", sub={"怪兽", "仪式"},
         attr="光", race="天使", level=4, atk=1500, **{"def": 1000}),
    card(id=10, name="调整怪兽甲", sub={"怪兽", "效果", "调整"}, attr="暗", race="恶魔",
         level=3, atk=500, **{"def": 500}),
    card(id=11, name="调整怪兽乙", sub={"怪兽", "调整"}, attr="光", race="天使",
         level=3, atk=700, **{"def": 700}),
]


class TestFilter(unittest.TestCase):
    def test_kind_and_subtype(self):
        out, n = apply_filter(ROWS, kind="怪兽", subtype="效果")
        self.assertEqual({c["id"] for c in out}, {2, 3, 4, 10})
        # 怪兽种类只作用于怪兽：通常魔法不因「通常」被命中
        out, n = apply_filter(ROWS, subtype="通常")
        self.assertEqual({c["id"] for c in out}, {1})
        out, n = apply_filter(ROWS, kind="怪兽", subtype="连接")
        self.assertEqual([c["id"] for c in out], [4])

    def test_ritual_monster_not_ritual_magic(self):
        out, n = apply_filter(ROWS, subtype="仪式")
        self.assertEqual([c["id"] for c in out], [9])  # 不含 8（仪式魔法）

    def test_subtype_and_or(self):
        out, n = apply_filter(ROWS, subtype="效果,调整", subtype_mode="or")
        self.assertEqual({c["id"] for c in out}, {2, 3, 4, 10, 11})
        out, n = apply_filter(ROWS, subtype="效果,调整", subtype_mode="and")
        self.assertEqual({c["id"] for c in out}, {10})

    def test_magic_trap_kinds(self):
        out, n = apply_filter(ROWS, magic_type="速攻")
        self.assertEqual([c["id"] for c in out], [7])
        out, n = apply_filter(ROWS, trap_type="反击")
        self.assertEqual([c["id"] for c in out], [6])

    def test_attribute_race_level(self):
        out, n = apply_filter(ROWS, attribute="暗", race="恶魔")
        self.assertEqual({c["id"] for c in out}, {2, 10})
        out, n = apply_filter(ROWS, level=8)
        self.assertEqual([c["id"] for c in out], [1])
        out, n = apply_filter(ROWS, link=3)
        self.assertEqual([c["id"] for c in out], [4])

    def test_atk_def_range(self):
        out, n = apply_filter(ROWS, atk_min=2500, atk_max=3000)
        self.assertEqual({c["id"] for c in out}, {1, 3})
        out, n = apply_filter(ROWS, atk_min=0)   # 魔法/陷阱无攻守，不应命中
        self.assertEqual(n, 7)

    def test_pendulum_scale(self):
        out, n = apply_filter(ROWS, pscale_min=4, pscale_max=4)
        self.assertEqual([c["id"] for c in out], [3])

    def test_limit_status(self):
        out, n = apply_filter(ROWS, limit="forbidden")
        self.assertEqual([c["id"] for c in out], [7])

    def test_q_and_cap(self):
        out, n = apply_filter(ROWS, q="青眼")
        self.assertEqual([c["id"] for c in out], [1])
        out, n = apply_filter(ROWS, limit_n=2)
        self.assertEqual(len(out), 2)
        self.assertEqual(n, len(ROWS))


if __name__ == "__main__":
    unittest.main()
