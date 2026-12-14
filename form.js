/* Форма платежу OROT у Telegram (Mini App).
   Дані — у фрагменті «#»: «j» + base64url(JSON) або «z» + base64url(deflate-raw(JSON)).
   Списки — лише назви; форма повертає номери в списках і ключ «t», бот сам знає uid-и.
   Мережевих запитів сторінка не робить. */
(function () {
  "use strict";

  var TEXT = {
    uk: {
      new: "Новий платіж", edit: "Зміна платежу", repeat: "Повтор платежу", sub: "Заповніть форму",
      title: "Назва", cp: "Контрагент", cp_ph: "Пошук за назвою",
      cp_hint: "Немає в списку — залиште порожнім і напишіть назву в примітці",
      cat: "Категорія", cat_ph: "Пошук категорії", dept: "Відділ", no_dept: "Без відділу",
      amount: "Сума", kind: "Тип",
      once: "Разовий",
      once_cap: "Одноразова або нечаста покупка. Форма оплати: одразу вся сума (рахунок закривається)",
      debt: "Борг",
      debt_cap: "Сума боргу без чіткої кінцевої дати. Форма оплати: по частинам; повне погашення (рахунок залишається відкритим)",
      from: "Оплатити з", to: "Оплатити до", to_opt: "Оплатити до (необов'язково)",
      methods: "Спосіб оплати — можна кілька",
      m_cash: "Готівка", m_card: "Картка (термінал)", m_account: "Рахунок (безготівковий)",
      note: "Примітка", send: "Надіслати", nothing: "Нічого не знайдено",
      e_title: "Вкажіть назву", e_cat: "Виберіть категорію", e_amount: "Вкажіть суму більше нуля",
      e_from: "Вкажіть дату", e_to: "Вкажіть, до якої дати оплатити", e_order: "«До» раніше, ніж «з»",
      e_methods: "Відмітьте хоча б один спосіб", e_big: "Забагато тексту: скоротіть назву або примітку",
      broken: "Форму відкрито без даних. Відкрийте її кнопкою «Новий платіж» у боті."
    },
    en: {
      new: "New payment", edit: "Edit payment", repeat: "Repeat payment", sub: "Fill in the form",
      title: "Title", cp: "Counterparty", cp_ph: "Search by name",
      cp_hint: "Not in the list? Leave it empty and write the name in the note",
      cat: "Category", cat_ph: "Search category", dept: "Department", no_dept: "No department",
      amount: "Amount", kind: "Type",
      once: "One-off",
      once_cap: "A one-off or infrequent purchase. Payment: the whole amount at once (the bill is closed)",
      debt: "Debt",
      debt_cap: "A debt with no fixed end date. Payment: in parts; full repayment (the bill stays open)",
      from: "Pay from", to: "Pay by", to_opt: "Pay by (optional)",
      methods: "Payment method — several allowed",
      m_cash: "Cash", m_card: "Card (terminal)", m_account: "Bank transfer",
      note: "Note", send: "Send", nothing: "Nothing found",
      e_title: "Enter a title", e_cat: "Choose a category", e_amount: "Enter an amount above zero",
      e_from: "Enter a date", e_to: "Enter the date to pay by", e_order: "“By” is earlier than “from”",
      e_methods: "Tick at least one method", e_big: "Too much text: shorten the title or note",
      broken: "The form was opened without data. Open it with the “New payment” button in the bot."
    }
  };

  var tg = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData !== undefined
    ? window.Telegram.WebApp : null;
  var inTelegram = !!(tg && tg.platform && tg.platform !== "unknown");
  var $ = function (id) { return document.getElementById(id); };
  var D, L, T, state = { cp: null, cat: null, sub: null, cur: "UAH", kind: "once" };

  function b64bytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function readFragment() {
    /* усередині Promise: будь-який збій розбору (старий iPhone без DecompressionStream, зіпсоване посилання)
       стає .catch → повідомлення «форма не відкрилась», а не порожня сторінка */
    return new Promise(function (resolve) {
      /* дані в ?d=… (Telegram Desktop замінює фрагмент #… своїми даними); #… — для старих посилань */
      var code = new URLSearchParams(location.search).get("d") ||
                 decodeURIComponent((location.hash || "").slice(1)).split("&tgWebApp")[0];
      var kind = code.charAt(0), bytes = b64bytes(code.slice(1));
      if (kind === "j") return resolve(JSON.parse(new TextDecoder().decode(bytes)));
      if (kind !== "z") throw new Error("no data");
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      resolve(new Response(stream).text().then(JSON.parse));
    });
  }

  /* ---------- пошук у списку ---------- */

  function norm(s) { return (s || "").toLowerCase().replace(/[’'`]/g, "").replace(/\s+/g, " ").trim(); }

  function picker(key, items, onPick) {
    var field = document.querySelector('[data-f="' + key + '"]');
    var input = $(key), menu = field.querySelector(".menu"), clear = field.querySelector(".clear");
    var active = -1, shown = [];

    function render() {
      var q = norm(input.value), html = [];
      shown = items.filter(function (it) { return !q || it.search.indexOf(q) >= 0 || it.group; });
      if (q) shown = shown.filter(function (it, i) {
        if (!it.group) return true;
        var next = shown[i + 1];
        return next && !next.group;
      });
      shown.forEach(function (it, i) {
        if (it.group) { html.push('<li class="group">' + esc(it.label) + "</li>"); return; }
        html.push('<li role="option" data-i="' + i + '" class="' + (it.sub ? "sub" : "") + '"' +
                  (i === active ? ' aria-selected="true"' : "") + ">" + esc(it.label) + "</li>");
      });
      if (!shown.some(function (it) { return !it.group; })) html = ['<li class="empty">' + T.nothing + "</li>"];
      menu.innerHTML = html.join("");
    }
    function open() { active = -1; render(); menu.hidden = false; }
    function close() { menu.hidden = true; }
    function choose(it) {
      input.value = it.text; clear.hidden = false; close(); onPick(it);
      field.classList.remove("bad"); var e = field.querySelector(".err"); if (e) e.textContent = "";
    }
    input.addEventListener("focus", open);
    input.addEventListener("input", function () { onPick(null); clear.hidden = !input.value; open(); });
    input.addEventListener("blur", function () { setTimeout(close, 150); });
    input.addEventListener("keydown", function (e) {
      var opts = shown.map(function (it, i) { return it.group ? -1 : i; }).filter(function (i) { return i >= 0; });
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        var pos = opts.indexOf(active) + (e.key === "ArrowDown" ? 1 : -1);
        active = opts[Math.max(0, Math.min(opts.length - 1, pos))];
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        var pick = active >= 0 ? shown[active] : (opts.length === 1 ? shown[opts[0]] : null);
        if (pick) choose(pick);
      } else if (e.key === "Escape") close();
    });
    menu.addEventListener("mousedown", function (e) {
      var li = e.target.closest("li[data-i]");
      if (li) { e.preventDefault(); choose(shown[+li.dataset.i]); }
    });
    clear.addEventListener("click", function () { input.value = ""; clear.hidden = true; onPick(null); input.focus(); });
    return { set: function (it) { if (it) { input.value = it.text; clear.hidden = false; } } };
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  /* ---------- побудова ---------- */

  function build() {
    L = D.lang === "en" ? "en" : "uk"; T = TEXT[L];
    document.documentElement.lang = L;
    $("h-title").textContent = T[D.op] || T.new;
    $("h-sub").textContent = T.sub;
    document.querySelectorAll("[data-t]").forEach(function (el) { el.textContent = T[el.dataset.t]; });
    document.querySelectorAll("[data-t-ph]").forEach(function (el) { el.placeholder = T[el.dataset.tPh]; });

    var cps = (D.cps || []).map(function (n, i) { return { idx: i, label: n, text: n, search: norm(n) }; });
    var cats = [];
    (D.cats || []).forEach(function (c, ci) {
      cats.push({ cat: ci, subIdx: null, label: c[0], text: c[0], search: norm(c[0]) });
      (c[1] || []).forEach(function (s, si) {
        cats.push({ cat: ci, subIdx: si, sub: true, label: s, text: c[0] + " · " + s, search: norm(c[0] + " " + s) });
      });
    });
    var cpPick = picker("cp", cps, function (it) { state.cp = it ? it.idx : null; });
    var catPick = picker("cat", cats, function (it) {
      state.cat = it ? it.cat : null; state.sub = it ? it.subIdx : null;
    });

    var dept = $("dept");
    dept.innerHTML = '<option value="">' + esc(T.no_dept) + "</option>" + (D.deps || []).map(function (n, i) {
      return '<option value="' + i + '">' + esc(n) + "</option>";
    }).join("");

    document.querySelectorAll("#cur button").forEach(function (b) {
      b.setAttribute("role", "radio");
      b.addEventListener("click", function () { setCur(b.dataset.cur); });
    });
    document.querySelectorAll(".kind").forEach(function (b) {
      b.setAttribute("role", "radio");
      b.addEventListener("click", function () { setKind(b.dataset.kind); });
    });
    $("amount").addEventListener("input", function () {
      var v = this.value.replace(/[^\d,.\s]/g, "").replace(/\./g, ",");
      var parts = v.replace(/\s/g, "").split(",");
      var int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
      this.value = parts.length > 1 ? int + "," + parts.slice(1).join("").slice(0, 2) : int;
    });

    /* заповнене (змінити / повторити / після помилки) */
    var p = D.pre || {};
    $("title").value = p.title || "";
    if (p.cp != null && cps[p.cp]) { state.cp = p.cp; cpPick.set(cps[p.cp]); }
    if (p.cat != null && D.cats[p.cat]) {
      state.cat = p.cat; state.sub = p.sub != null ? p.sub : null;
      var c = D.cats[p.cat];
      catPick.set({ text: state.sub != null && c[1][state.sub] ? c[0] + " · " + c[1][state.sub] : c[0] });
    }
    var d = p.dept != null ? p.dept : D.dept_default;
    dept.value = d != null ? String(d) : "";
    $("amount").value = p.amount || "";
    if (p.amount) $("amount").dispatchEvent(new Event("input"));
    setCur(p.cur || "UAH");
    setKind(p.kind || "once");
    $("from").value = p.from || D.today || "";
    $("to").value = p.to || "";
    var methods = p.methods || [];
    document.querySelectorAll(".checks input").forEach(function (ch) { ch.checked = methods.indexOf(ch.value) >= 0; });
    $("note").value = p.note || "";

    $("form").addEventListener("submit", function (e) { e.preventDefault(); send(); });
    $("app").hidden = false;

    if (inTelegram) {
      document.body.classList.add("in-tg");
      tg.ready(); tg.expand();
      tg.MainButton.setParams({ text: T.send, color: "#5b2a4e", text_color: "#ffffff", is_visible: true, is_active: true });
      tg.MainButton.onClick(send);
    }
  }

  function setCur(cur) {
    state.cur = cur;
    document.querySelectorAll("#cur button").forEach(function (b) { b.setAttribute("aria-checked", b.dataset.cur === cur); });
  }
  function setKind(kind) {
    state.kind = kind;
    document.querySelectorAll(".kind").forEach(function (b) { b.setAttribute("aria-checked", b.dataset.kind === kind); });
    $("to-label").textContent = kind === "debt" ? T.to_opt : T.to;
  }

  /* ---------- перевірка і надсилання ---------- */

  function fail(key, msg) {
    var f = document.querySelector('[data-f="' + key + '"]');
    f.classList.add("bad"); f.querySelector(".err").textContent = msg;
    return f;
  }

  function send() {
    document.querySelectorAll(".field.bad").forEach(function (f) { f.classList.remove("bad"); f.querySelector(".err").textContent = ""; });
    var bad = [], amount = $("amount").value.replace(/\s/g, ""), num = parseFloat(amount.replace(",", "."));
    var methods = Array.prototype.filter.call(document.querySelectorAll(".checks input"), function (c) { return c.checked; })
      .map(function (c) { return c.value; });
    var from = $("from").value, to = $("to").value;
    if (!$("title").value.trim()) bad.push(fail("title", T.e_title));
    if (state.cat == null) bad.push(fail("cat", T.e_cat));
    if (!(num > 0)) bad.push(fail("amount", T.e_amount));
    if (!from) bad.push(fail("from", T.e_from));
    if (state.kind === "once" && !to) bad.push(fail("to", T.e_to));
    if (from && to && to < from) bad.push(fail("to", T.e_order));
    if (!methods.length) bad.push(fail("methods", T.e_methods));
    if (bad.length) { bad[0].scrollIntoView({ block: "center" }); hapticError(); return; }

    var deptVal = $("dept").value;
    var data = JSON.stringify({
      v: 1, t: D.t, nonce: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
      op: D.op || "new", id: D.id || null, title: $("title").value.trim(), cp: state.cp, cat: state.cat,
      sub: state.sub, dept: deptVal === "" ? null : +deptVal, amount: amount, cur: state.cur, kind: state.kind,
      from: from, to: to || null, methods: methods, note: $("note").value.trim()
    });
    if (new TextEncoder().encode(data).length > 4096) { fail("note", T.e_big).scrollIntoView({ block: "center" }); return; }
    if (inTelegram) tg.sendData(data);
    else { console.log("sendData", data); window.__sent = data; }
  }

  function hapticError() {
    if (inTelegram && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("error");
  }

  readFragment().then(function (d) { D = d; build(); }).catch(function () {
    var lang = (navigator.language || "uk").slice(0, 2) === "en" ? "en" : "uk";
    $("broken").textContent = TEXT[lang].broken; $("broken").hidden = false;
  });
})();
