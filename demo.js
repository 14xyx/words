"use strict";

window.createStudyDemo = function createStudyDemo({
  words, byId, byUnit, find, show, element, readProfile, updateProfile, startSession
}) {
  const units = [...byUnit.keys()];
  const previewLength = 5;
  let expanded = false;

  function emptyStudy() {
    return { unit: 1, saved: {}, seen: {}, rounds: {} };
  }

  function readStudy() {
    return readProfile().study ?? emptyStudy();
  }

  function changeStudy(change) {
    updateProfile(profile => {
      profile.study ??= emptyStudy();
      change(profile.study);
    });
  }

  function savedIds(study = readStudy()) {
    return Object.keys(study.saved).filter(id => byId.has(id));
  }

  function syncBadge() {
    const badge = document.querySelector("#book-count");
    const count = savedIds().length;
    badge.textContent = count;
    badge.hidden = count === 0;
  }

  function selectUnit(unit) {
    expanded = false;
    changeStudy(study => { study.unit = unit; });
    updateWordList();
  }

  function bookmarkIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const path = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 20 24");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", "M4 3h12v17l-6-4-6 4V3Z");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function wordRow(word, study, mode) {
    const row = element("li", "word-row");
    const open = element("button", "word-open");
    open.type = "button";
    const spelling = element("span", "word-title", word.spelling);
    const part = element("span", "tag", word.pos);
    spelling.lang = part.lang = "en";
    open.append(spelling, part);
    if (mode === "book") open.append(element("span", "word-state", "Unit " + word.unit));
    else if (study.seen[word.id]) {
      open.append(element("span", "word-state", study.seen[word.id] === "known" ? "已记住" : "已背过"));
    }
    open.addEventListener("click", () => begin(mode, word.id));

    const bookmark = element("button", "bookmark");
    bookmark.type = "button";
    bookmark.append(bookmarkIcon());
    function syncBookmark(saved) {
      bookmark.setAttribute("aria-pressed", String(saved));
      bookmark.setAttribute("aria-label", word.spelling + (saved ? " · 移出背诵本" : " · 加入背诵本"));
    }
    syncBookmark(Boolean(study.saved[word.id]));
    bookmark.addEventListener("click", () => {
      let saved;
      changeStudy(current => {
        saved = !current.saved[word.id];
        if (saved) current.saved[word.id] = true;
        else delete current.saved[word.id];
      });
      if (mode === "book") {
        const next = row.nextElementSibling ?? row.previousElementSibling;
        const nextId = next?.dataset.wordId;
        renderBook();
        const rows = Array.from(find("#book-list").children);
        const nextRow = rows.find(item => item.dataset.wordId === nextId);
        (nextRow?.querySelector(".bookmark") ?? find("#book-title")).focus();
      } else {
        syncBookmark(saved);
      }
    });
    row.dataset.wordId = word.id;
    row.append(open, bookmark);
    return row;
  }

  function updateWordList() {
    const study = readStudy();
    const unit = byUnit.has(study.unit) ? study.unit : 1;
    const entries = byUnit.get(unit);
    const mode = "unit" + unit;
    const round = study.rounds[mode];
    const progress = entries.filter(word => study.seen[word.id]).length;
    find("#study-unit-name").textContent = "Unit " + unit + " 词表";
    find("#study-unit-progress").textContent = "已背 " + progress + " / " + entries.length + " 词";
    const start = find("#start-study");
    start.textContent = round && round.index < round.ids.length ? "继续背词" : "开始背词";
    start.disabled = entries.length === 0;
    for (const button of find("#study-units").children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.unit) === unit));
    }
    const visible = expanded ? entries : entries.slice(0, previewLength);
    find("#study-list").replaceChildren(...visible.map(word => wordRow(word, study, mode)));
    const toggle = find("#toggle-word-list");
    toggle.hidden = entries.length <= previewLength;
    toggle.textContent = expanded ? "收起词表" : "查看全部 " + entries.length + " 词";
    toggle.setAttribute("aria-expanded", String(expanded));
  }

  function renderLists() {
    find("#total-words").textContent = words.length + " 词";
    for (const unit of units) {
      const button = element("button", "study-tab", "Unit " + unit);
      button.type = "button";
      button.dataset.unit = unit;
      button.addEventListener("click", () => selectUnit(unit));
      find("#study-units").append(button);
    }
    find("#start-study").addEventListener("click", () => begin("unit" + readStudy().unit));
    find("#toggle-word-list").addEventListener("click", () => {
      const closing = expanded;
      expanded = !expanded;
      updateWordList();
      if (closing) find("#toggle-word-list").scrollIntoView({ block: "nearest" });
    });
    updateWordList();
  }

  function renderBook() {
    show("book");
    const study = readStudy();
    const saved = savedIds(study);
    find("#book-description").textContent = saved.length
      ? saved.length + " 个待记忆的词"
      : "背词时遇到容易忘的词，可以先收藏到这里。";
    const button = find("#review-book");
    button.hidden = saved.length === 0;
    button.addEventListener("click", () => begin("book"));
    find("#book-list").replaceChildren(...saved.map(id => wordRow(byId.get(id), study, "book")));
  }

  function begin(mode, firstId) {
    const study = readStudy();
    const hash = "#study/" + mode;
    const active = study.rounds[mode];
    if (firstId || !active || active.index >= active.ids.length) {
      const ids = mode === "book" ? savedIds(study) : byUnit.get(Number(mode.slice(4))).map(word => word.id);
      const index = firstId ? ids.indexOf(firstId) : 0;
      if (index < 0 || ids.length === 0) return;
      const ordered = ids.slice(index).concat(ids.slice(0, index));
      changeStudy(current => {
        current.rounds[mode] = { ids: ordered, index: 0, revealed: false };
      });
    }
    if (location.hash === hash) renderCard(mode);
    else location.hash = hash;
  }

  function renderDone(mode, round, study) {
    show("study-done");
    const review = mode === "book";
    const remaining = savedIds(study).length;
    if (review) {
      find("#study-done-back").href = "#book";
      find("#study-done-back").textContent = "← 返回背诵本";
    }
    find("#study-done-summary").textContent = "本轮背了 " + round.ids.length + " 个词 · 背诵本还有 " + remaining + " 个词。";
    const test = find("#study-test");
    test.hidden = review;
    if (!review) test.addEventListener("click", () => startSession(mode));
  }

  function renderCard(mode, focus = false) {
    const study = readStudy();
    const round = study.rounds[mode];
    if (!round?.ids.length || !round.ids.every(id => byId.has(id))) return false;
    if (round.index >= round.ids.length) {
      renderDone(mode, round, study);
      if (focus) find("#study-done-back").focus();
      return true;
    }
    show("study-card");
    const word = byId.get(round.ids[round.index]);
    const review = mode === "book";
    if (review) {
      find("#study-back").href = "#book";
      find("#study-back").textContent = "← 返回背诵本";
    }
    find("#study-mode").textContent = review ? "二次记忆" : "Unit " + word.unit + " 背诵";
    find("#study-step").textContent = "第 " + (round.index + 1) + " / " + round.ids.length + " 词";
    find("#study-remaining").textContent = "背诵本 " + savedIds(study).length + " 词";
    find("#study-progress").max = round.ids.length;
    find("#study-progress").value = round.index;
    find("#study-pos").textContent = word.pos;
    find("#study-spelling").textContent = word.spelling;
    const meaning = find("#study-meaning");
    const reveal = find("#reveal-meaning");
    const actions = find(".study-actions");
    const repeat = find("#study-repeat");
    repeat.textContent = review ? "再看一遍" : "加入背诵本";
    function displayMeaning() {
      reveal.setAttribute("aria-expanded", "true");
      reveal.hidden = true;
      meaning.hidden = false;
      meaning.textContent = word.definition;
      actions.hidden = false;
    }
    if (round.revealed) displayMeaning();
    reveal.addEventListener("click", () => {
      changeStudy(current => { current.rounds[mode].revealed = true; });
      displayMeaning();
      repeat.focus();
    });
    function record(known) {
      changeStudy(current => {
        current.seen[word.id] = known ? "known" : "review";
        if (known) delete current.saved[word.id];
        else current.saved[word.id] = true;
        current.rounds[mode].index += 1;
        current.rounds[mode].revealed = false;
      });
      renderCard(mode, true);
    }
    repeat.addEventListener("click", () => record(false));
    find("#study-known").addEventListener("click", () => record(true));
    if (focus) (round.revealed ? repeat : reveal).focus({ preventScroll: true });
    return true;
  }

  function renderRoute(hash) {
    if (hash === "#book") {
      renderBook();
      return true;
    }
    const mode = /^#study\/(book|unit[1-4])$/.exec(hash)?.[1];
    return Boolean(mode && renderCard(mode));
  }

  return { renderLists, renderRoute, syncBadge };
};
