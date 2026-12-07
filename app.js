"use strict";

const $ = (id) => document.getElementById(id);
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const dateName = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const fullDateName = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const money = (cents) => currency.format(cents / 100);
const localDate = (date) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")
].join("-");
const today = new Date();
const currentMonth = localDate(today).slice(0, 7);
const previousMonth = localDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)).slice(0, 7);
const categories = {
  expense: ["Housing", "Food", "Transport", "Shopping", "Entertainment", "Other"],
  income: ["Salary", "Freelance", "Other"]
};
const colors = ["#d4af37", "#efd9a0", "#a8742a", "#c9c9c9", "#6c7a89", "#c98b7b"];
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short" });
const sample = [
  ["Monthly salary", "Salary", "income", 450000, 1],
  ["Apartment rent", "Housing", "expense", 145000, 1],
  ["Weekly groceries", "Food", "expense", 18650, 4],
  ["Transit pass", "Transport", "expense", 8400, 6],
  ["Design project", "Freelance", "income", 62000, 9],
  ["Running shoes", "Shopping", "expense", 12500, 12],
  ["Cinema tickets", "Entertainment", "expense", 3200, 15],
  ["Dinner with friends", "Food", "expense", 7600, 18]
];
const seed = [previousMonth, currentMonth].flatMap((month) =>
  sample.map(([description, category, type, cents, day]) => ({
    description, category, type, cents,
    date: month + "-" + String(month === currentMonth ? Math.min(day, today.getDate()) : day).padStart(2, "0")
  }))
);

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem("balance-dashboard." + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem("balance-dashboard." + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

let transactions = read("transactions", seed);
let goals = read("goals", {});
// Monthly spending limits in cents, keyed by expense category. They apply to every month.
let budgets = read("budgets", { Housing: 150000, Food: 25000, Transport: 10000, Shopping: 15000, Entertainment: 10000 });
let selectedCategory = null;
const defaultGoal = 350000;
const nearLimit = 0.8;
const budgetDialog = $("budget-dialog");
const budgetForm = $("budget-form");
const dialog = $("dialog");
const form = $("transaction");
const monthSelect = $("month");
const yearSelect = $("year");
const allToggle = $("all-months");
// The reporting period: a "YYYY-MM" month, or ALL for every month at once.
const ALL = "all";
let period = currentMonth;
// Budgets, savings goals and the tracker are monthly, so with ALL selected they show the current month.
const focusMonth = () => period === ALL ? currentMonth : period;
const monthLong = new Intl.DateTimeFormat("en-US", { month: "long" });
monthSelect.append(...Array.from({ length: 12 }, (_, index) =>
  new Option(monthLong.format(new Date(2000, index, 1)), String(index + 1).padStart(2, "0"))));

function syncPeriodControls() {
  const all = period === ALL;
  // Offer every year that has transactions, plus the current and next year.
  const shown = Number((all ? yearSelect.value : period.slice(0, 4)) || today.getFullYear());
  const years = transactions.map((item) => Number(item.date.slice(0, 4)));
  const first = Math.min(today.getFullYear(), shown, ...years);
  const last = Math.max(today.getFullYear() + 1, shown, ...years);
  yearSelect.replaceChildren(...Array.from({ length: last - first + 1 }, (_, index) =>
    new Option(String(last - index), String(last - index))));
  yearSelect.value = String(shown);
  if (!all) monthSelect.value = period.slice(5, 7);
  monthSelect.disabled = yearSelect.disabled = all;
  allToggle.setAttribute("aria-pressed", String(all));
}

function setPeriod(next) {
  period = next;
  selectedCategory = null;
  render();
}

function setTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("theme").textContent = dark ? "Light mode" : "Dark mode";
}

function report(message, persisted) {
  $("notice").textContent = persisted ? message : message + " Browser storage is unavailable. This change lasts until you close or reload the page.";
}

setTheme(read("theme", "dark"));
$("theme").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  if (!write("theme", theme)) report("Theme changed.", false);
});

function updateCategories() {
  $("category").replaceChildren(...categories[$("type").value].map((name) => new Option(name, name)));
}

