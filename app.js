"use strict";

const UNITS = [1, 2, 3, 4];
const EXAM_LENGTH = 10;
const words = window.VOCABULARY ?? [];
const byId = new Map(words.map(word => [word.id, word]));
const byUnit = new Map(UNITS.map(unit => [unit, words.filter(word => word.unit === unit)]));
const screen = document.querySelector("#screen");
const storage = window.createVocabStorage(storageUnavailable);
let draftTimer;
let pendingDraft;
const studyDemo = window.createStudyDemo?.({
  words, byId, byUnit, find, show, element, readProfile, updateProfile, startSession
});

function storageUnavailable() {
  document.querySelector("#storage-warning").hidden = false;
}

function readProfile() {
  return storage.read();
}

function updateProfile(update) {
  storage.update(update);
  updateBadge();
}

function find(selector) {
  return screen.querySelector(selector);
}

function show(template) {
  window.studyGlass?.detach(find("#study-units"));
  screen.dataset.view = template;
  screen.replaceChildren(document.querySelector("#" + template + "-view").content.cloneNode(true));
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function normalize(value) {
  return value.normalize("NFKC").trim().toLowerCase()
    .replace(/[‘’ʼ]/g, "'").replace(/[‐‑–]/g, "-").replace(/\s+/g, " ");
}

function initial(word) {
  return [...word.spelling][0];
}

function grade(word, input) {
  const answer = normalize(input);
  return answer !== "" && [word.spelling, ...(word.variants ?? [])].some(spelling => {
    const full = normalize(spelling);
    return answer === full ||
      normalize(initial(word) + answer) === full || normalize(initial(word) + " " + answer) === full;
  });
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

function distinctCandidates() {
  return new Set(words.map(word => normalize(word.spelling)));
}

function examCandidates() {
  const selected = [];
  const used = new Set();
  const orderedUnits = shuffle(UNITS).sort((a, b) => byUnit.get(a).length - byUnit.get(b).length);
  function coverUnit(index) {
    if (index === orderedUnits.length) return true;
    for (const word of shuffle(byUnit.get(orderedUnits[index]))) {
      const spelling = normalize(word.spelling);
      if (used.has(spelling)) continue;
      selected.push(word);
      used.add(spelling);
      if (coverUnit(index + 1)) return true;
      used.delete(spelling);
      selected.pop();
    }
    return false;
  }
  if (!coverUnit(0)) return [];
  for (const word of shuffle(words)) {
    if (selected.length === EXAM_LENGTH) break;
    const spelling = normalize(word.spelling);
    if (used.has(spelling)) continue;
    selected.push(word);
    used.add(spelling);
  }
  return selected.length === EXAM_LENGTH ? shuffle(selected) : [];
}

function unitName(unit) {
  return "Unit " + unit;
}

function modeName(mode) {
  if (mode === "exam") return "随机模考";
  if (mode === "mistakes") return "错题重练";
  return unitName(Number(mode.slice(4))) + " 训练";
}

function getMistakes() {
  return Object.entries(readProfile().mistakes)
    .filter(([id]) => byId.has(id))
    .sort(([, a], [, b]) => b.updatedAt - a.updatedAt);
}

function loadSession(mode) {
  const session = readProfile().sessions[mode];
  return Array.isArray(session?.ids) && session.ids.length &&
    Array.isArray(session.results) && Number.isInteger(session.index) &&
    session.index >= 0 && (session.done ? session.index <= session.ids.length : session.index < session.ids.length) &&
    session.ids.every(id => byId.has(id)) ? session : null;
}

function updateBadge() {
  const badge = document.querySelector("#mistake-count");
  const count = getMistakes().length;
  badge.hidden = count === 0;
  badge.textContent = count;
  studyDemo?.syncBadge();
}

function sameSession(current, snapshot) {
  return current && current.runId === snapshot.runId &&
    current.ids?.[0] === snapshot.firstId &&
    (current.revision ?? 0) === snapshot.revision;
}

function sessionSnapshot(session) {
  return { mode: session.mode, runId: session.runId, firstId: session.ids[0],
    revision: session.revision ?? 0 };
}

function flushDraft() {
  clearTimeout(draftTimer);
  if (!pendingDraft) return;
  const entry = pendingDraft;
  pendingDraft = undefined;
  storage.update(profile => {
    const current = profile.sessions[entry.mode];
    if (sameSession(current, entry)) current.draft = entry.text;
  });
}

function queueDraft(session) {
  clearTimeout(draftTimer);
  pendingDraft = { ...sessionSnapshot(session), text: session.draft };
  draftTimer = setTimeout(flushDraft, 260);
}

function saveSession(session, results = [], replace = false) {
  if (pendingDraft?.mode === session.mode) {
    clearTimeout(draftTimer);
    pendingDraft = undefined;
  }
  let saved = false;
  updateProfile(profile => {
    if (!replace && !sameSession(profile.sessions[session.mode], sessionSnapshot(session))) return;
    session.revision = (session.revision ?? 0) + 1;
    profile.sessions[session.mode] = session;
    saved = true;
    for (const result of results) {
      if (result.correct) {
        delete profile.mistakes[result.id];
      } else {
        const previous = profile.mistakes[result.id];
        profile.mistakes[result.id] = {
          misses: (previous?.misses ?? 0) + 1,
          answer: result.answer,
          updatedAt: Date.now()
        };
      }
    }
  });
  return saved;
}

function startSession(mode, restart = false) {
  const existing = loadSession(mode);
  const hash = "#session/" + mode;
  if (!restart && existing && !existing.done) {
    location.hash = hash;
    return;
  }
  let candidates;
  if (mode === "exam") candidates = examCandidates();
  else if (mode === "mistakes") candidates = shuffle(getMistakes().map(([id]) => byId.get(id)));
  else candidates = shuffle(byUnit.get(Number(mode.slice(4))) ?? []);
  if (!candidates.length) {
    location.hash = mode === "mistakes" ? "#mistakes" : "#home";
    return;
  }
  saveSession({
    mode, runId: crypto.randomUUID?.() ?? String(Date.now()),
    ids: candidates.map(word => word.id), results: [], index: 0, draft: "", done: false
  }, [], true);
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

function renderHome() {
  show("home");
  studyDemo?.renderLists();
  for (const unit of UNITS) {
    const count = byUnit.get(unit).length;
    const active = loadSession("unit" + unit);
    const card = element("button", "unit-card");
    card.type = "button";
    card.disabled = count === 0;
    const arrow = element("span", "unit-arrow", "→");
    arrow.setAttribute("aria-hidden", "true");
    card.append(
      element("span", "unit-label", unitName(unit)),
      element("span", "unit-count", count ? count + " 词" + (active && !active.done ? " · 继续训练" : "") : "词表待录入"),
      arrow
    );
    card.addEventListener("click", () => startSession("unit" + unit));
    find("#unit-grid").append(card);
  }
  const exam = find("#start-exam");
  const active = loadSession("exam");
  exam.disabled = distinctCandidates().size < EXAM_LENGTH || UNITS.some(unit => byUnit.get(unit).length === 0);
  if (exam.disabled) find("#exam-description").textContent = "四个单元录入后，随机抽取 10 题。";
  if (active && !active.done) {
    exam.disabled = false;
    exam.firstChild.textContent = "继续模考 ";
  }
  exam.addEventListener("click", () => startSession("exam"));
}

function renderQuestion(session, focusAnswer = false) {
  show("question");
  const word = byId.get(session.ids[session.index]);
  const exam = session.mode === "exam";
  const feedback = exam ? null : session.results[session.index];
  const input = find("#answer");
  const submit = find("#submit-answer");
  const skip = find("#skip-answer");
  find("#session-mode").textContent = modeName(session.mode);
  find("#question-number").textContent = "第 " + (session.index + 1) + " / " + session.ids.length + " 题";
  find("#progress-caption").textContent = "已答 " + session.results.length + " 题";
  find("#question-progress").max = session.ids.length;
  find("#question-progress").value = session.results.length;
  const letter = initial(word);
  find("#initial-display").textContent = letter;
  find("#initial-display").setAttribute("aria-label", "首字母 " + letter);
  find("#initial-prefix").textContent = letter;
  find("#word-pos").textContent = word.pos;
  find("#word-definition").textContent = word.definition;
  input.value = feedback ? feedback.answer : (session.draft ?? "");
  input.readOnly = Boolean(feedback);
  if (feedback) {
    find("#answer-hint").hidden = true;
    skip.hidden = true;
    const message = element("p", feedback.correct ? "feedback" : "feedback incorrect");
    message.append(feedback.correct ? "拼写正确： " : feedback.answer ? "正确拼写： " : "已跳过。正确拼写： ");
    const spelling = element("strong", "", word.spelling);
    spelling.lang = "en";
    message.append(spelling);
    find("#answer-feedback").append(message);
  }
  const finalQuestion = session.index + 1 === session.ids.length;
  submit.textContent = feedback ? (finalQuestion ? "查看结果" : "下一题") :
    exam ? (finalQuestion ? "交卷" : "下一题") : "检查拼写";
  submit.disabled = !feedback && input.value.trim().length === 0;

  input.addEventListener("input", () => {
    session.draft = input.value;
    submit.disabled = input.value.trim().length === 0;
    queueDraft(session);
  });
  find("#answer-form").addEventListener("submit", event => {
    event.preventDefault();
    if (feedback) advance(session, true);
    else if (input.value.trim()) submitAnswer(session, word, input.value.trim());
  });
  skip.addEventListener("click", () => submitAnswer(session, word, ""));
  if (focusAnswer && document.activeElement !== input) {
    (feedback ? submit : input).focus({ preventScroll: true });
  }
}

function submitAnswer(session, word, answer) {
  const result = { id: word.id, answer, correct: grade(word, answer) };
  session.draft = "";
  session.results.push(result);
  if (session.mode === "exam") {
    advance(session, true);
  } else {
    if (saveSession(session, [result])) renderQuestion(session, true);
    else renderRoute();
  }
}

function advance(session, focusAnswer) {
  session.index += 1;
  session.done = session.index >= session.ids.length;
  if (!saveSession(session, session.done && session.mode === "exam" ? session.results : [])) {
    renderRoute();
    return;
  }
  if (session.done) {
    renderResults(session);
    screen.focus();
  } else {
    renderQuestion(session, focusAnswer);
  }
}

function reviewItem(word, label, detail, incorrect) {
  const article = element("article", "review-item");
  const header = element("header");
  const spelling = element("strong", "review-word", word.spelling);
  const pos = element("span", "tag", word.pos);
  const definition = element("p", "review-definition", word.definition);
  spelling.lang = pos.lang = definition.lang = "en";
  header.append(spelling, pos, element("span", incorrect ? "review-label incorrect" : "review-label", label));
  article.append(header, definition, element("p", "review-detail", unitName(word.unit) + " · " + detail));
  return article;
}

function renderMistakes() {
  show("mistakes");
  const entries = getMistakes();
  const active = loadSession("mistakes");
  const retry = find("#retry-mistakes");
  retry.hidden = !entries.length && (!active || active.done);
  if (active && !active.done) retry.firstChild.textContent = "继续重练 ";
  retry.addEventListener("click", () => startSession("mistakes"));
  find("#mistake-description").textContent = entries.length ? entries.length + " 个待复习 · 重新拼对后自动移出" : "答错或跳过的单词会出现在这里。";
  const list = find("#mistake-list");
  if (!entries.length) list.append(element("p", "empty", "当前没有待复习的错题。"));
  for (const [id, result] of entries) {
    list.append(reviewItem(byId.get(id), "错 " + result.misses + " 次", result.answer ? "上次填写 " + result.answer : "上次跳过", true));
  }
  studyDemo?.paginateReview(list);
}

function renderResults(session) {
  show("results");
  const correct = session.results.filter(result => result.correct).length;
  find("#result-title").textContent = modeName(session.mode) + "完成";
  find("#result-score").textContent = correct + " / " + session.results.length;
  find("#result-description").textContent = correct === session.results.length ? "全部拼写正确。" : "错题已收录，可以随时重练。";
  const retry = find("#retry-session");
  retry.hidden = session.mode === "mistakes" && getMistakes().length === 0;
  retry.textContent = session.mode === "exam" ? "再考一次" : "再练一次";
  retry.addEventListener("click", () => startSession(session.mode, true));
  const list = find("#result-list");
  for (const result of session.results) {
    const label = result.correct ? "正确" : result.answer ? "拼写有误" : "跳过";
    list.append(reviewItem(byId.get(result.id), label, result.answer ? "你的填写 " + result.answer : "未填写", !result.correct));
  }
  studyDemo?.paginateReview(list);
}

function renderRoute() {
  flushDraft();
  const hash = location.hash.toLowerCase();
  const activeLink = hash === "#mistakes" ? "#mistakes" :
    hash === "#book" || hash === "#study/book" ? "#book" : "#home";
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === activeLink) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  window.studyGlass?.sync(document.querySelector("#primary-nav"));
  updateBadge();
  if (hash === "#mistakes") renderMistakes();
  else if (!studyDemo?.renderRoute(hash)) {
    const mode = /^#session\/(unit[1-4]|exam|mistakes)$/.exec(hash)?.[1];
    const session = mode ? loadSession(mode) : null;
    if (session?.done) renderResults(session);
    else if (session) renderQuestion(session);
    else renderHome();
  }
  // Start each view at the top and leave touch keyboards closed until requested.
  window.scrollTo(0, 0);
  screen.focus({ preventScroll: true });
}

window.addEventListener("hashchange", renderRoute);
window.addEventListener("pagehide", flushDraft);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushDraft();
});
window.addEventListener("storage", event => {
  if (!storage.matches(event.key)) return;
  if (location.hash === "#mistakes") renderMistakes();
  if (location.hash === "#book") studyDemo?.renderRoute("#book");
  updateBadge();
});
renderRoute();
const primaryNavigation = document.querySelector("#primary-nav");
if (primaryNavigation) window.studyGlass?.attach(primaryNavigation);
