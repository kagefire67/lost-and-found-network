// Staff page: talks to this desk's own /api/staff/* routes with the staff password.
// Everything is shown with textContent, never as HTML, so data cannot inject markup.
const KEY = "desk-staff-token";
const $ = (sel) => document.querySelector(sel);
let token = "";
try { token = sessionStorage.getItem(KEY) || ""; } catch { /* storage blocked */ }

async function api(path, body) {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) throw new Error("signin");
  return response.json();
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function questionRow(n) {
  const row = el("div", undefined, "q-row");
  const make = (id, label, placeholder, required) => {
    const p = el("p");
    const lab = el("label", label);
    lab.htmlFor = id;
    const input = el("input");
    Object.assign(input, { id, placeholder, required });
    p.append(lab, input);
    return p;
  };
  row.append(
    make(`q${n}-en`, `Question ${n}`, n === 1 ? "Name one card inside it" : n === 2 ? "Any mark or engraving?" : "Optional", n <= 2),
    make(`q${n}-ar`, `Question ${n} in Arabic (optional)`, "", false),
    make(`q${n}-answers`, "Accepted answers (|-separated)", n === 1 ? "gym card|gym membership" : "", n <= 2),
  );
  return row;
}

async function refresh() {
  const [alerts, items] = await Promise.all([api("/api/staff/alerts"), api("/api/staff/items")]);
  const list = $("#alerts");
  list.replaceChildren();
  if (!alerts.alerts.length) list.append(el("li", "No alerts."));
  for (const a of alerts.alerts) {
    list.append(el("li", `${new Date(a.at).toLocaleString()} · ${a.item_id} locked after ${a.failures} wrong answers. ${a.note}`, "alert"));
  }
  const body = $("#items tbody");
  body.replaceChildren();
  for (const item of items.items) {
    const tr = el("tr");
    for (const v of [item.item_id, item.category, item.colour, item.found_on, item.area, item.status]) tr.append(el("td", v));
    const cell = el("td");
    if (item.status === "locked") {
      const unlock = el("button", "Unlock");
      unlock.type = "button";
      unlock.addEventListener("click", async () => {
        if (!confirm(`Unlock ${item.item_id}? Do this only after checking the owner in person.`)) return;
        await api("/api/staff/unlock", { item_id: item.item_id });
        refresh();
      });
      cell.append(unlock);
    }
    tr.append(cell);
    body.append(tr);
  }
}

async function start() {
  try {
    await refresh();
    $("#signin").hidden = true;
    $("#staff-app").hidden = false;
  } catch (error) {
    $("#signin-status").textContent = error.message === "signin" && token ? "Wrong password." : "";
  }
}

$("#signin").addEventListener("submit", (event) => {
  event.preventDefault();
  token = $("#staff-token").value;
  try { sessionStorage.setItem(KEY, token); } catch { /* storage blocked */ }
  start();
});

for (let n = 1; n <= 3; n += 1) $("#questions").append(questionRow(n));
$("#f-date").value = new Date().toISOString().slice(0, 10);

$("#log-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const questions = [];
  for (let n = 1; n <= 3; n += 1) {
    const en = $(`#q${n}-en`).value.trim();
    const answers = $(`#q${n}-answers`).value.trim();
    if (en && answers) questions.push({ text: { en, ar: $(`#q${n}-ar`).value.trim() }, answers: answers.split("|") });
  }
  const result = await api("/api/staff/items", {
    category: $("#f-category").value,
    colour: $("#f-colour").value,
    foundOn: $("#f-date").value,
    area: $("#f-area").value,
    questions,
  });
  $("#log-status").textContent = result.ok ? `Logged as ${result.item_id}. Its hidden details are stored only as hashes.` : result.reason;
  if (result.ok) {
    event.target.reset();
    $("#f-date").value = new Date().toISOString().slice(0, 10);
    refresh();
  }
});

$("#redeem-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = await api("/api/staff/redeem", { code: $("#r-code").value });
  const box = $("#redeem-result");
  box.replaceChildren();
  if (result.ok) {
    box.append(el("p", `Valid code for item ${result.item_id}.`, "ok"), el("p", `Name: ${result.name}`), el("p", `Phone: ${result.phone}`), el("p", result.check, "hint"));
    refresh();
  } else {
    box.append(el("p", result.reason, "bad"));
  }
  $("#r-code").value = "";
});

if (token) start();
