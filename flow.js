// A tiny workflow engine: one trigger, then steps that run in order from a queue.
// Nothing here touches the page or the real internet, so it can be tested in Node.js.

// The kinds of step. Each takes the filled-in text and returns what later steps can use.
const ACTIONS = {
  welcome: { label: "Write a welcome email", template: "Hi {{trigger.name}}, welcome aboard!", sends: true },
  notify: { label: "Post a team message", template: "New signup: {{trigger.email}}", sends: true },
  shout: { label: "Make the name uppercase", template: "{{trigger.name}}", run: (text) => text.toUpperCase() },
  summary: { label: "Send a summary", template: "Latest result: {{previous}}", sends: true },
};

// Replaces {{some.value}} with the matching value from the run's data.
function fillTemplate(template, data) {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const value = path.split(".").reduce((object, key) => object?.[key], data);
    if (value === undefined) throw new Error(`Nothing called "${path}"`);
    return String(value);
  });
}

function createEngine({ steps, random = Math.random, failureRate = 0, duplicateRate = 0, maxAttempts = 4, baseDelay = 500 }) {
  const engine = {
    steps,
    failureRate,
    duplicateRate,
    queue: [],       // jobs waiting to run
    runs: new Map(), // progress of every run, by id
    dead: [],        // runs that used up all their attempts
    outbox: [],      // messages that were "sent"
    nextId: 1,

    // Something happened (a new signup), so start a run.
    trigger(payload, now = 0) {
      if (engine.steps.length === 0) throw new Error("Add at least one step first");
      const run = { id: engine.nextId++, steps: [...engine.steps], done: 0, status: "waiting", data: { trigger: payload, previous: "a new signup" } };
      engine.runs.set(run.id, run);
      enqueue(run.id, 0, 1, now);
      return run.id;
    },

    // Runs the next job that is ready. Returns what happened, or null if nothing is ready.
    tick(now) {
      let pick = -1;
      engine.queue.forEach((job, i) => {
        if (job.readyAt <= now && (pick === -1 || job.readyAt < engine.queue[pick].readyAt)) pick = i;
      });
      if (pick === -1) return null;
      const [job] = engine.queue.splice(pick, 1);
      const run = engine.runs.get(job.runId);

      // Queues can deliver a job twice. A finished step must not run again.
      if (job.step !== run.done || run.status === "failed") return { type: "duplicate", ...job };
      if (random() < engine.duplicateRate) engine.queue.push({ ...job, readyAt: now + 1 });

      try {
        if (random() < engine.failureRate) throw new Error("The service did not answer");
        const action = ACTIONS[run.steps[job.step]];
        const text = fillTemplate(action.template, run.data);
        run.data.previous = action.run ? action.run(text) : text;
        if (action.sends) engine.outbox.push({ runId: run.id, step: job.step, text });
      } catch (error) {
        return fail(run, job, now, error.message);
      }

      run.done++;
      if (run.done === run.steps.length) {
        run.status = "done";
        return { type: "finished", ...job };
      }
      enqueue(run.id, run.done, 1, now);
      return { type: "success", ...job };
    },

    // Tries a failed run again, starting at the step that failed.
    replay(runId, now = 0) {
      const index = engine.dead.indexOf(runId);
      if (index === -1) return false;
      engine.dead.splice(index, 1);
      const run = engine.runs.get(runId);
      run.status = "waiting";
      enqueue(runId, run.done, 1, now);
      return true;
    },
  };

  function enqueue(runId, step, attempt, readyAt) {
    engine.queue.push({ runId, step, attempt, readyAt });
  }

  function fail(run, job, now, reason) {
    // A copy of this job may still be waiting. Remove it so the retry is the only one.
    engine.queue = engine.queue.filter((other) => other.runId !== run.id);
    if (job.attempt >= maxAttempts) {
      run.status = "failed";
      engine.dead.push(run.id);
      return { type: "gave up", reason, ...job };
    }
    const wait = baseDelay * 2 ** (job.attempt - 1); // 0.5 s, 1 s, 2 s...
    enqueue(run.id, job.step, job.attempt + 1, now + wait);
    return { type: "retry", reason, wait, ...job };
  }

  return engine;
}

if (typeof module !== "undefined") {
  module.exports = { ACTIONS, fillTemplate, createEngine };
}
