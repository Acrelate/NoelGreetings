// 左侧代码编辑器 + 右侧祝福面板。
// 两者都按主时钟 T 渲染（可跳过/重播），内部只做最小 DOM 差量更新。

import {
  CODE_LINES, T_MERRY, MERRY_STEP, T_TO, BLESSING_LINES, BLESSING_STARTS, BLESSING_CPS,
} from "./timeline.js";

const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const KEYWORD = /^(const|await|new)\b/;

// 极简分词：注释 / 字符串 / 关键字 / 标识符 / 其余
function tokenize(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    if (src.startsWith("//", i)) { out.push({ c: "cm", t: src.slice(i) }); break; }
    if (src[i] === '"') {
      const j = src.indexOf('"', i + 1); const end = j < 0 ? src.length : j + 1;
      out.push({ c: "st", t: src.slice(i, end) }); i = end; continue;
    }
    const rest = src.slice(i);
    const kw = rest.match(KEYWORD);
    if (kw) { out.push({ c: "kw", t: kw[0] }); i += kw[0].length; continue; }
    const id = rest.match(/^[A-Za-z_][\w$]*/);
    if (id) { out.push({ c: "id", t: id[0] }); i += id[0].length; continue; }
    out.push({ c: "pn", t: src[i] }); i++;
  }
  return out;
}

function renderTokens(tokens, n) {
  let html = "", left = n;
  for (const tk of tokens) {
    if (left <= 0) break;
    const take = Math.min(tk.t.length, left);
    html += `<i class="tk-${tk.c}">${esc(tk.t.slice(0, take))}</i>`;
    left -= take;
  }
  return html;
}

export function createEditor(root) {
  const tab = document.createElement("div"); tab.className = "ed-tab"; tab.textContent = "noel.js";
  const code = document.createElement("div"); code.className = "ed-code";
  const caret = document.createElement("span"); caret.className = "caret";
  root.append(tab, code);
  const rows = CODE_LINES.map(l => {
    const row = document.createElement("div"); row.className = "ed-row";
    const num = document.createElement("span"); num.className = "ed-num"; num.textContent = l.no;
    const body = document.createElement("span"); body.className = "ed-body";
    const text = document.createElement("span"); body.append(text);
    row.append(num, body); code.append(row);
    return { row, body, text, tokens: tokenize(l.src), len: l.src.length, start: l.t, cps: l.cps, chars: -1, n: 0 };
  });

  function sync(T) {
    root.classList.toggle("finished", T >= T_MERRY - .35);
    // 先统一计算每行的可见字数，再一次性渲染（单遍渲染，避免正文重绘把光标抹掉）
    rows.forEach(r => {
      r.n = r.start < T && r.cps > 0 ? Math.min(r.len, Math.floor((T - r.start) * r.cps)) : 0;
    });
    const typing = rows.findIndex(r => r.n > 0 && r.n < r.len);
    const current = rows.reduce((acc, r, i) => r.n > 0 ? i : acc, -1);
    rows.forEach(r => {
      r.row.classList.toggle("on", T >= r.start && (r.n > 0 || r.len === 0));
      if (r.n !== r.chars) {
        r.chars = r.n;
        r.text.innerHTML = renderTokens(r.tokens, r.n);
      }
    });
    const active = rows[typing >= 0 ? typing : current]?.body;
    if (active && caret.parentNode !== active) active.append(caret);
    if (!active) caret.remove();
  }
  return { sync };
}

export function createMessage(root) {
  const merry = document.createElement("h2"); merry.className = "msg-merry";
  const letters = [..."Merry Christmas"].map(ch => {
    const s = document.createElement("span"); s.textContent = ch; s.style.whiteSpace = "pre";
    merry.append(s); return s;
  });
  const to = document.createElement("div"); to.className = "msg-to"; to.textContent = "TO:亲爱的你";
  const list = document.createElement("div"); list.className = "msg-lines";
  const caret = document.createElement("span"); caret.className = "caret";
  const rows = BLESSING_LINES.map(src => {
    const row = document.createElement("div"); row.className = "msg-line";
    const body = document.createElement("span"); row.append(body); list.append(row);
    return { row, body, len: src.length, chars: -1 };
  });
  root.append(merry, to, list);

  function sync(T) {
    letters.forEach((s, i) => s.classList.toggle("in", T >= T_MERRY + i * MERRY_STEP));
    to.classList.toggle("in", T >= T_TO);
    // 先统一计算每行的可见字数，再渲染（避免逐行累加状态造成多行光标）
    rows.forEach((r, i) => {
      const st = BLESSING_STARTS[i];
      r.n = st < T ? Math.min(r.len, Math.floor((T - st) * BLESSING_CPS)) : 0;
    });
    const typing = rows.findIndex(r => r.n > 0 && r.n < r.len);
    rows.forEach((r, i) => {
      r.row.classList.toggle("on", r.n > 0);
      if (r.n !== r.chars) {
        r.chars = r.n;
        r.body.textContent = BLESSING_LINES[i].slice(0, r.n);
      }
    });
    const active = rows[typing]?.row;
    if (active && caret.parentNode !== active) active.append(caret);
    if (!active) caret.remove();
  }
  return { sync };
}
