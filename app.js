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
const colors = ["#27876a", "#68b69a", "#d4a351", "#7964b2", "#448db2", "#ae627e"];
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

setTheme(read("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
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

function monthlyTransactions() {
  return transactions.filter((item) => item.date.startsWith(monthInput.value + "-"));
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
  const items = monthlyTransactions();
  const sumType = (type) => items.reduce((sum, item) => sum + (item.type === type ? item.cents : 0), 0);
  const income = sumType("income");
  const expenses = sumType("expense");
  const saved = income - expenses;
  const goal = goals[monthInput.value] ?? defaultGoal;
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
  renderSpending(items, expenses);
  renderTransactions(items);
}

render();
