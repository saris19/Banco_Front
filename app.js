// Thesis Project Bank — frontend (vanilla JS, hash router).
// All interface copy comes from locales/es.js through t().
import { hasTranslation, locale, t } from "./i18n.js";
import { icon } from "./icons.js";

const appRoot = document.getElementById("app");
const dialog = document.getElementById("dialog");
const dialogBody = document.getElementById("dialog-body");

const state = { user: null, filters: null, ai: { enabled: false } };

const DEMO_PASSWORD = "demo1234";
const DEMO_ACCOUNTS = [
  { email: "camila.ortiz@demo.edu.co", name: "Camila Ortiz", roleKey: "auth.demoStudent" },
  { email: "juan.erazo@demo.edu.co", name: "Juan David Erazo", roleKey: "auth.demoAdvisee" },
  { email: "andres.munoz@demo.edu.co", name: "Andrés Muñoz", roleKey: "auth.demoProfessor" },
  { email: "admin@demo.edu.co", name: "Coordinación", roleKey: "auth.demoAdmin" },
];

/* ---------- Utilities ---------- */

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

/** Formats a naive UTC datetime string returned by the API. */
function formatDateTime(isoString) {
  if (!isoString) return "";
  return new Date(isoString + "Z").toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

function parseDay(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Formats a calendar date (YYYY-MM-DD) without timezone shifts. */
function formatDay(isoDate) {
  return isoDate ? parseDay(isoDate).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "";
}

function localIsoDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysUntil(isoDate) {
  return Math.round((parseDay(isoDate) - parseDay(localIsoDate())) / 86_400_000);
}

/** "martes, 17 de noviembre" -> "Martes, 17 de noviembre" */
function todayLabel() {
  const text = new Date().toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Short relative deadline text: "Vence hoy", "En 5 días", "Vencido hace 2 d"... */
function dueText(milestone) {
  if (milestone.status === "submitted") return { text: t("dashboard.awaitingReview"), tone: "" };
  const days = daysUntil(milestone.due_date);
  if (days < 0) return { text: t("dashboard.overdueBy", { days: -days }), tone: "overdue" };
  if (days === 0) return { text: t("dashboard.dueToday"), tone: "soon" };
  if (days === 1) return { text: t("dashboard.dueTomorrow"), tone: "soon" };
  return { text: t("dashboard.dueIn", { days }), tone: days <= 7 ? "soon" : "" };
}

function dueHtml(milestone) {
  const { text, tone } = dueText(milestone);
  return `<span class="due ${tone ? `due--${tone}` : ""}">${text}</span>`;
}

function debounce(fn, wait = 400) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function statusLabel(status) {
  return `<span class="status status--${status}">${t(`status.${status}`)}</span>`;
}

function aiTag() {
  return `<span class="ai-tag">${t("common.ai")}</span>`;
}

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " toast--error" : ""}`;
  toast.textContent = message;
  document.getElementById("toasts").appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function emptyState(title, text = "", actionHtml = "") {
  return `<div class="empty"><h3>${title}</h3><p>${text}</p>${actionHtml}</div>`;
}

function errorAlert(error) {
  return `<div class="alert alert--error" role="alert">${escapeHtml(error.message)}</div>`;
}

function loading(text) {
  return `<p class="loading">${text.replace(/…$/, "")}</p>`;
}

function skeletons(count = 4) {
  return Array.from({ length: count }, () => '<div class="skeleton" aria-hidden="true"></div>').join("");
}

function formToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function progressBar(percent, label) {
  return `<div class="progress" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(label)}">
    <div class="progress__fill" style="width:${percent}%"></div></div>`;
}

function progressLine(progress) {
  return `
    <div class="progress-line">
      <div class="progress-line__text"><span>${t("thesis.progress", { approved: progress.approved, total: progress.total })}</span>
        <span class="mono">${progress.percent}%</span></div>
      ${progressBar(progress.percent, t("thesis.progressLabel"))}
    </div>`;
}

function pageHeader({ eyebrow = "", title, lead = "", actions = "" }) {
  return `
    <header class="page-header">
      <div>
        ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}
        <h1 class="page-title">${title}</h1>
        ${lead ? `<p class="page-lead">${lead}</p>` : ""}
      </div>
      ${actions ? `<div class="page-header__actions">${actions}</div>` : ""}
    </header>`;
}

/** The button that submitted a form (falls back to its first submit button, e.g. on Enter). */
function submitButton(event) {
  return event.submitter ?? event.target.querySelector("[type=submit]");
}

/** Disables a button while an async action runs and shows a temporary label. */
async function withBusyButton(button, busyLabel, action) {
  const original = button.innerHTML;
  button.disabled = true;
  if (busyLabel) button.textContent = busyLabel;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

/* ---------- API client ---------- */

class ApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

function errorMessage(detail) {
  if (detail?.code && hasTranslation(`errors.${detail.code}`)) return t(`errors.${detail.code}`, detail);
  if (detail?.message) return detail.message;
  if (Array.isArray(detail)) return t("common.checkFields", { fields: detail.map((d) => d.loc.at(-1)).join(", ") });
  return t("common.unexpectedError");
}

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.user) {
      state.user = null;
      renderLogin();
    }
    throw new ApiError(errorMessage(data.detail), response.status, data.detail);
  }
  return data;
}

/* ---------- Shell & router ---------- */

function navItems(role) {
  const common = [
    { hash: "#/", label: t("nav.home") },
    { hash: "#/topics", label: t("nav.explore") },
    { hash: "#/check", label: t("nav.check") },
  ];
  if (role === "student") {
    return [
      ...common,
      ...(state.ai.enabled ? [{ hash: "#/recommendations", label: t("nav.recommend") }] : []),
      { hash: "#/applications", label: t("nav.myApplications") },
      { hash: "#/thesis", label: t("nav.myThesis") },
    ];
  }
  if (role === "professor") {
    return [
      ...common,
      { hash: "#/my-topics", label: t("nav.myTopics") },
      { hash: "#/received", label: t("nav.applications") },
      { hash: "#/thesis", label: t("nav.advisees") },
    ];
  }
  return [
    ...common,
    { hash: "#/received", label: t("nav.applications") },
    { hash: "#/thesis", label: t("nav.tracking") },
    { hash: "#/users", label: t("nav.users") },
  ];
}

function brandHtml() {
  return `<span class="brand__seal" aria-hidden="true">BG</span>
    <span><span class="brand__name">${t("common.appName")}</span><span class="brand__sub">${t("common.brandSub")}</span></span>`;
}

function renderShell() {
  const currentBase = parseHash().base;
  const items = navItems(state.user.role);
  const current = items.find((item) => item.hash === currentBase) ?? items[0];
  const links = items
    .map((item) => `<li><a class="nav-link" href="${item.hash}" ${currentBase === item.hash ? 'aria-current="page"' : ""}>${item.label}</a></li>`)
    .join("");

  appRoot.innerHTML = `
    <div class="layout">
      <aside class="sidebar" id="sidebar">
        <a class="brand" href="#/">${brandHtml()}</a>
        <nav class="sidebar__nav" aria-label="${t("nav.mainLabel")}"><ul>${links}</ul></nav>
        <div class="sidebar__foot">
          <div class="sidebar__user"><strong>${escapeHtml(state.user.full_name)}</strong><span>${t(`roles.${state.user.role}`)}</span></div>
          <p class="sidebar__ai">${state.ai.enabled ? t("nav.aiOn") : t("nav.aiOff")}</p>
          <button class="link-btn" id="logout">${t("common.logout")}</button>
        </div>
      </aside>
      <div class="scrim" id="scrim"></div>
      <div class="layout__main">
        <header class="topbar">
          <button class="icon-btn menu-toggle" aria-expanded="false" aria-controls="sidebar" aria-label="${t("common.menu")}">${icon("menu", { size: 20 })}</button>
          <span class="topbar__crumb">${t("common.appName")} / <strong>${current.label}</strong></span>
          <span class="topbar__date">${todayLabel()}</span>
        </header>
        <main class="content" id="view"></main>
      </div>
    </div>`;

  const sidebar = appRoot.querySelector("#sidebar");
  const scrim = appRoot.querySelector("#scrim");
  const toggle = appRoot.querySelector(".menu-toggle");
  const setMenu = (open) => {
    sidebar.classList.toggle("is-open", open);
    scrim.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => setMenu(!sidebar.classList.contains("is-open")));
  scrim.addEventListener("click", () => setMenu(false));
  appRoot.querySelector("#logout").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" });
    state.user = null;
    location.hash = "";
    renderLogin();
  });
}

const routes = {
  "#/": viewDashboard,
  "#/topics": viewExplore,
  "#/check": viewSimilarityChecker,
  "#/recommendations": viewRecommendations,
  "#/applications": viewMyApplications,
  "#/my-topics": viewMyTopics,
  "#/publish": viewPublishTopic,
  "#/received": viewReceivedApplications,
  "#/users": viewUsers,
  "#/thesis": viewThesis,
};

/** "#/thesis/12" -> { base: "#/thesis", param: "12" } */
function parseHash() {
  const [, section = "", param = null] = (location.hash || "#/").split("/");
  return { base: `#/${section}`, param };
}

