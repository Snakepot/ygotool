"""回归测试：effect_parser 的 reason 分类（触发条件/时点 vs cost/effect）。

纯离线：用内联卡文片段，不读 DB、不联网、不调 LLM。
运行：python -m unittest discover -s tests -v
"""
import unittest

from ygocdb.effect_parser import tag_action_units


def reasons(desc: str, action: str) -> set:
    return {t["reason"] for t in tag_action_units(desc) if t["action"] == action}


class TestTriggerClassification(unittest.TestCase):
    def test_trigger_shichang(self):
        """「…的场合」是触发条件（trigger），不是 cost。"""
        desc = ("①：自己卡组的卡被效果送去墓地的场合，把这张卡1个超量素材取除才能发动。"
                "那张卡回到持有者卡组最上面或者最下面。")
        self.assertIn("trigger", reasons(desc, "send_deck_to_gy"))
        self.assertNotIn("cost", reasons(desc, "send_deck_to_gy"))

    def test_trigger_shi(self):
        """「…时才能发动」是触发条件；效果段（加入手卡）仍是 effect。"""
        desc = ("③：场上的这张卡被效果破坏送去墓地时才能发动。"
                "从卡组把1只神属性怪兽加入手卡。")
        self.assertIn("trigger", reasons(desc, "send_to_gy"))
        self.assertIn("trigger", reasons(desc, "destroy"))
        self.assertIn("effect", reasons(desc, "add_to_hand"))

    def test_trigger_no_cai_neng_fadong(self):
        """无「才能发动」的「…的场合发动」也识别为 trigger。"""
        desc = ("②：自己或者对方的10星以上的怪兽战斗破坏怪兽送去墓地的场合发动。"
                "破坏的怪兽的控制者受到1000伤害。")
        self.assertIn("trigger", reasons(desc, "send_to_gy"))

    def test_passive_condition_split_by_comma(self):
        """逗号切出的被动前半句是条件的一部分（trigger），不是 cost。"""
        desc = ("自己的陷阱卡被对方控制的卡的效果破坏，从场地送去墓地时才能发动。"
                "场上的1张魔法·陷阱卡破坏。")
        self.assertIn("trigger", reasons(desc, "destroy"))
        self.assertIn("trigger", reasons(desc, "send_to_gy"))
        self.assertIn("effect", reasons(desc, "destroy"))  # 效果段破坏

    def test_release_shichang_is_condition(self):
        """「把…解放的场合可以特殊召唤」= 特殊召唤条件（trigger），不是 cost。"""
        desc = ("①：自己准备阶段发动。自己受到1000伤害。这张卡不能通常召唤。"
                "把对方场上2只怪兽解放的场合可以在对方场上特殊召唤。"
                "把这张卡特殊召唤的回合，自己不能通常召唤。")
        self.assertIn("trigger", reasons(desc, "release"))
        self.assertIn("trigger", reasons(desc, "special_summon"))
        self.assertNotIn("cost", reasons(desc, "release"))

    def test_cost_send_deck_before_caineng(self):
        """基路伯③：送墓在「才能发动」之前 = cost；效果段是另一动作。"""
        desc = ("③：从卡组把1只3星怪兽送去墓地，以场上1只「彼岸」怪兽为对象才能发动。"
                "那只怪兽的攻击力·守备力直到回合结束时上升那个送去墓地的怪兽的等级×300。")
        self.assertIn("cost", reasons(desc, "send_deck_to_gy"))
        self.assertIn("effect", reasons(desc, "send_to_gy"))


if __name__ == "__main__":
    unittest.main()