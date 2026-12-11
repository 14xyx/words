"use strict";

window.createStudyDemo = function createStudyDemo({
  words, byId, byUnit, find, show, element, readProfile, updateProfile, startSession
}) {
  const units = [...byUnit.keys()];
  const compact = matchMedia("(max-width: 600px) and (orientation: portrait)");
  const small = matchMedia("(max-height: 670px)");
  const short = matchMedia("(max-height: 590px)");
  const medium = matchMedia("(max-height: 790px)");
  const tall = matchMedia("(min-height: 880px)");
  let wordPage = 0;
  let bookPage = 0;
  let activeReview = null;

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
    wordPage = 0;
    changeStudy(study => { study.unit = unit; });
    updateWordList();
  }

  function rowsPerPage() {
    if (!compact.matches) return 5;
    if (short.matches) return 3;
    if (small.matches) return 4;
    if (medium.matches) return 5;
    return tall.matches ? 7 : 6;
  }

  function paginate(pager, count, size, requested, onPage, noun) {
    const pages = Math.max(1, Math.ceil(count / size));
    const page = Math.max(0, Math.min(requested, pages - 1));
    if (pager.children.length === 0) {
      const previous = element("button", "page-arrow", "‹");
      const next = element("button", "page-arrow", "›");
      previous.type = next.type = "button";
      previous.setAttribute("aria-label", "上一页");
      next.setAttribute("aria-label", "下一页");
      const label = element("span", "page-caption");
      label.setAttribute("aria-live", "polite");
      pager.append(previous, label, next);
    }
    const [previous, label, next] = pager.children;
    const start = page * size;
    pager.hidden = pages === 1;
    previous.disabled = page === 0;
    next.disabled = page === pages - 1;
    previous.onclick = () => {
      onPage(page - 1);
      slideIn(pager.previousElementSibling, -1);
      if (previous.disabled) next.focus();
    };
    next.onclick = () => {
      onPage(page + 1);
      slideIn(pager.previousElementSibling, 1);
      if (next.disabled) previous.focus();
    };
    label.textContent = (start + 1) + "–" + Math.min(start + size, count) + " / " + count + " " + noun;
    return page;
  }

  function slideIn(list, direction) {
    if (!list || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    list.getAnimations().forEach(animation => animation.cancel());
    list.animate(
      [{ opacity: 0.62, transform: "translateX(" + direction * 12 + "px)" },
        { opacity: 1, transform: "translateX(0)" }],
      { duration: 230, easing: "cubic-bezier(.22,.8,.35,1)" }
    );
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
    else if (study.seen[word.id] === "review") {
      open.append(element("span", "word-state", "已背过"));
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
    row.append(open);
    if (mode !== "book" && study.seen[word.id] === "known") {
      const undo = element("button", "word-state word-known-undo");
      undo.type = "button";
      undo.title = "取消已记住";
      undo.setAttribute("aria-label", "取消已记住：" + word.spelling);
      undo.append(element("span", "", "已记住"));
      const arrow = element("span", "word-known-arrow", "↶");
      arrow.setAttribute("aria-hidden", "true");
      undo.append(arrow);
      undo.addEventListener("click", () => {
        changeStudy(current => {
          if (current.seen[word.id] === "known") delete current.seen[word.id];
        });
        updateWordList();
        const replacement = Array.from(find("#study-list").children)
          .find(item => item.dataset.wordId === word.id);
        replacement?.querySelector(".word-open")?.focus({ preventScroll: true });
      });
      row.append(undo);
    }
    row.append(bookmark);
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
    for (const button of find("#study-units").querySelectorAll(".study-tab")) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.unit) === unit));
    }
    window.studyGlass?.sync(find("#study-units"));
    const size = rowsPerPage();
    wordPage = paginate(find("#study-pager"), entries.length, size, wordPage, page => {
      wordPage = page;
      updateWordList();
    }, "词");
    const visible = entries.slice(wordPage * size, (wordPage + 1) * size);
    find("#study-list").replaceChildren(...visible.map(word => wordRow(word, study, mode)));
  }

  function renderLists() {
    find("#total-words").textContent = " · " + words.length + " 词";
    for (const unit of units) {
      const button = element("button", "study-tab", "Unit " + unit);
      button.type = "button";
      button.dataset.unit = unit;
      button.addEventListener("click", () => selectUnit(unit));
      find("#study-units").append(button);
    }
    find("#start-study").addEventListener("click", () => begin("unit" + readStudy().unit));
    updateWordList();
    window.studyGlass?.attach(find("#study-units"));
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
    updateBookList();
  }

  function updateBookList() {
    const study = readStudy();
    const saved = savedIds(study);
    const size = rowsPerPage();
    bookPage = paginate(find("#book-pager"), saved.length, size, bookPage, page => {
      bookPage = page;
      updateBookList();
    }, "词");
    const visible = saved.slice(bookPage * size, (bookPage + 1) * size);
    find("#book-list").replaceChildren(...visible.map(id => wordRow(byId.get(id), study, "book")));
  }

  function paginateReview(list) {
    const items = Array.from(list.querySelectorAll(".review-item"));
    if (!items.length) return;
    const pager = element("nav", "pager review-pager");
    pager.setAttribute("aria-label", "题目翻页");
    list.after(pager);
    function draw(page) {
      const size = compact.matches ? 1 : 3;
      page = paginate(pager, items.length, size, page, draw, "题");
      list.replaceChildren(...items.slice(page * size, (page + 1) * size));
    }
    activeReview = { list, draw };
    draw(0);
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
    find("#study-repeat-label").textContent = review ? "再看一遍" : "加入背诵本";
    const knownButton = find("#study-known");
    let recorded = false;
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
      if (!matchMedia("(pointer: coarse)").matches) repeat.focus({ preventScroll: true });
    });
    function record(known) {
      if (recorded) return;
      recorded = true;
      (known ? knownButton : repeat).classList.add("study-choice-confirmed");
      changeStudy(current => {
        current.seen[word.id] = known ? "known" : "review";
        if (known) delete current.saved[word.id];
        else current.saved[word.id] = true;
        current.rounds[mode].index += 1;
        current.rounds[mode].revealed = false;
      });
      const next = () => { if (actions.isConnected) renderCard(mode, true); };
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) next();
      else setTimeout(next, 220);
    }
    repeat.addEventListener("click", () => record(false));
    knownButton.addEventListener("click", () => record(true));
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

  for (const query of [compact, short, small, medium, tall]) {
    query.addEventListener("change", () => {
      if (find("#study-list")) updateWordList();
      if (find("#book-list")) updateBookList();
      if (activeReview?.list.isConnected) activeReview.draw(0);
    });
  }

  // Safari can ignore viewport scaling limits; cancel only multi-touch zoom gestures.
  if (navigator.maxTouchPoints > 1) {
    const preventZoom = event => { if (event.cancelable) event.preventDefault(); };
    for (const name of ["gesturestart", "gesturechange"]) {
      document.addEventListener(name, preventZoom, { passive: false });
    }
    document.addEventListener("touchmove", event => {
      if (event.touches.length > 1) preventZoom(event);
    }, { passive: false });
  }

  const viewport = window.visualViewport;
  if (viewport) {
    const mobile = matchMedia("(max-width: 600px)");
    let restingHeight = viewport.height;
    let restingWidth = window.innerWidth;
    let frame = 0;

    function fitKeyboard() {
      frame = 0;
      const answer = document.activeElement;
      const typing = mobile.matches && answer?.id === "answer" && !answer.readOnly;
      // Safari shrinks and can pan the visual viewport without resizing the layout viewport.
      // Chrome can shrink both, so keep the last unobstructed height as a baseline.
      const width = window.innerWidth;
      if (Math.abs(width - restingWidth) > 1) {
        restingHeight = Math.max(window.innerHeight, viewport.height);
        restingWidth = width;
      }
      const scaleIsNormal = Math.abs(viewport.scale - 1) < 0.02;
      const body = document.body;
      // Keep buttons in place if a tap shifts focus before the keyboard finishes closing.
      const closing = mobile.matches && body.classList.contains("keyboard-open") &&
        find("#answer") && !find("#answer").readOnly;
      const keyboardOpen = Boolean((typing || closing) && scaleIsNormal &&
        Math.max(restingHeight, window.innerHeight) - viewport.height > 85);
      if (!keyboardOpen && !typing && scaleIsNormal) {
        restingHeight = Math.max(window.innerHeight, viewport.height);
      }
      body.classList.toggle("keyboard-open", keyboardOpen);
      if (keyboardOpen) {
        body.style.setProperty("--study-viewport-height", Math.floor(viewport.height) + "px");
        body.style.setProperty("--study-viewport-top", viewport.offsetTop + "px");
      } else {
        body.style.removeProperty("--study-viewport-height");
        body.style.removeProperty("--study-viewport-top");
      }
    }

    function scheduleKeyboardFit() {
      if (!frame) frame = requestAnimationFrame(fitKeyboard);
    }
    for (const event of ["resize", "scroll"]) viewport.addEventListener(event, scheduleKeyboardFit);
    window.addEventListener("resize", scheduleKeyboardFit);
    document.addEventListener("focusin", scheduleKeyboardFit);
    document.addEventListener("focusout", scheduleKeyboardFit);
  }

  return { renderLists, renderRoute, syncBadge, paginateReview };
};