async function router() {
  if (dialog.open) dialog.close();
  if (!state.user) return renderLogin();
  renderShell();
  const view = document.getElementById("view");
  const { base, param } = parseHash();
  const handler = routes[base] ?? viewDashboard;
  try {
    await handler(view, param);
  } catch (error) {
    view.innerHTML = emptyState(t("common.loadError"), escapeHtml(error.message),
      `<button class="btn btn--secondary" onclick="location.reload()">${t("common.retry")}</button>`);
  }
  window.scrollTo(0, 0);
}

/* ---------- Auth ---------- */

function renderLogin(mode = "login") {
  appRoot.innerHTML = `
    <div class="auth">
      <section class="auth__intro">
        <a class="brand" href="#/">${brandHtml()}</a>
        <div>
          <h1 class="auth__title">${t("auth.title")}</h1>
          <p class="auth__lead">${t("auth.lead")}</p>
        </div>
        <ol class="auth__points">
          ${["point1", "point2", "point3"].map((key) => `
            <li><div><strong>${t(`auth.${key}Title`)}</strong><span>${t(`auth.${key}`)}</span></div></li>`).join("")}
        </ol>
      </section>
      <section class="auth__panel">
        <h2>${mode === "login" ? t("auth.panelLogin") : t("auth.panelRegister")}</h2>
        <div class="tabs" role="tablist">
          <button role="tab" aria-selected="${mode === "login"}" data-mode="login">${t("auth.loginTab")}</button>
          <button role="tab" aria-selected="${mode === "register"}" data-mode="register">${t("auth.registerTab")}</button>
        </div>
        ${mode === "register" ? `<p class="hint">${t("auth.panelRegisterLead")}</p>` : ""}
        <div id="auth-error"></div>
        ${mode === "login" ? loginFormHtml() : registerFormHtml()}
      </section>
    </div>`;

  appRoot.querySelectorAll("[data-mode]").forEach((tab) => tab.addEventListener("click", () => renderLogin(tab.dataset.mode)));

  const form = appRoot.querySelector("form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = submitButton(event);
    submit.disabled = true;
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      state.user = await api(endpoint, { method: "POST", body: formToObject(form) });
      await loadAiStatus();
      location.hash = "#/";
      router();
    } catch (error) {
      appRoot.querySelector("#auth-error").innerHTML = errorAlert(error);
      submit.disabled = false;
    }
  });

  appRoot.querySelectorAll("[data-demo]").forEach((button) =>
    button.addEventListener("click", () => {
      form.email.value = button.dataset.demo;
      form.password.value = DEMO_PASSWORD;
      form.requestSubmit();
    })
  );
}

function loginFormHtml() {
  return `
    <form class="form" novalidate>
      <div class="field"><label for="email">${t("auth.email")}</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="password">${t("auth.password")}</label>
        <input class="input" id="password" name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn btn--primary btn--block" type="submit">${t("auth.submitLogin")}</button>
    </form>
    <div class="demo">
      <p class="demo__title">${t("auth.demoTitle")} · ${t("auth.demoHint", { password: `<span class="mono">${DEMO_PASSWORD}</span>` })}</p>
      <ul>${DEMO_ACCOUNTS.map((account) => `
        <li><button type="button" data-demo="${account.email}"><strong>${escapeHtml(account.name)}</strong><span>${t(account.roleKey)}</span></button></li>`).join("")}
      </ul>
    </div>`;
}

function registerFormHtml() {
  return `
    <form class="form" novalidate>
      <div class="field"><label for="full_name">${t("auth.fullName")}</label>
        <input class="input" id="full_name" name="full_name" required minlength="3"></div>
      <div class="field"><label for="email">${t("auth.email")}</label>
        <input class="input" id="email" name="email" type="email" required></div>
      <div class="field"><label for="program">${t("auth.program")}</label>
        <input class="input" id="program" name="program"></div>
      <div class="field"><label for="password">${t("auth.password")}</label>
        <input class="input" id="password" name="password" type="password" minlength="6" required>
        <span class="hint">${t("auth.passwordHint")}</span></div>
      <button class="btn btn--primary btn--block" type="submit">${t("auth.submitRegister")}</button>
    </form>`;
}

/* ---------- Dashboard ---------- */

const SHORTCUTS = {
  student: [["#/topics", "explore"], ["#/check", "check"], ["#/recommendations", "recommend", true], ["#/thesis", "thesis"]],
  professor: [["#/publish", "publish"], ["#/received", "review"], ["#/thesis", "advisees"]],
  admin: [["#/users", "users"], ["#/thesis", "tracking"], ["#/received", "review"]],
};

const HEADER_ACTIONS = {
  student: [["#/topics", "nav.explore", "primary"], ["#/check", "nav.check", "secondary"]],
  professor: [["#/publish", "myTopics.publish", "primary"], ["#/received", "nav.applications", "secondary"]],
  admin: [["#/thesis", "nav.tracking", "primary"], ["#/users", "nav.users", "secondary"]],
};

function statHtml(value, label, alert = false) {
  return `<div class="stat"><div class="stat__value ${alert && value > 0 ? "stat__value--alert" : ""}">${value}</div><div class="stat__label">${label}</div></div>`;
}

