"""回归测试：embedder 边界（离线）。

坑：`_TfidfBackend.__init__` 未初始化 `_dim`，而 `cli build-index` 在 fit 之前
读 `emb.dim` → AttributeError（无 Key 访客第一次建索引就崩）。
"""
import unittest

from rag.embedder import Embedder


class TestTfidfDim(unittest.TestCase):
    def test_dim_before_fit(self):
        e = Embedder("tfidf")
        self.assertEqual(e.dim, 0)          # fit 之前维度未知，不得崩溃

    def test_dim_after_fit(self):
        e = Embedder("tfidf")
        e.fit(["把卡从卡组送去墓地", "从手卡丢弃"])
        self.assertGreater(e.dim, 0)


if __name__ == "__main__":
    unittest.main()
