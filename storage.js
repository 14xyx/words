"use strict";

window.createVocabStorage = function createVocabStorage(onUnavailable) {
  const legacyKey = "vocab-practice.profile.v1";
  const prefix = "vocab-practice.v2.";
  const marker = prefix + "migrated";
  const units = ["unit1", "unit2", "unit3", "unit4"];
  const sections = [
    ["mistakes"],
    ["study", "unit"],
    ["study", "seen"],
    ["study", "saved"],
    ...[...units, "exam", "mistakes"].map(mode => ["sessions", mode]),
    ...[...units, "book"].map(mode => ["study", "rounds", mode])
  ].map(path => ({ path, key: prefix + path.join(".") }));
  const pending = new Map();
  let checkedMigration = false;

  function emptyProfile() {
    return { mistakes: {}, sessions: {}, study: { unit: 1, saved: {}, seen: {}, rounds: {} } };
  }

  function at(profile, path) {
    return path.reduce((value, field) => value?.[field], profile);
  }

  function parse(raw) {
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  function get(key) {
    if (pending.has(key)) return pending.get(key);
    try {
      return localStorage.getItem(key);
    } catch {
      onUnavailable();
      return null;
    }
  }

  function flush() {
    for (const [key, value] of pending) {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
        pending.delete(key);
      } catch {
        onUnavailable();
        break;
      }
    }
  }

  function migrate() {
    if (checkedMigration) return;
    checkedMigration = true;
    if (get(marker) === "1") return;
    const previous = parse(get(legacyKey));
    if (previous && typeof previous === "object") {
      for (const { key, path } of sections) {
        const value = at(previous, path);
        if (value !== undefined && get(key) === null) pending.set(key, JSON.stringify(value));
      }
      // The original record remains a backup. Mark migration only after all sections write.
      pending.set(marker, "1");
      flush();
    }
  }

  function read() {
    migrate();
    const profile = emptyProfile();
    for (const { key, path } of sections) {
      const value = parse(get(key));
      if (path[1] === "unit" && path[0] === "study") {
        if (Number.isInteger(value) && value >= 1 && value <= 4) profile.study.unit = value;
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        at(profile, path.slice(0, -1))[path.at(-1)] = value;
      }
    }
    return profile;
  }

  function update(change) {
    const profile = read();
    const before = sections.map(({ path }) => JSON.stringify(at(profile, path)));
    change(profile);
    sections.forEach(({ key, path }, index) => {
      const serialized = JSON.stringify(at(profile, path));
      if (serialized !== before[index]) pending.set(key, serialized ?? null);
    });
    flush();
  }

  return {
    read,
    update,
    matches: key => key === null || key === legacyKey || key.startsWith(prefix)
  };
};
