// Connects the page to the workflow engine in flow.js.

const $ = (id) => document.getElementById(id);
const engine = createEngine({ steps: ["welcome", "shout", "summary"], baseDelay: 800 });
const rows = new Map(); // one list item per run, updated in place so its button stays clickable

function make(tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function addLine(list, text, className) {
  $(list).prepend(make("li", text, className));
  while ($(list).children.length > 12) $(list).lastChild.remove();
}

function renderSteps() {
  $("steps").replaceChildren(...engine.steps.map((step, i) => {
    const item = make("li", "");
    const remove = make("button", "Remove", "ghost small");
    remove.type = "button";
    remove.addEventListener("click", () => {
      engine.steps.splice(i, 1);
      renderSteps();
    });
    item.append(make("span", ACTIONS[step].label), remove);
    return item;
  }));
}

function createRow(run) {
  const item = make("li", "");
  const retry = make("button", "Try again", "small");
  retry.type = "button";
  retry.addEventListener("click", () => {
    engine.replay(run.id, performance.now());
    renderRuns();
  });
  const chips = run.steps.map((step) => make("span", ACTIONS[step].label, "chip"));
  item.append(make("b", `#${run.id} ${run.data.trigger.name}`), ...chips, retry);
  $("runs").prepend(item);
  return { item, chips, retry };
}

function renderRuns() {
  for (const run of engine.runs.values()) {
    if (!rows.has(run.id)) rows.set(run.id, createRow(run));
    const { chips, retry } = rows.get(run.id);
    chips.forEach((chip, i) => {
      const state = i < run.done ? "done" : i > run.done ? "" : run.status === "failed" ? "failed" : "current";
      chip.className = `chip ${state}`;
    });
    retry.hidden = run.status !== "failed";
  }
  // Keep the list short: drop the oldest finished runs first.
  for (const [id, row] of rows) {
    if (rows.size <= 8) break;
    if (engine.runs.get(id).status === "done") {
      row.item.remove();
      rows.delete(id);
      engine.runs.delete(id);
    }
  }
}

function describe(event) {
  const where = `Run #${event.runId}, step ${event.step + 1}`;
  if (event.type === "retry") return `${where} failed. Trying again in ${event.wait / 1000} s.`;
  if (event.type === "gave up") return `${where} failed ${event.attempt} times. Gave up.`;
  if (event.type === "duplicate") return `${where} arrived twice. Ignored the extra copy.`;
  return event.type === "finished" ? `${where} done. Run finished.` : `${where} done.`;
}

function tick() {
  const sentBefore = engine.outbox.length;
  const event = engine.tick(performance.now());
  if (!event) return;
  addLine("log", describe(event), event.type.replace(" ", "-"));
  for (const message of engine.outbox.slice(sentBefore)) addLine("outbox", `#${message.runId}: ${message.text}`);
  renderRuns();
}

function send(count) {
  const person = { name: $("name").value.trim(), email: $("email").value.trim() };
  try {
    for (let i = 0; i < count; i++) engine.trigger(person, performance.now());
    $("message").textContent = count === 1 ? "Signup added to the queue." : `${count} signups added to the queue.`;
  } catch (error) {
    $("message").textContent = `${error.message}.`;
  }
  renderRuns();
}

function readSliders() {
  engine.failureRate = Number($("failure").value) / 100;
  engine.duplicateRate = Number($("duplicate").value) / 100;
  $("failure-value").textContent = `${$("failure").value}%`;
  $("duplicate-value").textContent = `${$("duplicate").value}%`;
}

for (const [key, action] of Object.entries(ACTIONS)) $("kind").add(new Option(action.label, key));
$("add").addEventListener("click", () => {
  if (engine.steps.length >= 6) {
    $("message").textContent = "Six steps is the most for one workflow.";
    return;
  }
  engine.steps.push($("kind").value);
  renderSteps();
});
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  send(1);
});
$("burst").addEventListener("click", () => { if ($("form").reportValidity()) send(5); });
["failure", "duplicate"].forEach((id) => $(id).addEventListener("input", readSliders));

readSliders();
renderSteps();
send(1);
setInterval(tick, 350);
