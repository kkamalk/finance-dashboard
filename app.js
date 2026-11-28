"use strict";

const $ = (id) => document.getElementById(id);
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const dateName = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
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
let selectedCategory = null;
const defaultGoal = 350000;
const dialog = $("dialog");
const form = $("transaction");
const monthInput = $("month");
monthInput.value = currentMonth;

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
  form.elements.date.value = monthInput.value === currentMonth ? localDate(today) : monthInput.value + "-01";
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
  monthInput.value = date.slice(0, 7);
  $("filter").value = "all";
  selectedCategory = null;
  dialog.close();
  render();
  report("Transaction added.", write("transactions", transactions));
});

$("goal-form").addEventListener("submit", (event) => {
  event.preventDefault();
  goals[monthInput.value] = Math.round(Number($("goal").value) * 100);
  render();
  report("Savings goal updated.", write("goals", goals));
});

monthInput.addEventListener("change", () => {
  if (!monthInput.value) monthInput.value = currentMonth;
  selectedCategory = null;
  render();
});
$("filter").addEventListener("change", () => renderTransactions(monthlyTransactions()));

function monthlyTransactions(month = monthInput.value) {
  return transactions.filter((item) => item.date.startsWith(month + "-"));
}

function monthOffset(month, offset) {
  const [year, index] = month.split("-").map(Number);
  return localDate(new Date(year, index - 1 + offset, 1)).slice(0, 7);
}

function summarize(month) {
  const items = monthlyTransactions(month);
  const sumType = (type) => items.reduce((sum, item) => sum + (item.type === type ? item.cents : 0), 0);
  const income = sumType("income");
  const expenses = sumType("expense");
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
    if (entry.month === selected.month) button.setAttribute("aria-current", "true");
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
      monthInput.value = entry.month;
      selectedCategory = null;
      render();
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
    name, color: colors[index],
    cents: items.filter((item) => item.type === "expense" && item.category === name)
      .reduce((sum, item) => sum + item.cents, 0)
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
  if (!totals.length) legend.textContent = "No expenses this month.";
  totals.forEach((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(entry === selected));
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = entry.color;
    const share = document.createElement("b");
    share.textContent = Math.round(entry.cents / expenses * 100) + "%";
    button.append(swatch, entry.name, share);
    button.addEventListener("click", () => {
      selectedCategory = entry === selected ? null : entry.name;
      renderSpending(items, expenses);
      legend.children[totals.indexOf(entry)].focus();
    });
    legend.append(button);
  });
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
    row.insertCell().textContent = dateName.format(new Date(item.date + "T00:00:00"));
    const amount = row.insertCell();
    const incoming = item.type === "income";
    amount.className = incoming ? "positive" : "negative";
    amount.textContent = (incoming ? "+" : "−") + money(item.cents);
  }
  if (!rows.rows.length) {
    const cell = rows.insertRow().insertCell();
    cell.colSpan = 4;
    cell.textContent = "No matching transactions this month.";
  }
}

function render() {
  const summary = summarize(monthInput.value);
  const { items, income, expenses, saved, goal } = summary;
  const percent = Math.max(0, Math.floor(saved / goal * 100));
  $("balance").textContent = money(transactions.reduce((sum, item) =>
    sum + (item.type === "income" ? item.cents : -item.cents), 0));
  $("income").textContent = money(income);
  $("expenses").textContent = money(expenses);
  $("saved").textContent = money(saved);
  $("goal").value = goal / 100;
  $("goal-status").textContent = percent + "% of " + money(goal) + " saved";
  $("progress").value = Math.min(100, percent);
  $("history-month").textContent = monthName.format(new Date(monthInput.value + "-01T00:00:00"));
  renderGoalProgress(summary);
  renderTracker(summary);
  renderSpending(items, expenses);
  renderTransactions(items);
}

render();
