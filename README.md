# Cert Exam Study Game

A study game for two certification exams that you play in short sessions on your own computer:

- **AWS Certified Generative AI Developer - Professional** (AIP-C01), about 490 questions
- **Snowflake SnowPro Core** (COF-C03), about 340 questions

It runs entirely on your machine. There's no account and nothing to install besides Python, and your progress never leaves your computer.

> This is an unofficial study aid, not affiliated with or endorsed by Amazon Web Services or Snowflake. Every question is written from the official documentation and links to the page it came from, but always check the official exam guide too.

## What you need

- A Mac, Windows or Linux computer
- **Python 3.9 or newer** (setup below)
- A desktop browser such as Chrome, Edge, Firefox or Safari

## 1. Get the game

**Easiest (no git):** on the GitHub page, click the green **Code** button, then **Download ZIP**. Unzip it somewhere you'll keep it, such as your Documents folder. Your progress is saved inside this folder, so don't delete it.

**With git:**

```
git clone https://github.com/theGribbler/exam-study-game.git
```

## 2. Start it

### Mac

1. Double-click **`start.command`** in the game folder.
2. The first time, macOS may say it can't verify the developer. Click **Done**, then open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to `start.command`. (On older macOS: right-click the file, choose **Open**, then **Open** again.)
3. If macOS offers to install the "command line developer tools", click **Install**. That's how a Mac gets Python. When it finishes, double-click `start.command` again.

The game opens in your browser at http://127.0.0.1:8765/.

If double-clicking doesn't work, open **Terminal**, type `bash ` (with a space), drag `start.command` into the window, and press Return.

### Windows

1. Install Python from https://www.python.org/downloads/. On the first installer screen, **tick "Add python.exe to PATH"**, then click **Install Now**.
2. Double-click **`start.bat`** in the game folder.
3. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.

The game opens in your browser at http://127.0.0.1:8765/. A minimized window called **Exam game helper** appears on the taskbar. Leave it open while you play.

### Linux

Run `bash start.command` from the game folder. It needs `python3`, which most distributions include.

### Stopping it

- **Windows:** close the **Exam game helper** window.
- **Mac / Linux:** run `pkill -f server/serve.py` in Terminal, or just leave it running. It uses almost nothing and only your own computer can reach it.

## 3. How to play

The home screen has one block per exam. Click **Start 5 minutes** for the exam you want (or press **1** for AWS, **2** for SnowPro).

- **Sessions are 5 minutes.** Each one mixes review of what you've seen with a few new topics. The game uses spaced repetition, so topics you miss come back sooner and topics you know come back less often.
- **Four kinds of rounds:**
  - **Architecture Gap**: pick the missing piece of a design.
  - **Distractor Strike**: cross out two wrong answers, say why each is wrong, then answer.
  - **Service Duel**: sort scenarios between two easily confused services.
  - **Pressure**: timed, exam-style questions where you also rate how sure you are.
- **New topics unlock in stages.** Once you've reached every stage, **Longer** offers a 40-question **readiness mock** timed like the real exam. The home screen then shows how ready you look to book.
- **Progress** shows how each topic is going.
- Every answer screen links to the documentation page behind the question. If a question looks wrong or unclear, **flag** it from that screen.

Each exam keeps separate progress, so you can study both.

## Your progress

- Progress is saved in the `progress` folder inside the game folder: `progress/progress.json` for AWS and `progress/snowpro/progress.json` for SnowPro. Nothing is uploaded anywhere.
- Every save also keeps a backup (`progress.json.bak`) and a dated daily copy in `progress/snapshots/`.
- Clearing your browser history or cookies doesn't affect it.
- **To start over:** stop the game, then delete the `progress` folder.

## Getting updates

- **If you downloaded the ZIP:** download the new ZIP, unzip it, and copy your old `progress` folder into the new game folder before starting it.
- **If you used git:** stop the game, run `git pull`, then start it again.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Python 3 is not installed" | Install Python (see step 2). On Windows, re-run the installer and tick **Add python.exe to PATH**. |
| "The helper did not start" | Look in `progress/helper.log` for the error. The most common cause is another program using port 8765 (see the next row). |
| Port 8765 is already in use | Pick another port. Mac/Linux: `EXAM_GAME_PORT=8790 bash start.command`. Windows (Command Prompt, in the game folder): `set EXAM_GAME_PORT=8790` then `start.bat`. |
| Blank page or "Loading..." forever | Stop the game and start it again. If that doesn't help, check `progress/helper.log`. |
| The game says progress is damaged | It stops rather than overwrite your save. Copy `progress.json.bak` over `progress.json` in the same folder, or copy a file from `progress/snapshots/`. |
| Changes don't show after an update | Stop the game, start it again, and reload the page. |

## For contributors

No build step and no third-party packages. The question format and the rules for writing questions are in [`content/CONTENT-GUIDE.md`](content/CONTENT-GUIDE.md).

Run the tests:

```
python3 -m unittest discover -s tests/server
python3 -m unittest discover -s tests/content
python3 -m unittest discover -s tests/tools
node --test tests/engine/*.test.mjs
```

The engine tests need Node.js 18 or newer. Check every question's quote against its source page (needs internet):

```
python3 tools/verify_evidence.py --track aws
python3 tools/verify_evidence.py --track snowpro
```

Snowflake's docs site scrolls back to the top after loading unless the link names a section, so SnowPro source links end in the id of the heading above their quote. After adding or changing SnowPro questions, refresh those anchors, then verify again:

```
python3 tools/add_section_anchors.py --track snowpro
```

### How it works

`start.command` / `start.bat` run a small helper (`server/serve.py`, Python standard library only). It listens only on `127.0.0.1`, serves the game from `app/` and the questions from `content/`, and saves each exam's progress to the folder named in `content/tracks.json`. It accepts requests only from the game itself, so other websites open in your browser can't read or change your progress. If the game is open in two tabs, the older tab's save is rejected and it reloads the newer progress.
