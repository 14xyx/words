"use strict";

// Native button adapter for the MIT-licensed Liquid Glass UI engine.
window.studyGlass = (() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const optionSelector = ".study-tab, .nav-link";
  // iOS home-screen web apps can rasterize the top bar poorly when its lens
  // is composited on a canvas. Keep the same pointer handler and CSS lens.
  const standalone = navigator.standalone === true ||
    matchMedia("(display-mode: standalone)").matches;
  if (standalone) document.documentElement.classList.add("standalone-app");
  let engineModule;
  const controls = new Map();

  function attach(track) {
    detach(track);
    const tabs = Array.from(track.querySelectorAll(optionSelector));
    if (!tabs.length) return;
    const fallback = document.createElement("span");
    fallback.className = "glass-selection";
    fallback.setAttribute("aria-hidden", "true");
    const useCanvas = !(standalone && track.id === "primary-nav");
    const canvas = useCanvas ? document.createElement("canvas") : null;
    if (canvas) {
      canvas.className = "glass-selection-canvas";
      canvas.setAttribute("aria-hidden", "true");
      track.prepend(canvas);
    }
    track.prepend(fallback);
    track.dataset.glassTabs = "";

    const handlers = new AbortController();
    const { signal } = handlers;
    const center = { x: 0, v: 0 };
    let selectedIndex = 0;
    let target = 0;
    let box;
    let dragging;
    let ignoreMouseClickUntil = 0;
    let engine;
    let graphics;
    const middle = tab => tab.offsetLeft + tab.offsetWidth / 2;

    function placeFallback(x) {
      if (!box) return;
      fallback.style.width = box.width + "px";
      fallback.style.height = box.height + "px";
      fallback.style.top = box.top + "px";
      fallback.style.transform = "translateX(" + (x - box.width / 2) + "px)";
    }

    function sync(snap = false) {
      const selected = tabs.findIndex(tab =>
        tab.getAttribute("aria-pressed") === "true" || tab.getAttribute("aria-current") === "page");
      if (selected < 0) return;
      selectedIndex = selected;
      const tab = tabs[selected];
      box = { width: tab.offsetWidth, height: tab.offsetHeight, top: tab.offsetTop };
      target = middle(tab);
      placeFallback(target);
      if (snap || !graphics || reduced.matches) {
        center.x = target;
        center.v = 0;
      }
      if (graphics) {
        graphics.dirty = true;
        engine.wake();
      }
    }

    function settle(event, commit) {
      if (event.pointerId !== dragging?.id) return;
      const gesture = dragging;
      dragging = undefined;
      delete track.dataset.dragging;
      if (gesture.active) {
        ignoreMouseClickUntil = performance.now() + 250;
        if (commit) {
          const nearest = tabs.reduce((best, tab) =>
            Math.abs(middle(tab) - target) < Math.abs(middle(best) - target) ? tab : best);
          const index = tabs.indexOf(nearest);
          if (index !== selectedIndex) tabs[index].click();
        }
      }
      sync();
    }

    track.addEventListener("pointerdown", event => {
      if (event.button !== 0 || dragging || !event.target.closest(optionSelector)) return;
      ignoreMouseClickUntil = 0;
      dragging = { id: event.pointerId, start: event.clientX, active: false };
    }, { signal });
    track.addEventListener("pointermove", event => {
      if (event.pointerId !== dragging?.id || !box) return;
      if (!dragging.active) {
        if (Math.abs(event.clientX - dragging.start) < 7) return;
        dragging.active = true;
        track.setPointerCapture(event.pointerId);
        track.dataset.dragging = "";
      }
      const first = middle(tabs[0]);
      const last = middle(tabs.at(-1));
      target = Math.max(first, Math.min(last, event.clientX - track.getBoundingClientRect().left));
      if (!reduced.matches) placeFallback(target);
      if (graphics) engine.wake();
    }, { signal });
    window.addEventListener("pointerup", event => settle(event, true), { signal });
    window.addEventListener("pointercancel", event => settle(event, false), { signal });
    track.addEventListener("click", event => {
      if (event.detail && performance.now() < ignoreMouseClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, { signal, capture: true });
    track.addEventListener("keydown", event => {
      const index = tabs.indexOf(event.target);
      if (index < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
        (index + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
      tabs[next].focus();
      tabs[next].click();
    }, { signal });

    const resize = new ResizeObserver(() => sync(true));
    resize.observe(track);
    sync(true);

    function activateGraphics({ getGlassEngine, stepSpring, SPRINGS, DESIGN_HEIGHT }) {
      if (signal.aborted || reduced.matches || graphics) return;
      const ctx = canvas.getContext("2d");
      engine = ctx && getGlassEngine();
      if (!engine) return;
      graphics = {
        canvas, ctx, dirty: true, visible: true,
        step(dt, still) {
          if (still) {
            center.x = target;
            center.v = 0;
            return false;
          }
          return stepSpring(center, target, dragging?.active ? SPRINGS.drag : SPRINGS.slide, dt);
        },
        lens() {
          if (!box?.width || reduced.matches) return null;
          const bounds = track.getBoundingClientRect();
          const height = bounds.height;
          const width = bounds.width;
          const moving = Math.abs(center.x - target) > 1 || Boolean(dragging?.active);
          return {
            left: 0, top: 0, width, height, unit: box.height / DESIGN_HEIGHT,
            cx: center.x, cy: box.top + box.height / 2,
            hx: box.width / 2 - 1, hy: box.height / 2 - 1, radius: 11, bodyX: 0,
            bevel: 25, shadow: 0.11, shadowSoftness: 14, shadowOffset: 3,
            strength: moving ? 0.9 : 0.55,
            color: [0.96, 0.985, 1], surface: [0.89, 0.93, 0.98], edgeClear: 0.07,
            border: [0.53, 0.7, 0.91], borderAlpha: 0.66, borderWidth: 1,
            cursorLight: true, pointerLight: true,
            screenX: bounds.left + center.x, screenY: bounds.top + box.top + box.height / 2,
            refraction: {
              paint(back) {
                const sheen = back.createLinearGradient(0, 0, width, height);
                sheen.addColorStop(0, "#e3edf9");
                sheen.addColorStop(0.5, "#f5f9ff");
                sheen.addColorStop(1, "#d4e5ff");
                back.fillStyle = sheen;
                back.fillRect(0, 0, width, height);
                back.fillStyle = "rgba(54, 104, 175, 0.12)";
                for (const tab of tabs.slice(1)) back.fillRect(tab.offsetLeft - 2, 4, 1, height - 8);
              },
              refract: moving ? 13 : 7, magnify: 0.06, dispersion: 0.09,
              blurCenter: 0.4, blurEdge: 1.4, frost: moving ? 0.28 : 0.62
            }
          };
        },
        drawn() {
          if (graphics && !reduced.matches) track.dataset.glassReady = "";
        },
        lost() {
          delete track.dataset.glassReady;
          graphics = undefined;
        }
      };
      engine.add(graphics);
      sync(true);
    }

    function loadGraphics() {
      if (!canvas || reduced.matches) return;
      engineModule ??= import("./liquid-glass-engine.js");
      engineModule.then(activateGraphics).catch(() => { /* CSS glass stays visible. */ });
    }
    reduced.addEventListener("change", event => {
      if (event.matches) {
        delete track.dataset.glassReady;
        if (graphics) engine.remove(graphics);
        graphics = undefined;
        sync(true);
      } else loadGraphics();
    }, { signal });
    loadGraphics();

    controls.set(track, { sync, destroy() {
      handlers.abort();
      resize.disconnect();
      if (graphics) engine.remove(graphics);
      fallback.remove();
      canvas?.remove();
      delete track.dataset.glassReady;
      delete track.dataset.glassTabs;
    } });
  }

  function detach(track) {
    controls.get(track)?.destroy();
    controls.delete(track);
  }

  return { attach, detach, sync: track => controls.get(track)?.sync() };
})();