async function viewDashboard(view) {
  view.innerHTML = skeletons(3);
  const { role, full_name } = state.user;
  const [stats, tracks, extra] = await Promise.all([
    api("/api/admin/stats"),
    api("/api/milestones/tracks"),
    role === "student" ? api("/api/applications/mine")
      : role === "professor" ? api("/api/applications/received?status=pending") : Promise.resolve([]),
  ]);

  const studentTrack = role === "student" ? tracks[0] : null;
  const toReview = tracks.reduce((sum, track) => sum + track.progress.submitted, 0);
  const overdue = tracks.reduce((sum, track) => sum + track.progress.overdue, 0);

  const statCells = {
    student: [
      statHtml(stats.topics.available, t("dashboard.kpiAvailable")),
      statHtml(stats.topics.assigned, t("dashboard.kpiAssigned")),
      statHtml(extra.filter((a) => a.status === "pending").length, t("dashboard.kpiMyApplications")),
      statHtml(studentTrack ? `${studentTrack.progress.percent}%` : "—", t("dashboard.kpiProgress")),
    ],
    professor: [
      statHtml(extra.length, t("dashboard.kpiPending")),
      statHtml(tracks.length, t("dashboard.kpiAdvisees")),
      statHtml(toReview, t("dashboard.kpiToReview")),
      statHtml(overdue, t("dashboard.kpiOverdue"), true),
    ],
    admin: [
      statHtml(stats.topics.available, t("dashboard.kpiAvailable")),
      statHtml(stats.topics.assigned, t("dashboard.kpiAssigned")),
      statHtml(stats.applications.pending, t("dashboard.kpiPending")),
      statHtml(stats.milestones.overdue, t("dashboard.kpiOverdue"), true),
    ],
  }[role];

  const maxLine = Math.max(1, ...stats.topics_by_research_line.map((line) => line.count));
  const shortcuts = SHORTCUTS[role].filter(([, , needsAi]) => !needsAi || state.ai.enabled);

  view.innerHTML = `
    ${pageHeader({
      eyebrow: todayLabel(),
      title: t("dashboard.hello", { name: escapeHtml(full_name.split(" ")[0]) }),
      lead: t(`dashboard.headline.${role}`),
      actions: HEADER_ACTIONS[role].map(([href, key, kind]) => `<a class="btn btn--${kind}" href="${href}">${t(key)}</a>`).join(""),
    })}

    <section class="stats" aria-label="KPI">${statCells.join("")}</section>

    ${studentTrack ? `
      <section class="panel" style="margin-bottom:var(--space-5)">
        <div class="panel__head"><h2 class="panel__title">${t("dashboard.myThesisTitle")}</h2>
          <a href="#/thesis">${t("dashboard.openThesis")}</a></div>
        <h3>${escapeHtml(studentTrack.topic_title)}</h3>
        <p class="hint" style="margin-bottom:var(--space-3)">${t("thesis.advisor", { name: escapeHtml(studentTrack.advisor_name) })}</p>
        <div style="max-width:480px">${progressLine(studentTrack.progress)}</div>
      </section>` : ""}

    <div class="cols">
      <section class="panel">
        <div class="panel__head"><h2 class="panel__title">${t("dashboard.upcomingTitle")}</h2>
          <a href="#/thesis">${t("dashboard.viewAll")}</a></div>
        ${upcomingHtml(tracks, role)}
      </section>
      <div style="display:grid;gap:var(--space-5)">
        <section class="panel">
          <div class="panel__head"><h2 class="panel__title">${t("dashboard.byLine")}</h2></div>
          <div class="bars">
            ${stats.topics_by_research_line.length
              ? stats.topics_by_research_line.map((line) => `
                <div class="bar">
                  <span class="bar__label"><span>${escapeHtml(line.research_line)}</span></span>
                  <div class="bar__track" role="img" aria-label="${t("dashboard.topicsCount", { count: line.count })}">
                    <div class="bar__fill" style="width:${(line.count / maxLine) * 100}%"></div></div>
                  <span class="bar__value">${line.count}</span>
                </div>`).join("")
              : `<p class="muted">${t("dashboard.noTopics")}</p>`}
          </div>
        </section>
        <section class="panel">
          <div class="panel__head"><h2 class="panel__title">${t("dashboard.quickActions")}</h2></div>
          <ul class="link-list">
            ${shortcuts.map(([href, key]) => {
              const [title, text] = t(`dashboard.shortcuts.${key}`);
              return `<li><a href="${href}">${title}</a><p>${text}</p></li>`;
            }).join("")}
          </ul>
        </section>
      </div>
    </div>`;
}

/** Next milestones waiting for someone (student delivery or advisor review), soonest first. */
function upcomingHtml(tracks, role) {
  const items = tracks
    .flatMap((track) => track.milestones.filter((m) => m.status !== "approved").map((milestone) => ({ milestone, track })))
    .sort((a, b) => a.milestone.due_date.localeCompare(b.milestone.due_date))
    .slice(0, 6);
  if (!items.length) return `<p class="muted">${t("dashboard.upcomingEmpty")}</p>`;
  const whoHeader = role === "student" ? t("thesis.colTopic") : t("thesis.colStudent");
  return `
    <div class="table-wrap table--plain"><table>
      <thead><tr><th>${t("thesis.dueLabel")}</th><th>${t("thesis.titleLabel")}</th><th>${whoHeader}</th><th>${t("myTopics.colStatus")}</th></tr></thead>
      <tbody>${items.map(({ milestone, track }) => `
        <tr>
          <td class="date">${formatDay(milestone.due_date)}</td>
          <td>${escapeHtml(milestone.title)}</td>
          <td class="muted">${escapeHtml(role === "student" ? track.topic_title : track.student_name)}</td>
          <td style="white-space:nowrap">${dueHtml(milestone)}</td>
        </tr>`).join("")}</tbody>
    </table></div>`;
}

/* ---------- Explore topics ---------- */

async function loadFilters() {
  if (!state.filters) state.filters = await api("/api/topics/filters");
  return state.filters;
}

async function viewExplore(view) {
  const filters = await loadFilters();
  view.innerHTML = `
    ${pageHeader({ eyebrow: t("explore.eyebrow"), title: t("explore.title"), lead: t("explore.lead") })}
    <form class="toolbar" role="search" id="filters">
      <div class="field field--search"><label class="visually-hidden" for="q">${t("explore.search")}</label>
        <input class="input" id="q" name="q" type="search" placeholder="${t("explore.searchPlaceholder")}"></div>
      <div class="field"><label class="visually-hidden" for="status">${t("explore.statusLabel")}</label>
        <select class="select" id="status" name="status">
          <option value="">${t("explore.allStatuses")}</option>
          <option value="available" selected>${t("explore.filterAvailable")}</option>
          <option value="assigned">${t("explore.filterAssigned")}</option>
          <option value="closed">${t("explore.filterClosed")}</option>
        </select></div>
      <div class="field"><label class="visually-hidden" for="research_line">${t("explore.lineLabel")}</label>
        <select class="select" id="research_line" name="research_line">
          <option value="">${t("explore.allLines")}</option>
          ${filters.research_lines.map((line) => `<option>${escapeHtml(line)}</option>`).join("")}
        </select></div>
    </form>
    <div id="results">${skeletons()}</div>`;

  const form = view.querySelector("#filters");
  const results = view.querySelector("#results");

  const load = async () => {
    const params = new URLSearchParams(Object.entries(formToObject(form)).filter(([, value]) => value));
    results.innerHTML = skeletons();
    try {
      const topics = await api(`/api/topics?${params}`);
      results.innerHTML = topics.length
        ? `<p class="results-meta">${t("explore.count", { count: topics.length })}</p>
           <ol class="catalog">${topics.map(topicItemHtml).join("")}</ol>`
        : emptyState(t("explore.emptyTitle"), t("explore.emptyText"));
      bindTopicItems(results, topics, load);
    } catch (error) {
      results.innerHTML = errorAlert(error);
    }
  };

  form.addEventListener("input", debounce(load, 300));
  form.addEventListener("submit", (event) => event.preventDefault());
  load();
}

function bindTopicItems(container, topics, onChange) {
  container.querySelectorAll("[data-topic]").forEach((item) => {
    const open = () => openTopicDialog(topics.find((topic) => topic.id === Number(item.dataset.topic)), onChange);
    item.addEventListener("click", open);
    item.addEventListener("keydown", (event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), open()));
  });
}

function seatsText(topic) {
  return t("explore.seats", { accepted: topic.accepted_count, max: topic.max_students });
}

function topicItemHtml(topic) {
  return `
    <li class="catalog__item" data-topic="${topic.id}" tabindex="0" aria-label="${escapeHtml(topic.title)}">
      <div>
        <h3>${escapeHtml(topic.title)}</h3>
        <p>${escapeHtml(topic.description)}</p>
        <div class="meta"><span>${escapeHtml(topic.research_line)}</span><span>${escapeHtml(topic.professor_name)}</span>
          <span>${t("explore.publishedOn", { date: formatDateTime(topic.created_at) })}</span></div>
      </div>
      <div class="catalog__side">${statusLabel(topic.status)}<span>${seatsText(topic)}</span></div>
    </li>`;
}

