# ygotool

[![tests](https://github.com/Snakepot/ygotool/actions/workflows/tests.yml/badge.svg)](https://github.com/Snakepot/ygotool/actions/workflows/tests.yml)

**游戏王卡牌查询与裁定问答 Agent**：基于 [ygocdb.com](https://ygocdb.com) 开放数据的本地全量卡池（14,453 张）+ ReAct Agent + PSCT 结构化检索 + 可回归的评测闭环。

> 个人项目，单人开发。目标不是做产品，而是把「非结构化领域文本 → 可校验结构 → 可量化验证」这条链路跑通并留下证据。

---

## 关键指标

| 维度 | 实测 |
|---|---|
| 卡池 | **14,453 张**（ygocdb 全量，SQLite 本地，MD5 增量同步） |
| 工具数 | **11 个**（查卡 / 结构化检索 / 原文片段 / 系列 / 向量 / 禁限 / 发售） |
| 检索精度 | 典型查询误召 **42 → 6 张**；代词指代漏召 **1 → 4 张** |
| 评测 | 自建判例集 **15 条**，最近一轮 **15/15 裁定一致**；引用核查 **16/16** |
| 回归测试 | **33 个**离线用例（`tests/`，CI 同款） |
| 成本 | 单次问答 4–10k token；路由轮关闭 thinking 后 completion 仅 13–200 token |
| 稳定性 | 4 轮 + 10 次工具调用双重熔断；SSE 5s 心跳保活 |
| 版本管理 | git 基线 v0.1.0–v0.1.6（本地 tag，未推远端） |

---

## 解决的问题

游戏王的效果裁定有两个真实痛点：

1. **按效果找卡不靠关键词能解决**。「从卡组把 1 只 3 星怪兽送去墓地」这句话里，动作、来源、目标混在一句且顺序不定，子串检索会把「限制句/自肃句」也当成命中——问「从卡组特殊召唤某卡」，直接返回 42 张噪声。
2. **裁定结论分散且易幻觉**。规则散落在官方 FAQ 与效果原文里，让 LLM 直接回答会编出「某卡可以加入手卡或特殊召唤」这类不存在的效果。

本项目用两条线分别对应：**结构化检索**管「精确取数」，**工具增强的 ReAct 问答**管「基于真实数据演绎 + 标注来源」。

---

## 技术架构

```
用户提问（Web SSE 流式 / CLI）
        │
        ▼
CardAgent ── ReAct：原生 function-calling 多轮（≤4 轮 / ≤10 次工具调用）
        │        首轮路由关闭 thinking（秒回），作答轮按任务开启
        ├──► 工具层（11 个，进程内）
        │      search_card / get_card_detail          单卡与 FAQ
        │      search_by_action / search_by_effect    PSCT 结构化复合检索
        │      search_effect_phrase                   效果原文片段最长连续匹配
        │      search_by_series / decode_card_fields  系列 / 位运算字段解码
        │      rag_search                             向量检索（FAQ + 效果片段）
        │      get_limits / limit_status / get_release_date
        │
        ├──► 数据层：SQLite 全量卡池 + 本地向量索引（embedding-3，1024 维）
        ▼
模型基于真实数据作答 → 强制标注「卡牌#id」/ 原则编号
        │
        ▼
trace：工具调用链、迭代轮数、token 用量、预算报告（全程可复盘）
```

**技术栈**：Python 3.10+（标准库优先）· FastAPI + 原生 HTML/JS（无前端构建）· SQLite（纯 Python 余弦，未引入向量扩展）· 智谱 GLM-5.2（推理模型）+ embedding-3。
**可替换性**：LLM 与 embedder 均以 `base_url + model` 配置抽象，换厂商改配置即可，`Retriever` / `Agent` 不感知；无 API Key 时自动降级 mock 后端，全流程可离线跑通。

---

## 三个核心设计（含取舍）

### 1. PSCT 结构化检索：把效果文本变成可校验结构

**做法**：按官方效果文本范式（PSCT）把效果按连词切分为**动作单元**，每个单元抽取三要素——动作、来源（区域）、目标；要求三者绑定在**同一单元内**才判定命中。进一步处理代词指代继承（「那只怪兽特殊召唤」继承同句的来源与目标）、来源区取**动词之前**的片段（避免把「送去墓地」的墓地误当来源）。

**效果**：典型查询误召 42 → 6 张，代词句漏召 1 → 4 张。

**取舍**：这是一套规则解析，覆盖度受句式表限制——收益是可解释、可调试、零 token 成本；代价是遇到新表述要补规则（这也是后续持续投入的方向）。

**为什么不用 SQL 直接查**：效果文本是非结构化自然语言，没有固定字段。必须先解析成结构化字段再匹配——即「先清洗建模，再谈查询」。

### 2. 工具增强降幻觉：让模型只能「演绎」，不能「记忆」

**做法**：卡牌信息必须经工具取数，答案必须带来源标注；模型只负责组织语言与演绎原则。同时用 ReAct 让模型自主选择工具，而非正则路由。

**取舍**：多轮工具调用带来延迟（本机实测 20–30s），换来的是答案可追溯——每条事实都能指回具体卡牌 id 与原则编号。

### 3. 结果分层与特异度优先

**做法**：检索结果按用户条件的匹配强度分三档输出——**★精确**（限定条件与来源都一致）、**◆次精确**（限定一致但来源更宽，如「手卡·卡组」）、**通用**（未限定）。精确组全量列出（名单 ≤60 张时全量渲染；超过 60 才按 30/15/10 截断，旧上限 30 会把目标卡截到看不见）。

**为什么需要**：用户问「等级 3」，与「等级 3 以下」是不同强度；混排会让真正符合的卡沉下去。

---

## 检索精度的可量化演进

| 阶段 | 问题 | 措施 | 结果 |
|---|---|---|---|
| 基线 | flat 子串检索 | — | 42 张噪声，误召「天底的使徒」等 |
| 一轮 | 不区分「卡执行的动作」与「限制句」 | 动作单元切分 + 动作/来源/目标同单元绑定 | 42 → **6 张**，误召正确排除 |
| 二轮 | 代词指代句漏召回 | 代词继承同 clause 的来源/目标；来源取动词前片段 | 1 → **4 张** |
| 三轮 | 结果强度不分层，目标卡被截断 | 三档特异度分组 + 精确组全列 | 目标卡稳定可见 |
| 四轮 | 口语表述（别名/等级说法）匹配不上 | 别名归一化 + 查询归一化 | 口语查询可命中 |

---

## 质量保障：可回归的评测闭环

**判例集**（`agent/data/cases.jsonl`）：每条含问题、金标裁定、应套用原则、必引来源（`must_cite`）。带 `fewshot` 标记的进提示词，其余留作评测题；跑评测时 few-shot 置 0 防泄漏。

**评测 harness**（`eval/run.py`）自动完成两件事：
1. **LLM-as-judge**：判定模型答案与金标答案的**裁定结论**是否语义一致（措辞差异不计）；
2. **引用核查**：检查 `must_cite` 里的原则编号 / 卡牌 id 是否真的出现在答案中。

输出 `eval/result.csv`，逐条给出正确与否、判定理由、引用命中情况——**哪条挂了、挂在哪，一目了然**。

> 这套「建判例集 → 批量跑 → 出失败清单 → 改代码 → 再回归」的循环，与单元测试同构，只是断言对象从函数返回值换成了自然语言结论。

---

## 可复现的量化实验（`examples/`）

| 实验 | 观察维度 | 数据（默认 mock 后端） |
|---|---|---|
| `01_chunking_compare.py` | 三种切分器（整卡 / 按①②效果 / FAQ Q-A）的 top-k 命中与边界 | 对比表输出 |
| `02_fewshot_vs_zeroshot.py` | few-shot 数量对 prompt 成本的影响 | 0/1/2 shots → prompt **136 / 273 / 353** token |
| `03_temperature_sweep.py` | 温度对输出长度与多样性的影响 | temp 0.0→1.0，平均 completion **12.3 → 30.3** token |
| `04_token_budget.py` | 上下文预算收紧时检索被裁到几个 chunk | 预算扫描表 |
| `05_action_ontology.py` | 动作检索 vs 效果检索的覆盖面差异 | 「舍弃手卡」动作段 **901**（现代 815 + 未确认 86）/ 效果段 **420** 张；「从卡组送去墓地」**483** / **1409** 张；「因对方效果离开场上」**88** / **11180** 张 |

**05 的数据说明了为什么找卡要走动作检索**：同一意图在效果段与 cost 段的分布差异极大，只看效果体会漏掉大量 cost 型卡（如基路伯类）。

> 说明：examples/ 默认用 mock 后端——**token 数与趋势是真实计算的，文本输出是模拟的**；配好 .env 后同一脚本自动切真模型，绝对值会变、趋势结论不变。质量层面的结论以 eval/ 为准。

---

## 工程实践

- **增量同步**：卡池按 MD5 摘要比对同步，只拉变化部分，重复执行幂等、失败可重试。
- **位运算字段解码**：YGOPro 编码字段的按位解码；ygocdb 的种族编码与社区标准不一致，种族表由全量卡池反推并全量验证。
- **对数据源的克制**：单卡详情磁盘缓存 + 0.3s/请求限流，避免高频请求打挂免费接口。
- **外部依赖可替身**：无 Key 自动 mock 后端 + 磁盘缓存替身，无网络也能跑通全流程。
- **熔断与收敛**：最大 4 轮 + 累计 10 次工具调用；轮数耗尽强制无 tools 收尾，杜绝死循环（曾出现 5 分钟以上超时）。
- **流式稳定性**：SSE 5s 心跳保活，长连接断开可恢复。
- **工程规范**：git 按功能点打基线 tag，每次修复对应一个可回滚版本；配置与密钥走 `.env` 且不入库；CI 跑离线单测。

---

## 快速开始（访客版）

### 0. 前提

- Python **3.10+**（推荐 3.11，CI 即 3.11）
- 首次同步卡池需要联网；之后离线可用
- Windows 可用 `ygotool.bat`；Linux / macOS 用 `python cli.py`（`.bat` 仅 Windows）

### 1. 安装（按需分档）

```bash
git clone <repo> && cd ygotool
pip install -e .            # 基础：离线检索 / 筛选 / mock 后端即可跑
pip install -e ".[llm]"     # 接真模型（OpenAI 兼容：DeepSeek / Kimi / 智谱 GLM / 本地 vLLM）
pip install -e ".[web]"     # Web 界面（FastAPI + uvicorn）
pip install -e ".[all]"     # 全都要
```

> 接真模型 / 跨语言向量检索的配置见下方 **「配置 API（可选）」**；不配置也能跑通离线链路。

### 2. 同步卡池（联网一次，之后离线）

```bash
ygotool refresh             # cards.zip（约 2.3MB）→ cache/cards.db，14,453 张，MD5 增量
```

### 3. 建索引（可选；裁定 / 构筑依赖它）

```bash
ygotool build-index --chunker effect        # 默认取前 500 张做演示
ygotool build-index --chunker effect --all  # 全量卡池（慢）
```

- **没有 API Key 也能建**：不配 `.env` 时默认 `EMBED_BACKEND=tfidf`（零依赖、离线）。
- 想要跨语言召回：`cp .env.example .env` 填 Key，设 `EMBED_BACKEND=openai`（智谱 embedding-3）再建。
- `ygotool build-faq-index --n 200`：逐卡在线抓官方 FAQ（慢、耗 API，可选；支持 `--resume` 断点续跑）。

### 4. 运行

```bash
ygotool search 青眼                    # 按名称查卡（离线）
ygotool card 89631139 --faq           # 按密码取详情 + 字段解码 + FAQ
ygotool limits                        # 禁限卡表概览（简中 / 日文 / 英文）
ygotool agent "青眼白龙能被死者苏生特殊召唤吗" --task ruling   # 问答（trace 可见工具链/预算/token）
ygotool serve --port 8000             # Web 界面（需 [web]）
python -m unittest discover -s tests -v   # 33 个离线用例
python examples/01_chunking_compare.py    # 5 个学习示例（mock 下 token 真实、文本模拟）
```

首次使用顺序：`refresh` → `build-index` →（可选）`build-faq-index` → `serve`。
> 缺索引时裁定/构筑质量会明显变弱；无 `LLM_API_KEY` 时自动 mock 后端，可先离线跑通全链路。

---

### 配置 API（可选）

不做任何配置时项目以 **mock 后端 + TF-IDF** 运行，离线可玩。接真模型 / 高质量向量检索需要 `.env`：

```bash
cp .env.example .env        # 放在仓库根目录（config 只读 ./ 下的 .env）
```

#### 1. LLM（OpenAI 兼容，各家换三行即可热切）

| 变量 | 说明 | 示例 |
|---|---|---|
| `LLM_BASE_URL` | OpenAI 兼容端点（注意结尾格式，按厂商文档） | `https://api.deepseek.com/v1` |
| `LLM_API_KEY` | 服务端密钥（**绝不入库、不进前端**） | `sk-...` |
| `LLM_MODEL` | 模型 id（以厂商控制台为准） | `deepseek-chat` / `glm-5.2` / `kimi-k2-0905-preview` |

| 厂商 | `LLM_BASE_URL` | `LLM_MODEL` 示例 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` / `deepseek-reasoner` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4/` | `glm-5.2` |
| Kimi（Moonshot） | `https://api.moonshot.cn/v1` | 以控制台模型名为准 |
| 本地 vLLM / Ollama | `http://127.0.0.1:8000/v1` | 你部署的模型名（Key 随便填） |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` 等 |

- 需要 `pip install -e ".[llm]"`（OpenAI SDK）。
- **thinking 开关是智谱 GLM 的扩展**：代码通过 `extra_body.thinking` 传开/关；其它厂商若报 `unknown parameter: thinking`，把 Web 参数面板的「思考」关掉（或调用时传 `thinking=None`）。
- 推理模型（`glm-5.2` / `deepseek-reasoner`）的思维链计入 completion，`DEFAULT_MAX_TOKENS` 建议 ≥8192，否则可能 content 为空；非推理模型可调小省成本。
- 多卡裁定上下文建议 `DEFAULT_MAX_CONTEXT_TOKENS ≥ 10000`。

#### 2. Embedding（RAG 检索）

| 变量 | 说明 |
|---|---|
| `EMBED_BACKEND` | `tfidf`（默认，零依赖）/ `openai`（OpenAI 兼容 `/embeddings`，如智谱 embedding-3）/ `local`（sentence-transformers，需 `[embed]`） |
| `EMBED_BASE_URL` / `EMBED_API_KEY` | 留空则回退 `LLM_BASE_URL` / `LLM_API_KEY`（同一家最省事） |
| `EMBED_MODEL` | 如 `embedding-3` |
| `EMBED_DIM` | `0`=模型默认；embedding-3 可设 `1024` 省存储 |
| `EMBED_LOCAL_MODEL` | `local` 后端用，默认 `BAAI/bge-small-zh-v1.5` |

- **换 embedding 后端 / 模型 / 维度后必须重建索引**：`ygotool build-index --all`。维度不一致的旧索引向量点积会失真（`load_retriever` 会按 `index_meta` 匹配后端，但不会替你重算旧向量）。
- TF-IDF 的维度由词表决定（随语料变化），跨语言只做字面匹配；中文查询别指望召回日文 FAQ。

#### 3. 其它

| 变量 | 默认 | 说明 |
|---|---|---|
| `YGOCDB_BASE` | `https://ygocdb.com` | 数据源 |
| `CACHE_DIR` | `./cache` | 卡池 / 索引 / 详情缓存目录 |
| `DEFAULT_TEMPERATURE` | `0.2` | 评测建议 0 |
| `DEFAULT_MAX_TOKENS` | `1024` | 推理模型建议 8192（见上） |
| `DEFAULT_MAX_CONTEXT_TOKENS` | `6000` | 多卡裁定建议 ≥10000 |

#### 4. 验证配置已生效

- CLI：`ygotool agent "..." --task ruling`——**没有**「未配置 LLM_API_KEY，使用 mock 后端」的提示即为真模型。
- Web：参数面板看「模型 / 后端」，或 `curl http://127.0.0.1:8000/api/params`；`backend` 为 `openai` 即生效，`has_index` 表示索引已建。
- 索引：`ygotool build-index` 会打印 `backend=tfidf|openai|local`。

> 安全：`.env` 已被 `.gitignore` 排除；公网部署时 Key 只放服务端环境变量（或 secrets），不要写进静态前端，也不要暴露 `/docs`。

### 没有 API Key 能做什么

| ✅ 可以 | ❌ 不行 |
|---|---|
| 卡池同步、离线查卡 / 详情 / 字段解码 | 真实 LLM 裁定问答（mock 输出是确定性管线的模拟） |
| 禁限卡表（三语表，需联网拉取） | 真实 LLM-as-judge 评测（`eval/run.py` 需要模型） |
| 按效果 / 动作 / 原文片段 / 系列检索、条件筛选 | 跨语言向量召回（TF-IDF 兜底版只做字面匹配） |
| TF-IDF 版 RAG 建索引与召回、单测、学习示例 | 依赖 embedding-3 的高质量 FAQ 语义召回 |

> 关于 mock：它不是「假回答」——工具取数与原文片段是真的，只是综合/演绎部分是模板化的；适合离线回归与链路演示，不代表真模型质量。禁限表从 ygocdb 在线拉取（进程内缓存，网络抖动会失败）；`build-index` 小 `--n` 恰好取到无效果文本的卡时可能得到 0 chunk，换 `--n 500` 或 `--all` 即可。

---

## 目录结构

```
config.py            配置（.env + 默认值）
ygocdb/              数据层：client(HTTP) / codec(位运算解码) / store(SQLite)
                      effect_parser(动作单元切分) / ontology(动作本体)
rag/                 RAG：chunker / embedder / index / retriever / embedder_factory
agent/               llm / prompts / tools(11 个工具) / budget / agent(ReAct) / data_loader
                     data/：principles.md(原则库) / cases.jsonl(判例集) / aliases.md(别名表)
web/                 FastAPI：REST + SSE，原生前端
eval/                run.py（评测 harness）→ result.csv
examples/            5 个隔离单技术点的可复现实验（结果 CSV 为本地生成物）
tests/               33 个离线回归用例（trigger 过滤 / 片段标签 / 渲染 / 禁限 / 筛选）
cli.py               命令行入口
```

---

## 已知局限（明确标注，不夸大）

| 项 | 现状 |
|---|---|
| 判例集规模 | **15 条**，其中 C01/C02 的答案能在 `principles.md` 正例里找到（**开卷污染，指标偏乐观**）；去开卷扩充是下一步 |
| 原则库 | 仅 2 条（P01/P02），计划扩充到覆盖核心裁定原则 |
| 向量索引 | 当前为小样例（effect 770 chunk / 256 卡；faq 100 chunk / 2 卡），全量 `build-index --all` 是成本项，未跑 |
| 误召 | P06 类「文本提及≠执行」（如超再生能力）仍会被误召，需句式过滤 |
| 动作本体 | 14 类（含 negate_effect / cannot_activate）；仪式/融合/同调/超量/连接/灵摆召唤、覆盖/放置、反转召唤、回收等未覆盖 |
| 延迟 | 多轮 ReAct + 推理模型，本机 20–30s；未做结果缓存与并发优化 |
| 并发 / 部署 | 单机单进程，仅 127.0.0.1，未公网部署、未多用户、未压测；Linux 仅 CI 跑过离线单测 |
| MCP 测试台 | `web/static/mcp-playground.html` 为未完成原型 |

---

## 反馈与贡献

- **报 Bug / 裁定错误 / 功能建议**：走 GitHub Issues 模板（`Bug 报告` / `裁定错误`）。Issue 是公开的，**请勿粘贴 API Key、`.env` 或本机绝对路径**。
- **裁定反馈请附**：问题原文、任务类型、模型参数（模型 / 温度 / few-shot / thinking / 是否 mock）、期望结论与**官方依据**（官方 FAQ 链接 / 规则书条款 / 旧判例）、相关卡牌 id、trace 关键行（脱敏）。
- **判例闭环**：核实为真错的裁定会进入 `agent/data/cases.jsonl`（格式参照现有条目，含 `must_cite`）并跑 `eval/run.py` 回归；可注明来源、可匿名。
- **不玩 GitHub 的社群用户**：可在帖子下评论 / 私信，我会转成 Issue 并保留现场信息。
- 本工具是**辅助检索 / 学习工具**，裁定以游戏王官方 FAQ 与裁判为准。

## 数据与说明

- 卡牌数据与 FAQ 均来自 ygocdb.com 开放 API；FAQ 为官方日文原文（混 HTML，切分前已剥离）。卡牌/FAQ 版权归 KONAMI / 官方数据库所有，本项目仅用于**学习与非商业用途**。
- ygocdb `data.race` 编码**非标准 YGOPro**（龙族=0x2000 而非 0x80000），`codec.py` 的种族表是从全量卡池（14,453 张）反推的权威映射。
- `text.types` 已是人类可读字符串（如 `[怪兽|通常] 龙/光`），`codec` 模块作教学补充。
- 遵守站长善意：全量卡池走 MD5 增量、单卡详情带磁盘缓存、请求限流 0.3s/次。
- 本仓库不含 `.env`、缓存与索引产物（`.gitignore` 已排除）。

---

## 附录：学习点导览

| 学习点 | 看哪里 | 怎么观察 |
|---|---|---|
| **RAG 切分** | `rag/chunker.py` + `examples/01` | 三切分器 top-k 得分与命中边界对比 |
| **Few-shot** | `agent/prompts.py` + `examples/02` | `num_few_shots` 0/1/2 的 token 成本曲线 |
| **Temperature** | `agent/llm.py` + `examples/03` | 温度扫描的多样性与 token 变化 |
| **Token 控制** | `agent/budget.py` + `examples/04` | 预算扫描看检索被裁到几个 |
| **工具降幻觉** | `agent/tools.py` + `agent/agent.py` | Agent 必先调工具拉真实数据再答 |
| **评测闭环** | `eval/run.py` + `agent/data/cases.jsonl` | 15 判例 → LLM-as-judge 正确率 + must_cite 引用率 |
| **微调数据导出**（预留） | `examples/` | AB 层是 C 层微调的「前一步」：数据构造→few-shot→评测链路在此可复现 |

### 架构一句话

```
cards.zip(MD5 增量) → sqlite cards → PSCT 解析/动作本体 → 工具检索 → 上下文装填 → LLM → trace/回答
```