$("type").addEventListener("change", updateCategories);
$("add").addEventListener("click", () => {
  form.reset();
  form.elements.description.setCustomValidity("");
  form.elements.date.value = period === ALL || period === currentMonth ? localDate(today) : period + "-01";
  updateCategories();
  dialog.showModal();
});
$("cancel").addEventListener("click", () => dialog.close());
form.elements.description.addEventListener("input", () => form.elements.description.setCustomValidity(""));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const description = data.get("description").trim();
  if (!description) {
    form.elements.description.setCustomValidity("Enter a description.");
    form.elements.description.reportValidity();
    return;
  }
  const date = data.get("date");
  transactions.push({
    description, date, category: data.get("category"), type: data.get("type"),
    cents: Math.round(Number(data.get("amount")) * 100)
  });
  // Jump to the new transaction's month, unless the user is viewing all months.
  if (period !== ALL) period = date.slice(0, 7);
  $("filter").value = "all";
  selectedCategory = null;
  dialog.close();
  render();
  report("Transaction added." + budgetWarning(transactions[transactions.length - 1]), write("transactions", transactions));
});

function categorySpend(items, name) {
  return items.reduce((sum, item) => sum + (item.type === "expense" && item.category === name ? item.cents : 0), 0);
}

function budgetStatus(spent, limit) {
  if (!limit) return "unset";
  if (spent > limit) return "over";
  return spent >= limit * nearLimit ? "near" : "ok";
}

function budgetWarning({ type, category, date }) {
  const limit = budgets[category];
  if (type !== "expense" || !limit) return "";
  const spent = categorySpend(monthlyTransactions(date.slice(0, 7)), category);
  const status = budgetStatus(spent, limit);
  if (status === "over") return " Warning: " + category + " is now " + money(spent - limit) + " over its monthly budget.";
  if (status === "near") return " " + category + " has used " + Math.floor(spent / limit * 100) + "% of its monthly budget.";
  return "";
}

function openBudgets(focusName) {
  $("budget-fields").replaceChildren(...categories.expense.map((name) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "number", name, min: "0.01", max: "100000000", step: "0.01", placeholder: "No limit" });
    input.value = budgets[name] ? budgets[name] / 100 : "";
    label.append(name + " ($)", input);
    return label;
  }));
  budgetDialog.showModal();
  if (focusName) budgetForm.elements[focusName].focus();
}

$("edit-budgets").addEventListener("click", () => openBudgets());
$("budget-cancel").addEventListener("click", () => budgetDialog.close());
budgetForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const next = {};
  for (const name of categories.expense) {
    const value = budgetForm.elements[name].value;
    if (value !== "") next[name] = Math.round(Number(value) * 100);
  }
  budgets = next;
  budgetDialog.close();
  render();
  report("Budget limits updated.", write("budgets", budgets));
});

$("goal-form").addEventListener("submit", (event) => {
  event.preventDefault();
  goals[focusMonth()] = Math.round(Number($("goal").value) * 100);
  render();
  report("Savings goal updated.", write("goals", goals));
});

const pickedMonth = () => yearSelect.value + "-" + monthSelect.value;
monthSelect.addEventListener("change", () => setPeriod(pickedMonth()));
yearSelect.addEventListener("change", () => setPeriod(pickedMonth()));
// Turning "All months" off returns to the month still shown in the selects.
allToggle.addEventListener("click", () => setPeriod(period === ALL ? pickedMonth() : ALL));
$("filter").addEventListener("change", () => renderTransactions(periodTransactions()));

function csvField(value) {
  let text = String(value);
  // Keep spreadsheet apps from treating text such as "=SUM(...)" as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function transactionsCsv(items) {
  const header = ["Date", "Description", "Category", "Type", "Amount (USD)"];
  const lines = items.slice().sort((a, b) => a.date.localeCompare(b.date)).map((item) => [
    item.date, item.description, item.category, item.type === "income" ? "Income" : "Expense",
    (item.type === "income" ? "" : "-") + (item.cents / 100).toFixed(2)
  ]);
  // Amounts are numbers we format, so they skip the formula guard in csvField.
  return [header, ...lines].map((cells) => cells.map((cell, index) =>
    index === 4 ? cell : csvField(cell)).join(",")).join("\r\n") + "\r\n";
}

