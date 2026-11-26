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