function openTopicDialog(topic, onChange) {
  const isStudent = state.user.role === "student";
  const canApply = isStudent && topic.status === "available";
  const keywords = topic.keywords.split(",").map((keyword) => keyword.trim()).filter(Boolean);

  dialogBody.innerHTML = `
    <div class="dialog__head">
      <div><p class="eyebrow">${escapeHtml(topic.research_line)}</p><h2 id="dialog-title">${escapeHtml(topic.title)}</h2></div>
      <button class="icon-btn" data-close aria-label="${t("common.close")}">${icon("x")}</button>
    </div>
    <dl class="facts">
      <dt>${t("myTopics.colStatus")}</dt><dd>${statusLabel(topic.status)}</dd>
      <dt>${t("explore.factAdvisor")}</dt><dd>${escapeHtml(topic.professor_name)}</dd>
      <dt>${t("explore.factSeats")}</dt><dd>${seatsText(topic)} · ${topic.pending_count} ${t("myTopics.colPending").toLowerCase()}</dd>
      <dt>${t("explore.factPublished")}</dt><dd>${formatDateTime(topic.created_at)}</dd>
      ${keywords.length ? `<dt>${t("publish.keywordsLabel")}</dt><dd>${keywords.map(escapeHtml).join(", ")}</dd>` : ""}
    </dl>
    <p>${escapeHtml(topic.description)}</p>
    ${canApply ? `
      <form class="form" id="apply-form">
        <div class="field"><label for="motivation">${t("explore.motivationLabel")}</label>
          <textarea class="textarea" id="motivation" name="motivation" minlength="20" required
            placeholder="${t("explore.motivationPlaceholder")}"></textarea>
          <span class="hint">${t("explore.motivationHint")}</span></div>
        <div id="apply-error"></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">${t("explore.apply")}</button></div>
      </form>`
      : isStudent ? `<div class="alert alert--info">${t("explore.notOpen", { status: t(`status.${topic.status}`).toLowerCase() })}</div>` : ""}`;

  dialogBody.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  const form = dialogBody.querySelector("#apply-form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/applications", { method: "POST", body: { topic_id: topic.id, motivation: form.motivation.value } });
      dialog.close();
      showToast(t("explore.applied"));
      onChange?.();
    } catch (error) {
      dialogBody.querySelector("#apply-error").innerHTML = errorAlert(error);
    }
  });
  dialog.showModal();
}

/* ---------- Similarity (duplicate) checker ---------- */

function similarityPanelHtml(result, { checking = false, semantic = false } = {}) {
  if (checking) return loading(semantic ? t("similarity.checkingAi") : t("similarity.checking"));
  if (!result) return "";
  const { matches, semantic_used: semanticUsed } = result;
  const engineNote = `<p class="engine-note">${semanticUsed ? t("similarity.engineAi") : t("similarity.engineLexical")}</p>`;
  if (!matches.length) {
    return `<div class="similarity similarity--ok"><div class="similarity__head"><span>${t("similarity.noneTitle")}</span></div>
      <p class="muted" style="font-size:14px">${t("similarity.noneText")}</p>${engineNote}</div>`;
  }
  const hasDuplicate = matches.some((match) => match.is_duplicate);
  return `
    <div class="similarity ${hasDuplicate ? "similarity--block" : "similarity--warn"}">
      <div class="similarity__head">
        <span>${hasDuplicate ? t("similarity.duplicate") : t("similarity.similar")}</span>
        <span class="muted" style="font-weight:400;font-size:13px">${t("similarity.matches", { count: matches.length })}</span>
      </div>
      ${matches.map(matchHtml).join("")}
      ${engineNote}
    </div>`;
}

function matchHtml(match) {
  const method = match.method === "semantic" ? t("similarity.methodSemantic") : t("similarity.methodLexical");
  return `
    <div class="match ${match.is_duplicate ? "match--dup" : ""}">
      <div><strong>${escapeHtml(match.title)}</strong>
        <div class="meta" style="margin-top:4px"><span>${t(`status.${match.status}`)}</span><span>${escapeHtml(match.professor_name)}</span><span>${method}</span></div>
        ${match.reason ? `<p class="match__reason">${escapeHtml(match.reason)}</p>` : ""}</div>
      <div class="match__score"><span>${t("similarity.percent", { percent: Math.round(match.score * 100) })}</span>
        <div class="bar__track"><div class="bar__fill" style="width:${match.score * 100}%"></div></div></div>
    </div>`;
}

async function viewSimilarityChecker(view) {
  view.innerHTML = `
    ${pageHeader({ eyebrow: t("checker.eyebrow"), title: t("checker.title"), lead: t("checker.lead") })}
    <div class="grid-2">
      <form class="form panel" id="check-form">
        <div class="field"><label for="title">${t("checker.titleLabel")}</label>
          <input class="input" id="title" name="title" required placeholder="${t("checker.titlePlaceholder")}"></div>
        <div class="field"><label for="description">${t("checker.descriptionLabel")}</label>
          <textarea class="textarea" id="description" name="description" placeholder="${t("checker.descriptionPlaceholder")}"></textarea></div>
        <div class="field"><label for="keywords">${t("checker.keywordsLabel")}</label>
          <input class="input" id="keywords" name="keywords" placeholder="${t("common.commaSeparated")}"></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">${t("checker.submit")}</button></div>
      </form>
      <div id="similarity-result" aria-live="polite">${emptyState(t("checker.emptyTitle"), t("checker.emptyText"))}</div>
    </div>`;

  const form = view.querySelector("#check-form");
  const result = view.querySelector("#similarity-result");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.title.value.trim().length < 3) return showToast(t("checker.titleRequired"), true);
    result.innerHTML = similarityPanelHtml(null, { checking: true, semantic: state.ai.enabled });
    await withBusyButton(submitButton(event), null, async () => {
      try {
        const similarity = await api("/api/topics/similarity", { method: "POST", body: { ...formToObject(form), semantic: true } });
        result.innerHTML = similarityPanelHtml(similarity);
      } catch (error) {
        result.innerHTML = errorAlert(error);
      }
    });
  });
}

/* ---------- Student: AI recommendations ---------- */

async function viewRecommendations(view) {
  const header = pageHeader({ eyebrow: t("recommend.eyebrow"), title: t("recommend.title"), lead: t("recommend.lead") });
  if (!state.ai.enabled) {
    view.innerHTML = header + emptyState(t("recommend.disabledTitle"), t("recommend.disabledText"));
    return;
  }
  view.innerHTML = `${header}
    <div class="grid-2">
      <form class="form panel" id="interests-form">
        <div class="field"><label for="interests">${t("recommend.interestsLabel")}</label>
          <textarea class="textarea" id="interests" name="interests" minlength="10" required placeholder="${t("recommend.interestsPlaceholder")}"></textarea></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">${t("recommend.submit")}</button></div>
        <p class="hint">${t("recommend.disclaimer")}</p>
      </form>
      <div id="recommendations" aria-live="polite">${emptyState(t("recommend.emptyTitle"), t("recommend.emptyText"))}</div>
    </div>`;

  const form = view.querySelector("#interests-form");
  const output = view.querySelector("#recommendations");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    output.innerHTML = loading(t("recommend.loading"));
    await withBusyButton(submitButton(event), null, async () => {
      try {
        const items = await api("/api/ai/recommendations", { method: "POST", body: formToObject(form) });
        output.innerHTML = items.length
          ? `<div class="entries">${items.map(recommendationHtml).join("")}</div>`
          : emptyState(t("recommend.noneTitle"), t("recommend.noneText"));
        output.querySelectorAll("[data-open-topic]").forEach((button) =>
          button.addEventListener("click", async () => openTopicDialog(await api(`/api/topics/${button.dataset.openTopic}`)))
        );
      } catch (error) {
        output.innerHTML = error.detail?.code === "student_already_assigned"
          ? emptyState(t("recommend.assignedTitle"), t("recommend.assignedText"), `<a class="btn btn--secondary" href="#/thesis">${t("nav.myThesis")}</a>`)
          : errorAlert(error);
      }
    });
  });
}

