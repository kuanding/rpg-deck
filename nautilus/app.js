(() => {
  "use strict";

  const I18N =
    globalThis.NAUTILUS_I18N ||
    (typeof module !== "undefined" && module.exports
      ? require("./translations.js")
      : {
          supported: ["en"],
          detectLocale: () => "en",
          translate: (_locale, key) => key,
        });
  const STORAGE_KEY = "nautilus-static-v1";
  const STORAGE_VERSION = 1;
  const SCHEDULE_INTERVAL = 10;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const CENTER = { x: 340, y: 302 };
  const LEGACY_DEFAULT_TITLES = new Set([
    "今日計畫",
    "Today's Plan",
    "今日の予定",
    "本日の予定",
    "오늘 계획",
    "แผนวันนี้",
  ]);

  const DEFAULT_SETTINGS = Object.freeze({
    workdayStart: 8 * 60,
    workdayEnd: 22 * 60,
    defaultDuration: 15,
    urgentTag: "!!!",
    autoPostpone: true,
    showDone: true,
    theme: "system",
    language: "system",
  });

  const SAMPLE_BLOCKS = Object.freeze([
    { text: "TODO Morning review 20m", indent: 0 },
    { text: "9:30-10:15 Team stand-up", indent: 0 },
    { text: "TODO Product draft 90m d30%", indent: 0 },
    { text: "TODO Call supplier 20m !!!", indent: 1 },
    { text: "12:30-13:30 Lunch", indent: 0 },
    { text: "TODO Reply to email 30m", indent: 0 },
    { text: "15:00-15:45 Design critique", indent: 0 },
    { text: "TODO Walk and reset 25m", indent: 0 },
  ]);

  let state = null;
  let saveTimer = null;
  let toastTimer = null;
  let draggedId = null;
  let pointerDrag = null;
  let observedToday = null;
  let activeLocale = "en";

  /* RPG Deck bridge (the only addition to original Nautilus): each task
     block may link to one Role/Purpose/Game card in the parent RPG Deck.
     The cards index ({id,kind,title,archived}) lives in memory only and
     arrives via postMessage; the link itself (block.rpg), its stable
     lineageId, journal dedupe flags and description-signature mapping
     rules persist in the normal Nautilus state. Standalone (not embedded)
     Nautilus shows no chip and behaves exactly as before. */
  let rpgCards = new Map();
  const embeddedInRpg =
    typeof window !== "undefined" && !!window.parent && window.parent !== window;
  // Embedded in RPG Deck Today: CSS hides the duplicate brand, topbar
  // import/export, site credit, edition nav and hint lines. Standalone
  // Nautilus (no parent frame) keeps the original layout untouched.
  if (embeddedInRpg && typeof document !== "undefined" && document.documentElement) {
    document.documentElement.classList.add("embedded");
  }
  function postToParent(message) {
    if (embeddedInRpg) window.parent.postMessage(message, window.location.origin);
  }
  function cleanRpgLink(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.cardId !== "string" || !raw.cardId) {
      return null;
    }
    return {
      cardId: raw.cardId.slice(0, 120),
      kind: ["role", "purpose", "game"].includes(raw.kind) ? raw.kind : "game",
      auto: raw.auto === true,
    };
  }
  function cleanTodoJournal(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      added: raw.added === true,
      started: raw.started === true,
      completed: raw.completed === true,
    };
  }
  function rpgMappingSignature(parsed, settings) {
    // Match the RPG Deck signature: description (urgent tag stripped) |
    // planned duration | urgent.
    const tag = String((settings || state?.settings || DEFAULT_SETTINGS).urgentTag || "");
    let description = parsed.description;
    if (tag) {
      description = description
        .replace(new RegExp(`(^|\\s)${escapeRegExp(tag)}(?=$|\\s)`, "g"), "$1")
        .replace(/\s{2,}/g, " ")
        .trim();
    }
    return `${description.toLocaleLowerCase()}|${parsed.plannedDuration}|${parsed.urgent}`;
  }
  function applyMappingRule(block, settings, rules) {
    if (!block || block.rpg?.cardId) return false;
    const parsed = parseBlock(block, settings || state?.settings || DEFAULT_SETTINGS);
    if (!parsed.description || parsed.type !== "task") return false;
    const rule = (rules || state?.mappingRules || {})[
      rpgMappingSignature(parsed, settings || state?.settings)
    ];
    if (!rule?.cardId) return false;
    block.rpg = { cardId: rule.cardId, kind: rule.kind, auto: true };
    return true;
  }
  /* Journal evidence events for the parent, deduped per lineage + event
     via block.todoJournal flags (carried across days). Un-completing
     clears the completed flag so a later completion journals again. */
  function emitTodoEvent(block, event) {
    if (!block?.rpg?.cardId || !state) return;
    block.todoJournal = block.todoJournal || {};
    if (event === "uncompleted") {
      block.todoJournal.completed = false;
    } else {
      // Standalone Nautilus must not consume the dedupe flags: the
      // journal evidence is only written by the embedding RPG Deck.
      if (!embeddedInRpg || block.todoJournal[event]) return;
      block.todoJournal[event] = true;
    }
    postToParent({
      type: "rpg-nautilus-todo-event",
      event,
      selectedDate: state.selectedDate,
      block: normalizeBlock(block),
    });
  }
  function emitMappedEvents(block) {
    if (!block?.rpg?.cardId) return;
    const parsed = parseBlock(block, state.settings);
    if (!parsed.description || parsed.type !== "task") return;
    emitTodoEvent(block, "added");
    if (/^\s*DOING\b/i.test(block.text)) emitTodoEvent(block, "started");
    if (parsed.done) emitTodoEvent(block, "completed");
  }
  function findBlockAnywhere(id) {
    const current = currentJournal()?.blocks.find((item) => item.id === id);
    if (current) return current;
    for (const journal of Object.values(state.journals)) {
      const found = journal.blocks.find((item) => item.id === id);
      if (found) return found;
    }
    return null;
  }
  function applyRpgMap(blockId, card) {
    const block = findBlockAnywhere(blockId);
    if (!block || !card?.id) return;
    block.rpg = {
      cardId: String(card.id).slice(0, 120),
      kind: ["role", "purpose", "game"].includes(card.kind) ? card.kind : "game",
      auto: false,
    };
    rpgCards.set(block.rpg.cardId, {
      id: block.rpg.cardId, kind: block.rpg.kind,
      title: String(card.title || ""), archived: card.archived === true,
    });
    const parsed = parseBlock(block, state.settings);
    if (parsed.description && parsed.type === "task") {
      state.mappingRules = state.mappingRules || {};
      state.mappingRules[rpgMappingSignature(parsed, state.settings)] = {
        cardId: block.rpg.cardId, kind: block.rpg.kind,
      };
    }
    emitMappedEvents(block);
    saveState(true);
    renderBlocks();
    renderSchedule();
  }
  function unmapBlock(blockId) {
    const block = findBlockAnywhere(blockId);
    if (!block?.rpg) return;
    const parsed = parseBlock(block, state.settings);
    if (state.mappingRules) delete state.mappingRules[rpgMappingSignature(parsed, state.settings)];
    delete block.rpg;
    saveState(true);
    renderBlocks();
    renderSchedule();
  }
  /* Compact linked-card indicator: the row shows only a 44px kind
     dot (R/P/G, "+" when unlinked) so card names never squeeze the
     todo text. Click/tap (or Alt+L in the row) expands a popover on
     desktop / bottom sheet on mobile with the full card name and
     Open card / Change link / Unlink actions. */
  let linkPopover = null, linkPopoverAnchor = null;
  function closeLinkPopover(returnFocus = true) {
    if (!linkPopover) return;
    linkPopover.remove(); linkPopover = null;
    linkPopoverAnchor?.setAttribute("aria-expanded", "false");
    if (returnFocus) linkPopoverAnchor?.focus?.();
    linkPopoverAnchor = null;
    document.removeEventListener("pointerdown", linkPopoverOutside, true);
  }
  function linkPopoverOutside(e) {
    if (linkPopover && !linkPopover.contains(e.target) &&
        e.target !== linkPopoverAnchor && !linkPopoverAnchor?.contains(e.target))
      closeLinkPopover(false);
  }
  function openLinkPicker(block) {
    postToParent({
      type: "rpg-nautilus-open-picker",
      blockId: block.id,
      lineageId: block.lineageId || block.id,
      text: block.text,
      selectedDate: state.selectedDate,
    });
  }
  function openLinkPopover(block, parsed, anchor) {
    closeLinkPopover(false);
    hideTooltip();
    const card = rpgCards.get(block.rpg.cardId);
    const kind = card?.kind || block.rpg.kind;
    const kindLabel = t(kind === "role" ? "rpgKindRole" : kind === "purpose" ? "rpgKindPurpose" : "rpgKindGame");
    const pop = document.createElement("div");
    pop.className = "rpg-link-popover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", `${t("rpgCardDetails")}: ${card?.title || kindLabel}`);
    const head = document.createElement("div"); head.className = "rpg-link-pop-head";
    const dot = document.createElement("span");
    dot.className = `rpg-kind-dot kind-${kind}`; dot.textContent = kind[0].toUpperCase();
    dot.setAttribute("aria-hidden", "true");
    const titles = document.createElement("div"); titles.className = "rpg-link-pop-titles";
    const name = document.createElement("strong"); name.textContent = card?.title || kindLabel;
    const meta = document.createElement("small");
    meta.textContent = [kindLabel, card?.archived ? t("rpgArchived") : "",
      block.rpg.auto ? t("rpgAuto") : "", parsed.description].filter(Boolean).join(" · ");
    titles.append(name, meta); head.append(dot, titles);
    const actions = document.createElement("div"); actions.className = "rpg-link-pop-actions";
    const mk = (label, tip, fn, cls = "") => {
      const b = document.createElement("button"); b.type = "button";
      b.className = `rpg-link-pop-btn ${cls}`; b.textContent = label;
      b.dataset.tip = tip; b.addEventListener("click", fn); return b;
    };
    const openBtn = mk(t("rpgOpenCard"), "tipOpenCard", () => {
      closeLinkPopover(false);
      postToParent({ type: "rpg-nautilus-open-card", cardId: block.rpg.cardId });
    });
    const changeBtn = mk(t("rpgChangeLink"), "tipLinkChip", () => {
      closeLinkPopover(false); openLinkPicker(block);
    });
    const unlinkBtn = mk(t("rpgUnlink"), "tipUnlinkChip", () => {
      closeLinkPopover(false); unmapBlock(block.id);
    }, "danger");
    actions.append(openBtn, changeBtn, unlinkBtn);
    pop.append(head, actions);
    showPopover(pop, anchor, openBtn);
  }
  /* Inside RPG Deck part of this frame can be below the screen. Sheets
     and messages keep clear of that part. */
  function measureHiddenBelow() {
    let hidden = 0;
    try {
      const frame = window.frameElement;
      if (frame) hidden = Math.max(0,
        frame.getBoundingClientRect().bottom - window.parent.innerHeight);
    } catch { /* framed by another site: nothing to measure */ }
    hidden = Math.min(hidden, Math.max(0, window.innerHeight - 320));
    document.documentElement.style.setProperty("--hidden-below", `${Math.round(hidden)}px`);
    return hidden;
  }
  function showPopover(pop, anchor, firstButton) {
    const screenEnd = window.innerHeight - measureHiddenBelow();
    hideToast();
    document.body.append(pop);
    linkPopover = pop; linkPopoverAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    // Desktop: anchored popover clamped to viewport. Mobile CSS turns
    // it into a bottom sheet (left/right/bottom set there, top auto).
    const r = anchor.getBoundingClientRect();
    pop.style.top = `${Math.min(r.bottom + 8, Math.max(8, screenEnd - pop.offsetHeight - 24))}px`;
    pop.style.left = `${Math.min(Math.max(8, r.right - pop.offsetWidth), Math.max(8, window.innerWidth - pop.offsetWidth - 8))}px`;
    document.addEventListener("pointerdown", linkPopoverOutside, true);
    firstButton.focus();
  }

  /* ---------- v3.56: move a task to another day ----------
     Counted from the real today. Three choices, never the same date
     twice: on Friday the weekend is Sunday (Saturday is Tomorrow), and
     on the weekend itself it is the next one. */
  function moveChoices(today, viewed = today) {
    const weekday = dateFromKey(today).getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const toWeekend = weekday === 5 ? 2 : weekday === 6 ? 7 : 6 - weekday;
    return [
      ...(viewed === today ? [] : [{ label: "moveToday", key: today }]),
      { label: "moveTomorrow", key: shiftDateKey(today, 1) },
      { label: isWeekend ? "moveNextWeekend" : "moveWeekend",
        key: shiftDateKey(today, toWeekend) },
      { label: "moveMonday", key: shiftDateKey(today, 8 - weekday) },
    ].filter((choice) => choice.key !== viewed)
      .sort((a, b) => a.key.localeCompare(b.key));
  }
  // Past days stay as they were: their unfinished tasks are in Today.
  function canMove(parsed) {
    return !parsed.done && Boolean(parsed.description) &&
      state.selectedDate >= localDateKey();
  }
  /* The block itself moves, so its card link and history go with it.
     Unfinished lines indented under it go along. Returns what undo needs. */
  function moveToDay(id, key) {
    const from = state.selectedDate;
    const source = state.journals[from];
    const at = source.blocks.findIndex((block) => block.id === id);
    if (at < 0 || key === from) return null;
    const root = source.blocks[at];
    const taken = [{ index: at, block: root }];
    for (let i = at + 1; source.blocks[i]?.indent > root.indent; i += 1) {
      if (!parseBlock(source.blocks[i], state.settings).done)
        taken.push({ index: i, block: source.blocks[i] });
    }
    const madeDay = !state.journals[key];
    ensureJournal(key, { rollover: false });
    const target = state.journals[key];
    const lineages = new Set(taken.map(({ block }) => block.lineageId || block.id));
    target.blocks = target.blocks.filter((block) => block.text.trim() &&
      (parseBlock(block, state.settings).done ||
        !lineages.has(block.lineageId || block.id)));
    target.blocks.push(...taken.map(({ block }) => ({
      ...block,
      indent: block.indent - root.indent,
      text: withoutProgress(block.text),
    })));
    source.blocks = source.blocks.filter(
      (block) => !taken.some((item) => item.block === block));
    return { from, key, taken, madeDay };
  }
  function undoMove({ from, key, taken, madeDay }) {
    const source = state.journals[from];
    const target = state.journals[key];
    if (!source || !target) return false;
    const back = taken.filter(({ block }) =>
      target.blocks.some((item) => item.id === block.id));
    if (!back.length) return false;
    target.blocks = target.blocks.filter(
      (item) => !back.some(({ block }) => block.id === item.id));
    if (source.blocks.every((block) => !block.text.trim())) source.blocks = [];
    back.forEach(({ index, block }) => source.blocks.splice(index, 0, block));
    if (madeDay && key !== state.selectedDate && !target.notes &&
        target.blocks.every((block) => !block.text.trim())) delete state.journals[key];
    return true;
  }
  function moveTask(id, key) {
    const rows = [...document.querySelectorAll(".block-row")];
    const position = rows.findIndex((row) => row.dataset.id === id);
    const moved = moveToDay(id, key);
    if (!moved) return;
    const redraw = () => {
      saveState(true);
      renderBlocks();
      renderSchedule();
    };
    if (!currentJournal().blocks.length) addBlock(null, "", 0, false);
    redraw();
    // Keep the keyboard in the list without opening a phone keyboard.
    const left = [...document.querySelectorAll(".block-row .block-move:not([hidden])")];
    (left[Math.min(position, left.length - 1)] || document.getElementById("add-block"))
      .focus({ preventScroll: true });
    hideTooltip();
    showToast(t("movedToast", { date: formatDateLabel(key) }), {
      label: t("undo"),
      run: () => {
        if (!undoMove(moved)) return;
        redraw();
        document.querySelector(`.block-row[data-id="${CSS.escape(id)}"] .block-move`)
          ?.focus({ preventScroll: true });
        hideTooltip();
      },
    });
  }
  function openMoveMenu(block, anchor) {
    closeLinkPopover(false);
    hideTooltip();
    const pop = document.createElement("div");
    pop.className = "rpg-link-popover move-popover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("moveTask"));
    const head = document.createElement("div");
    head.className = "rpg-link-pop-titles";
    const name = document.createElement("strong");
    name.textContent = t("moveTask");
    const task = document.createElement("small");
    task.textContent = parseBlock(block, state.settings).description;
    head.append(name, task);
    const actions = document.createElement("div");
    actions.className = "move-choices";
    const add = (label, note, run, extra = "") => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `rpg-link-pop-btn ${extra}`;
      const text = document.createElement("span");
      text.textContent = label;
      button.append(text);
      if (note) {
        const small = document.createElement("small");
        small.textContent = note;
        button.append(small);
      }
      button.addEventListener("click", () => { closeLinkPopover(false); run(); });
      actions.append(button);
    };
    moveChoices(localDateKey(), state.selectedDate).forEach(({ label, key }) =>
      add(t(label), new Intl.DateTimeFormat(activeLocale, {
        weekday: "short", month: "short", day: "numeric",
      }).format(dateFromKey(key)), () => moveTask(block.id, key)));
    // Narrow rows have no room for ×, so deleting lives here.
    add(t("deleteBlock"), "", () => deleteBlock(block.id), "danger move-delete");
    pop.append(head, actions);
    showPopover(pop, anchor, actions.firstElementChild);
  }
  function linkChip(block, parsed) {
    if (!embeddedInRpg || parsed.type !== "task" || !parsed.description) return null;
    const wrap = document.createElement("span");
    wrap.className = "rpg-link-wrap";
    const chip = document.createElement("button");
    chip.type = "button";
    chip.dataset.tip = "tipLinkChip";
    chip.dataset.hotkey = "Alt+L";
    if (block.rpg) {
      const card = rpgCards.get(block.rpg.cardId);
      const kind = card?.kind || block.rpg.kind;
      const kindLabel = t(
        kind === "role" ? "rpgKindRole" : kind === "purpose" ? "rpgKindPurpose" : "rpgKindGame",
      );
      chip.className = `rpg-link-chip mapped kind-${kind}${card?.archived ? " archived" : ""}`;
      // Visible: kind letter only. Full name lives in aria-label,
      // title (native hover) and the expanded popover/sheet.
      chip.innerHTML = `<span class="rpg-kind-dot" aria-hidden="true">${kind[0].toUpperCase()}</span>` +
        (block.rpg.auto ? `<span class="rpg-auto-dot" aria-hidden="true"></span>` : "");
      const full = `${kindLabel}${card?.title ? ` · ${card.title}` : ""}` +
        `${card?.archived ? ` · ${t("rpgArchived")}` : ""}${block.rpg.auto ? ` · ${t("rpgAuto")}` : ""}`;
      chip.title = full;
      chip.setAttribute("aria-haspopup", "dialog");
      chip.setAttribute("aria-expanded", "false");
      chip.setAttribute("aria-label", `${t("rpgCardDetails")}: ${full}. ${parsed.description}`);
      chip.addEventListener("click", () =>
        linkPopover && linkPopoverAnchor === chip
          ? closeLinkPopover() : openLinkPopover(block, parsed, chip));
    } else {
      chip.className = "rpg-link-chip";
      chip.innerHTML = `<span class="rpg-kind-dot unlinked" aria-hidden="true">+</span>`;
      chip.title = t("rpgLinkTitle");
      chip.setAttribute("aria-label", `${t("rpgLinkTitle")}: ${parsed.description}`);
      chip.addEventListener("click", () => openLinkPicker(block));
    }
    wrap.append(chip);
    return wrap;
  }

  function requestedLocale(settings = state?.settings) {
    const selected = settings?.language || "system";
    if (selected !== "system" && I18N.supported.includes(selected)) return selected;
    const languages =
      typeof navigator === "undefined"
        ? ["en"]
        : navigator.languages?.length
          ? navigator.languages
          : [navigator.language];
    return I18N.detectLocale(languages);
  }

  function t(key, variables = {}) {
    return I18N.translate(activeLocale, key, variables);
  }

  function defaultJournalTitle(key) {
    return key === localDateKey()
      ? t("defaultTodayTitle")
      : t("defaultDateTitle", { date: formatDateLabel(key) });
  }

  function setText(id, key) {
    const element = document.getElementById(id);
    if (element) element.textContent = t(key);
  }

  function setAttribute(id, attribute, key) {
    const element = document.getElementById(id);
    if (element) element.setAttribute(attribute, t(key));
  }

  function applyTranslations() {
    if (typeof document === "undefined") return;
    activeLocale = requestedLocale();
    document.documentElement.lang = activeLocale;
    document.title = `Nautilus — ${t("spiralTitle")}`;

    const textMap = {
      "brand-tagline": "brandTagline",
      "today-button": "todayButton",
      "import-button": "importButton",
      "export-button": "backupButton",
      "save-state-copy": "saved",
      "add-block-label": "addBlock",
      "completed-blocks-title": "completed",
      "overflow-title": "overflowTitle",
      "spiral-svg-title": "spiralSvgTitle",
      "spiral-svg-description": "spiralSvgDescription",
      "empty-title": "emptyTitle",
      "empty-copy": "emptyCopy",
      "legend-task": "flexibleTask",
      "legend-event": "fixedEvent",
      "legend-urgent": "urgent",
      "legend-done": "completed",
      "now-label": "nowLabel",
      "interaction-note": "interaction",
      "work-notes-title": "workNotesTitle",
      "work-notes-hint": "workNotesHint",
      "copy-summary-label": "copySummary",
      "copy-summary-hint": "copySummaryHint",
      "other-editions-label": "otherEditions",
      "logseq-edition-link": "logseqEdition",
      "chrome-edition-link": "chromeEdition",
      "preferences-label": "preferences",
      "settings-title": "settingsTitle",
      "drawer-import": "importRestore",
      "drawer-export": "downloadBackup",
      "workday-start-label": "workdayStart",
      "workday-end-label": "workdayEnd",
      "default-duration-label": "defaultDuration",
      "minutes-label": "minutes",
      "urgent-tag-label": "urgentMarker",
      "appearance-label": "appearance",
      "language-label": "language",
      "theme-system-option": "themeSystem",
      "theme-light-option": "themeLight",
      "theme-dark-option": "themeDark",
      "language-system-option": "languageSystem",
      "language-en-option": "languageEnglish",
      "language-zh-option": "languageTraditionalChinese",
      "language-zh-cn-option": "languageSimplifiedChinese",
      "language-ja-option": "languageJapanese",
      "language-ko-option": "languageKorean",
      "language-th-option": "languageThai",
      "auto-postpone-label": "autoPostpone",
      "auto-postpone-copy": "autoPostponeDescription",
      "show-done-label": "showDone",
      "show-done-copy": "showDoneDescription",
      "reset-data": "resetSample",
      "save-settings": "finish",
    };
    for (const [id, key] of Object.entries(textMap)) setText(id, key);

    document.getElementById("syntax-copy").innerHTML = t("hintHtml");
    document.getElementById("site-credit").innerHTML = t("creditHtml");

    setAttribute("journal-date", "aria-label", "chooseDate");
    setAttribute("settings-button", "aria-label", "settingsAria");
    setAttribute("mobile-settings-button", "aria-label", "settingsAria");
    setAttribute("previous-day", "aria-label", "previousDay");
    setAttribute("next-day", "aria-label", "nextDay");
    setAttribute("dismiss-hint", "aria-label", "dismissHint");
    setAttribute("work-notes-input", "placeholder", "workNotesPlaceholder");
    setAttribute("close-settings", "aria-label", "closeSettings");
    setAttribute("block-list", "aria-label", "blockListAria");
    setAttribute("completed-block-list", "aria-label", "completedBlockListAria");
    const dateSrLabel = document.querySelector(".date-nav .sr-only");
    if (dateSrLabel) dateSrLabel.textContent = t("chooseDate");
    document.dispatchEvent(
      new CustomEvent("nautilus:locale-changed", {
        detail: { locale: activeLocale },
      }),
    );
  }

  function createId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function localDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function dateFromKey(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }

  function shiftDateKey(key, amount) {
    const date = dateFromKey(key);
    date.setDate(date.getDate() + amount);
    return localDateKey(date);
  }

  function formatDateLabel(key, locale = activeLocale) {
    return new Intl.DateTimeFormat(locale, {
      month: "long",
      day: "numeric",
      weekday: "short",
    }).format(dateFromKey(key));
  }

  function formatDateHeading(key, locale = activeLocale) {
    // Weekday only ("Monday"): the date input above retains the full
    // date, so repeating it in a three-line heading is clutter.
    return new Intl.DateTimeFormat(locale, {
      weekday: "long",
    }).format(dateFromKey(key));
  }

  function formatDateFull(key, locale = activeLocale) {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    }).format(dateFromKey(key));
  }

  function formatClock(minutes) {
    const safe = Math.max(0, Math.min(1439, Math.round(minutes)));
    const hours = Math.floor(safe / 60);
    const mins = safe % 60;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }

  function currentMinute() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  function timeInputValue(minutes) {
    return formatClock(minutes);
  }

  function timeInputMinutes(value, fallback) {
    const match = String(value).match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return fallback;
    const result = Number(match[1]) * 60 + Number(match[2]);
    return Number.isFinite(result) ? result : fallback;
  }

  function cloneSampleBlocks() {
    return SAMPLE_BLOCKS.map((block) => {
      const id = createId();
      return { ...block, id, lineageId: id };
    });
  }

  function emptyJournal(key, blocks = [], rolledOverFrom = null) {
    return {
      title: defaultJournalTitle(key),
      titleCustomized: false,
      blocks,
      notes: "",
      rolledOverFrom,
      createdAt: new Date().toISOString(),
    };
  }

  function isStorageAvailable() {
    try {
      const key = "__nautilus_storage_test__";
      localStorage.setItem(key, key);
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  function normalizeBlock(block) {
    const id = typeof block?.id === "string" && block.id ? block.id : createId();
    const rpg = cleanRpgLink(block?.rpg);
    const todoJournal = cleanTodoJournal(block?.todoJournal);
    return {
      id,
      text: typeof block?.text === "string" ? block.text : "",
      indent: Math.max(0, Math.min(6, Number(block?.indent) || 0)),
      lineageId:
        typeof block?.lineageId === "string" && block.lineageId
          ? block.lineageId.slice(0, 120)
          : id,
      ...(rpg ? { rpg } : {}),
      ...(todoJournal ? { todoJournal } : {}),
    };
  }

  function normalizeState(raw) {
    const next = {
      version: STORAGE_VERSION,
      selectedDate: localDateKey(),
      settings: { ...DEFAULT_SETTINGS },
      journals: {},
      mappingRules: {},
      hintDismissed: false,
    };
    if (!raw || typeof raw !== "object") return next;

    if (raw.settings && typeof raw.settings === "object") {
      next.settings = { ...DEFAULT_SETTINGS, ...raw.settings };
    }
    next.settings.workdayStart = clamp(Number(next.settings.workdayStart), 0, 1430);
    next.settings.workdayEnd = clamp(Number(next.settings.workdayEnd), 10, 1440);
    next.settings.defaultDuration = clamp(Number(next.settings.defaultDuration), 5, 240);
    next.settings.urgentTag = String(next.settings.urgentTag || "!!!").slice(0, 20);
    next.settings.theme = ["system", "light", "dark"].includes(next.settings.theme)
      ? next.settings.theme
      : "system";
    next.settings.language = ["system", ...I18N.supported].includes(next.settings.language)
      ? next.settings.language
      : "system";

    if (raw.journals && typeof raw.journals === "object") {
      for (const [key, journal] of Object.entries(raw.journals)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !journal || typeof journal !== "object") continue;
        const normalizedTitle =
          typeof journal.title === "string" ? journal.title : defaultJournalTitle(key);
        next.journals[key] = {
          title: normalizedTitle,
          titleCustomized:
            typeof journal.titleCustomized === "boolean"
              ? journal.titleCustomized
              : !LEGACY_DEFAULT_TITLES.has(normalizedTitle),
          blocks: Array.isArray(journal.blocks) ? journal.blocks.map(normalizeBlock) : [],
          notes: typeof journal.notes === "string" ? journal.notes : "",
          rolledOverFrom:
            typeof journal.rolledOverFrom === "string" ? journal.rolledOverFrom : null,
          createdAt: journal.createdAt || new Date().toISOString(),
        };
      }
    }
    next.hintDismissed = Boolean(raw.hintDismissed);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw.selectedDate || "")) {
      next.selectedDate = raw.selectedDate;
    }
    next.settings.autoPostpone = next.settings.autoPostpone !== false;
    next.settings.showDone = next.settings.showDone !== false;
    if (raw.mappingRules && typeof raw.mappingRules === "object") {
      for (const [signature, rule] of Object.entries(raw.mappingRules)) {
        const clean = cleanRpgLink(rule);
        if (clean) {
          next.mappingRules[String(signature).slice(0, 300)] = {
            cardId: clean.cardId,
            kind: clean.kind,
          };
        }
      }
    }
    return next;
  }

  function loadState() {
    if (!isStorageAvailable()) {
      return normalizeState(null);
    }
    try {
      return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
    } catch (error) {
      console.warn("Nautilus could not read browser storage.", error);
      return normalizeState(null);
    }
  }

  function previousJournalKey(targetKey) {
    return Object.keys(state.journals)
      .filter((key) => key < targetKey)
      .sort()
      .at(-1);
  }

  const withoutProgress = (text) => text
    .replace(/(^|\s)d\d{1,3}%?(?::\d{1,2})?(?=$|\s|[),.;])/g, "$1")
    .trim();

  function carryOverBlocks(blocks, settings = DEFAULT_SETTINGS) {
    return blocks
      .filter((block) => {
        const parsed = parseBlock(block, settings);
        return parsed.type === "task" && !parsed.done && parsed.description;
      })
      .map((block) => ({
        id: createId(),
        indent: block.indent,
        lineageId: block.lineageId || block.id,
        ...(block.rpg ? { rpg: { ...block.rpg } } : {}),
        ...(block.todoJournal ? { todoJournal: { ...block.todoJournal } } : {}),
        text: block.text
          .replace(/^\s*(DONE|CANCELED|CANCELLED)\b\s*/i, "TODO ")
          .replace(/(^|\s)d\d{1,2}(?::\d{1,2})?(?=$|\s|[),.;])/g, "$1")
          .trim(),
      }));
  }

  function rolloverBlocks(sourceKey) {
    const source = state.journals[sourceKey];
    if (!source) return [];
    return carryOverBlocks(source.blocks, state.settings);
  }

  function carrySignature(block) {
    const parsed = parseBlock(block, state.settings);
    return `${parsed.description.toLocaleLowerCase()}|${parsed.plannedDuration}|${parsed.urgent}`;
  }

  // A day made ahead of time (a task was moved there, or it was looked
  // at) that has not received the unfinished tasks before it yet.
  function waitsForCarry(key) {
    const journal = state.journals[key];
    return !journal.rolledOverFrom &&
      localDateKey(new Date(journal.createdAt)) < key;
  }

  function ensureJournal(key, options = {}) {
    const sourceKey = previousJournalKey(key);
    const existing = state.journals[key];
    // Tasks are carried when a day arrives, never into the future.
    const rollover = options.rollover !== false && key <= localDateKey();
    // Never opened on its own day: pass earlier tasks through it first.
    if (rollover && sourceKey && existing?.rolledOverFrom !== sourceKey &&
        waitsForCarry(sourceKey)) ensureJournal(sourceKey);
    if (existing) {
      if (
        rollover &&
        sourceKey &&
        existing.rolledOverFrom !== sourceKey
      ) {
        const existingTasks = new Set(
          existing.blocks
            .filter((block) => parseBlock(block, state.settings).type === "task")
            .map(carrySignature),
        );
        const existingLineages = new Set(
          existing.blocks.map((block) => block.lineageId || block.id),
        );
        const carried = rolloverBlocks(sourceKey).filter(
          (block) =>
            !existingLineages.has(block.lineageId) &&
            !existingTasks.has(carrySignature(block)),
        );
        carried.forEach((block) => {
          applyMappingRule(block);
          emitMappedEvents(block);
        });
        existing.blocks.unshift(...carried);
        existing.rolledOverFrom = sourceKey;
        return { created: false, carried: carried.length, sourceKey };
      }
      return { created: false, carried: 0 };
    }
    const carried =
      rollover && sourceKey ? rolloverBlocks(sourceKey) : [];
    carried.forEach((block) => {
      applyMappingRule(block);
      emitMappedEvents(block);
    });
    state.journals[key] = emptyJournal(
      key,
      carried,
      rollover ? sourceKey || null : null,
    );
    return { created: true, carried: carried.length, sourceKey };
  }

  function currentJournal() {
    return state.journals[state.selectedDate];
  }

  function saveState(immediate = false) {
    const indicator = document.getElementById("save-state");
    const indicatorCopy = document.getElementById("save-state-copy");
    if (indicator) {
      indicator.classList.add("saving");
      indicatorCopy.textContent = t("saving");
    }
    clearTimeout(saveTimer);

    const commit = () => {
      saveTimer = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        if (indicator) {
          indicator.classList.remove("saving");
          indicatorCopy.textContent = t("saved");
        }
      } catch (error) {
        console.warn("Nautilus could not save browser storage.", error);
        if (indicator) {
          indicator.classList.remove("saving");
          indicatorCopy.textContent = t("storageError");
        }
      }
      // Mirror into the parent RPG Deck backup (debounced by saveState).
      postToParent({
        type: "rpg-nautilus-state",
        state: JSON.parse(JSON.stringify(state)),
      });
    };
    if (immediate) commit();
    else saveTimer = setTimeout(commit, 180);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function parseClockToken(raw) {
    const match = raw.trim().match(/^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm)?$/i);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = match[2] == null ? 0 : Number(match[2]);
    const meridiem = match[3] ? match[3].toLowerCase() : null;
    if (minute > 59 || (meridiem ? hour < 1 || hour > 12 : hour > 23)) return null;
    return { hour, minute, meridiem };
  }

  function clockCandidates(token, inferMeridiem) {
    if (token.meridiem === "am") {
      return [(token.hour === 12 ? 0 : token.hour) * 60 + token.minute];
    }
    if (token.meridiem === "pm") {
      return [(token.hour === 12 ? 12 : token.hour + 12) * 60 + token.minute];
    }
    if (inferMeridiem && token.hour >= 1 && token.hour <= 12) {
      const amHour = token.hour === 12 ? 0 : token.hour;
      const pmHour = token.hour === 12 ? 12 : token.hour + 12;
      return [...new Set([amHour * 60 + token.minute, pmHour * 60 + token.minute])];
    }
    return [token.hour * 60 + token.minute];
  }

  function parseTimeRange(text) {
    const token = String.raw`\d{1,2}(?::\d{1,2})?(?:\s*(?:am|pm))?`;
    const rangePattern = new RegExp(
      String.raw`(^|[\s(])(${token})\s*(?:-|–|to)\s*(${token})(?=$|[\s),.;])`,
      "i",
    );
    const match = text.match(rangePattern);
    if (!match) return { range: null, cleaned: text };
    const fromToken = parseClockToken(match[2]);
    const toToken = parseClockToken(match[3]);
    if (!fromToken || !toToken) return { range: null, cleaned: text };

    const inferMeridiem = Boolean(fromToken.meridiem || toToken.meridiem);
    const candidates = [];
    for (const from of clockCandidates(fromToken, inferMeridiem)) {
      for (const to of clockCandidates(toToken, inferMeridiem)) {
        if (to > from) candidates.push([from, to]);
      }
    }
    candidates.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
    if (!candidates.length) return { range: null, cleaned: text };
    return {
      range: candidates[0],
      cleaned: text.replace(match[0], match[1]).replace(/\s{2,}/g, " "),
    };
  }

  function parseBlock(block, settings = DEFAULT_SETTINGS) {
    let cleaned = String(block.text || "").replace(/\[([^\]]*?)]\(.*?\)/g, "$1");
    const tag = String(settings.urgentTag || "");
    const urgent = tag
      ? new RegExp(`(^|\\s)${escapeRegExp(tag)}(?=$|\\s)`).test(cleaned)
      : false;

    const time = parseTimeRange(cleaned);
    cleaned = time.cleaned;

    const durationMatch = cleaned.match(/(^|\s)([1-9]\d{0,2})\s*(min|m)(?=$|\s|[),.;])/i);
    const plannedDuration = durationMatch
      ? Number(durationMatch[2])
      : Number(settings.defaultDuration);
    if (durationMatch) cleaned = cleaned.replace(durationMatch[0], durationMatch[1]);

    const progressMatch = cleaned.match(/(^|\s)d(\d{1,3})%(?=$|\s|[),.;])/);
    const progress = progressMatch ? clamp(Number(progressMatch[2]), 0, 100) : 0;
    if (progressMatch) cleaned = cleaned.replace(progressMatch[0], progressMatch[1]);

    const doneTimeMatch = cleaned.match(/(^|\s)d(\d{1,2})(?::(\d{1,2}))?(?=$|\s|[),.;])/);
    let doneAt = null;
    if (doneTimeMatch) {
      const hour = Number(doneTimeMatch[2]);
      const minute = Number(doneTimeMatch[3] || 0);
      if (hour < 24 && minute < 60) {
        doneAt = hour * 60 + minute;
        cleaned = cleaned.replace(doneTimeMatch[0], doneTimeMatch[1]);
      }
    }

    const done = /^\s*(DONE|CANCELED|CANCELLED)\b/i.test(cleaned);
    const type = time.range ? "event" : "task";
    const remainingDuration = done
      ? plannedDuration
      : Math.max(1, Math.round(((100 - progress) / 100) * plannedDuration));

    const description = cleaned
      .replace(/\b(TODO|DOING|NOW|LATER|DONE|CANCELED|CANCELLED|WAITING)\b/gi, "")
      .replace(/\[#[A-C]]/g, "")
      .replace(/#?\[\[(.*?)]]/g, "$1")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/__(.*?)__/g, "$1")
      .replace(/\^\^(.*?)\^\^/g, "$1")
      .replace(/\s{2,}/g, " ")
      .trim();

    return {
      id: block.id,
      source: block,
      description,
      type,
      meeting: type === "event",
      todo: type === "task",
      done,
      doneAt,
      progress,
      plannedDuration,
      duration: remainingDuration,
      urgent,
      start: doneAt != null ? Math.max(0, doneAt - plannedDuration) : time.range?.[0] ?? null,
      end: doneAt != null ? doneAt : time.range?.[1] ?? null,
    };
  }

  function addStartAfter(events) {
    let startAfter = 0;
    return events.map((event) => {
      if (event.meeting) {
        startAfter = Math.max(startAfter, event.end);
        return event;
      }
      return { ...event, startAfter };
    });
  }

  function freeEvent(start, end) {
    return {
      id: `free-${start}-${end}`,
      description: "",
      freetime: true,
      start,
      end,
    };
  }

  function fillDay(events, workdayStart, planFromTime, workdayEnd) {
    let todos = events.filter((event) => event.todo && !event.done);
    let meetings = events
      .filter((event) => event.meeting)
      .sort((a, b) => a.start - b.start);
    let time = workdayStart;
    const result = [];
    const planningEnd = Math.max(workdayStart, workdayEnd);
    const effectivePlanFrom = clamp(planFromTime, workdayStart, planningEnd);

    for (let guard = 0; guard < 10000; guard += 1) {
      if (time >= planningEnd) {
        return result.concat(meetings);
      }
      if (!todos.length && !meetings.length) {
        if (time < planningEnd) result.push(freeEvent(time, planningEnd));
        return result;
      }

      const meeting = meetings[0];
      if (meeting && meeting.start <= time) {
        result.push(meeting);
        time = Math.max(time, meeting.end);
        meetings = meetings.slice(1);
        continue;
      }

      const gapEnd = Math.min(meeting ? meeting.start : planningEnd, planningEnd);
      if (time < effectivePlanFrom) {
        const end = Math.min(gapEnd, effectivePlanFrom);
        if (end > time) result.push(freeEvent(time, end));
        time = end;
        continue;
      }

      const todo = todos[0];
      if (!todo) {
        if (gapEnd > time) result.push(freeEvent(time, gapEnd));
        time = gapEnd;
        continue;
      }

      if ((todo.startAfter || 0) > time) {
        const end = Math.min(gapEnd, todo.startAfter);
        if (end > time) {
          result.push(freeEvent(time, end));
          time = end;
          continue;
        }
      }

      if (time + todo.duration <= gapEnd && (todo.startAfter || 0) <= time) {
        result.push({ ...todo, start: time, end: time + todo.duration });
        time += todo.duration;
        todos = todos.slice(1);
        continue;
      }

      if (gapEnd > time) {
        result.push(freeEvent(time, gapEnd));
        time = gapEnd;
        continue;
      }

      // A zero-length gap can only occur at a meeting boundary.
      if (meeting) continue;
      return result;
    }
    return result;
  }

  function populateSchedule(blocks, planFromTime, settings = DEFAULT_SETTINGS) {
    const parsed = blocks
      .map((block) => parseBlock(block, settings))
      .filter((event) => event.description);
    const sequenced = addStartAfter(parsed).map((event, index) => ({
      ...event,
      _index: index,
    }));
    // RPG link ranking: linked flexible todos schedule (and overflow)
    // above unlinked ones, urgent first within each group; fixed events
    // keep their time. The block list itself keeps the user's order.
    const rank = (event) =>
      (event.source?.rpg?.cardId ? 0 : 2) + (event.urgent ? 0 : 1);
    const flexible = sequenced
      .filter((event) => event.todo && !event.done)
      .sort((a, b) => rank(a) - rank(b) || a._index - b._index);
    const rest = sequenced.filter((event) => !(event.todo && !event.done));
    const scheduled = fillDay(
      [...flexible, ...rest],
      settings.workdayStart,
      planFromTime,
      settings.workdayEnd,
    );
    const done = sequenced.filter(
      (event) => event.todo && event.done && event.doneAt != null,
    );
    const scheduledIds = new Set(
      scheduled
        .filter((event) => event.todo && event.start != null && event.end != null)
        .map((event) => event.id),
    );
    const overflow = flexible.filter((event) => !scheduledIds.has(event.id));
    return { parsed, scheduled, done, overflow };
  }

  function planFromForSelectedDay(settings) {
    if (!settings.autoPostpone || state.selectedDate !== localDateKey()) {
      return settings.workdayStart;
    }
    return Math.ceil(currentMinute() / SCHEDULE_INTERVAL) * SCHEDULE_INTERVAL;
  }

  function resizeTextarea(textarea) {
    // Rendered while the parent hides Today (e.g. add-todo from a card
    // tab): scrollHeight is meaningless at zero width and pinning
    // 30px clipped every long todo to one line. Leave height auto;
    // the resize listener below re-measures when the frame is shown.
    if (!textarea.getClientRects().length) {
      textarea.style.height = "auto";
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(30, textarea.scrollHeight)}px`;
  }

  function blockMeta(parsed) {
    if (parsed.type === "event") {
      return `${formatClock(parsed.start)}–${formatClock(parsed.end)}`;
    }
    if (parsed.done) {
      return parsed.doneAt == null ? t("completed") : `✓ ${formatClock(parsed.doneAt)}`;
    }
    if (parsed.progress) return `${parsed.progress}%`;
    return `${parsed.plannedDuration}m`;
  }

  function renderBlocks(focusId = null, caret = "end") {
    const list = document.getElementById("block-list");
    const completedList = document.getElementById("completed-block-list");
    const completedSection = document.getElementById("completed-blocks");
    const journal = currentJournal();
    list.replaceChildren();
    completedList.replaceChildren();
    // Description-signature rules auto-map new/carried/edited todos;
    // mapped todos journal their "added" evidence once per lineage.
    let autoMapped = false;
    for (const block of journal.blocks) {
      if (applyMappingRule(block)) autoMapped = true;
      emitMappedEvents(block);
    }
    if (autoMapped) saveState();

    journal.blocks.forEach((block) => {
      const parsed = parseBlock(block, state.settings);
      const row = document.createElement("div");
      row.className = [
        "block-row",
        parsed.type,
        parsed.done ? "done" : "",
        parsed.urgent ? "urgent" : "",
      ]
        .filter(Boolean)
        .join(" ");
      row.dataset.id = block.id;
      row.draggable = true;
      row.setAttribute("role", "listitem");
      row.style.setProperty("--indent", block.indent);

      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "drag-handle";
      handle.textContent = "⠿";
      handle.dataset.tip = "tipDrag";
      handle.setAttribute("aria-label", t("dragReorder"));
      handle.addEventListener("pointerdown", (event) => beginPointerDrag(event, block.id));

      const marker =
        parsed.type === "task"
          ? document.createElement("button")
          : document.createElement("span");
      marker.className = parsed.type === "task" ? "task-toggle" : "block-bullet";
      if (parsed.type === "task") {
        marker.type = "button";
        marker.dataset.tip = "tipDone";
        marker.setAttribute("aria-label", parsed.done ? t("markUndone") : t("markDone"));
        marker.addEventListener("click", () => toggleDone(block.id));
      }

      const input = document.createElement("textarea");
      input.className = "block-input";
      input.rows = 1;
      input.value = block.text;
      input.placeholder = t("blockPlaceholder");
      input.dataset.id = block.id;
      input.dataset.tip = "tipBlockInput";
      input.setAttribute("aria-label", t("blockContent"));
      input.addEventListener("input", () => {
        const wasDone = parseBlock(block, state.settings).done;
        const wasDoing = /^\s*DOING\b/i.test(block.text);
        block.text = input.value;
        const now = parseBlock(block, state.settings);
        if (block.rpg) {
          if (!wasDoing && /^\s*DOING\b/i.test(block.text)) {
            emitTodoEvent(block, "started");
          }
          if (!wasDone && now.done) emitTodoEvent(block, "completed");
          if (wasDone && !now.done) emitTodoEvent(block, "uncompleted");
        }
        resizeTextarea(input);
        updateRowAppearance(row, block);
        scheduleRender();
        saveState();
      });
      input.addEventListener("change", () => {
        // Editing finished: a signature-rule match auto-maps the todo.
        if (applyMappingRule(block)) {
          emitMappedEvents(block);
          saveState();
          renderBlocks(block.id);
          renderSchedule();
        }
      });
      input.addEventListener("keydown", (event) => handleBlockKeydown(event, block.id));

      const meta = document.createElement("span");
      meta.className = "block-meta";
      meta.textContent = blockMeta(parsed);

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "block-delete";
      deleteButton.textContent = "×";
      deleteButton.dataset.tip = "tipDelete";
      deleteButton.setAttribute("aria-label", t("deleteBlock"));
      deleteButton.addEventListener("click", () => deleteBlock(block.id));

      const moveButton = document.createElement("button");
      moveButton.type = "button";
      moveButton.className = "block-move";
      moveButton.textContent = "→";
      moveButton.dataset.tip = "tipMove";
      moveButton.dataset.hotkey = "Alt+M";
      moveButton.setAttribute("aria-label", t("moveTask"));
      moveButton.setAttribute("aria-haspopup", "dialog");
      moveButton.setAttribute("aria-expanded", "false");
      moveButton.hidden = !canMove(parsed);
      moveButton.addEventListener("click", () =>
        linkPopover && linkPopoverAnchor === moveButton
          ? closeLinkPopover() : openMoveMenu(block, moveButton));
      const end = document.createElement("span");
      end.className = "block-end";
      end.append(moveButton, deleteButton);

      const chip = linkChip(block, parsed);
      if (chip) row.classList.add("has-rpg-chip");
      row.append(handle, marker, input, ...(chip ? [chip] : []), meta, end);
      row.addEventListener("dragstart", handleDragStart);
      row.addEventListener("dragover", handleDragOver);
      row.addEventListener("drop", handleDrop);
      row.addEventListener("dragend", handleDragEnd);
      const targetList = parsed.type === "task" && parsed.done ? completedList : list;
      targetList.append(row);
      resizeTextarea(input);
    });

    completedSection.hidden = completedList.childElementCount === 0;
    if (!journal.blocks.length) {
      addBlock(null, "", 0, false);
      return;
    }

    if (focusId) {
      requestAnimationFrame(() => {
        const input = document.querySelector(`textarea[data-id="${CSS.escape(focusId)}"]`);
        if (!input) return;
        input.focus();
        const position = caret === "start" ? 0 : input.value.length;
        input.setSelectionRange(position, position);
      });
    }
  }

  function updateRowAppearance(row, block) {
    const parsed = parseBlock(block, state.settings);
    row.classList.toggle("task", parsed.type === "task");
    row.classList.toggle("event", parsed.type === "event");
    row.classList.toggle("done", parsed.done);
    row.classList.toggle("urgent", parsed.urgent);
    const marker = row.children[1];
    const desired = parsed.type === "task" ? "button" : "span";
    if (marker.tagName.toLowerCase() !== desired) {
      renderBlocks(block.id);
      return;
    }
    row.querySelector(".block-meta").textContent = blockMeta(parsed);
    row.querySelector(".block-move").hidden = !canMove(parsed);
    const wantChip =
      embeddedInRpg && parsed.type === "task" && Boolean(parsed.description);
    if (wantChip !== Boolean(row.querySelector(".rpg-link-wrap"))) {
      renderBlocks(block.id);
    }
  }

  function addBlock(afterId = null, text = "", indent = 0, render = true) {
    const blocks = currentJournal().blocks;
    const id = createId();
    const block = { id, text, indent, lineageId: id };
    if (text && applyMappingRule(block)) emitMappedEvents(block);
    const index = afterId ? blocks.findIndex((item) => item.id === afterId) + 1 : blocks.length;
    blocks.splice(index < 0 ? blocks.length : index, 0, block);
    saveState();
    if (render) {
      renderBlocks(block.id);
      renderSchedule();
    }
    return block;
  }

  function deleteBlock(id) {
    const blocks = currentJournal().blocks;
    const index = blocks.findIndex((block) => block.id === id);
    if (index < 0) return;
    if (blocks.length === 1) {
      blocks[0].text = "";
      blocks[0].indent = 0;
      blocks[0].lineageId = blocks[0].id;
      delete blocks[0].rpg;
      delete blocks[0].todoJournal;
      saveState();
      renderBlocks(blocks[0].id);
      renderSchedule();
      return;
    }
    blocks.splice(index, 1);
    const next = blocks[Math.min(index, blocks.length - 1)];
    saveState();
    renderBlocks(next?.id);
    renderSchedule();
  }

  function moveBlock(id, amount) {
    const blocks = currentJournal().blocks;
    const from = blocks.findIndex((block) => block.id === id);
    const to = clamp(from + amount, 0, blocks.length - 1);
    if (from < 0 || from === to) return;
    const [block] = blocks.splice(from, 1);
    blocks.splice(to, 0, block);
    saveState();
    renderBlocks(id);
    renderSchedule();
  }

  function handleBlockKeydown(event, id) {
    const blocks = currentJournal().blocks;
    const index = blocks.findIndex((block) => block.id === id);
    const block = blocks[index];
    if (!block) return;

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const input = event.currentTarget;
      const start = input.selectionStart;
      const before = block.text.slice(0, start);
      const after = block.text.slice(input.selectionEnd);
      block.text = before;
      const created = addBlock(id, after, block.indent, false);
      saveState();
      renderBlocks(created.id, "start");
      renderSchedule();
      return;
    }
    if (event.key === "Backspace" && block.text === "" && blocks.length > 1) {
      event.preventDefault();
      deleteBlock(id);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      block.indent = clamp(block.indent + (event.shiftKey ? -1 : 1), 0, 6);
      saveState();
      renderBlocks(id);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "ArrowUp") {
      event.preventDefault();
      moveBlock(id, -1);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "ArrowDown") {
      event.preventDefault();
      moveBlock(id, 1);
      return;
    }
    if (event.key === "ArrowUp" && event.currentTarget.selectionStart === 0 && index > 0) {
      event.preventDefault();
      renderBlocks(blocks[index - 1].id);
      return;
    }
    if (
      event.key === "ArrowDown" &&
      event.currentTarget.selectionStart === block.text.length &&
      index < blocks.length - 1
    ) {
      event.preventDefault();
      renderBlocks(blocks[index + 1].id, "start");
    }
  }

  function handleDragStart(event) {
    draggedId = event.currentTarget.dataset.id;
    event.currentTarget.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedId);
  }

  function handleDragOver(event) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    document.querySelectorAll(".block-row.drag-over").forEach((row) => {
      row.classList.remove("drag-over");
    });
    event.currentTarget.classList.add("drag-over");
  }

  function reorderItems(items, dragId, targetId, placeAfter = false) {
    if (!dragId || dragId === targetId) return;
    const from = items.findIndex((item) => item.id === dragId);
    let to = items.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0) return;
    const [item] = items.splice(from, 1);
    if (from < to) to -= 1;
    if (placeAfter) to += 1;
    items.splice(clamp(to, 0, items.length), 0, item);
    return true;
  }

  function reorderBlock(dragId, targetId, placeAfter = false, render = true) {
    const changed = reorderItems(
      currentJournal().blocks,
      dragId,
      targetId,
      placeAfter,
    );
    if (!changed) return;
    saveState();
    if (render) renderBlocks(dragId);
    renderSchedule();
  }

  function handleDrop(event) {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const placeAfter = event.clientY > rect.top + rect.height / 2;
    reorderBlock(
      draggedId || event.dataTransfer.getData("text/plain"),
      event.currentTarget.dataset.id,
      placeAfter,
    );
    handleDragEnd();
  }

  function handleDragEnd() {
    document.querySelectorAll(".block-row.dragging, .block-row.drag-over").forEach((row) => {
      row.classList.remove("dragging", "drag-over");
    });
    draggedId = null;
  }

  function beginPointerDrag(event, id) {
    if (event.pointerType === "mouse") return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    pointerDrag = { id, pointerId: event.pointerId, lastTarget: null };
    const row = handle.closest(".block-row");
    row?.classList.add("dragging");
    handle.addEventListener("pointermove", movePointerDrag);
    handle.addEventListener("pointerup", endPointerDrag, { once: true });
    handle.addEventListener("pointercancel", endPointerDrag, { once: true });
    event.preventDefault();
  }

  function movePointerDrag(event) {
    if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".block-row");
    const targetId = target?.dataset.id;
    if (!targetId || targetId === pointerDrag.id) return;
    const rect = target.getBoundingClientRect();
    const placeAfter = event.clientY > rect.top + rect.height / 2;
    const targetKey = `${targetId}:${placeAfter ? "after" : "before"}`;
    if (targetKey === pointerDrag.lastTarget) return;
    pointerDrag.lastTarget = targetKey;

    reorderBlock(pointerDrag.id, targetId, placeAfter, false);
    const draggingRow = document.querySelector(
      `.block-row[data-id="${CSS.escape(pointerDrag.id)}"]`,
    );
    if (draggingRow) {
      if (placeAfter) target.after(draggingRow);
      else target.before(draggingRow);
    }
  }

  function endPointerDrag(event) {
    event.currentTarget.removeEventListener("pointermove", movePointerDrag);
    document.querySelectorAll(".block-row.dragging").forEach((row) => row.classList.remove("dragging"));
    if (pointerDrag?.id) renderBlocks(pointerDrag.id);
    pointerDrag = null;
  }

  function toggleDone(id) {
    const block = currentJournal().blocks.find((item) => item.id === id);
    if (!block) return;
    const parsed = parseBlock(block, state.settings);
    if (parsed.type !== "task") return;

    if (parsed.done) {
      block.text = block.text
        .replace(/^\s*(DONE|CANCELED|CANCELLED)\b\s*/i, "TODO ")
        .replace(/(^|\s)d\d{1,2}(?::\d{1,2})?(?=$|\s|[),.;])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .trim();
    } else {
      const now = new Date();
      const stamp = `d${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
      const withoutMarker = block.text.replace(
        /^\s*(TODO|DOING|NOW|LATER|WAITING)\b\s*/i,
        "",
      );
      block.text = `DONE ${withoutMarker} ${stamp}`.trim();
    }
    emitTodoEvent(block, parsed.done ? "uncompleted" : "completed");
    saveState();
    renderBlocks(id);
    renderSchedule();
  }

  function advanceProgress(id) {
    const block = currentJournal().blocks.find((item) => item.id === id);
    if (!block) return;
    const parsed = parseBlock(block, state.settings);
    if (parsed.type !== "task" || parsed.done) return;
    const next = Math.min(100, parsed.progress + 10);
    if (next >= 100) {
      toggleDone(id);
      showToast(t("completedToast"));
      return;
    }
    emitTodoEvent(block, "started");
    const pattern = /(^|\s)d\d{1,3}%(?=$|\s|[),.;])/;
    block.text = pattern.test(block.text)
      ? block.text.replace(pattern, `$1d${next}%`)
      : `${block.text.trim()} d${next}%`;
    saveState();
    renderBlocks(id);
    renderSchedule();
    showToast(t("progressToast", { progress: next }));
  }

  function scheduleRender() {
    cancelAnimationFrame(scheduleRender.frame);
    scheduleRender.frame = requestAnimationFrame(renderSchedule);
  }

  function svgElement(name, attributes = {}, text = null) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) {
      node.setAttribute(key, String(value));
    }
    if (text != null) node.textContent = text;
    return node;
  }

  function polarPoint(minute, radius, startMinute) {
    const angle = ((minute - startMinute) * 0.5 - 90) * (Math.PI / 180);
    return {
      x: CENTER.x + Math.cos(angle) * radius,
      y: CENTER.y + Math.sin(angle) * radius,
    };
  }

  function outerRadius(minute, settings) {
    const span = Math.max(1, settings.workdayEnd - settings.workdayStart);
    const progress = clamp((minute - settings.workdayStart) / span, 0, 1);
    return 236 - progress * 126;
  }

  function spiralSlicePath(start, end, settings, inset = 0) {
    const points = [];
    const duration = Math.max(1, end - start);
    const steps = Math.max(2, Math.ceil(duration / 5));
    const thickness = 31;
    for (let i = 0; i <= steps; i += 1) {
      const minute = start + (duration * i) / steps;
      points.push(polarPoint(minute, outerRadius(minute, settings) - inset, settings.workdayStart));
    }
    for (let i = steps; i >= 0; i -= 1) {
      const minute = start + (duration * i) / steps;
      points.push(
        polarPoint(
          minute,
          Math.max(48, outerRadius(minute, settings) - thickness + inset),
          settings.workdayStart,
        ),
      );
    }
    return `${points
      .map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
      .join(" ")} Z`;
  }

  function truncate(value, length = 25) {
    return value.length > length ? `${value.slice(0, length - 1)}…` : value;
  }

  function drawBlueprint(svg, settings) {
    const start = settings.workdayStart;
    const end = settings.workdayEnd;
    for (let minute = start; minute < end; minute += 60) {
      const sliceEnd = Math.min(minute + 60, end);
      svg.append(
        svgElement("path", {
          d: spiralSlicePath(minute, sliceEnd, settings),
          class: "hour-ring",
        }),
      );
      const point = polarPoint(minute, outerRadius(minute, settings) + 13, start);
      const tick = svgElement(
        "text",
        {
          x: point.x,
          y: point.y + 3,
          class: "hour-tick",
          "text-anchor": point.x < CENTER.x ? "end" : "start",
        },
        formatClock(minute),
      );
      svg.append(tick);
    }
  }

  function drawEventSlice(svg, event, settings, className, labelIndex, placement, labelLayer) {
    const start = Math.max(settings.workdayStart, event.start);
    const end = Math.min(settings.workdayEnd, event.end);
    if (!(end > start)) return;
    const group = svgElement("g", {
      class: "event-group",
      "data-id": event.id || "",
    });
    const path = svgElement("path", {
      d: spiralSlicePath(start, end, settings),
      class: `slice ${className}`,
      "data-id": event.id || "",
      tabindex: event.todo && !event.done ? "0" : "-1",
      role: event.todo && !event.done ? "button" : "img",
      "aria-label": `${event.description}, ${formatClock(start)}–${formatClock(end)}`,
      "data-tip": event.todo && !event.done ? "tipSpiralTask" : "tipSpiral",
    });
    const title = svgElement(
      "title",
      {},
      `${event.description} · ${formatClock(start)}–${formatClock(end)}`,
    );
    path.append(title);
    if (event.todo && !event.done) {
      path.addEventListener("click", () => advanceProgress(event.id));
      path.addEventListener("keydown", (keyEvent) => {
        if (keyEvent.key === "Enter" || keyEvent.key === " ") {
          keyEvent.preventDefault();
          advanceProgress(event.id);
        }
      });
    }
    group.append(path);

    if (event.todo && event.progress > 0 && !event.done) {
      const progressEnd = start + (end - start) * (event.progress / 100);
      if (progressEnd > start + 0.5) {
        group.append(
          svgElement("path", {
            d: spiralSlicePath(start, progressEnd, settings, 5),
            class: `progress-slice ${event.urgent ? "urgent-progress" : ""}`,
          }),
        );
      }
    }

    const midpoint = (start + end) / 2;
    const sidePoint = placement
      ? { x: placement.x, y: placement.y }
      : polarPoint(
          midpoint,
          outerRadius(midpoint, settings) + 33 + (labelIndex % 3) * 8,
          settings.workdayStart,
        );
    const edgePoint = polarPoint(
      midpoint,
      outerRadius(midpoint, settings) + 3,
      settings.workdayStart,
    );
    const onLeft = sidePoint.x < CENTER.x;
    const labelX = sidePoint.x + (onLeft ? -8 : 8);
    // Labels go in a layer appended after every slice, so a later
    // slice never paints over an earlier label (v3.33).
    const labelHost = labelLayer || group;
    labelHost.append(
      svgElement("path", {
        d: `M${edgePoint.x.toFixed(1)},${edgePoint.y.toFixed(1)} L${sidePoint.x.toFixed(1)},${sidePoint.y.toFixed(1)} L${labelX.toFixed(1)},${sidePoint.y.toFixed(1)}`,
        class: "label-line",
      }),
    );
    labelHost.append(
      svgElement(
        "text",
        {
          x: labelX + (onLeft ? -3 : 3),
          y: sidePoint.y - 2,
          class: "slice-label",
          "text-anchor": onLeft ? "end" : "start",
        },
        truncate(event.description),
      ),
    );
    labelHost.append(
      svgElement(
        "text",
        {
          x: labelX + (onLeft ? -3 : 3),
          y: sidePoint.y + 10,
          class: "slice-time",
          "text-anchor": onLeft ? "end" : "start",
        },
        `${formatClock(start)}–${formatClock(end)}`,
      ),
    );
    svg.append(group);
  }

  function drawNowHand(svg, settings, now) {
    if (
      state.selectedDate !== localDateKey() ||
      now < settings.workdayStart ||
      now > settings.workdayEnd
    ) {
      return;
    }
    const edge = polarPoint(now, outerRadius(now, settings) + 12, settings.workdayStart);
    const inner = polarPoint(
      now,
      Math.max(52, outerRadius(now, settings) - 41),
      settings.workdayStart,
    );
    svg.append(
      svgElement("line", {
        x1: inner.x,
        y1: inner.y,
        x2: edge.x,
        y2: edge.y,
        class: "now-hand",
      }),
      svgElement("circle", {
        cx: edge.x,
        cy: edge.y,
        r: 4.4,
        class: "now-dot",
      }),
    );
  }

  function drawCenter(svg, now) {
    svg.append(
      svgElement("circle", {
        cx: CENTER.x,
        cy: CENTER.y,
        r: 48,
        class: "center-disc",
      }),
      svgElement(
        "text",
        { x: CENTER.x, y: CENTER.y + 6, class: "center-time" },
        state.selectedDate === localDateKey()
          ? formatClock(now)
          : state.selectedDate.slice(5).replace("-", "/"),
      ),
    );
  }

  function renderSchedule() {
    if (!state || !document.getElementById("spiral")) return;
    const settings = state.settings;
    const now = currentMinute();
    const schedule = populateSchedule(
      currentJournal().blocks,
      planFromForSelectedDay(settings),
      settings,
    );
    const svg = document.getElementById("spiral");
    svg.replaceChildren();
    drawBlueprint(svg, settings);

    schedule.scheduled
      .filter((event) => event.freetime)
      .forEach((event) => {
        if (event.end <= event.start) return;
        svg.append(
          svgElement("path", {
            d: spiralSlicePath(event.start, event.end, settings),
            class: "free-slice",
          }),
        );
      });

    // v3.30/v3.33: label collision pass — same-side labels keep >=34px
    // vertical separation and stay inside the 680x620 viewBox, so
    // bottom-of-spiral labels no longer overlap each other/hour ticks.
    const labelEvents = [
      ...schedule.scheduled.filter((event) => !event.freetime),
      ...(settings.showDone ? schedule.done : []),
    ];
    const placements = new Map();
    labelEvents.forEach((event, index) => {
      const start = Math.max(settings.workdayStart, event.start);
      const end = Math.min(settings.workdayEnd, event.end);
      if (!(end > start)) return;
      const midpoint = (start + end) / 2;
      const point = polarPoint(
        midpoint,
        outerRadius(midpoint, settings) + 33 + (index % 3) * 8,
        settings.workdayStart,
      );
      const onLeft = point.x < CENTER.x;
      const width = Math.min(190, 24 + truncate(event.description).length * 7);
      let x = point.x;
      if (onLeft) x = Math.max(x, width + 14);
      else x = Math.min(x, 680 - width - 14);
      placements.set(event, { x, y: point.y, onLeft });
    });
    for (const onLeft of [true, false]) {
      const side = [...placements.values()]
        .filter((placement) => placement.onLeft === onLeft)
        .sort((a, b) => a.y - b.y);
      side.forEach((placement, index) => {
        placement.y = Math.max(placement.y, 26 + index * 0);
        if (index) placement.y = Math.max(placement.y, side[index - 1].y + 34);
      });
      for (let index = side.length - 1; index >= 0; index -= 1) {
        side[index].y = Math.min(side[index].y, 598);
        if (index < side.length - 1)
          side[index].y = Math.min(side[index].y, side[index + 1].y - 34);
      }
      side.forEach((placement) => {
        placement.y = Math.max(24, Math.min(598, placement.y));
      });
    }
    const labelLayer = svgElement("g", { class: "spiral-labels" });
    let labelIndex = 0;
    schedule.scheduled
      .filter((event) => !event.freetime)
      .forEach((event) => {
        const className = event.meeting
          ? "event-slice"
          : event.urgent
            ? "task-slice urgent-slice"
            : "task-slice";
        drawEventSlice(svg, event, settings, className, labelIndex, placements.get(event), labelLayer);
        labelIndex += 1;
      });

    if (settings.showDone) {
      schedule.done.forEach((event) => {
        drawEventSlice(svg, event, settings, "done-slice", labelIndex, placements.get(event), labelLayer);
        labelIndex += 1;
      });
    }
    svg.append(labelLayer);
    drawNowHand(svg, settings, now);
    drawCenter(svg, now);

    const hasContent = schedule.parsed.length > 0;
    document.getElementById("empty-spiral").hidden = hasContent;
    renderOverflow(schedule.overflow);
    renderNowSummary(schedule.scheduled, now);
  }

  function renderOverflow(overflow) {
    const card = document.getElementById("overflow-card");
    const list = document.getElementById("overflow-list");
    card.hidden = overflow.length === 0;
    list.replaceChildren();
    if (!overflow.length) return;
    const total = overflow.reduce((sum, event) => sum + event.duration, 0);
    document.getElementById("overflow-copy").textContent = t("overflowCopy", {
      count: overflow.length,
      minutes: total,
    });
    overflow.forEach((event) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.tip = "tipOverflowItem";
      button.textContent = event.description;
      button.addEventListener("click", () => {
        const input = document.querySelector(
          `.block-input[data-id="${CSS.escape(event.id)}"]`,
        );
        input?.focus();
        input?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      list.append(button);
    });
  }

  function renderNowSummary(events, now) {
    const current = events.find(
      (event) => !event.freetime && event.start <= now && event.end > now,
    );
    const task = document.getElementById("now-task");
    const range = document.getElementById("now-range");
    if (state.selectedDate !== localDateKey()) {
      task.textContent = t("historyView");
      range.textContent = formatDateLabel(state.selectedDate);
      return;
    }
    if (current) {
      task.textContent = current.description;
      range.textContent = `${formatClock(current.start)}–${formatClock(current.end)}`;
      return;
    }
    const upcoming = events.find((event) => !event.freetime && event.start > now);
    task.textContent = upcoming
      ? t("nextTask", { task: upcoming.description })
      : t("noCurrentTask");
    range.textContent = upcoming ? formatClock(upcoming.start) : "";
  }

  function renderPage(focusId = null) {
    const journal = currentJournal();
    if (!journal.titleCustomized) journal.title = defaultJournalTitle(state.selectedDate);
    document.getElementById("journal-date").value = state.selectedDate;
    // v3.30: one "Today" is enough (the RPG tab / date heading).
    // The pill duplicated the date input; the topbar button only
    // appears when viewing another day, as a way back.
    document.getElementById("date-label").hidden = true;
    document.getElementById("today-button").hidden =
      state.selectedDate === localDateKey();
    document.getElementById("page-date-heading").textContent = formatDateHeading(
      state.selectedDate,
    );
    document.getElementById("work-notes-input").value = journal.notes || "";
    document.getElementById("syntax-card").hidden = state.hintDismissed;
    renderBlocks(focusId);
    renderSchedule();
  }

  function switchJournal(key, options = {}) {
    const result = ensureJournal(key, { rollover: options.rollover });
    state.selectedDate = key;
    saveState(true);
    renderPage();
    if (result.carried) {
      showToast(
        t("carryToast", {
          date: formatDateLabel(result.sourceKey),
          count: result.carried,
        }),
      );
    }
  }

  function applyTheme() {
    const mode = state.settings.theme;
    const resolved =
      mode === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : mode;
    document.documentElement.dataset.theme = resolved;
  }

  let settingsOpener = null;
  function openSettings() {
    settingsOpener = document.activeElement;
    const drawer = document.getElementById("settings-drawer");
    const settings = state.settings;
    document.getElementById("workday-start").value = timeInputValue(settings.workdayStart);
    document.getElementById("workday-end").value = timeInputValue(settings.workdayEnd);
    document.getElementById("default-duration").value = settings.defaultDuration;
    document.getElementById("urgent-tag").value = settings.urgentTag;
    document.getElementById("theme-mode").value = settings.theme;
    document.getElementById("language-mode").value = settings.language;
    document.getElementById("auto-postpone").checked = settings.autoPostpone;
    document.getElementById("show-done").checked = settings.showDone;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    document.getElementById("settings-button").setAttribute("aria-expanded", "true");
    document.getElementById("workday-start").focus();
  }

  function closeSettings() {
    const drawer = document.getElementById("settings-drawer");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.getElementById("settings-button").setAttribute("aria-expanded", "false");
    (settingsOpener?.focus ? settingsOpener : document.getElementById("settings-button")).focus();
  }

  function commitSettings() {
    const previousDefaultTitle = defaultJournalTitle(state.selectedDate);
    const journalUsedDefaultTitle =
      !currentJournal().titleCustomized ||
      currentJournal().title === previousDefaultTitle;
    const start = timeInputMinutes(
      document.getElementById("workday-start").value,
      state.settings.workdayStart,
    );
    const end = timeInputMinutes(
      document.getElementById("workday-end").value,
      state.settings.workdayEnd,
    );
    if (end <= start + 30) {
      showToast(t("invalidWorkday"));
      return;
    }
    state.settings = {
      workdayStart: start,
      workdayEnd: end,
      defaultDuration: clamp(
        Number(document.getElementById("default-duration").value) || 15,
        5,
        240,
      ),
      urgentTag: document.getElementById("urgent-tag").value.trim() || "!!!",
      theme: document.getElementById("theme-mode").value,
      language: document.getElementById("language-mode").value,
      autoPostpone: document.getElementById("auto-postpone").checked,
      showDone: document.getElementById("show-done").checked,
    };
    applyTranslations();
    if (journalUsedDefaultTitle) {
      currentJournal().title = defaultJournalTitle(state.selectedDate);
      currentJournal().titleCustomized = false;
    }
    applyTheme();
    saveState(true);
    renderPage();
    postToParent({
      type: "rpg-nautilus-preferences",
      theme: state.settings.theme,
      language: state.settings.language,
    });
    closeSettings();
  }

  function buildDaySummary() {
    const completed = [];
    const continuing = [];
    for (const block of currentJournal().blocks) {
      const parsed = parseBlock(block, state.settings);
      if (parsed.type !== "task" || !parsed.description) continue;
      if (parsed.done) {
        completed.push(
          parsed.doneAt == null
            ? parsed.description
            : `${parsed.description} — ${formatClock(parsed.doneAt)}`,
        );
      } else {
        continuing.push(
          `${parsed.description} — ${parsed.duration} ${t("minutes")}`,
        );
      }
    }
    const notes = String(currentJournal().notes || "").trim();
    const date = formatDateFull(state.selectedDate);
    const section = (title, items) =>
      `${title}\n${items.length ? items.map((item) => `• ${item}`).join("\n") : `• ${t("summaryNone")}`}`;
    const plainText = [
      `Nautilus — ${t("summaryTitle")}`,
      date,
      "",
      section(t("summaryCompleted"), completed),
      "",
      section(t("summaryContinue"), continuing),
      "",
      `${t("summaryNotes")}\n${notes || t("summaryNone")}`,
    ].join("\n");
    return { date, completed, continuing, notes, plainText };
  }

  function escapeSummaryHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result), { once: true });
      reader.addEventListener("error", () => reject(reader.error), { once: true });
      reader.readAsDataURL(blob);
    });
  }

  function loadImage(source) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.addEventListener("load", () => resolve(image), { once: true });
      image.addEventListener("error", reject, { once: true });
      image.src = source;
    });
  }

  async function exportedSpiralImage() {
    const original = document.getElementById("spiral");
    const clone = original.cloneNode(true);
    clone.setAttribute("xmlns", SVG_NS);
    clone.setAttribute("width", "680");
    clone.setAttribute("height", "620");
    const style = document.createElementNS(SVG_NS, "style");
    style.textContent = `
      .hour-ring{fill:none;stroke:#d9d8d1;stroke-width:1}
      .hour-tick{fill:#737f7a;font:600 10px ui-monospace,monospace}
      .slice{stroke:#fff;stroke-width:1.4}
      .free-slice{fill:#f7f5ef;stroke:#e2e0d9;stroke-width:.75}
      .task-slice{fill:#4e8ccf}.event-slice{fill:#efc94f}
      .urgent-slice{fill:#db5b52}.done-slice{fill:#cfd3d0}
      .progress-slice{fill:#2e6da9}.urgent-progress{fill:#ae3d36}
      .label-line{fill:none;stroke:#a8aca8;stroke-width:.8}
      .slice-label{fill:#304641;font:650 11px Inter,sans-serif}
      .slice-time{fill:#7e8984;font:8.5px ui-monospace,monospace}
      .now-hand{stroke:#cc3f39;stroke-linecap:round;stroke-width:2}
      .now-dot{fill:#cc3f39;stroke:#fff;stroke-width:2}
      .center-disc{fill:#fffdf8;stroke:#deddd6;stroke-width:1}
      .center-time{fill:#162522;font:650 18px serif;text-anchor:middle}
    `;
    clone.prepend(style);
    const source = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(clone)], {
        type: "image/svg+xml;charset=utf-8",
      }),
    );
    try {
      const image = await loadImage(source);
      return {
        image,
        release() {
          URL.revokeObjectURL(source);
        },
      };
    } catch (error) {
      URL.revokeObjectURL(source);
      throw error;
    }
  }

  function wrapCanvasText(context, text, maxWidth) {
    const lines = [];
    for (const paragraph of String(text).split(/\r?\n/)) {
      if (!paragraph) {
        lines.push("");
        continue;
      }
      let line = "";
      for (const character of paragraph) {
        const candidate = line + character;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line.trimEnd());
          line = character.trimStart();
        } else {
          line = candidate;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed"))),
        "image/png",
      );
    });
  }

  async function createSummaryPng(summary) {
    const width = 1200;
    const sidePadding = 70;
    const contentWidth = width - sidePadding * 2;
    const scratch = document.createElement("canvas").getContext("2d");
    scratch.font = '30px Inter, "Noto Sans TC", sans-serif';
    const sections = [
      {
        title: t("summaryCompleted"),
        lines: summary.completed.length ? summary.completed : [t("summaryNone")],
      },
      {
        title: t("summaryContinue"),
        lines: summary.continuing.length ? summary.continuing : [t("summaryNone")],
      },
      {
        title: t("summaryNotes"),
        lines: [summary.notes || t("summaryNone")],
      },
    ].map((section) => ({
      ...section,
      wrapped: section.lines.flatMap((line) =>
        wrapCanvasText(scratch, `• ${line}`, contentWidth - 20),
      ),
    }));
    const textHeight = sections.reduce(
      (sum, section) => sum + 58 + Math.max(1, section.wrapped.length) * 42 + 28,
      0,
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 820 + textHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#f7f4ed";
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.fillStyle = "#15302b";
    context.font = '700 48px Iowan Old Style, "Noto Serif TC", serif';
    context.fillText(`Nautilus — ${t("summaryTitle")}`, sidePadding, 76);
    context.fillStyle = "#6d7a75";
    context.font = '600 27px Inter, "Noto Sans TC", sans-serif';
    context.fillText(summary.date, sidePadding, 120);

    try {
      const spiral = await exportedSpiralImage();
      try {
        context.drawImage(spiral.image, 260, 142, 680, 620);
      } finally {
        spiral.release();
      }
    } catch (error) {
      console.warn("Nautilus could not render the spiral into the summary.", error);
    }

    let y = 825;
    for (const section of sections) {
      context.fillStyle = "#0d6f69";
      context.font = '700 34px Inter, "Noto Sans TC", sans-serif';
      context.fillText(section.title, sidePadding, y);
      y += 50;
      context.fillStyle = "#243b36";
      context.font = '30px Inter, "Noto Sans TC", sans-serif';
      for (const line of section.wrapped) {
        context.fillText(line, sidePadding + 8, y);
        y += 42;
      }
      y += 28;
    }
    context.fillStyle = "#87908c";
    context.font = '22px Inter, "Noto Sans TC", sans-serif';
    context.fillText("Created with Nautilus · Local-first day planner", sidePadding, canvas.height - 34);
    return canvasToBlob(canvas);
  }

  function summaryHtml(summary, imageDataUrl) {
    const list = (items) =>
      `<ul>${(items.length ? items : [t("summaryNone")])
        .map((item) => `<li>${escapeSummaryHtml(item)}</li>`)
        .join("")}</ul>`;
    return (
      `<article style="max-width:760px;font-family:Arial,sans-serif;color:#15302b">` +
      `<h1>Nautilus — ${escapeSummaryHtml(t("summaryTitle"))}</h1>` +
      `<p>${escapeSummaryHtml(summary.date)}</p>` +
      `<img src="${imageDataUrl}" alt="${escapeSummaryHtml(t("summaryTitle"))}" ` +
      `style="max-width:100%;height:auto">` +
      `<h2>${escapeSummaryHtml(t("summaryCompleted"))}</h2>${list(summary.completed)}` +
      `<h2>${escapeSummaryHtml(t("summaryContinue"))}</h2>${list(summary.continuing)}` +
      `<h2>${escapeSummaryHtml(t("summaryNotes"))}</h2>` +
      `<p style="white-space:pre-wrap">${escapeSummaryHtml(summary.notes || t("summaryNone"))}</p>` +
      `</article>`
    );
  }

  async function requestClipboardWritePermission() {
    if (
      location.protocol !== "chrome-extension:" ||
      !globalThis.chrome?.permissions
    ) {
      return true;
    }
    const permission = { permissions: ["clipboardWrite"] };
    if (await chrome.permissions.contains(permission)) return true;
    return chrome.permissions.request(permission);
  }

  function legacyCopyText(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  }

  async function copyEndOfDaySummary() {
    const button = document.getElementById("copy-summary");
    const label = document.getElementById("copy-summary-label");
    const summary = buildDaySummary();
    button.disabled = true;
    label.textContent = t("preparingSummary");
    const pngPromise = createSummaryPng(summary);
    try {
      const permissionGranted = await requestClipboardWritePermission();
      if (!permissionGranted) throw new Error("Clipboard permission was not granted");
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
        throw new Error("Rich clipboard is unavailable");
      }
      const htmlPromise = pngPromise.then(async (png) =>
        new Blob([summaryHtml(summary, await blobToDataUrl(png))], {
          type: "text/html",
        }),
      );
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([summary.plainText], { type: "text/plain" }),
          "text/html": htmlPromise,
          "image/png": pngPromise,
        }),
      ]);
      showToast(t("summaryCopied"));
    } catch (error) {
      console.warn("Nautilus could not write the rich summary to the clipboard.", error);
      let copied = false;
      try {
        copied = navigator.clipboard?.writeText
          ? Boolean(await navigator.clipboard.writeText(summary.plainText).then(() => true))
          : legacyCopyText(summary.plainText);
      } catch {
        copied = legacyCopyText(summary.plainText);
      }
      const png = await pngPromise;
      downloadBlob(png, `nautilus-summary-${state.selectedDate}.png`);
      showToast(t(copied ? "summaryFallback" : "summaryCopyFailed"));
    } finally {
      button.disabled = false;
      label.textContent = t("copySummary");
    }
  }


  /* Shared RPG + Nautilus backup format (same file as RPG Deck):
     {format:"rpg-nautilus", formatVersion:1, rpg:{...}, nautilus:{...}}.
     Nautilus reads/writes the nautilus section and preserves the rpg
     section untouched (stashed in localStorage) so a round-trip through
     standalone Nautilus never loses cards. Legacy Nautilus backups
     (journals at top level) and legacy RPG backups (cards top level +
     nested nautilus) still import. */
  const SHARED_FORMAT = "rpg-nautilus";
  const SHARED_FORMAT_VERSION = 1;
  const SHARED_RPG_KEY = "rpg-nautilus-shared-rpg";
  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function parseSharedBackup(data) {
    if (!isPlainObject(data)) return null;
    if (data.format !== undefined && data.format !== SHARED_FORMAT) return null;
    if (data.format === SHARED_FORMAT) {
      if (!Number.isInteger(data.formatVersion) ||
          data.formatVersion < 1 || data.formatVersion > SHARED_FORMAT_VERSION)
        return null;
      const rpg = isPlainObject(data.rpg) ? data.rpg : null;
      const nautilus = isPlainObject(data.nautilus) ? data.nautilus : null;
      if (rpg && rpg.cards !== undefined && !Array.isArray(rpg.cards)) return null;
      if (nautilus && nautilus.journals !== undefined &&
          !isPlainObject(nautilus.journals)) return null;
      if (!rpg && !nautilus) return null;
      return { rpg, nautilus, source: "shared" };
    }
    if (isPlainObject(data.journals))
      return { rpg: null, nautilus: data, source: "legacy-nautilus" };
    if (Array.isArray(data.cards) || isPlainObject(data.nautilus)) {
      return {
        rpg: Array.isArray(data.cards)
          ? { cards: data.cards, checkins: data.checkins,
              settings: data.settings, onboarded: data.onboarded }
          : null,
        nautilus: isPlainObject(data.nautilus) ? data.nautilus : null,
        source: "legacy-rpg",
      };
    }
    return null;
  }
  function stashedRpg() {
    try {
      const raw = JSON.parse(localStorage.getItem(SHARED_RPG_KEY) || "null");
      return isPlainObject(raw) ? raw : null;
    } catch { return null; }
  }
  function stashRpg(rpg) {
    try {
      if (rpg) {
        const { session: _legacySession, ...rest } = rpg;
        localStorage.setItem(SHARED_RPG_KEY, JSON.stringify(rest));
      }
      else localStorage.removeItem(SHARED_RPG_KEY);
    } catch { /* storage unavailable: export simply omits rpg */ }
  }
  function buildSharedBackup(currentState, rpgSection) {
    return {
      format: SHARED_FORMAT,
      formatVersion: SHARED_FORMAT_VERSION,
      app: "Nautilus Static",
      exportedAt: new Date().toISOString(),
      rpg: rpgSection || { cards: [], checkins: {}, settings: {},
        onboarded: false },
      nautilus: currentState,
    };
  }
  function exportBackup() {
    saveState(true);
    const payload = buildSharedBackup(state, stashedRpg());
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    downloadBlob(blob, `rpg-nautilus-backup-${localDateKey()}.json`);
    showToast(t("backupToast"));
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function parseMarkdown(text) {
    return text
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith("#"))
      .map((line) => {
        const match = line.match(/^(\s*)[-*+]\s+(.*)$/);
        const id = createId();
        if (match) {
          return {
            id,
            lineageId: id,
            indent: Math.min(6, Math.floor(match[1].replace(/\t/g, "  ").length / 2)),
            text: match[2],
          };
        }
        return { id, lineageId: id, indent: 0, text: line.trim() };
      });
  }

  async function importFile(file) {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith(".json")) {
      try {
        const shared = parseSharedBackup(JSON.parse(text));
        if (!shared || !shared.nautilus)
          throw new Error("No nautilus section in backup");
        const imported = normalizeState(shared.nautilus);
        const journalCount = Object.keys(imported.journals).length;
        if (!journalCount) throw new Error("No journals in backup");
        stashRpg(shared.rpg); // preserve cards for the next export
        state = imported;
        activeLocale = requestedLocale(state.settings);
        state.selectedDate = state.journals[localDateKey()]
          ? localDateKey()
          : Object.keys(state.journals).sort().at(-1);
        ensureJournal(state.selectedDate);
        applyTranslations();
        applyTheme();
        saveState(true);
        renderPage();
        showToast(t("restoredBackup", { count: journalCount }));
        return;
      } catch (error) {
        console.warn(error);
        showToast(t("invalidBackup"));
        return;
      }
    }
    const blocks = parseMarkdown(text);
    if (!blocks.length) {
      showToast(t("emptyImport"));
      return;
    }
    currentJournal().blocks.push(...blocks);
    saveState(true);
    renderPage(blocks[0].id);
    showToast(t("importedBlocks", { count: blocks.length }));
  }

  function resetCurrentDay() {
    const journal = currentJournal();
    journal.title = defaultJournalTitle(state.selectedDate);
    journal.titleCustomized = false;
    journal.blocks = cloneSampleBlocks();
    saveState(true);
    renderPage();
    showToast(t("restoredSample"));
    closeSettings();
  }

  function hideToast() {
    const toast = document.getElementById("toast");
    clearTimeout(toastTimer);
    toast.classList.remove("show", "has-action");
    toast.querySelector("button")?.remove();
  }
  function showToast(message, action = null) {
    const toast = document.getElementById("toast");
    measureHiddenBelow();
    toast.textContent = message;
    toast.classList.toggle("has-action", Boolean(action));
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", () => { hideToast(); action.run(); });
      toast.append(button);
    }
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 7000 : 2800);
  }


  /* ---------- tooltips: Why/Use/Example on hover, focus and touch ----------
     Mirrors RPG Deck: hovering or keyboard-focusing a control highlights
     it (and its block row) and shows help; touch shows it alongside the
     tap. No visible clutter until invoked; Escape/scroll/resize dismiss. */
  // Hover tips wait for a real pointer movement after the page appears.
  let tipsHeld = true, tipPointer = "";
  let tipTimer = null, tipHideTimer = null, tipDescribedEl = null, tipActiveEl = null;
  function positionTooltip(target) {
    const tip = document.getElementById("tooltip");
    if (!tip) return;
    const r = target.getBoundingClientRect();
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.min(Math.max(left, 8), Math.max(8, window.innerWidth - w - 8));
    let top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    top = Math.min(top, Math.max(8, window.innerHeight - h - 8));
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function hotkeyForTooltip(target) {
    if (!target) return "";
    if (target.dataset?.hotkey) return target.dataset.hotkey;
    const id = target.id || "", tip = target.dataset?.tip || "";
    if (id === "add-block" || tip === "tipAddBlock") return "n";
    if (tip === "tipToday") return "1 · g then t";
    if (tip === "tipSettings") return "6 · g then s";
    if (target.matches?.(".block-input")) return "/ · j/k";
    if (target.closest?.(".block-row")) return "j/k · ↑/↓";
    if (embeddedInRpg && (id.includes("import") || id.includes("backup"))) return "Ctrl/Cmd+K";
    return embeddedInRpg ? "? · 1–6" : "";
  }
  function showTooltip(target) {
    if (!target?.dataset?.tip) return;
    const tip = document.getElementById("tooltip");
    if (!tip) return;
    const hotkey = hotkeyForTooltip(target);
    tip.textContent = t(target.dataset.tip) + (hotkey ? "\n" + t("tipHotkey", {keys: hotkey}) : "");
    const control = target.matches?.("label")
      ? target.querySelector("input,textarea,select,button") : target;
    if (tipDescribedEl && tipDescribedEl !== control)
      tipDescribedEl.removeAttribute("aria-describedby");
    tipDescribedEl = control || null;
    if (tipDescribedEl) tipDescribedEl.setAttribute("aria-describedby", "tooltip");
    if (tipActiveEl && tipActiveEl !== target) {
      tipActiveEl.classList?.remove("tip-active");
      tipActiveEl.closest?.(".block-row")?.classList.remove("tip-active");
    }
    tipActiveEl = target;
    target.classList?.add("tip-active");
    target.closest?.(".block-row")?.classList.add("tip-active");
    document.body.classList.add("has-tip-active");
    positionTooltip(target);
  }
  function hideTooltip() {
    clearTimeout(tipTimer); clearTimeout(tipHideTimer);
    if (tipDescribedEl) tipDescribedEl.removeAttribute("aria-describedby");
    tipDescribedEl = null;
    if (tipActiveEl) {
      tipActiveEl.classList?.remove("tip-active");
      tipActiveEl.closest?.(".block-row")?.classList.remove("tip-active");
      tipActiveEl = null;
    }
    document.body.classList.remove("has-tip-active");
    const tip = document.getElementById("tooltip");
    if (tip) tip.hidden = true;
  }
  function wireTooltips() {
    document.addEventListener("mouseover", (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (!el || tipsHeld) return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => showTooltip(el), 350);
    });
    document.addEventListener("mousemove", (e) => {
      const at = `${e.screenX},${e.screenY}`;
      const moved = !!tipPointer && at !== tipPointer;
      tipPointer = at;
      if (!tipsHeld || !moved) return;
      tipsHeld = false;
      const el = e.target.closest?.("[data-tip]");
      if (!el) return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => showTooltip(el), 350);
    }, { passive: true });
    document.addEventListener("mouseout", (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (el && !el.contains(e.relatedTarget)) hideTooltip();
    });
    document.addEventListener("focusin", (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (el) showTooltip(el);
    });
    document.addEventListener("focusout", hideTooltip);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { if (linkPopover) closeLinkPopover(); hideTooltip(); }
    });
    document.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      const el = e.target.closest?.("[data-tip]");
      if (!el) return;
      showTooltip(el);
      clearTimeout(tipHideTimer);
      const tip = document.getElementById("tooltip");
      tipHideTimer = setTimeout(hideTooltip,
        Math.min(12000, Math.max(5000, (tip?.textContent || "").length * 45)));
    }, { passive: true });
    window.addEventListener("scroll", hideTooltip, { passive: true, capture: true });
    window.addEventListener("resize", hideTooltip);
  }


  function wireRpgHotkeys() {
    let goAt = 0;
    document.addEventListener("keydown", (e) => {
      const typing = e.target.closest?.("input,textarea,select,[contenteditable='true']");
      const mod = e.ctrlKey || e.metaKey;
      // e.code as well: Option+letter types a symbol on a Mac.
      if (e.altKey && !mod && (e.key.toLowerCase() === "m" || e.code === "KeyM")) {
        const move = e.target.closest?.(".block-row")?.querySelector(".block-move:not([hidden])");
        if (move) { e.preventDefault(); move.click(); return; }
      }
      if (embeddedInRpg && e.altKey && !mod && (e.key.toLowerCase() === "l" || e.code === "KeyL")) {
        const chip = e.target.closest?.(".block-row")?.querySelector(".rpg-link-chip");
        if (chip) { e.preventDefault(); chip.click(); return; }
      }
      if (embeddedInRpg && mod && e.key.toLowerCase() === "k") { e.preventDefault(); postToParent({type:"rpg-nautilus-hotkey",action:"palette"}); return; }
      if (embeddedInRpg && mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveState(); postToParent({type:"rpg-nautilus-hotkey",action:"save"}); return; }
      if (embeddedInRpg && e.altKey && /^[1-6]$/.test(e.key) && !typing) { e.preventDefault(); postToParent({type:"rpg-nautilus-hotkey",action:"view:"+["today","cards","role","purpose","game","settings"][Number(e.key)-1]}); return; }
      if (typing || mod || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (embeddedInRpg && Date.now()-goAt < 900 && "tcrpgs".includes(lower)) {
        e.preventDefault(); goAt=0;
        postToParent({type:"rpg-nautilus-hotkey",action:"view:"+{t:"today",c:"cards",r:"role",p:"purpose",g:"game",s:"settings"}[lower]}); return;
      }
      if (lower === "g") { goAt=Date.now(); return; }
      if (embeddedInRpg && e.key === "?") { e.preventDefault(); postToParent({type:"rpg-nautilus-hotkey",action:"help"}); }
      else if (embeddedInRpg && /^[1-6]$/.test(e.key)) { e.preventDefault(); postToParent({type:"rpg-nautilus-hotkey",action:"view:"+["today","cards","role","purpose","game","settings"][Number(e.key)-1]}); }
      else if (lower === "n") { e.preventDefault(); addBlock(); }
      else if (lower === "j" || lower === "k" || e.key.startsWith("Arrow")) {
        const inputs=[...document.querySelectorAll(".block-input")];
        if(!inputs.length) return; e.preventDefault();
        const i=inputs.indexOf(document.activeElement);
        inputs[(i + ((lower==="j"||e.key==="ArrowDown"||e.key==="ArrowRight")?1:-1) + inputs.length)%inputs.length].focus();
      } else if (e.key === "/") { e.preventDefault(); document.querySelector(".block-input")?.focus(); }
    });
    window.addEventListener("message", (e) => {
      if (e.origin !== window.location.origin || e.data?.type !== "rpg-nautilus-hotkey") return;
      if (e.data.action === "new") addBlock();
      if (e.data.action === "next" || e.data.action === "prev") {
        const inputs=[...document.querySelectorAll(".block-input")];
        inputs[e.data.action==="next"?0:inputs.length-1]?.focus();
      }
    });
  }
  function bindEvents() {
    wireTooltips();
    wireRpgHotkeys();
    window.addEventListener("resize", () => {
      requestAnimationFrame(() => {
        document.querySelectorAll(".block-input").forEach(resizeTextarea);
      });
    });
    document.getElementById("add-block").addEventListener("click", () => addBlock());
    document.getElementById("work-notes-input").addEventListener("input", (event) => {
      currentJournal().notes = event.currentTarget.value;
      saveState();
    });
    document.getElementById("copy-summary").addEventListener("click", copyEndOfDaySummary);
    document.getElementById("settings-button").addEventListener("click", openSettings);
    document.getElementById("mobile-settings-button").addEventListener("click", openSettings);
    document.getElementById("close-settings").addEventListener("click", closeSettings);
    document.getElementById("drawer-backdrop").addEventListener("click", closeSettings);
    document.getElementById("save-settings").addEventListener("click", commitSettings);
    document.getElementById("reset-data").addEventListener("click", resetCurrentDay);
    document.getElementById("export-button").addEventListener("click", exportBackup);
    document.getElementById("drawer-export").addEventListener("click", exportBackup);
    document.getElementById("import-button").addEventListener("click", () => {
      document.getElementById("file-input").click();
    });
    document.getElementById("drawer-import").addEventListener("click", () => {
      document.getElementById("file-input").click();
    });
    document.getElementById("file-input").addEventListener("change", async (event) => {
      const [file] = event.target.files;
      if (file) await importFile(file);
      event.target.value = "";
    });
    document.getElementById("today-button").addEventListener("click", () => {
      switchJournal(localDateKey());
    });
    document.getElementById("previous-day").addEventListener("click", () => {
      switchJournal(shiftDateKey(state.selectedDate, -1), { rollover: false });
    });
    document.getElementById("next-day").addEventListener("click", () => {
      switchJournal(shiftDateKey(state.selectedDate, 1), { rollover: false });
    });
    document.getElementById("journal-date").addEventListener("change", (event) => {
      if (event.target.value) switchJournal(event.target.value, { rollover: false });
    });
    document.getElementById("dismiss-hint").addEventListener("click", () => {
      state.hintDismissed = true;
      document.getElementById("syntax-card").hidden = true;
      saveState();
    });
    document.addEventListener("keydown", (event) => {
      const drawer = document.getElementById("settings-drawer");
      if (!drawer.classList.contains("open")) return;
      if (event.key === "Escape") { closeSettings(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...drawer.querySelectorAll(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]",
      )].filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    });
    const themeQuery = matchMedia("(prefers-color-scheme: dark)");
    const themeListener = () => {
      if (state.settings.theme === "system") applyTheme();
    };
    if (typeof themeQuery.addEventListener === "function") {
      themeQuery.addEventListener("change", themeListener);
    } else {
      themeQuery.addListener(themeListener);
    }
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        // External write wins; a pending debounced save of the old
        // in-memory state must not overwrite it.
        clearTimeout(saveTimer);
        saveTimer = null;
        state = normalizeState(JSON.parse(event.newValue));
        activeLocale = requestedLocale(state.settings);
        ensureJournal(state.selectedDate);
        applyTranslations();
        applyTheme();
        renderPage();
        // Inside RPG Deck this is the page around the planner, not a tab.
        if (!embeddedInRpg) showToast(t("syncedTabs"));
      } catch {
        // Ignore incomplete writes from other tabs.
      }
    });
    // Only flush a pending debounced save. Saving unconditionally
    // here overwrote a parent import: parent syncs new storage, then
    // reloads this frame, and beforeunload wrote the old state back.
    window.addEventListener("beforeunload", () => {
      if (saveTimer) saveState(true);
    });
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "rpg-nautilus-cards" && Array.isArray(data.cards)) {
        rpgCards = new Map(
          data.cards
            .filter((card) => card && card.id)
            .map((card) => [
              card.id,
              {
                id: card.id,
                kind: card.kind,
                title: String(card.title || ""),
                archived: card.archived === true,
              },
            ]),
        );
        if (state && document.getElementById("block-list")) {
          // Refresh chip titles/archived without stealing the caret.
          const active = document.activeElement;
          const focusId = active?.classList?.contains("block-input")
            ? active.dataset.id
            : null;
          const selection = focusId
            ? [active.selectionStart, active.selectionEnd]
            : null;
          renderBlocks();
          if (focusId) {
            requestAnimationFrame(() => {
              const input = document.querySelector(
                `textarea[data-id="${CSS.escape(focusId)}"]`,
              );
              if (!input) return;
              input.focus();
              input.setSelectionRange(selection[0], selection[1]);
            });
          }
        }
      } else if (data.type === "rpg-nautilus-add-block" && data.block?.id &&
          /^\d{4}-\d{2}-\d{2}$/.test(data.dateKey || "") && state) {
        // Todo created from an RPG card detail: insert once, jump to
        // that day so "Go to Today" shows it linked.
        ensureJournal(data.dateKey); // returns rollover meta, not the journal
        const journal = state.journals[data.dateKey];
        journal.blocks = journal.blocks || [];
        const lineage = data.block.lineageId || data.block.id;
        const existing = journal.blocks.find((b) => b.id === data.block.id ||
          (data.update && (b.lineageId || b.id) === lineage));
        if (!existing)
          journal.blocks[data.first ? "unshift" : "push"](normalizeBlock(data.block));
        else if (data.update) {
          delete existing.rpg;
          Object.assign(existing, { ...normalizeBlock(data.block), id: existing.id });
        }
        state.selectedDate = data.dateKey;
        saveState(true);
        renderPage();
      } else if (data.type === "rpg-nautilus-shown") {
        tipsHeld = true;
        hideTooltip();
        requestAnimationFrame(() => {
          document.querySelectorAll(".block-input").forEach(resizeTextarea);
        });
      } else if (data.type === "rpg-nautilus-map" && data.card?.id) {
        applyRpgMap(data.blockId, data.card);
      } else if (data.type === "rpg-nautilus-unmap") {
        unmapBlock(data.blockId);
      } else if (data.type === "rpg-nautilus-preferences") {
        const theme = ["system", "light", "dark"].includes(data.theme)
          ? data.theme : null;
        const language = ["system", ...I18N.supported].includes(data.language)
          ? data.language : null;
        if (!theme || !language || !state) return;
        if (state.settings.theme === theme &&
            state.settings.language === language) return;
        state.settings = { ...state.settings, theme, language };
        applyTranslations();
        applyTheme();
        const themeSelect = document.getElementById("theme-mode");
        const languageSelect = document.getElementById("language-mode");
        if (themeSelect) themeSelect.value = theme;
        if (languageSelect) languageSelect.value = language;
        saveState(true);
        renderPage();
      }
    });
    postToParent({ type: "rpg-nautilus-ready" });
  }

  function init() {
    state = loadState();
    activeLocale = requestedLocale(state.settings);
    const today = localDateKey();
    const hadAnyJournal = Object.keys(state.journals).length > 0;
    const result = ensureJournal(today, { rollover: true });
    if (!hadAnyJournal && result.created && !result.carried) {
      state.journals[today].blocks = cloneSampleBlocks();
    }
    state.selectedDate = today;
    observedToday = today;
    applyTranslations();
    applyTheme();
    bindEvents();
    saveState(true);
    renderPage();
    if (result.carried) {
      showToast(t("newDayCarryToast", { count: result.carried }));
    }
    setInterval(() => {
      const actualToday = localDateKey();
      if (actualToday !== observedToday) {
        const wasViewingToday = state.selectedDate === observedToday;
        observedToday = actualToday;
        const rollover = ensureJournal(actualToday, { rollover: true });
        if (wasViewingToday) state.selectedDate = actualToday;
        saveState(true);
        renderPage();
        if (rollover.carried) {
          showToast(t("newDayCarryToast", { count: rollover.carried }));
        }
        return;
      }
      if (new Date().getSeconds() < 2) renderSchedule();
    }, 1000);
  }

  const api = {
    DEFAULT_SETTINGS,
    addStartAfter,
    carryOverBlocks,
    fillDay,
    formatClock,
    applyMappingRule,
    linkChip,
    localDateKey,
    moveChoices,
    normalizeBlock,
    normalizeState,
    parseSharedBackup,
    buildSharedBackup,
    parseBlock,
    parseMarkdown,
    parseTimeRange,
    populateSchedule,
    reorderItems,
    rpgMappingSignature,
    shiftDateKey,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
      init();
    }
  }
})();