$("export").addEventListener("click", () => {
  if (!transactions.length) {
    report("There are no transactions to export.", true);
    return;
  }
  // The byte order mark lets Excel read the file as UTF-8.
  const blob = new Blob(["﻿" + transactionsCsv(transactions)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "transactions-" + localDate(new Date()) + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  report("Exported " + transactions.length + (transactions.length === 1 ? " transaction" : " transactions") + " to CSV.", true);
});

function monthlyTransactions(month) {
  return transactions.filter((item) => item.date.startsWith(month + "-"));
}

function periodTransactions() {
  return period === ALL ? transactions : monthlyTransactions(period);
}

function sumType(items, type) {
  return items.reduce((sum, item) => sum + (item.type === type ? item.cents : 0), 0);
}

function monthOffset(month, offset) {
  const [year, index] = month.split("-").map(Number);
  return localDate(new Date(year, index - 1 + offset, 1)).slice(0, 7);
}

function summarize(month) {
  const items = monthlyTransactions(month);
  const income = sumType(items, "income");
  const expenses = sumType(items, "expense");
  const saved = income - expenses;
  const goal = goals[month] ?? defaultGoal;
  return { month, items, income, expenses, saved, goal, met: saved >= goal };
}

function renderGoalProgress({ month, saved, goal, met }) {
  const [year, index] = month.split("-").map(Number);
  const daysInMonth = new Date(year, index, 0).getDate();
  const remaining = Math.max(0, goal - saved);
  let status;
  let daysLeft;
  if (month < currentMonth) {
    daysLeft = 0;
    status = met ? "met" : "missed";
  } else if (month > currentMonth) {
    daysLeft = daysInMonth;
    status = met ? "met" : "upcoming";
  } else {
    daysLeft = daysInMonth - today.getDate() + 1;
    const expected = goal * (today.getDate() / daysInMonth);
    status = met ? "met" : saved >= expected ? "on-track" : "behind";
  }
  const labels = { met: "Goal reached", missed: "Missed", upcoming: "Upcoming", "on-track": "On track", behind: "Behind pace" };
  const badge = $("goal-badge");
  badge.className = "badge " + status;
  badge.textContent = labels[status];
  $("goal-remaining").textContent = met ? "Goal reached" : money(remaining);
  $("goal-pace").textContent = met ? "—" : daysLeft ? money(Math.ceil(remaining / daysLeft)) : "Month ended";
}

function renderTracker(selected) {
  const months = [5, 4, 3, 2, 1, 0].map((back) => summarize(monthOffset(selected.month, -back)));
  const scale = Math.max(1, ...months.flatMap((entry) => [entry.saved, entry.goal])) * 1.1;
  const list = $("goal-history");
  list.replaceChildren();
  for (const entry of months) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = entry.met ? "met" : "";
    if (entry.month === period) button.setAttribute("aria-current", "true");
    const name = monthName.format(new Date(entry.month + "-01T00:00:00"));
    button.setAttribute("aria-label", name + ": saved " + money(entry.saved) + " of " + money(entry.goal) +
      " goal, " + (entry.met ? "goal met" : "below goal"));
    const bar = document.createElement("span");
    bar.className = "bar";
    const fill = document.createElement("span");
    fill.className = "fill";
    fill.style.height = Math.max(0, entry.saved) / scale * 100 + "%";
    const line = document.createElement("span");
    line.className = "goal-line";
    line.style.bottom = entry.goal / scale * 100 + "%";
    bar.append(fill, line);
    const label = document.createElement("small");
    label.className = "month";
    label.textContent = shortMonth.format(new Date(entry.month + "-01T00:00:00"));
    const amount = document.createElement("small");
    amount.textContent = money(entry.saved);
    button.append(bar, label, amount);
    button.addEventListener("click", () => {
      setPeriod(entry.month);
      list.querySelector("[aria-current=true]").focus();
    });
    item.append(button);
    list.append(item);
  }
  let streak = 0;
  for (let month = selected.month; streak < 120 && summarize(month).met; month = monthOffset(month, -1)) streak++;
  $("goals-met").textContent = months.filter((entry) => entry.met).length + " of 6";
  $("goal-streak").textContent = streak + (streak === 1 ? " month" : " months");
  $("six-saved").textContent = money(months.reduce((sum, entry) => sum + entry.saved, 0));
}

function renderSpending(items, expenses) {
  const totals = categories.expense.map((name, index) => ({
    name, color: colors[index], cents: categorySpend(items, name)
  })).filter((entry) => entry.cents > 0);
  const selected = totals.find((entry) => entry.name === selectedCategory);
  let start = 0;
  const segments = totals.map((entry) => {
    const end = start + entry.cents / expenses * 100;
    const color = selected && selected !== entry ? "var(--line)" : entry.color;
    const segment = color + " " + start + "% " + end + "%";
    start = end;
    return segment;
  });
  $("donut").style.background = segments.length ? "conic-gradient(" + segments.join(",") + ")" : "var(--line)";
  $("donut-label").textContent = selected ? selected.name : "Total spending";
  $("donut-value").textContent = money(selected ? selected.cents : expenses);
  const legend = $("legend");
  legend.replaceChildren();
  if (!totals.length) legend.textContent = period === ALL ? "No expenses yet." : "No expenses this month.";
  totals.forEach((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(entry === selected));
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = entry.color;
    const share = document.createElement("b");
    share.textContent = Math.round(entry.cents / expenses * 100) + "%";
    button.append(swatch, entry.name);
    // Limits are monthly, so an all-months total is not compared against them.
    if (period !== ALL && budgetStatus(entry.cents, budgets[entry.name]) === "over") {
      const flag = document.createElement("span");
      flag.className = "flag";
      flag.textContent = "Over budget";
      button.append(flag);
    }
    button.append(share);
    button.addEventListener("click", () => {
      selectedCategory = entry === selected ? null : entry.name;
      renderSpending(items, expenses);
      legend.children[totals.indexOf(entry)].focus();
    });
    legend.append(button);
  });
}