function recommendationHtml(item) {
  const percent = Math.round(item.fit_score * 100);
  return `
    <article class="entry">
      <div class="entry__head"><h3>${escapeHtml(item.title)}</h3><span class="mono muted">${t("recommend.fit", { percent })}</span></div>
      <div class="meta" style="margin-top:0"><span>${escapeHtml(item.research_line)}</span><span>${escapeHtml(item.professor_name)}</span></div>
      <p class="quote">${escapeHtml(item.reason)}</p>
      <div><button class="btn btn--secondary btn--sm" data-open-topic="${item.topic_id}">${t("recommend.view")}</button></div>
    </article>`;
}

/* ---------- Student: my applications ---------- */

async function viewMyApplications(view) {
  view.innerHTML = `
    ${pageHeader({ eyebrow: t("myApplications.eyebrow"), title: t("myApplications.title"), lead: t("myApplications.lead") })}
    <div id="list">${skeletons()}</div>`;
  const list = view.querySelector("#list");

  const load = async () => {
    const applications = await api("/api/applications/mine");
    if (!applications.length) {
      list.innerHTML = emptyState(t("myApplications.emptyTitle"), t("myApplications.emptyText"),
        `<a class="btn btn--primary" href="#/topics">${t("nav.explore")}</a>`);
      return;
    }
    list.innerHTML = `<div class="entries">${applications.map((application) => `
      <article class="entry">
        <div class="entry__head"><h3>${escapeHtml(application.topic_title)}</h3>${statusLabel(application.status)}</div>
        <p class="quote">${escapeHtml(application.motivation)}</p>
        ${applicationResponseHtml(application, t("myApplications.response"))}
        <div class="meta" style="margin-top:0"><span>${t("common.sent", { date: formatDateTime(application.created_at) })}</span>
          ${application.reviewed_at ? `<span>${t("common.reviewed", { date: formatDateTime(application.reviewed_at) })}</span>` : ""}</div>
        ${application.status === "pending" ? `<div><button class="btn btn--danger btn--sm" data-withdraw="${application.id}">${t("myApplications.withdraw")}</button></div>` : ""}
      </article>`).join("")}</div>`;
    list.querySelectorAll("[data-withdraw]").forEach((button) =>
      button.addEventListener("click", async () => {
        if (!confirm(t("myApplications.confirmWithdraw"))) return;
        try {
          await api(`/api/applications/${button.dataset.withdraw}/withdraw`, { method: "POST" });
          showToast(t("myApplications.withdrawn"));
          load();
        } catch (error) { showToast(error.message, true); }
      })
    );
  };
  await load();
}

/** Professor feedback, or the system reason when the application was closed automatically. */
function applicationResponseHtml(application, label) {
  const text = application.feedback || (application.closure_reason ? t(`closureReasons.${application.closure_reason}`) : "");
  return text ? `<div class="feedback"><strong>${label}</strong> ${escapeHtml(text)}</div>` : "";
}

/* ---------- Professor: my topics & publish ---------- */

