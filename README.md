# macworx

Extra homework practice that kids actually want to come back to.

macworx turns practice into a game. Kids work through short assignments on a tablet and earn **Macaronis**, a currency they spend in a **rewards shop** on real-world rewards their parents set up, like ice cream or a trip. Doing a little every day builds a **streak**, and a longer streak earns bonus Macaronis.

It's built around one rule: effort earns rewards, and nothing is ever taken away. A missed answer just shows how the problem works, then they move on.

## What's in it

- **Assignments** in math, reading and spelling.
- **Macaronis** for every right answer, plus bonuses for accuracy and streaks.
- **Daily streaks** for practicing day after day.
- **A rewards shop** where Macaronis turn into real rewards.
- **A parent dashboard** to see progress, pair devices and adjust anything.
- **Works offline** on an iPad, installed from Safari to the home screen.

## Preview on an iPad-sized window

`npm run ipad` starts the dev server and opens a WebKit window at iPad size (1180×820) that updates as you save. Add `-- --portrait` (820×1180), `-- --size 744x1133` or `-- --short` (short content instead of the worst case). It needs WebKit from `npx playwright install webkit`. See [ARCHITECTURE.md](ARCHITECTURE.md).

## More

- [SPEC.md](SPEC.md): what the app does, in detail.
- [ARCHITECTURE.md](ARCHITECTURE.md): how it's built and how to run it.
- [CHANGELOG.md](CHANGELOG.md): what's changed in each release.
