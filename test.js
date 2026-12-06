const test = require("node:test");
const assert = require("node:assert");
const { ACTIONS, fillTemplate, createEngine } = require("./flow.js");

const PERSON = { name: "Mira", email: "mira@example.com" };

// A repeatable random number generator, so a failing test fails the same way every time.
function random(seed) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

// Runs everything in the queue, moving a pretend clock forward as needed.
function drain(engine) {
  const events = [];
  let now = 0;
  while (engine.queue.length > 0) {
    now = Math.max(now, Math.min(...engine.queue.map((job) => job.readyAt)));
    events.push({ at: now, ...engine.tick(now) });
  }
  return events;
}

test("templates are filled from the run's data", () => {
  assert.strictEqual(fillTemplate("Hi {{trigger.name}}", { trigger: PERSON }), "Hi Mira");
  assert.throws(() => fillTemplate("{{trigger.age}}", { trigger: PERSON }), /trigger.age/);
});

test("steps run in order and pass their result along", () => {
  const engine = createEngine({ steps: ["shout", "summary"] });
  engine.trigger(PERSON);
  drain(engine);
  assert.deepStrictEqual(engine.outbox.map((m) => m.text), ["Latest result: MIRA"]);
  assert.strictEqual(engine.runs.get(1).status, "done");
});

test("a summary placed first still has something to say", () => {
  const engine = createEngine({ steps: ["summary"] });
  engine.trigger(PERSON);
  drain(engine);
  assert.strictEqual(engine.outbox[0].text, "Latest result: a new signup");
});

test("a failing step waits twice as long before each retry, then gives up", () => {
  const engine = createEngine({ steps: ["welcome"], failureRate: 1 });
  engine.trigger(PERSON);
  const events = drain(engine);
  assert.deepStrictEqual(events.map((e) => e.type), ["retry", "retry", "retry", "gave up"]);
  assert.deepStrictEqual(events.map((e) => e.at), [0, 500, 1500, 3500]);
  assert.deepStrictEqual(engine.dead, [1]);
});

test("a job is not run before it is ready", () => {
  const engine = createEngine({ steps: ["welcome"] });
  engine.trigger(PERSON, 1000);
  assert.strictEqual(engine.tick(999), null);
  assert.strictEqual(engine.tick(1000).type, "finished");
});

test("a job delivered twice only sends one message", () => {
  const engine = createEngine({ steps: ["welcome", "notify"], duplicateRate: 1 });
  engine.trigger(PERSON);
  const events = drain(engine);
  assert.strictEqual(events.filter((e) => e.type === "duplicate").length, 2);
  assert.strictEqual(engine.outbox.length, 2);
});

test("trying again continues from the step that failed", () => {
  const engine = createEngine({ steps: ["welcome", "notify"] });
  engine.trigger(PERSON);
  engine.tick(0);
  engine.failureRate = 1;
  drain(engine);
  engine.failureRate = 0;
  assert.strictEqual(engine.replay(1), true);
  drain(engine);
  assert.deepStrictEqual(engine.outbox.map((m) => m.step), [0, 1]);
  assert.strictEqual(engine.replay(1), false);
});

test("changing the workflow does not change runs already started", () => {
  const steps = ["welcome"];
  const engine = createEngine({ steps });
  engine.trigger(PERSON);
  steps.push("notify");
  drain(engine);
  assert.strictEqual(engine.outbox.length, 1);
});

test("1,000 runs on an unreliable service never send a message twice", () => {
  const steps = Object.keys(ACTIONS);
  const engine = createEngine({ steps, random: random(9), failureRate: 0.4, duplicateRate: 0.3 });
  for (let i = 0; i < 1000; i++) engine.trigger(PERSON);
  drain(engine);

  const sent = engine.outbox.map((m) => `${m.runId}:${m.step}`);
  assert.strictEqual(new Set(sent).size, sent.length);
  const runs = [...engine.runs.values()];
  assert.ok(runs.every((run) => run.status === "done" || run.status === "failed"));
  assert.ok(engine.dead.length > 0);
  for (const run of runs) {
    const expected = run.steps.slice(0, run.done).filter((step) => ACTIONS[step].sends).length;
    assert.strictEqual(engine.outbox.filter((m) => m.runId === run.id).length, expected);
  }
});