async function viewMyTopics(view) {
  view.innerHTML = `
    ${pageHeader({
      eyebrow: t("myTopics.eyebrow"), title: t("myTopics.title"), lead: t("myTopics.lead"),
      actions: `<a class="btn btn--primary" href="#/publish">${t("myTopics.publish")}</a>`,
    })}
    <div id="list">${skeletons()}</div>`;
  const list = view.querySelector("#list");

  const load = async () => {
    const topics = await api("/api/topics/mine");
    if (!topics.length) {
      list.innerHTML = emptyState(t("myTopics.emptyTitle"), t("myTopics.emptyText"),
        `<a class="btn btn--primary" href="#/publish">${t("myTopics.publish")}</a>`);
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>${t("myTopics.colTopic")}</th><th>${t("myTopics.colLine")}</th><th>${t("myTopics.colStatus")}</th>
        <th class="num">${t("myTopics.colSeats")}</th><th class="num">${t("myTopics.colPending")}</th><th><span class="visually-hidden">${t("myTopics.colActions")}</span></th></tr></thead>
      <tbody>${topics.map((topic) => `
        <tr>
          <td><strong>${escapeHtml(topic.title)}</strong><div class="muted" style="font-size:13px">${formatDateTime(topic.created_at)}</div></td>
          <td>${escapeHtml(topic.research_line)}</td>
          <td>${statusLabel(topic.status)}</td>
          <td class="num mono">${topic.accepted_count}/${topic.max_students}</td>
          <td class="num mono">${topic.pending_count}</td>
          <td>${topic.status === "available" && topic.accepted_count === 0
            ? `<button class="btn btn--ghost btn--sm" data-close-topic="${topic.id}">${t("myTopics.close")}</button>`
            : topic.status === "closed" ? `<button class="btn btn--ghost btn--sm" data-reopen="${topic.id}">${t("myTopics.reopen")}</button>` : ""}</td>
        </tr>`).join("")}</tbody></table></div>`;

    list.querySelectorAll("[data-close-topic]").forEach((button) => button.addEventListener("click", async () => {
      if (!confirm(t("myTopics.confirmClose"))) return;
      try { await api(`/api/topics/${button.dataset.closeTopic}/close`, { method: "POST" }); showToast(t("myTopics.closed")); load(); }
      catch (error) { showToast(error.message, true); }
    }));
    list.querySelectorAll("[data-reopen]").forEach((button) => button.addEventListener("click", async () => {
      try { await api(`/api/topics/${button.dataset.reopen}/reopen`, { method: "POST" }); showToast(t("myTopics.reopened")); load(); }
      catch (error) { showToast(error.message, true); }
    }));
  };
  await load();
}

async function viewPublishTopic(view) {
  const filters = await loadFilters();
  view.innerHTML = `
    ${pageHeader({ eyebrow: t("publish.eyebrow"), title: t("publish.title"), lead: t("publish.lead") })}
    <div class="grid-2">
      <form class="form panel" id="topic-form">
        <div class="field"><label for="title">${t("publish.titleLabel")}</label>
          <input class="input" id="title" name="title" required minlength="10" maxlength="200"></div>
        <div class="field"><label for="description">${t("publish.descriptionLabel")}</label>
          <textarea class="textarea" id="description" name="description" required minlength="30"
            placeholder="${t("publish.descriptionPlaceholder")}"></textarea></div>
        <div class="form-row">
          <div class="field"><label for="research_line">${t("publish.lineLabel")}</label>
            <input class="input" id="research_line" name="research_line" list="lines" required>
            <datalist id="lines">${filters.research_lines.map((line) => `<option value="${escapeHtml(line)}">`).join("")}</datalist></div>
          <div class="field"><label for="max_students">${t("publish.seatsLabel")}</label>
            <select class="select" id="max_students" name="max_students">
              ${[1, 2, 3].map((count) => `<option value="${count}">${t("publish.seatsOption", { count })}</option>`).join("")}
            </select></div>
        </div>
        <div class="field"><label for="program">${t("publish.programLabel")}</label>
          <input class="input" id="program" name="program" value="${escapeHtml(state.user.program)}" required></div>
        <div class="field"><label for="keywords">${t("publish.keywordsLabel")}</label>
          <input class="input" id="keywords" name="keywords" placeholder="${t("common.commaSeparated")}"></div>
        <div id="form-error"></div>
        <div class="form-actions">
          <button class="btn btn--primary" type="submit">${t("publish.submit")}</button>
          <a class="btn btn--secondary" href="#/my-topics">${t("common.cancel")}</a>
        </div>
      </form>
      <aside id="live-similarity" aria-live="polite">${emptyState(t("publish.panelTitle"), t("publish.panelText"))}</aside>
    </div>`;

  const form = view.querySelector("#topic-form");
  const panel = view.querySelector("#live-similarity");

  // Live check while typing uses only the fast lexical engine; the AI runs on submit.
  const check = debounce(async () => {
    const { title, description, keywords } = formToObject(form);
    if (title.trim().length < 5) return;
    panel.innerHTML = similarityPanelHtml(null, { checking: true });
    try {
      const similarity = await api("/api/topics/similarity", { method: "POST", body: { title, description, keywords, semantic: false } });
      panel.innerHTML = similarityPanelHtml(similarity);
    } catch { /* live check is best-effort */ }
  }, 600);
  ["title", "description", "keywords"].forEach((name) => form[name].addEventListener("input", check));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = { ...formToObject(form), max_students: Number(form.max_students.value) };
    const errorBox = view.querySelector("#form-error");
    errorBox.innerHTML = "";
    await withBusyButton(submitButton(event), state.ai.enabled ? t("publish.submitting") : null, async () => {
      try {
        const result = await api("/api/topics", { method: "POST", body: payload });
        state.filters = null;
        showToast(result.similar_topics.length ? t("publish.publishedWithSimilar") : t("publish.published"));
        location.hash = "#/my-topics";
      } catch (error) {
        errorBox.innerHTML = errorAlert(error);
        if (error.detail?.similar_topics) {
          panel.innerHTML = similarityPanelHtml({ matches: error.detail.similar_topics, semantic_used: state.ai.enabled });
        }
      }
    });
  });
}

/* ---------- Professor/Admin: received applications ---------- */

async function viewReceivedApplications(view) {
  const isAdmin = state.user.role === "admin";
  view.innerHTML = `
    ${pageHeader({
      eyebrow: isAdmin ? t("received.eyebrowAdmin") : t("received.eyebrowProfessor"),
      title: t("received.title"),
      lead: t("received.lead"),
      actions: `
        <label class="visually-hidden" for="status-filter">${t("explore.statusLabel")}</label>
        <select class="select" id="status-filter" style="min-width:180px">
          <option value="pending">${t("received.filterPending")}</option><option value="accepted">${t("received.filterAccepted")}</option>
          <option value="rejected">${t("received.filterRejected")}</option><option value="">${t("received.filterAll")}</option>
        </select>`,
    })}
    <div id="list">${skeletons()}</div>`;
  const list = view.querySelector("#list");
  const statusFilter = view.querySelector("#status-filter");

  const load = async () => {
    list.innerHTML = skeletons();
    const query = statusFilter.value ? `?status=${statusFilter.value}` : "";
    const applications = await api(`/api/applications/received${query}`);
    if (!applications.length) {
      list.innerHTML = emptyState(t("received.emptyTitle"), t("received.emptyText"));
      return;
    }
    list.innerHTML = `<div class="entries">${applications.map((application) => `
      <article class="entry">
        <div class="entry__head">
          <div><h3>${escapeHtml(application.student_name)}</h3><div class="muted mono">${escapeHtml(application.student_email)}</div></div>
          ${statusLabel(application.status)}
        </div>
        <div class="muted" style="font-size:14px">${t("received.topic")} <strong style="color:var(--text)">${escapeHtml(application.topic_title)}</strong></div>
        <p class="quote">${escapeHtml(application.motivation)}</p>
        ${applicationResponseHtml(application, t("received.feedback"))}
        ${application.status === "pending" ? `
          <form class="form" data-review="${application.id}" style="gap:12px">
            <div class="field"><label for="fb-${application.id}">${t("received.feedbackLabel")}</label>
              <textarea class="textarea" id="fb-${application.id}" name="feedback" style="min-height:70px"></textarea></div>
            <div class="form-actions">
              <button class="btn btn--primary btn--sm" type="submit" value="accepted">${t("received.accept")}</button>
              <button class="btn btn--danger btn--sm" type="submit" value="rejected">${t("received.reject")}</button>
            </div>
          </form>` : ""}
        <div class="meta" style="margin-top:0"><span>${t("common.sent", { date: formatDateTime(application.created_at) })}</span></div>
      </article>`).join("")}</div>`;

    list.querySelectorAll("[data-review]").forEach((form) =>
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const decision = submitButton(event).value;
        try {
          await api(`/api/applications/${form.dataset.review}/review`, { method: "POST", body: { decision, feedback: form.feedback.value } });
          showToast(decision === "accepted" ? t("received.acceptedToast") : t("received.rejectedToast"));
          load();
        } catch (error) { showToast(error.message, true); }
      })
    );
  };
  statusFilter.addEventListener("change", load);
  await load();
}

/* ---------- Admin: users ---------- */

async function viewUsers(view) {
  view.innerHTML = `
    ${pageHeader({ eyebrow: t("users.eyebrow"), title: t("users.title"), lead: t("users.lead") })}
    <div class="cols">
      <div id="users">${skeletons()}</div>
      <form class="form panel" id="professor-form">
        <h2 class="panel__title">${t("users.formTitle")}</h2>
        <div class="field"><label for="p-name">${t("users.name")}</label><input class="input" id="p-name" name="full_name" required></div>
        <div class="field"><label for="p-email">${t("users.email")}</label><input class="input" id="p-email" name="email" type="email" required></div>
        <div class="field"><label for="p-program">${t("users.program")}</label><input class="input" id="p-program" name="program"></div>
        <div class="field"><label for="p-pass">${t("users.tempPassword")}</label><input class="input" id="p-pass" name="password" type="text" minlength="6" required></div>
        <div id="p-error"></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">${t("users.submit")}</button></div>
      </form>
    </div>`;

  const usersBox = view.querySelector("#users");
  const load = async () => {
    const users = await api("/api/admin/users");
    usersBox.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>${t("users.colName")}</th><th>${t("users.colEmail")}</th><th>${t("users.colRole")}</th></tr></thead>
      <tbody>${users.map((user) => `<tr><td>${escapeHtml(user.full_name)}</td><td class="mono">${escapeHtml(user.email)}</td><td>${t(`roles.${user.role}`)}</td></tr>`).join("")}</tbody>
    </table></div>`;
  };

  const form = view.querySelector("#professor-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/admin/professors", { method: "POST", body: formToObject(form) });
      form.reset();
      view.querySelector("#p-error").innerHTML = "";
      showToast(t("users.created"));
      load();
    } catch (error) {
      view.querySelector("#p-error").innerHTML = errorAlert(error);
    }
  });
  await load();
}

/* ---------- Thesis tracking (milestones) ---------- */

async function viewThesis(view, applicationId) {
  if (state.user.role === "student") return viewStudentThesis(view);
  if (applicationId) return viewTrackDetail(view, Number(applicationId));
  return viewTrackList(view);
}

