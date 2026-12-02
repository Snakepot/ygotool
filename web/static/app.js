"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

// ---------- 零依赖 Markdown 渲染 ----------
function mdToHtml(text) {
  // 先抽代码块
  const blocks = [];
  let s = String(text || "").replace(/```([\s\S]*?)```/g, (_, c) => {
    blocks.push(c.replace(/^\n/, "")); return `\x00CODE${blocks.length - 1}\x00`;
  });
  s = esc(s);
  // 卡牌#id → 可点引用（P2）
  s = s.replace(/卡牌#(\d+)/g, (_, id) =>
    `<a class="cardref" data-id="${id}">卡牌#${id}</a>`);
  // 行内代码
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // 加粗/斜体
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  // 标题
  s = s.replace(/^###\s+(.*)$/gm, '<h3>$1</h3>')
       .replace(/^##\s+(.*)$/gm, '<h2>$1</h2>');
  // 列表
  const lines = s.split("\n");
  let out = [], inUl = false, inOl = false;
  for (const ln of lines) {
    if (/^[-*]\s+/.test(ln)) {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push("<li>" + ln.replace(/^[-*]\s+/, "") + "</li>");
    } else if (/^\d+\.\s+/.test(ln)) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (!inOl) { out.push("<ol>"); inOl = true; }
      out.push("<li>" + ln.replace(/^\d+\.\s+/, "") + "</li>");
    } else {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (inOl) { out.push("</ol>"); inOl = false; }
      out.push(ln);
    }
  }
  if (inUl) out.push("</ul>"); if (inOl) out.push("</ol>");
  s = out.join("\n");
  // 段落/换行
  s = s.replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br>");
  s = `<p>${s}</p>`;
  // 还原代码块
  s = s.replace(/\x00CODE(\d+)\x00/g, (_, i) => `<pre><code>${esc(blocks[i])}</code></pre>`);
  return s;
}

// ---------- 主题 ----------
const applyTheme = (t) => {
  document.documentElement.dataset.theme = t;
  $("theme-btn").textContent = t === "dark" ? "☀" : "🌙";
  localStorage.theme = t;
};
applyTheme(localStorage.theme || "light");
$("theme-btn").onclick = () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

// ---------- 参数 ----------
const bindParam = (i, v) => { const e = $(i), w = $(v); const u = () => w.textContent = e.value; e.addEventListener("input", u); u(); };
bindParam("p-temp", "v-temp"); bindParam("p-mt", "v-mt"); bindParam("p-fs", "v-fs"); bindParam("p-mc", "v-mc");
fetch("/api/params").then(r => r.json()).then(p => {
  $("p-temp").value = p.temperature; $("v-temp").textContent = p.temperature;
  $("p-mt").value = p.max_tokens; $("v-mt").textContent = p.max_tokens;
  $("p-mc").value = p.max_context; $("v-mc").textContent = p.max_context;
  $("v-model").textContent = p.model;
  $("backend-tag").textContent = p.backend + (p.backend === "mock" ? "(未配.env)" : "");
  $("v-index").textContent = p.has_index ? "已建" : "未建";
});
$("collapse-btn").onclick = () => toggleParams();
$("params-toggle").onclick = () => toggleParams();
function toggleParams() {
  const off = $("params").classList.toggle("collapsed");
  $("layout").classList.toggle("params-off", off);
}

// 布局模式：侧栏 / 查找全屏 / 对话全屏
function applyMode(mode) {
  document.body.dataset.mode = mode;
  document.querySelectorAll(".mode-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });
  // 查找全屏时默认展开筛选面板；其它模式收起
  const fb = $("filter-box");
  if (fb) fb.open = mode === "browse";
  // 切到查找/对话模式时把参数面板自动收起，保证全屏
  if (mode !== "side" && !$("params").classList.contains("collapsed")) {
    $("params").classList.add("collapsed");
    $("layout").classList.add("params-off");
  }
}
document.querySelectorAll(".mode-btn").forEach(b => {
  b.onclick = () => applyMode(b.dataset.mode);
});
applyMode("side");

// 参数预设（省 token / 快速 / 深思）
// 注：裁定题常需多张卡原文 + FAQ，上下文过小会被预算裁剪掉工具证据（实测 6000 会答不全），
// 因此省 token 也给到 10000、快速 12000。
const PRESETS = {
  save: { temp: 0.0, mt: 2048, fs: 0, mc: 10000, thinking: false },
  fast: { temp: 0.0, mt: 4096, fs: 0, mc: 12000, thinking: false },
  deep: { temp: 0.2, mt: 8192, fs: 2, mc: 16000, thinking: true },
};
function applyPreset(name) {
  const p = PRESETS[name]; if (!p) return;
  $("p-temp").value = p.temp; $("v-temp").textContent = p.temp;
  $("p-mt").value = p.mt; $("v-mt").textContent = p.mt;
  $("p-fs").value = p.fs; $("v-fs").textContent = p.fs;
  $("p-mc").value = p.mc; $("v-mc").textContent = p.mc;
  $("p-thinking").checked = p.thinking;
  toast(`已套用预设：${{ save: "省 token", fast: "快速", deep: "深思" }[name]}`);
}
document.querySelectorAll(".preset-btn").forEach(b => {
  b.onclick = () => applyPreset(b.dataset.preset);
});

// 示例问题（内容待定，先在 app.js 顶部 SUGGEST 里填）
const SUGGEST = [];
function renderSuggest() {
  const el = $("suggest"); el.innerHTML = "";
  if (!SUGGEST.length) { el.hidden = true; return; }
  el.hidden = false;
  SUGGEST.forEach(q => {
    const b = document.createElement("button");
    b.className = "suggest-chip";
    b.textContent = q;
    b.onclick = () => { $("question").value = q; $("question").focus(); };
    el.appendChild(b);
  });
}
renderSuggest();

// ---------- 卡牌浏览（模态） ----------
// 非阻塞提示（替代 alert：不打断操作，几秒后淡出）
function toast(msg, ms = 2600) {
  const d = document.createElement("div");
  d.className = "toast show";
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => { d.classList.add("hide"); setTimeout(() => d.remove(), 300); }, ms);
}
async function showCard(id) {
  try {
    const r = await fetch(`/api/card/${id}?faq=1`);
    if (!r.ok) { toast(`未找到该卡（#${id}）——可能引用的是内部 cid 或不存在的编号`); return; }
    const c = await r.json();
    const first = (c.cn_name || "?").trim().charAt(0) || "?";
    let h = `<div class="modal-head"><span class="thumb modal-thumb">${esc(first)}</span>`
      + `<div><h3>${esc(c.cn_name)}</h3><div class="types">#${esc(String(c.id))} · ${esc(c.types)}</div></div></div>`;
    if (c.pdesc) h += `<h3>灵摆效果</h3><pre>${esc(c.pdesc)}</pre>`;
    if (c.desc) h += `<h3>效果</h3><pre>${esc(c.desc)}</pre>`;
    if (c.faqcount) {
      h += `<h3>官方 FAQ（${c.faqcount} 条）</h3>`;
      c.faqs.forEach(f => h += `<div class="faq-item"><div class="q">Q: ${esc(f.q)}</div><div class="a">A: ${esc(f.a)}</div></div>`);
    }
    $("modal-body").innerHTML = h;
    const mthumb = $("modal-body").querySelector(".modal-thumb");
    if (mthumb && c.id) attachCardImg(mthumb, c.id);
    $("card-modal").hidden = false;
  } catch (e) { toast("加载失败: " + e); }
}
$("modal-close").onclick = () => $("card-modal").hidden = true;
document.querySelector(".modal-backdrop").onclick = () => $("card-modal").hidden = true;

// 卡图：CDN 用密码 id；加载失败时保留首字占位（img 自己移除）
function attachCardImg(thumbEl, cardId) {
  const img = document.createElement("img");
  img.className = "card-img";
  img.loading = "lazy";
  img.alt = "";
  img.src = `https://cdn.233.momobako.com/ygopro/pics/${encodeURIComponent(cardId)}.jpg`;
  img.onerror = () => img.remove();
  thumbEl.appendChild(img);
}
function cardItemEl(c) {
  const d = document.createElement("div");
  d.className = "card-item";
  const first = (c.cn_name || "?").trim().charAt(0) || "?";
  const thumb = document.createElement("span");
  thumb.className = "thumb";
  thumb.textContent = first;
  if (c.id) attachCardImg(thumb, c.id);
  const main = document.createElement("span");
  main.className = "card-main";
  main.innerHTML = `<span class="name">${esc(c.cn_name)}</span>`
    + `<span class="sub">#${esc(String(c.id))} ${esc(c.types || "")}</span>`
    + (c.snippet ? `<span class="snippet">${esc(c.snippet)}</span>` : "");
  d.appendChild(thumb);
  d.appendChild(main);
  if (c.id) d.onclick = () => showCard(c.id);
  return d;
}
function renderCardItem(container, c) {
  container.appendChild(cardItemEl(c));
}
// 加载骨架 / 空态（纯前端占位，不依赖后端）
function showSkeleton(el, rows = 6) {
  el.innerHTML = "";
  for (let i = 0; i < rows; i++) {
    const d = document.createElement("div");
    d.className = "skeleton";
    el.appendChild(d);
  }
}
function emptyState(el, text) {
  el.innerHTML = `<div class="empty"><span class="empty-icon">🔍</span><span>${esc(text)}</span></div>`;
}
async function doSearch() {
  const q = $("search-input").value.trim(); if (!q) return;
  const el = $("card-list"); showSkeleton(el, 5);
  const d = await (await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=30`)).json();
  el.innerHTML = "";
  d.result.forEach(c => renderCardItem(el, c));
  if (!d.result.length) emptyState(el, "没有匹配的卡牌，试试别的关键词");
}
async function doEffectSearch() {
  const q = $("effect-input").value.trim(); if (!q) return;
  const el = $("effect-list"); showSkeleton(el, 5);
  const reason = $("effect-reason").value;
  const url = `/api/action-search?q=${encodeURIComponent(q)}` + (reason ? `&reason=${reason}` : "");
  const d = await (await fetch(url)).json();
  el.innerHTML = "";
  const mode = d.mode === "effect" ? "子串回退" : (reason ? `仅${reason}段` : "本体");
  const tier = (title, cards) => {
    if (!cards.length) return;
    const h = document.createElement("div"); h.className = "sub";
    h.innerHTML = `<b>${esc(title)}（${cards.length}）</b>`;
    el.appendChild(h); cards.forEach(c => renderCardItem(el, c));
  };
  const tOf = (c) => c.tier !== undefined ? c.tier : (c.specific ? 2 : 0);
  const all = d.modern.concat(d.uncertain);
  tier(`★ 精确匹配（${mode}）`, all.filter(c => tOf(c) === 2));
  tier("◆ 次精确（限定一致，来源更宽）", all.filter(c => tOf(c) === 1));
  tier("通用 · 现代", d.modern.filter(c => tOf(c) === 0));
  tier("通用 · 未确认（90X 前旧措辞，须查FAQ）", d.uncertain.filter(c => tOf(c) === 0));
  if (!d.count) emptyState(el, "没有匹配的卡牌，试试换一种说法或补上限定词");
}
$("search-btn").onclick = doSearch;
$("effect-btn").onclick = doEffectSearch;
$("effect-clear").onclick = () => { $("effect-input").value = ""; $("effect-list").innerHTML = ""; };
$("search-clear").onclick = () => { $("search-input").value = ""; $("card-list").innerHTML = ""; };
$("search-input").addEventListener("keydown", e => { if (e.key === "Enter") doSearch(); });
$("effect-input").addEventListener("keydown", e => { if (e.key === "Enter") doEffectSearch(); });

// 按系列搜（卡名全量）
async function doSeriesSearch() {
  const q = $("series-input").value.trim(); if (!q) return;
  const el = $("series-list"); showSkeleton(el, 4);
  const d = await (await fetch(`/api/series-search?q=${encodeURIComponent(q)}`)).json();
  el.innerHTML = "";
  if (!d.count) { emptyState(el, `未识别系列（token: ${d.token || "无"}）`); return; }
  const h = document.createElement("div"); h.className = "sub";
  h.innerHTML = `<b>系列「${esc(d.token)}」（${d.count}）</b>`;
  el.appendChild(h);
  d.cards.forEach(c => renderCardItem(el, c));
}
$("series-btn").onclick = doSeriesSearch;
$("series-clear").onclick = () => { $("series-input").value = ""; $("series-list").innerHTML = ""; };
$("series-input").addEventListener("keydown", e => { if (e.key === "Enter") doSeriesSearch(); });

// ---------- 禁限卡表（简中/日文/英文三表，按需切换） ----------
let limData = null;
async function loadLimits(force) {
  if (!force && limData) { renderLimits(); return; }
  const el = $("lim-list"); showSkeleton(el, 4);
  try {
    const d = await (await fetch("/api/limits")).json();
    if (d.error) { emptyState(el, d.error); return; }
    limData = d.tables || {};
  } catch (e) { emptyState(el, "禁限表加载失败（网络异常？）"); return; }
  renderLimits();
}
function renderLimits() {
  const lang = $("lim-lang").value;
  const t = (limData || {})[lang];
  const el = $("lim-list"); el.innerHTML = "";
  const info = $("lim-info");
  if (!t) { emptyState(el, "无数据"); info.textContent = ""; return; }
  const kw = $("lim-filter").value.trim();
  info.textContent = `${lang} 表 · ${t.date || "?"} · 禁${(t.forbidden || []).length} 限${(t.limited || []).length} 准限${(t.semi_limited || []).length}`;
  const groups = [["禁卡", t.forbidden || []], ["限制", t.limited || []],
                  ["准限制", t.semi_limited || []]];
  for (const [title, cards] of groups) {
    const list = cards.filter(c => !kw
      || (c.name && c.name.includes(kw))
      || String(c.id || "").includes(kw) || String(c.cid || "").includes(kw));
    if (!list.length) continue;
    const h = document.createElement("div"); h.className = "sub";
    h.innerHTML = `<b>${title}（${list.length}）</b>`;
    el.appendChild(h);
    list.forEach(c => {
      const item = cardItemEl({ id: c.id, cn_name: c.name, types: `cid ${c.cid}` });
      el.appendChild(item);
    });
  }
  if (!el.children.length) emptyState(el, "该表暂无匹配");
}
$("lim-lang").onchange = renderLimits;
$("lim-filter").oninput = () => { if (limData) renderLimits(); };
$("lim-load").onclick = () => loadLimits(true);
loadLimits();

// ---------- Konami 式筛选（卡框/种类/属性/种族/等级/Link/攻守/灵摆/禁限） ----------
function numOrNull(id) {
  const v = $(id).value.trim();
  return v === "" ? null : parseInt(v, 10);
}
function collectFilter() {
  const subs = [...document.querySelectorAll(".filter-subs input:checked")].map(x => x.value).join(",");
  return {
    kind: $("f-kind").value, subtype: subs, subtype_mode: $("f-submode").value,
    magic_type: $("f-magic").value, trap_type: $("f-trap").value,
    attribute: $("f-attr").value, race: $("f-race").value,
    level: numOrNull("f-level"), link: numOrNull("f-link"),
    atk_min: numOrNull("f-atk-min"), atk_max: numOrNull("f-atk-max"),
    def_min: numOrNull("f-def-min"), def_max: numOrNull("f-def-max"),
    pscale_min: numOrNull("f-ps-min"), pscale_max: numOrNull("f-ps-max"),
    limit: $("f-limit").value, limit_lang: $("f-limit-lang").value,
    q: $("f-q").value.trim(),
  };
}
async function applyFilter() {
  const el = $("filter-list"); showSkeleton(el, 5);
  const p = new URLSearchParams();
  Object.entries(collectFilter()).forEach(([k, v]) => {
    if (v !== null && v !== "") p.set(k, v);
  });
  try {
    const d = await (await fetch(`/api/filter?${p}`)).json();
    el.innerHTML = "";
    $("f-info").textContent = `命中 ${d.count} 张` +
      (d.count > d.cards.length ? `（显示前 ${d.cards.length}）` : "");
    d.cards.forEach(c => renderCardItem(el, c));
    if (!d.cards.length) emptyState(el, "没有匹配的卡，放宽条件试试");
  } catch (e) { emptyState(el, "筛选失败（网络异常？）"); }
}
$("f-apply").onclick = applyFilter;
$("f-reset").onclick = () => {
  document.querySelectorAll(".filter-box select").forEach(s => s.value = "");
  $("f-submode").value = "or";
  document.querySelectorAll(".filter-box input[type=checkbox]").forEach(b => b.checked = false);
  document.querySelectorAll(".filter-box input[type=number]").forEach(i => i.value = "");
  $("f-q").value = "";
  $("filter-list").innerHTML = "";
  $("f-info").textContent = "";
};
$("f-q").addEventListener("keydown", e => { if (e.key === "Enter") applyFilter(); });

// 答案里卡牌#id 可点（事件委托）
$("messages").addEventListener("click", e => {
  const a = e.target.closest("a.cardref");
  if (a) showCard(a.dataset.id);
});

// ---------- 多轮聊天 ----------
let convo = [];          // [{role, content}] 历次完整轮次
let abortCtrl = null;

function curParams() {
  return { task: $("task").value, persona: $("persona").value,
    temperature: parseFloat($("p-temp").value), max_tokens: parseInt($("p-mt").value),
    num_few_shots: parseInt($("p-fs").value), max_context: parseInt($("p-mc").value),
    thinking: $("p-thinking").checked };
}

async function sendChat() {
  const q = $("question").value.trim(); if (!q) return;
  const p = curParams();
  $("send-btn").disabled = true; $("stop-btn").hidden = false;
  abortCtrl = new AbortController();

  // 渲染用户消息
  const msgs = $("messages");
  const u = document.createElement("div"); u.className = "msg user";
  u.innerHTML = `<div class="body">${mdToHtml(q)}</div>`;
  msgs.appendChild(u);
  $("question").value = "";

  // bot 占位
  const b = document.createElement("div"); b.className = "msg bot";
  b.innerHTML = `<div class="role">assistant · ${p.task} · ${p.persona === "teach" ? "教学" : "裁定官"}</div>`
    + `<div class="trace"></div><details class="reasoning"><summary>思考过程</summary><div class="rbody"></div></details>`
    + `<div class="body"></div><div class="usage"></div>`;
  msgs.appendChild(b);
  const traceEl = b.querySelector(".trace");
  const rDetails = b.querySelector("details.reasoning");
  const rBody = b.querySelector(".rbody");
  const bodyEl = b.querySelector(".body");
  const usageEl = b.querySelector(".usage");
  let contentAcc = "", reasonAcc = "";

  try {
    const resp = await fetch("/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q, ...p, history: convo.slice(-6) }),
      signal: abortCtrl.signal,
    });
    const reader = resp.body.getReader(); const dec = new TextDecoder(); let buf = "";
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
        const line = block.split("\n").find(l => l.startsWith("data:"));
        if (!line) continue;
        const ev = JSON.parse(line.slice(5).trim());
        if (ev.type === "trace") {
          const chips = (ev.tools || []).map(t => `<span class="chip">${t}</span>`).join("");
          if (ev.budget) {
            // P1-1：mock 与 ReAct 路径的 trace 现在同形（都带 budget/iterations/llm_usage），统一展示
            const bk = ev.budget;
            const it = ev.iterations ? ` · 迭代${ev.iterations}轮` : "";
            traceEl.innerHTML = `${chips} 素材${ev.retrieved_total||0}条${it} | 预算 ${bk.tokens_total||0}/${bk.max_context} ${bk.within_budget ? "✓" : "超"}`;
          } else {
            // 兜底：仅防御旧服务端；正常前端收到的 trace 一定带 budget
            const it = ev.iterations ? ` · 迭代${ev.iterations}轮` : "";
            traceEl.innerHTML = `${chips}${it} ${ev.retrieved_total!=null ? "素材"+ev.retrieved_total+"条" : ""}`;
          }
          // 最终 trace 带累计 llm_usage：覆盖"最后一轮"的单次 usage，展示整问累计
          if (ev.llm_usage && ev.llm_usage.total) {
            const u = ev.llm_usage;
            usageEl.textContent = `累计 prompt ${u.prompt} + completion ${u.completion} = ${u.total}`
              + (ev.iterations ? `（共 ${ev.iterations} 轮调用）` : "");
          }
        } else if (ev.type === "reasoning") {
          reasonAcc += ev.text; rBody.textContent = reasonAcc;
          if (!rDetails.open) rDetails.querySelector("summary").classList.add("thinking-dot");
        } else if (ev.type === "content") {
          contentAcc += ev.text;
          bodyEl.innerHTML = mdToHtml(contentAcc);
          rDetails.querySelector("summary")?.classList.remove("thinking-dot");
        } else if (ev.type === "usage") {
          const u2 = ev.usage || {};
          usageEl.textContent = `prompt ${u2.prompt} + completion ${u2.completion} = ${u2.total}`;
        } else if (ev.type === "error") {
          bodyEl.innerHTML = `<span style="color:#c00">错误: ${esc(ev.message)}</span>`;
        }
        bodyEl.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    }
    if (contentAcc) convo.push({ role: "user", content: q }, { role: "assistant", content: contentAcc });
  } catch (e) {
    if (e.name === "AbortError") bodyEl.innerHTML = "<span style='color:#888'>已停止</span>";
    else bodyEl.innerHTML = `<span style="color:#c00">流式读取错误: ${esc(String(e))}</span>`;
  }
  $("send-btn").disabled = false; $("stop-btn").hidden = true; abortCtrl = null;
}

$("send-btn").onclick = sendChat;
$("stop-btn").onclick = () => abortCtrl && abortCtrl.abort();
$("clear-btn").onclick = () => { convo = []; $("messages").innerHTML = ""; };
$("question").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); }
});