function renderBudgets(items, month) {
  const rows = categories.expense.map((name, index) => {
    const spent = categorySpend(items, name);
    const limit = budgets[name] || 0;
    return { name, color: colors[index], spent, limit, status: budgetStatus(spent, limit) };
  });
  const limited = rows.filter((row) => row.limit);
  const total = limited.reduce((sum, row) => sum + row.limit, 0);
  const spent = limited.reduce((sum, row) => sum + row.spent, 0);
  const over = rows.filter((row) => row.status === "over");
  const near = rows.filter((row) => row.status === "near");
  const plural = (count) => count + (count === 1 ? " category" : " categories");

  $("budget-total").textContent = limited.length ? money(total) : "No limits set";
  $("budget-spent").textContent = money(spent);
  $("budget-left-label").textContent = spent > total ? "Over budget" : "Left to spend";
  $("budget-left").textContent = money(Math.abs(total - spent));
  $("budget-left").className = spent > total ? "negative" : "";

  const note = $("expenses-note");
  const flagged = period !== ALL && over.length;
  note.textContent = flagged ? "⚠ " + plural(over.length) + " over budget" : "Money spent";
  note.className = flagged ? "negative" : "";

  const alert = $("budget-alert");
  const monthLabel = monthName.format(new Date(month + "-01T00:00:00"));
  alert.hidden = !over.length && !near.length;
  alert.className = "budget-alert" + (over.length ? "" : " near");
  alert.textContent = over.length
    ? "Over budget in " + plural(over.length) + " for " + monthLabel + ": " +
      over.map((row) => row.name + " by " + money(row.spent - row.limit)).join(", ") + "."
    : "Close to the limit in " + plural(near.length) + ": " +
      near.map((row) => row.name + " (" + Math.floor(row.spent / row.limit * 100) + "%)").join(", ") + ".";

  const list = $("budget-list");
  list.replaceChildren(...rows.map((row) => {
    const item = document.createElement("li");
    item.className = "budget-row " + row.status;
    const head = document.createElement("div");
    head.className = "budget-head";
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = row.color;
    const name = document.createElement("strong");
    name.textContent = row.name;
    const tag = document.createElement("span");
    tag.className = "budget-tag";
    tag.textContent = { unset: "No limit", ok: "On budget", near: "Near limit", over: "Over budget" }[row.status];
    head.append(swatch, name, tag);
    item.append(head);
    const detail = document.createElement("small");
    if (row.limit) {
      const percent = Math.floor(row.spent / row.limit * 100);
      const meter = document.createElement("div");
      meter.className = "meter";
      meter.setAttribute("aria-hidden", "true");
      const fill = document.createElement("span");
      fill.style.width = Math.min(100, percent) + "%";
      meter.append(fill);
      detail.textContent = money(row.spent) + " of " + money(row.limit) + " · " + percent + "% · " +
        (row.status === "over" ? money(row.spent - row.limit) + " over" : money(row.limit - row.spent) + " left");
      item.append(meter, detail);
    } else {
      detail.textContent = money(row.spent) + " spent";
      const set = document.createElement("button");
      set.type = "button";
      set.className = "secondary set-limit";
      set.textContent = "Set limit";
      set.setAttribute("aria-label", "Set a limit for " + row.name);
      set.addEventListener("click", () => openBudgets(row.name));
      item.append(detail, set);
    }
    return item;
  }));
}