async function viewTrackList(view) {
  const isAdmin = state.user.role === "admin";
  view.innerHTML = `
    ${pageHeader({
      eyebrow: isAdmin ? t("thesis.adminEyebrow") : t("thesis.advisorEyebrow"),
      title: isAdmin ? t("thesis.tracksTitleAdmin") : t("thesis.tracksTitleProfessor"),
      lead: isAdmin ? t("thesis.tracksLeadAdmin") : t("thesis.tracksLead"),
    })}
    <div id="tracks">${skeletons()}</div>`;
  const tracks = await api("/api/milestones/tracks");
  const container = view.querySelector("#tracks");
  if (!tracks.length) {
    container.innerHTML = emptyState(t("thesis.noTracksTitle"), t("thesis.noTracksText"));
    return;
  }
  container.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>${t("thesis.colStudent")}</th><th>${t("thesis.colTopic")}</th>${isAdmin ? `<th>${t("thesis.colAdvisor")}</th>` : ""}
      <th style="min-width:170px">${t("thesis.colProgress")}</th><th class="num">${t("thesis.colToReview")}</th><th class="num">${t("thesis.colOverdue")}</th><th></th></tr></thead>
    <tbody>${tracks.map((track) => `
      <tr>
        <td><strong>${escapeHtml(track.student_name)}</strong><div class="muted mono" style="font-size:12.5px">${escapeHtml(track.student_email)}</div></td>
        <td>${escapeHtml(track.topic_title)}</td>
        ${isAdmin ? `<td>${escapeHtml(track.advisor_name)}</td>` : ""}
        <td>${progressBar(track.progress.percent, t("thesis.progressLabel"))}
          <div class="muted mono" style="font-size:12.5px;margin-top:4px">${track.progress.approved}/${track.progress.total} · ${track.progress.percent}%</div></td>
        <td class="num mono">${track.progress.submitted}</td>
        <td class="num mono ${track.progress.overdue ? "text-danger" : ""}">${track.progress.overdue}</td>
        <td><a href="#/thesis/${track.application_id}">${t("thesis.open")}</a></td>
      </tr>`).join("")}</tbody></table></div>`;
}

function trackHeaderHtml(track, eyebrow) {
  const isStudent = state.user.role === "student";
  const { progress } = track;
  return `
    <header class="page-header" style="display:block">
      <p class="eyebrow">${eyebrow} · ${escapeHtml(track.research_line)}</p>
      <h1 class="page-title">${escapeHtml(track.topic_title)}</h1>
      <div class="summary">
        <span>${isStudent ? t("thesis.advisor", { name: `<strong>${escapeHtml(track.advisor_name)}</strong>` })
          : t("thesis.student", { name: `<strong>${escapeHtml(track.student_name)}</strong>` })}</span>
        ${progress.submitted ? `<span>${t("thesis.toReviewCount", { count: progress.submitted })}</span>` : ""}
        ${progress.overdue ? `<span class="summary__alert">${t("thesis.overdueCount", { count: progress.overdue })}</span>` : ""}
      </div>
      <div class="summary-progress">${progressLine(progress)}</div>
    </header>`;
}

function milestoneHtml(milestone, actionsHtml) {
  const visualStatus = milestone.is_overdue ? "overdue" : milestone.status;
  return `
    <li class="milestone milestone--${visualStatus}" id="milestone-${milestone.id}">
      <span class="milestone__number" aria-hidden="true"></span>
      <div class="milestone__body">
        <div class="milestone__head">
          <div><h3>${escapeHtml(milestone.title)}</h3>
            <p class="milestone__date">${t("thesis.due", { date: formatDay(milestone.due_date) })}${milestone.status !== "approved" ? dueHtml(milestone) : ""}</p></div>
          <div class="milestone__statuses">${statusLabel(milestone.status)}${milestone.is_overdue ? statusLabel("overdue") : ""}</div>
        </div>
        ${milestone.description ? `<div><div class="label">${t("thesis.deliverable")}</div><p>${escapeHtml(milestone.description)}</p></div>` : ""}
        ${milestone.submission_text ? `
          <div class="delivery">
            <div class="label">${t("thesis.yourDelivery")} · ${t("thesis.submittedOn", { date: formatDateTime(milestone.submitted_at) })}</div>
            <p>${escapeHtml(milestone.submission_text)}</p>
            ${milestone.submission_url ? `<a href="${escapeHtml(milestone.submission_url)}" target="_blank" rel="noopener noreferrer">${t("thesis.openLink")}</a>` : ""}
          </div>` : ""}
        ${milestone.advisor_feedback ? `<div class="feedback"><strong>${t("thesis.advisorFeedback")}:</strong> ${escapeHtml(milestone.advisor_feedback)}</div>` : ""}
        ${actionsHtml}
      </div>
    </li>`;
}

/* Student view: their thesis and the milestones they must deliver. */
async function viewStudentThesis(view) {
  view.innerHTML = skeletons(3);
  const [track] = await api("/api/milestones/tracks");
  if (!track) {
    view.innerHTML = `${pageHeader({ eyebrow: t("thesis.studentEyebrow"), title: t("nav.myThesis") })}
      ${emptyState(t("thesis.noThesisTitle"), t("thesis.noThesisText"), `<a class="btn btn--primary" href="#/topics">${t("nav.explore")}</a>`)}`;
    return;
  }
  const canSubmit = (milestone) => milestone.status === "pending" || milestone.status === "needs_changes";
  view.innerHTML = `
    ${trackHeaderHtml(track, t("thesis.studentEyebrow"))}
    <h2 class="section-title">${t("thesis.milestonesTitle")}</h2>
    ${track.milestones.length
      ? `<ol class="timeline">${track.milestones.map((milestone) => milestoneHtml(milestone, canSubmit(milestone) ? `
          <form class="form milestone__form" data-submit="${milestone.id}">
            <h4>${milestone.status === "needs_changes" ? t("thesis.resubmitTitle") : t("thesis.submitTitle")}</h4>
            <div class="field"><label for="sub-${milestone.id}">${t("thesis.submissionLabel")}</label>
              <textarea class="textarea" id="sub-${milestone.id}" name="submission_text" minlength="20" required
                placeholder="${t("thesis.submissionPlaceholder")}"></textarea></div>
            <div class="field"><label for="url-${milestone.id}">${t("thesis.submissionUrlLabel")} (${t("common.optional")})</label>
              <input class="input" id="url-${milestone.id}" name="submission_url" type="url" placeholder="https://"></div>
            <div class="form-error"></div>
            <div class="form-actions"><button class="btn btn--primary btn--sm" type="submit">${t("thesis.submit")}</button></div>
          </form>` : "")).join("")}</ol>`
      : emptyState(t("thesis.noMilestonesStudent"))}`;

  view.querySelectorAll("[data-submit]").forEach((form) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await api(`/api/milestones/${form.dataset.submit}/submit`, { method: "POST", body: formToObject(form) });
        showToast(t("thesis.submitted"));
        viewStudentThesis(view);
      } catch (error) {
        form.querySelector(".form-error").innerHTML = errorAlert(error);
      }
    })
  );
}

/* Advisor / admin view of one thesis: define milestones, review deliveries, AI help. */
async function viewTrackDetail(view, applicationId) {
  view.innerHTML = skeletons(3);
  const track = await api(`/api/milestones/tracks/${applicationId}`);
  const aiButton = (attributes, label) =>
    state.ai.enabled ? `<button type="button" class="btn btn--secondary btn--sm" ${attributes}>${label} ${aiTag()}</button>` : "";

  view.innerHTML = `
    <a class="back-link" href="#/thesis">${t("thesis.back")}</a>
    ${trackHeaderHtml(track, state.user.role === "admin" ? t("thesis.adminEyebrow") : t("thesis.advisorEyebrow"))}
    <div class="section-head">
      <h2 class="section-title">${t("thesis.milestonesTitle")}</h2>
      ${aiButton('id="ai-plan"', t("thesis.aiPlan"))}
    </div>
    <div id="ai-plan-output"></div>
    ${track.milestones.length
      ? `<ol class="timeline">${track.milestones.map((milestone) => milestoneHtml(milestone, advisorActionsHtml(milestone, aiButton))).join("")}</ol>`
      : emptyState(t("thesis.noMilestonesAdvisor"))}
    <section class="section">
      <form class="form panel" id="milestone-form">
        <h2 class="panel__title">${t("thesis.addTitle")}</h2>
        <div class="form-row">
          <div class="field"><label for="m-title">${t("thesis.titleLabel")}</label><input class="input" id="m-title" name="title" required minlength="3" maxlength="160"></div>
          <div class="field"><label for="m-due">${t("thesis.dueLabel")}</label><input class="input" id="m-due" name="due_date" type="date" required min="${localIsoDate()}" value="${localIsoDate(14)}"></div>
        </div>
        <div class="field"><label for="m-description">${t("thesis.descriptionLabel")}</label><textarea class="textarea" id="m-description" name="description" style="min-height:80px"></textarea></div>
        <div class="form-error"></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">${t("thesis.add")}</button></div>
      </form>
    </section>`;

  const reload = () => viewTrackDetail(view, applicationId);
  const createMilestone = (milestone) => api("/api/milestones", { method: "POST", body: { application_id: applicationId, ...milestone } });

  // Add a milestone manually.
  const addForm = view.querySelector("#milestone-form");
  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await createMilestone(formToObject(addForm));
      showToast(t("thesis.added"));
      reload();
    } catch (error) {
      addForm.querySelector(".form-error").innerHTML = errorAlert(error);
    }
  });

  // Review a delivery.
  view.querySelectorAll("[data-review-milestone]").forEach((form) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await api(`/api/milestones/${form.dataset.reviewMilestone}/review`, {
          method: "POST", body: { decision: submitButton(event).value, feedback: form.feedback.value },
        });
        showToast(t("thesis.reviewed"));
        reload();
      } catch (error) {
        form.querySelector(".form-error").innerHTML = errorAlert(error);
      }
    })
  );

  // Delete a milestone without deliveries.
  view.querySelectorAll("[data-delete-milestone]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (!confirm(t("thesis.confirmDelete"))) return;
      try {
        await api(`/api/milestones/${button.dataset.deleteMilestone}`, { method: "DELETE" });
        showToast(t("thesis.deleted"));
        reload();
      } catch (error) { showToast(error.message, true); }
    })
  );

  // AI: draft the review of a delivery into the feedback field.
  view.querySelectorAll("[data-ai-feedback]").forEach((button) =>
    button.addEventListener("click", async () => {
      const form = view.querySelector(`[data-review-milestone="${button.dataset.aiFeedback}"]`);
      const output = form.querySelector(".ai-draft");
      output.innerHTML = loading(t("thesis.aiDrafting"));
      await withBusyButton(button, null, async () => {
        try {
          const draft = await api(`/api/ai/milestones/${button.dataset.aiFeedback}/feedback-draft`, { method: "POST" });
          form.feedback.value = draft.feedback;
          output.innerHTML = feedbackDraftHtml(draft);
        } catch (error) {
          output.innerHTML = errorAlert(error);
        }
      });
    })
  );

  // AI: propose a milestone plan; the advisor adds the ones they want.
  view.querySelector("#ai-plan")?.addEventListener("click", async (event) => {
    const output = view.querySelector("#ai-plan-output");
    output.innerHTML = loading(t("thesis.aiPlanning"));
    await withBusyButton(event.currentTarget, null, async () => {
      try {
        const { milestones } = await api(`/api/ai/tracks/${applicationId}/milestone-plan`, { method: "POST" });
        output.innerHTML = planSuggestionHtml(milestones);
        const addSuggestion = async (button) => {
          await createMilestone(milestones[Number(button.dataset.suggestion)]);
          button.disabled = true;
          button.textContent = t("thesis.addedSuggestion");
        };
        output.querySelectorAll("[data-suggestion]").forEach((button) =>
          button.addEventListener("click", async () => {
            try { await addSuggestion(button); } catch (error) { showToast(error.message, true); }
          })
        );
        output.querySelector("#add-all-suggestions")?.addEventListener("click", async () => {
          try {
            for (const button of output.querySelectorAll("[data-suggestion]:not(:disabled)")) await addSuggestion(button);
            reload();
          } catch (error) { showToast(error.message, true); }
        });
      } catch (error) {
        output.innerHTML = errorAlert(error);
      }
    });
  });
}

function advisorActionsHtml(milestone, aiButton) {
  if (milestone.status === "submitted") {
    return `
      <form class="form milestone__form" data-review-milestone="${milestone.id}">
        <div class="section-head" style="margin:0"><h4>${t("thesis.reviewTitle")}</h4>${aiButton(`data-ai-feedback="${milestone.id}"`, t("thesis.aiDraft"))}</div>
        <div class="ai-draft" aria-live="polite"></div>
        <div class="field"><label for="rf-${milestone.id}">${t("thesis.reviewFeedbackLabel")}</label>
          <textarea class="textarea" id="rf-${milestone.id}" name="feedback" style="min-height:90px"></textarea></div>
        <div class="form-error"></div>
        <div class="form-actions">
          <button class="btn btn--primary btn--sm" type="submit" value="approved">${t("thesis.approve")}</button>
          <button class="btn btn--danger btn--sm" type="submit" value="needs_changes">${t("thesis.requestChanges")}</button>
        </div>
      </form>`;
  }
  if (milestone.status === "pending") {
    return `<div><button class="btn btn--ghost btn--sm" data-delete-milestone="${milestone.id}">${t("thesis.delete")}</button></div>`;
  }
  return "";
}

function feedbackDraftHtml(draft) {
  const list = (items) => `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  return `
    <div class="assistant">
      <p class="assistant__title">${t("thesis.aiDraftTitle")}</p>
      <p>${t("thesis.aiSuggests", { decision: `<strong>${t(`status.${draft.suggested_decision}`)}</strong>` })}</p>
      <div class="grid-2" style="gap:var(--space-4)">
        ${draft.strengths.length ? `<div><div class="label">${t("thesis.aiStrengths")}</div>${list(draft.strengths)}</div>` : ""}
        ${draft.improvements.length ? `<div><div class="label">${t("thesis.aiImprovements")}</div>${list(draft.improvements)}</div>` : ""}
      </div>
      <p class="hint">${t("thesis.aiDraftNote")}</p>
    </div>`;
}

