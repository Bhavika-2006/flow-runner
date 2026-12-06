# 🔁 Flow Runner

Build a small workflow ("when someone signs up, do these steps") and watch it cope with services that fail.

Everything runs in your browser. No messages are really sent.

**[▶ Live demo](https://bhavika-2006.github.io/flow-runner/)**

## How it stays reliable

| Problem | What the code does |
|---|---|
| A service does not answer | Tries again, waiting twice as long each time |
| It keeps failing | Stops after four tries and lets you retry later |
| The queue delivers a job twice | Remembers finished steps, so nothing is sent twice |
| A retry after partial success | Continues from the step that failed |

## Features
- Add and remove steps to change the workflow
- Sliders for how often services fail and jobs arrive twice
- Progress for each run, an activity log and a pretend outbox

## How the code is organized
- `flow.js`: the queue and workflow engine
- `app.js`: drawing and controls
- `test.js`: automated tests

## Run it
Download the files and open `index.html` in a browser.

To run the tests (requires Node.js):

```bash
node --test
```

The tests include 1,000 runs on an unreliable pretend service, checking that no message is sent twice.

## Credits
Built with help from an AI assistant (Claude).