function renderTransactions(items) {
  const filter = $("filter").value;
  const rows = $("rows");
  rows.replaceChildren();
  for (const item of items.slice().reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    if (filter !== "all" && item.type !== filter) continue;
    const row = rows.insertRow();
    row.insertCell().textContent = item.description;
    row.insertCell().textContent = item.category;
    row.insertCell().textContent = (period === ALL ? fullDateName : dateName).format(new Date(item.date + "T00:00:00"));
    const amount = row.insertCell();
    const incoming = item.type === "income";
    amount.className = incoming ? "positive" : "negative";
    amount.textContent = (incoming ? "+" : "−") + money(item.cents);
  }
  if (!rows.rows.length) {
    const cell = rows.insertRow().insertCell();
    cell.colSpan = 4;
    cell.textContent = period === ALL ? "No matching transactions." : "No matching transactions this month.";
  }
}

function render() {
  const all = period === ALL;
  syncPeriodControls();
  const summary = summarize(focusMonth());
  const { saved, goal } = summary;
  const items = periodTransactions();
  const expenses = sumType(items, "expense");
  const focusName = monthName.format(new Date(summary.month + "-01T00:00:00"));
  const percent = Math.max(0, Math.floor(saved / goal * 100));
  $("balance").textContent = money(transactions.reduce((sum, item) =>
    sum + (item.type === "income" ? item.cents : -item.cents), 0));
  $("income-label").textContent = all ? "↙ Total income" : "↙ Monthly income";
  $("expenses-label").textContent = all ? "↗ Total expenses" : "↗ Monthly expenses";
  $("income").textContent = money(sumType(items, "income"));
  $("expenses").textContent = money(expenses);
  $("savings-note").textContent = all
    ? "Income minus expenses for " + focusName + ". Pick a month to see another."
    : "Income minus expenses for the selected month.";
  $("budgets-note").textContent = all
    ? "Spending limits for each category, shown for " + focusName + ". They apply to every month."
    : "Spending limits for each category. They apply to every month.";
  $("saved").textContent = money(saved);
  $("goal").value = goal / 100;
  $("goal-status").textContent = percent + "% of " + money(goal) + " saved";
  $("progress").value = Math.min(100, percent);
  $("history-month").textContent = all ? "All months" : focusName;
  renderGoalProgress(summary);
  renderTracker(summary);
  renderSpending(items, expenses);
  renderBudgets(summary.items, summary.month);
  renderTransactions(items);
}

render();