function planSuggestionHtml(milestones) {
  return `
    <div class="assistant">
      <div class="section-head" style="margin:0"><p class="assistant__title">${t("thesis.aiPlanTitle")}</p>
        <button class="btn btn--primary btn--sm" id="add-all-suggestions">${t("thesis.addAllSuggestions")}</button></div>
      <p class="hint">${t("thesis.aiPlanNote")}</p>
      <ol class="suggestions">${milestones.map((milestone, index) => `
        <li><div class="suggestions__row"><div><strong>${escapeHtml(milestone.title)}</strong> <span class="muted mono">${formatDay(milestone.due_date)}</span>
          <p>${escapeHtml(milestone.description)}</p></div>
          <button class="btn btn--secondary btn--sm" data-suggestion="${index}">${t("thesis.addSuggestion")}</button></div></li>`).join("")}
      </ol>
    </div>`;
}

/* ---------- Boot ---------- */

async function loadAiStatus() {
  try {
    state.ai = await api("/api/ai/status");
  } catch {
    state.ai = { enabled: false };
  }
}

window.addEventListener("hashchange", router);
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });

// Free hosting plans put the API to sleep when idle; the first request can take ~1 minute.
async function waitForServer(maxAttempts = 12) {
  const slowNotice = setTimeout(() => {
    appRoot.innerHTML = `
      <div style="min-height:100vh;display:grid;place-items:center;padding:24px">
        <div style="max-width:520px"><p class="eyebrow">${t("boot.eyebrow")}</p>
          <h1 class="page-title">${t("boot.title")}</h1>
          <p class="page-lead">${t("boot.text")}</p></div>
      </div>`;
  }, 1500);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (response.ok) break;
    } catch { /* network error while the server boots */ }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  clearTimeout(slowNotice);
}

(async function boot() {
  await waitForServer();
  try {
    state.user = await api("/api/auth/me");
    await loadAiStatus();
  } catch {
    state.user = null;
  }
  router();
})();
