/* تطبيق موقع التدريب على الاختبار التربوي العام - بلا أي اعتماديات */
(function () {
  "use strict";

  var page, params, navigation = 0, privateLocalPractice = false, offline;
  var fmt = new Intl.NumberFormat("ar-SA");
  var numAr = function (n) { return fmt.format(n); };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fetchJSON(url) {
    var embedded = document.getElementById("offline-bank");
    if (embedded) {
      offline = offline || JSON.parse(embedded.textContent);
      return Promise.resolve(offline[url]);
    }
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("تعذر تحميل " + url);
      return r.json();
    });
  }
  function loadCitations(manifest) {
    if (!manifest.item_source_file) return Promise.resolve(new Map());
    return fetchJSON("bank/" + manifest.item_source_file).then(function (ledger) {
      var map = new Map();
      ledger.citations.forEach(function (c) {
        var url;
        try { url = new URL(c.url); } catch (_) { return; }
        if (url.protocol !== "https:" || url.username || url.password) return;
        var key = c.id + "@" + c.version;
        var entries = map.get(key) || [];
        entries.push(c);
        map.set(key, entries);
      });
      return map;
    });
  }
  function addCitations(card, question, citations) {
    if (!question.source || question.source.kind !== "original" || question.status !== "approved") return;
    var entries = citations.get(question.id + "@" + question.version);
    if (!entries || !entries.length) return;
    var box = el("aside", "item-source");
    box.appendChild(el("strong", null, "سؤال تدريبي أصلي أُعدّ بالاستناد إلى:"));
    var list = el("ul");
    entries.forEach(function (c) {
      var li = el("li");
      var link = el("a", null, c.title + "، " + c.locator);
      link.href = c.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      li.appendChild(link);
      list.appendChild(li);
    });
    box.appendChild(list);
    card.appendChild(box);
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function shuffleChoices(q) {
    var order = shuffle([0,1,2,3]);
    return Object.assign({}, q, { choices: order.map(function (i) { return q.choices[i]; }), answer: order.indexOf(q.answer) });
  }
  function configureBank(manifest) {
    var onThisDevice = location.protocol === "file:" || ["localhost", "127.0.0.1", "[::1]"].indexOf(location.hostname) !== -1;
    privateLocalPractice = onThisDevice && manifest.private_local_practice === true;
  }
  function visibleQuestions(qs) {
    return qs.filter(function (q) { return (q.status === "approved" || (q.status === "draft" && q.source.kind === "original" && privateLocalPractice)) && q.source.kind !== "link_only"; });
  }
  function subName(std, subId) {
    var s = std.substandards.filter(function (x) { return x.id === subId; })[0];
    return s ? s.name : subId;
  }

  /* ---------- الصفحة الرئيسية ---------- */
  function renderHome(manifest, banks) {
    var host = document.getElementById("domains");
    var totalApproved = 0, totalTarget = 0;
    manifest.domains.forEach(function (dom) {
      var h = el("div", "domain-title");
      h.appendChild(el("h2", null, "المجال " + numAr(dom.id) + ": " + dom.name));
      h.appendChild(el("span", "w", "الوزن التدريبي " + numAr(dom.weight_pct) + "٪"));
      host.appendChild(h);
      var grid = el("div", "std-grid");
      dom.standards.forEach(function (sid) {
        var std = manifest.standards.filter(function (s) { return s.id === sid; })[0];
        var qs = visibleQuestions(banks[sid].questions);
        totalApproved += qs.length; totalTarget += std.target_count;
        var a = el("a", "std-card");
        a.href = "#section?std=" + sid;
        var num = el("span", "num", numAr(sid));
        var h3 = el("h3", null, std.name);
        a.appendChild(num); a.appendChild(h3);
        a.appendChild(el("div", "meta",
          numAr(qs.length) + " متاح من هدف " + numAr(std.target_count) + " · الوزن " + numAr(std.weight_pct) + "٪"));
        var bar = el("div", "bar");
        var fill = el("span");
        fill.style.width = Math.min(100, Math.round(100 * qs.length / std.target_count)) + "%";
        bar.appendChild(fill); a.appendChild(bar);
        grid.appendChild(a);
      });
      host.appendChild(grid);
    });
    document.getElementById("bank-total").textContent =
      "يضم البنك حاليًا " + numAr(totalApproved) + " سؤالًا تدريبيًا في " + numAr(manifest.standards.length) + " معايير. الهدف " + numAr(totalTarget) + " سؤالًا.";
    document.getElementById("source-note").textContent = manifest.source_note;
    document.getElementById("taxonomy-note").textContent = manifest.taxonomy_note || "";
    document.getElementById("version-note").textContent = "نسخة البنك: " + manifest.bank_version;
  }

  /* ---------- صفحة المعيار: مذاكرة أو اختبار قصير ---------- */
  function initSection() {
    var sid = Number(params.get("std"));
    var run = navigation;
    fetchJSON("bank/manifest.json").then(function (manifest) {
      if (run !== navigation) return;
      configureBank(manifest);
      var std = manifest.standards.filter(function (s) { return s.id === sid; })[0];
      if (!std) { document.getElementById("app").textContent = "معيار غير معروف."; return; }
      return Promise.all([fetchJSON("bank/" + std.file), loadCitations(manifest)]).then(function (files) {
        if (run !== navigation) return;
        var qs = visibleQuestions(files[0].questions);
        var citations = files[1];
        document.getElementById("std-title").textContent = "المعيار " + numAr(sid) + ": " + std.name;
        document.getElementById("std-meta").textContent =
          numAr(qs.length) + " سؤالًا تدريبيًا · الوزن التدريبي " + numAr(std.weight_pct) + "٪";
        document.getElementById("source-note").textContent = manifest.source_note;
    document.getElementById("taxonomy-note").textContent = manifest.taxonomy_note || "";
    document.getElementById("version-note").textContent = "نسخة البنك: " + manifest.bank_version;
        var mode = params.get("mode") === "quiz" ? "quiz" : "study";
        var tabStudy = document.getElementById("tab-study");
        var tabQuiz = document.getElementById("tab-quiz");
        function setMode(m) {
          mode = m;
          tabStudy.classList.toggle("active", m === "study");
          tabQuiz.classList.toggle("active", m === "quiz");
          tabStudy.setAttribute("aria-pressed", String(m === "study"));
          tabQuiz.setAttribute("aria-pressed", String(m === "quiz"));
          if (!qs.length) { document.getElementById("app").textContent = "لا تتوفر أسئلة لهذا المعيار حاليًا."; return; }
          if (m === "study") renderStudy(std, qs, citations); else renderQuiz(std, qs, citations);
        }
        tabStudy.onclick = function () { setMode("study"); };
        tabQuiz.onclick = function () { setMode("quiz"); };
        setMode(mode);
      });
    }).catch(function (e) { if (run === navigation) showError(e); });
  }

  function renderStudy(std, qs, citations) {
    var app = document.getElementById("app");
    app.innerHTML = "";
    var order = shuffle(qs).slice(0, 12).map(shuffleChoices);
    var i = 0, score = 0;
    function step() {
      app.innerHTML = "";
      if (i >= order.length) {
        var s = el("div", "score");
      s.tabIndex = -1;
        s.appendChild(el("div", "big", score + " / " + order.length));
        s.appendChild(el("div", null, "انتهت جلسة المذاكرة. أعد الجولة أو جرّب وضع الاختبار القصير."));
        var again = el("button", "primary", "إعادة الجلسة");
        again.onclick = function () { renderStudy(std, qs, citations); };
        s.appendChild(again);
        app.appendChild(s);
        return;
      }
      var q = order[i];
      var card = el("div", "card");
      card.appendChild(el("div", "subtag", "المعيار الفرعي " + q.substandard + ": " + subName(std, q.substandard)));
      card.appendChild(el("p", "qtext", (i + 1) + ". " + q.question));
      var box = el("div", "choices");
      var letters = ["أ", "ب", "ج", "د"];
      var answered = false;
      card.tabIndex = -1;
      q.choices.forEach(function (c, ci) {
        var b = el("button", "choice", letters[ci] + ". " + c);
        b.onclick = function () {
          if (answered) return;
          answered = true;
          var right = ci === q.answer;
          if (right) score++;
          Array.prototype.forEach.call(box.children, function (n, ni) {
            n.disabled = true;
            if (ni === q.answer) { n.classList.add("correct"); n.dataset.answerState = "الإجابة الصحيحة"; }
            else if (ni === ci) { n.classList.add("wrong"); n.dataset.answerState = "اختيارك"; }
            else n.classList.add("dim");
          });
          var ex = el("div", "expl");
          ex.appendChild(el("b", null, right ? "إجابة صحيحة. " : "إجابة غير صحيحة. "));
          ex.appendChild(document.createTextNode(q.explanation));
          card.appendChild(ex);
          addCitations(card, q, citations);
          var nav = el("div", "qnav");
          var next = el("button", "primary", i + 1 === order.length ? "عرض النتيجة" : "السؤال التالي");
          next.onclick = function () { i++; step(); };
          nav.appendChild(next);
          nav.appendChild(el("span", "progress", "السؤال " + (i + 1) + " من " + order.length + " · رصيدك " + score));
          card.appendChild(nav);
          next.focus();
        };
        box.appendChild(b);
      });
      card.appendChild(box);
      card.appendChild(el("span", "progress", "السؤال " + (i + 1) + " من " + order.length + " · يظهر الشرح فور الاختيار"));
      app.appendChild(card);
      if (i > 0) card.focus();
    }
    step();
  }

  function renderQuiz(std, qs, citations) {
    var app = document.getElementById("app");
    app.innerHTML = "";
    var picked = shuffle(qs).slice(0, 12).map(shuffleChoices);
    var form = el("div");
    var inputs = [];
    var letters = ["أ", "ب", "ج", "د"];
    picked.forEach(function (q, qi) {
      var card = el("div", "card");
      card.appendChild(el("div", "subtag", "المعيار الفرعي " + q.substandard + ": " + subName(std, q.substandard)));
      card.appendChild(el("p", "qtext", (qi + 1) + ". " + q.question));
      var box = el("div", "choices");
      var group = [];
      q.choices.forEach(function (c, ci) {
        var b = el("button", "choice", letters[ci] + ". " + c);
        b.type = "button";
        b.setAttribute("aria-pressed", "false");
        b.onclick = function () {
          group.forEach(function (n) { n.classList.remove("selected"); n.setAttribute("aria-pressed", "false"); });
          b.classList.add("selected"); b.setAttribute("aria-pressed", "true");
          group.answer = ci;
        };
        group.push(b);
        box.appendChild(b);
      });
      group.answer = -1;
      inputs.push({ q: q, group: group, card: card });
      card.appendChild(box);
      form.appendChild(card);
    });
    var nav = el("div", "qnav");
    var submit = el("button", "primary", "تصحيح الإجابات");
    var unanswered = el("span", "progress");
    unanswered.setAttribute("role", "status");
    nav.appendChild(submit); nav.appendChild(unanswered);
    form.appendChild(nav);
    app.appendChild(form);
    submit.onclick = function () {
      var score = 0, missing = 0;
      inputs.forEach(function (it) {
        if (it.group.answer < 0) { missing++; return; }
        if (it.group.answer === it.q.answer) score++;
      });
      if (missing > 0) {
        unanswered.textContent = "بقي " + missing + " سؤالًا بلا إجابة. أجب عن الكل ثم صحّح.";
        return;
      }
      var s = el("div", "score");
      s.tabIndex = -1;
      s.appendChild(el("div", "big", score + " / " + inputs.length));
      s.appendChild(el("div", null, "نتيجتك في اختبار المعيار القصير. راجع الشرح تحت كل سؤال."));
      var again = el("button", null, "إعادة الاختبار");
      again.onclick = function () { renderQuiz(std, qs, citations); };
      s.appendChild(again);
      app.insertBefore(s, app.firstChild);
      submit.disabled = true; unanswered.textContent = "";
      inputs.forEach(function (it, ix) {
        Array.prototype.forEach.call(it.group, function (n, ni) {
          n.disabled = true;
          n.classList.remove("selected");
          if (ni === it.q.answer) { n.classList.add("correct"); n.dataset.answerState = "الإجابة الصحيحة"; }
          else if (ni === it.group.answer) { n.classList.add("wrong"); n.dataset.answerState = "اختيارك"; }
          else n.classList.add("dim");
        });
        var mark = el("div", "review-item");
        var ok = it.group.answer === it.q.answer;
        mark.appendChild(el("span", "mark " + (ok ? "ok" : "bad"), ok ? "✔ صحيحة" : "✘ خطأ"));
        var ex = el("div", "expl");
        ex.appendChild(el("b", null, "الشرح: "));
        ex.appendChild(document.createTextNode(it.q.explanation));
        it.card.appendChild(mark); it.card.appendChild(ex);
        addCitations(it.card, it.q, citations);
      });
      s.focus();
    };
  }

  /* ---------- الاختبار التجريبي التدريبي (موزون) ---------- */
  function allocate(manifest, banks, n, mode) {
    var alloc = manifest.standards.map(function (s) {
      return { s: s, avail: visibleQuestions(banks[s.id].questions).length, n: 0,
        quota: mode === "balanced" ? n / manifest.standards.length : n * s.weight_pct / 100 };
    });
    for (var i = 0; i < n; i++) {
      var cand = alloc.filter(function (a) { return a.n < a.avail; })
        .sort(function (x, y) { return (y.quota - y.n) - (x.quota - x.n); })[0];
      if (!cand) break;
      cand.n++;
    }
    return alloc;
  }

  function initMock() {
    var run = navigation;
    fetchJSON("bank/manifest.json").then(function (manifest) {
      var loads = manifest.standards.map(function (s) { return fetchJSON("bank/" + s.file); });
      return Promise.all([Promise.all(loads), loadCitations(manifest)]).then(function (files) {
        if (run !== navigation) return;
        var arr = files[0], citations = files[1];
        configureBank(manifest);
        var banks = {};
        manifest.standards.forEach(function (s, i) { banks[s.id] = arr[i]; });
        document.getElementById("source-note").textContent = manifest.source_note;
    document.getElementById("taxonomy-note").textContent = manifest.taxonomy_note || "";
    document.getElementById("version-note").textContent = "نسخة البنك: " + manifest.bank_version;
        var start = document.getElementById("start-mock");
        start.disabled = false;
        start.onclick = function () {
          var n = parseInt(document.getElementById("mock-size").value, 10);
          var mode = document.getElementById("mock-weights").value;
          var alloc = allocate(manifest, banks, n, mode);
          var picked = [];
          alloc.forEach(function (a) {
            shuffle(visibleQuestions(banks[a.s.id].questions)).slice(0, a.n).forEach(function (q) {
              picked.push({ q: shuffleChoices(q), std: a.s });
            });
          });
          if (picked.length !== n) { document.getElementById("app").textContent = "لا تكفي الأسئلة المتاحة لهذا الحجم."; return; }
          renderMock(shuffle(picked), alloc, mode, citations);
          document.getElementById("app").focus();
          start.textContent = "ابدأ جولة جديدة";
        };
      });
    }).catch(function (e) { if (run === navigation) showError(e); });
  }

  function renderMock(picked, alloc, mode, citations) {
    var app = document.getElementById("app");
    app.innerHTML = "";
    var intro = el("div", "notice");
    intro.appendChild(el("strong", null, "اختبار تجريبي تدريبي"));
    intro.appendChild(document.createTextNode(
      mode === "weighted" ? "توزيع تقريبي حسب أوزان الدليل التجريبي، مع التقريب إلى أسئلة كاملة. هذه الجولة لا تمثل شكل الاختبار الرسمي الحالي." : "توزيع متقارب بين المعايير لأغراض المراجعة، وليس توزيعًا رسميًا."));
    app.appendChild(intro);
    var letters = ["أ", "ب", "ج", "د"];
    var inputs = [];
    picked.forEach(function (p, qi) {
      var card = el("div", "card");
      card.appendChild(el("div", "subtag", "المعيار " + p.std.id + ": " + p.std.name));
      card.appendChild(el("p", "qtext", (qi + 1) + ". " + p.q.question));
      var box = el("div", "choices");
      var group = [];
      p.q.choices.forEach(function (c, ci) {
        var b = el("button", "choice", letters[ci] + ". " + c);
        b.type = "button";
        b.setAttribute("aria-pressed", "false");
        b.onclick = function () {
          group.forEach(function (n) { n.classList.remove("selected"); n.setAttribute("aria-pressed", "false"); });
          b.classList.add("selected"); b.setAttribute("aria-pressed", "true");
          group.answer = ci;
        };
        group.push(b);
        box.appendChild(b);
      });
      group.answer = -1;
      inputs.push({ p: p, group: group, card: card });
      card.appendChild(box);
      app.appendChild(card);
    });
    var nav = el("div", "qnav");
    var submit = el("button", "primary", "إنهاء الاختبار وعرض النتيجة");
    var msg = el("span", "progress");
    msg.setAttribute("role", "status");
    nav.appendChild(submit); nav.appendChild(msg);
    app.appendChild(nav);
    submit.onclick = grade;
    function grade() {
      var missing = inputs.filter(function (it) { return it.group.answer < 0; }).length;
      if (missing > 0) {
        msg.textContent = "بقي " + missing + " سؤالًا بلا إجابة.";
        return;
      }
      msg.textContent = "";
      var score = inputs.filter(function (it) { return it.group.answer === it.p.q.answer; }).length;
      var s = el("div", "score");
      s.tabIndex = -1;
      s.appendChild(el("div", "big", score + " / " + inputs.length +
        "  (" + Math.round(100 * score / inputs.length) + "%)"));
      s.appendChild(el("div", null, "النتيجة تدريبية بحتة وليست تقديرًا لدرجة الاختبار الرسمي."));
      app.insertBefore(s, app.children[1]);
      // تفصيل حسب المعيار
      var table = el("table", "breakdown");
      var head = el("tr");
      ["المعيار", "الأسئلة", "الصحيحة"].forEach(function (t) { head.appendChild(el("th", null, t)); });
      table.appendChild(head);
      alloc.forEach(function (a) {
        var mine = inputs.filter(function (it) { return it.p.std.id === a.s.id; });
        var ok = mine.filter(function (it) { return it.group.answer === it.p.q.answer; }).length;
        if (!mine.length) return;
        var tr = el("tr");
        tr.appendChild(el("td", null, a.s.id + " - " + a.s.name));
        tr.appendChild(el("td", null, String(mine.length)));
        tr.appendChild(el("td", null, ok + " (" + Math.round(100 * ok / mine.length) + "%)"));
        table.appendChild(tr);
      });
      app.insertBefore(table, s.nextSibling);
      submit.disabled = true;
      inputs.forEach(function (it) {
        Array.prototype.forEach.call(it.group, function (n, ni) {
          n.disabled = true;
          n.classList.remove("selected");
          if (ni === it.p.q.answer) { n.classList.add("correct"); n.dataset.answerState = "الإجابة الصحيحة"; }
          else if (ni === it.group.answer) { n.classList.add("wrong"); n.dataset.answerState = "اختيارك"; }
          else n.classList.add("dim");
        });
        var ok2 = it.group.answer === it.p.q.answer;
        var mark = el("div", "review-item");
        mark.appendChild(el("span", "mark " + (ok2 ? "ok" : "bad"), ok2 ? "✔ صحيحة" : "✘ خطأ"));
        var ex = el("div", "expl");
        ex.appendChild(el("b", null, "الشرح: "));
        ex.appendChild(document.createTextNode(it.p.q.explanation));
        it.card.appendChild(mark); it.card.appendChild(ex);
        addCitations(it.card, it.p.q, citations);
      });
      s.focus();
    }
  }

  function showError(e) {
    var app = document.getElementById("app") || document.getElementById("bank-total");
    if (app) app.textContent = "حدث خطأ في تحميل البيانات: " + e.message;
  }

  function route() {
    var target = location.hash.slice(1).split("?");
    
    var run = ++navigation;
    page = ["home", "section", "mock", "sources"].indexOf(target[0]) < 0 ? "home" : target[0];
    params = new URLSearchParams(target[1] || "");
    var main = document.getElementById("main");
    main.replaceChildren(document.getElementById("view-" + page).content.cloneNode(true));
    ["home", "mock", "sources"].forEach(function (key) {
      var link = document.getElementById("nav-" + key);
      if (key === page || (page === "section" && key === "home")) { link.classList.add("active"); link.setAttribute("aria-current", "page"); }
      else { link.classList.remove("active"); link.removeAttribute("aria-current"); }
    });
    window.scrollTo(0,0);
    if (run > 1) main.focus({preventScroll:true});
    if (page === "home") {
      fetchJSON("bank/manifest.json").then(function (manifest) {
        var loads = manifest.standards.map(function (s) { return fetchJSON("bank/" + s.file); });
        return Promise.all(loads).then(function (arr) {
          if (run !== navigation) return;
          configureBank(manifest);
          var banks = {};
          manifest.standards.forEach(function (s, i) { banks[s.id] = arr[i]; });
          renderHome(manifest, banks);
        });
      }).catch(function (e) { if (run === navigation) showError(e); });
    } else if (page === "section") {
      initSection();
    } else if (page === "mock") {
      initMock();
    } else if (page === "sources") {
      fetchJSON("bank/manifest.json").then(function (manifest) {
        if (run !== navigation) return;
        document.getElementById("source-note").textContent = manifest.source_note;
        document.getElementById("taxonomy-note").textContent = manifest.taxonomy_note || "";
        document.getElementById("version-note").textContent = "نسخة البنك: " + manifest.bank_version;
      });
    }
  }
  window.addEventListener("hashchange", route);
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelector(".skip").addEventListener("click", function (e) { e.preventDefault(); document.getElementById("main").focus(); });
    route();
  });
})();
