# Changelog

## 1.156.0 (2026-12-29)

**Signed work records: proof others can check.** Off until you turn it on, in an agent's Traceability (step 6) or with `agentmgr signed on`.

- **What a record says.** For each new commit of an agent's own pull request, and its merge: who asked and for what, which agent did it and what it was allowed to do, the checks, the decisions and who merged. Each check says whether the agent or the app vouches for it.
- **Anyone can verify it.** `agentmgr signed verify` needs only your public key. It fails when the record was altered, the key isn't trusted or the pull request has newer code.
- **Nothing is sent without your click.** Records stay on your computer. Posting one to a pull request shows you the exact comment first.
- **Its limits.** A signature proves which computer wrote the record, not that an agent's own claims are true, and a program running as you could reach the key.

**Fixed**

- Learning never saw standards checks that failed.
- Posting a scorecard or Eval again could overwrite a signed record's comment.

## 1.155.0 (2026-12-28)

**Learning: what one agent's work teaches the others.** Off until you turn it on, under Quality → Learning or with `agentmgr learning on`.

- **It learns.** When an agent finishes, Agent Manager reads how the work went and proposes at most two lessons for the next agent in that repository, each with what happened that shows it.
- **It practices.** Agents redo finished tasks with the lesson and without it, in copies with no history. The original tests, which they never see, help score the results, and a model judges them without being told which side it sees. The result says how likely luck alone is.
- **It teaches, on your yes.** A lesson that did better comes to your inbox. Teach it, and later agents start with it and those at work are told.
- **On your other computers too.** Practice can use the computers of your hub that allow `"practice"` in their hub settings. The hub and those computers need this version.
- **Within limits you set.** By itself: at most 20 learning calls a day and 12 practice sessions a week, only while your other agents are idle.

## 1.154.0 (2026-12-27)

- **Policies from the hub.** A hub with a plugin that sets them can say which repositories, permission modes, engines and models agents may use on the machines that joined it. Each machine checks them itself, also while the hub is offline, and tells the hub counts only. Off until an admin sets one; without one, nothing changes.
- **For plugins.** `api.machineRules` hands policies to machines, and `api.page` links a page of the plugin in the hub's top bar.

## 1.153.0 (2026-12-25)

- **Conversation.** An agent's session as messages instead of terminal text, on a phone too: what you asked, what it said, its questions and plans, and its steps folded into one line. Reply, answer prompts, attach and stop from it, and read a closed agent without resuming it. Off until you choose it, on each device.
- **Review rounds.** Findings are no longer lost when Agent Manager restarts just as they are sent to the agent, and Stop no longer sends them.
- **Releases.** When GitHub refuses the merge because it still counts a duplicate check run that was cancelled, that run is run again and the release goes on. No rule is overridden.
- **Pull request checks.** A check cancelled by a duplicate that is still going is waited for, not run again at once.

## 1.152.0 (2026-12-24)

**First use: can someone new use what your agent built?**

- **Try it as a new user**, on the page of an agent that says it is done: another agent takes a clean copy, follows the README, does the main thing it is for, and tells you whether it worked and where it got stuck. **Send to the agent** has the causes fixed. Off unless you ask; tick it in New agents (or `agentmgr add … --first-use`) to have it tried by itself when the agent is done. In a terminal: `agentmgr firstuse <agent> --run`.
- The app does not merge by itself what a new user got stuck on. You still can.
- `agentmgr look` types into fields named like `input[name="bill"]`.

## 1.151.0 (2026-12-23)

**Tell your computers apart, and an update check for office networks.**

- **Name this computer…**, in the menu at the top right: a name (Personal, Office, or your own), a color and a badge (initials, an icon or a small picture). They show in the top bar, and the name in the browser tab, on the Home Screen when you add the app there, and at the start of the alerts you set up, Slack included. Nothing shows until you name it. In a terminal: `agentmgr computer Office --color green`.
- **Check for updates** waits 15 seconds instead of 5, then asks through the `npm` command, which uses the proxy and registry you set up for npm. When it still can't check, it says why and offers a release it found earlier.

## 1.150.1 (2026-12-23)

**Two fixes: live browser tabs and scans in the side panel.**

- A live browser tab no longer fails now and then with "browser closed": the clean-up of idle browsers could close Chrome while it was still starting.
- An Aikido or Models scan in the side panel no longer stays on "Scanning…" after one lost connection: the panel looks again until the result is there.

## 1.150.0 (2026-12-23)

**Memos, docs reviews and design docs you can share, with drawn diagrams.**

- **PDF** and **Google Doc** on an agent's memo, on a docs review and on an agent's design doc. The PDF is made on your computer, by its Chrome, and opens in its own tab to save or share. The Google Doc goes in your Drive, through the Google Drive connector of your Claude account, and is private until you press Share there. Nothing is made until you press one.
- **Design docs show diagrams, not Mermaid code.** Every new task agent already writes a technical design doc by default. Agent Manager now draws its diagrams as pictures for the page the agent publishes, the PDF and the Google Doc, and names a diagram that isn't valid for the agent to fix. **Publish to Google Drive** gets the pictures as well.
- From the command line: `agentmgr memo <agent> --pdf`, `agentmgr doc-review --show <id> --pdf` and `agentmgr design-page <agent> --pdf`; `--google` instead makes a Google Doc.

Diagrams need Chrome, Chromium, Brave or Edge on the computer. A memo was tried as a real Google Doc; documents are now uploaded as files so that diagrams come through, and that has not been tried in a real Google Drive yet, so look a Google Doc over before you share it.

## 1.149.0 (2026-12-22)

**Behavior checks: does an AI product behave, run after run.** Optional, off by default.

A product that answers with a model can be right once and wrong the next time. Tick **Behavior checks** in New agents, or run `agentmgr add "your AI product" --behaviors`:

- The agent writes how the product should behave, with example inputs and what a good reply has. You agree, say which behaviors block the launch, and set how often each must hold.
- **Run** shows how many model calls it makes before anything starts. Each example runs 3 times by default (1 to 10).
- You see how often each behavior held, weakest first, with a failed reply. **Send to the agent** has the cause fixed; **Cut this** has the feature removed.
- The app does not merge the work while a launch-blocking behavior is under its bar, was not run, or was run on older code. **Turn off** lifts that.
- For an agent that has started already: `agentmgr behavior <agent> --ask`.

A pass rate over a few runs is an estimate, a model that grades replies can be wrong, and merging on GitHub yourself is not held. More in the README under "Behavior checks".

## 1.148.0 (2026-12-22)

### Memo first, then a prototype to decide on (off by default)

For a new idea: agree on what it is before anything is built, then see the smallest version that proves it. Tick **Memo first** in New agents, or run `agentmgr add "…" --prototype 4h` (`--memo` for the memo alone). With it off, nothing changes.

- **The memo.** The agent writes one page (what it is and why, who it is for, what it is not, what done looks like, the smallest proof) and builds nothing until you agree. Change any part, send it back or skip it, in the inbox or with `agentmgr memo`.
- **Checked against it.** What done looks like and what it is not become the points the review checks, so something the memo ruled out shows as **Not met**.
- **The prototype.** Only the smallest proof, by your time limit, with a demo page and a report of what works, what was cut and what was learned.
- **You decide:** **Continue**, **Change** (another round, with your note) or **Stop**, on the agent's page or with `agentmgr prototype`. Until you continue, Agent Manager opens no pull request for it and merges none.

The agent follows the waiting and the time limit as instructions; they are not locks. Tried with real agents from the memo to the decision; running out of time, stopping, and plan review together with a prototype have not been tried with a real agent yet.

### Security

- `es-toolkit`, which the diagram library brings in, is updated to 1.54.0 for a high-severity flaw in its `template` function. We found no use of that function here.

## 1.147.0 (2026-12-22)

### Rattle: code with machine-checked proofs (experimental, off by default)

[Rattle](https://github.com/anthropics/rattle) is Anthropic's Rust-like language for code written by AI: the agent writes the code, a contract that says what it must do, and a proof that it does. Turn it on in Settings or with `agentmgr rattle on`. With it off, nothing changes.

- **A language to pick.** *Rattle (experimental)* is offered in New agents, and the agent is pointed at Anthropic's own two skills. Rust stays the default for new projects.
- **A proof check before the merge.** Agent Manager builds the agent's latest commit with all proofs on and looks for ways around a proof. It does not merge the commit until it passes, or until you accept it as it is.
- **The contracts to read.** **Proofs** on the agent's page lists them, first those that promise less than before.
- **The compiler** is built once, in Docker, with `agentmgr rattle setup`. This takes hours and needs an Intel or AMD computer with 32 GB of memory for Docker. An Apple chip does not work.

**Not tried yet:** the check was tested with a stand-in for the compiler, and the start of the setup with Anthropic's real sources. A finished compiler, a real proof and a real agent working in Rattle have not been tried. Rattle itself is a research preview that Anthropic says not to use in production.

### Fixed

- **Intent files** on an agent's page stays open when the page refreshes.

## 1.146.0 (2026-12-22)

### Pick a Claude model from a list, Opus 5.6 included

- The **Model** box in New agents, an agent's Edit and Playbooks suggests the current Claude models with their list prices: Opus 5.6, Sonnet 5.6, Fable 5.2 and Haiku 5.5, then `opus`, `sonnet` and `haiku` (the latest of each in your Claude Code). Any other name can still be typed.
- The list shows for Claude Code only; Codex and local engines keep their own names. An empty box still means "as configured", and existing agents keep their model.
- The Models scan knows the prices of Opus 5.6, Sonnet 5.6 and Opus 4.5 (as of 2026-12-22).

## 1.145.0 (2026-12-21)

### Run your l2 on intent files first (optional, off by default)

With it on (tick **Run l2 on it first** beside an attached intent file in New agents, or `agentmgr intent l2 on --command <path>`), `l2 run` from Software Design Plane L2 searches architectures for the file before the agent starts:

- New agents shows its decision: the design it picked, the others it kept and what each is best at, and the ones rejected for breaking a hard constraint.
- If l2 cannot run on the file (rejected, not found, or over two minutes), its reason is shown and no agent, team or race is started from it.
- The agent that builds starts from the picked design and says why where it departs from it; l2's full record is `L2-DESIGN.md` next to its brief. The ids and the language are unchanged, and l2's simulated numbers are not evidence.
- l2 runs once per file and program.

## 1.144.0 (2026-12-21)

**Ask agents to back each fix with a check (optional, off by default).**

- "Fixed" in a reply to a review comment is the agent's word. Turn this on, and for each point it says is fixed the agent is asked to give the command it ran and its result, or to say "not checked". Where a test can show the fix, it is asked for one that fails without it.
- It covers review comments, requested changes and the findings of review rounds. Each check is also asked for in the agent's **Proof**, where you can run the commands again.
- Turn it on at the bottom of the **Land** tab, or with `agentmgr land set --back-fixes on`. It is a request to the agent: a reply without a check is not held back. Left off, nothing changes.

## 1.143.1 (2026-12-21)

**Fixed: the text size in split screen could stop short of the one you chose.**

- With one session open in two terminals side by side, going back to one just as the other resized could leave it scaling its text to fit, so a larger text size from the menu showed smaller than chosen (13.4 instead of 14). The terminal you use now always takes the size you set.

## 1.143.0 (2026-12-21)

**Adapt: Agent Manager keeps up with how people work with AI agents, and asks you before anything changes.**

- Once a week, or when you press **Check now**, it looks for what is new in working with AI agents, compares it with what Agent Manager already does, and suggests at most three things worth your time, or nothing. It is **off until you turn it on**: ☰ → Settings → Adapt, or `agentmgr adapt on`.
- Suggestions wait in your inbox: **Build it**, **Later** (asks again in a month) or **No** (your reason is given to the next check). For something that is here already, **Got it** marks it as taken up.
- Changes to Agent Manager itself are suggested only when its repository is one of your projects. The pull request of such a change is merged only by a person, even where Autopilot merges.
- The web search is given nothing about you or your projects, and no call has both the web and the code. A check makes two calls on your Claude plan and takes a few minutes.
- **Fixed:** closing **Ask on the side** or **Design discussion** and opening it again right away could lose the new conversation, which then stayed on "Thinking it through…".

## 1.142.0 (2026-12-20)

**New projects are in Rust unless you say otherwise.**

- A project with no code yet is written in **Rust**, with or without an intent file. Name another language in the request, or pick Go or TypeScript under **Language** in New agents (`--language` for `agentmgr add`, `team start` and `backlog add`). A part that can only run in another language, such as a web page's scripts, is written in that one.
- A project that already has code keeps its language. Code without a build file, such as plain C or a static site, no longer counts as a new project.
- Backlog items keep the language you chose, also when an item is split.
- An intent's page names the language the work was really built in.
- **Fixed:** a way of thinking ticked right after New agents opened could be lost.

## 1.141.1 (2026-12-20)

**A minimal intent file to try intent files with.**

- `docs/examples/intent-minimal.yaml` describes a temperature converter with four ids. Each one can be shown on a laptop, so the work can reach the merge without you accepting anything by hand.
- The README's intent files section links to it, and it ships in the package.

## 1.141.0 (2026-12-20)

**Intent files: work judged on the ids of a Software Design Plane L2 intent.**

- **Attach an intent file** (YAML, following [Software Design Plane L2](https://github.com/jdmunta/software-design-plane-l2)) in New agents, a team or a race. It is checked as it uploads, and every problem is listed at once.
- **Language beside the file**: Rust by default, or Go or TypeScript. A project already in a language keeps it.
- **Evidence for each id**: shown, estimate only, violated or not shown. An id counts as shown only with a run in its Proof that exited 0, which you can run again.
- **The merge waits** until every required id is shown, or you accept the rest with a note. With `auto_promote: false` in the file, only you merge it.
- On the command line: `agentmgr add "…" --intent-file f.yaml --language go`, and `agentmgr intent check`, `show` and `accept`.

## 1.140.0 (2026-12-20)

**Specialists: several agents on one problem, each with a role.**

- **+ New agents → Specialists**: pick 2 to 5 roles (Security, Performance, Data, API, User experience, Reliability, Testing, Docs, or your own). They study the problem at the same time and are told not to change code.
- **One plan, yours to approve.** A lead puts what they found into one plan and says where they disagree. Nothing is built until you approve it.
- **One builder, then their checks.** The lead builds it alone and the same specialists check the result. Points they leave open are listed at the end, with **Have them fixed**.
- **A suggestion as you type**: one agent, specialists or a big task, and why. Plain rules in your browser; you choose.
- On the command line: `agentmgr team start "…" --specialists security,data`, `agentmgr team plan-ok` and `agentmgr team plan-change`.
- Fixed: refusing to skip a step no longer loses the reason a team stopped.

## 1.139.0 (2026-12-20)

- **A simpler agent page you can try.** Turn it on with **☰ → Agent page → Simple**. Full stays the default, nothing is removed, and each browser keeps its own choice.
  - At most four buttons at the top: the terminal first, then what is waiting for you (questions, a new AI review, changes to review), then Ask on the side. The other actions are under **More**, in groups.
  - The agent's results come first, then the problem, solution and checks.
  - The rest opens when you want it: get another view, write a document, change how it works, add a link or note, session and workspace.

## 1.138.1 (2026-12-20)

- **Fixed: creating an agent could fail with "No snippet named …".** New agents could send the snippets ticked last time when you pressed Create quickly. If a snippet you ticked was deleted on another device, its name is now shown and nothing is added until you press the button again.
- **Fixed: items queued in the backlog from New agents lost some of their choices.** The snippets, "Think it through" and "Measure the outcome" you tick are now kept with the item and reach its agent.

## 1.138.0 (2026-12-19)

- **Colors: five palettes for the whole page.** Switch with the palette button in the top bar, or **☰ → Colors**: Ocean, Grape, Forest, Sunset and Graphite, each in light and dark. Classic stays the default, the layout is the same, and each browser keeps its own choice.
  - The top bar, the views and the terminal bar are a deep frame around the work, and each view has an icon in its section's color.
  - Each project has a color in the agent list.
  - Status stands out: red needs you, green is working, blue is waiting. The same color is at the top of the agent's page.
- **Removed: the "new look" of 1.137.0.** A browser that had it turned on goes back to the current design.

## 1.137.0 (2026-12-19)

- **A new look you can try.** Turn it on with **☰ → Try the new look**. The current design stays the default, and **··· → Use the current design** goes back. Each browser keeps its own choice.
  - Five places (Today, Agents, Review, Projects and Results) replace the column of views. Everything else is under **···**.
  - Today opens with what needs you, as large cards you answer right there. Cards keep their order when new ones arrive, and a click just after they change does nothing, so an answer does not land on the wrong question.
  - An open session has the whole page; **Details** shows its brief, documents and actions.
  - On a phone the five places are a bar at the bottom.

## 1.136.0 (2026-12-19)

- **Remote Control comes back by itself after a network outage.** When Claude Code gives up reconnecting Remote Control ("/rc failed"), AI Agent Manager now runs `/remote-control` in that agent's session for you.
  - It types the command only when the agent is idle at an empty input box, with no question, permission prompt or menu open, and nobody has typed in it for a minute.
  - It tries at most once every 5 minutes, and 3 times an hour, per agent.
  - It leaves a session alone while Claude Code is still reconnecting, or if it was ended from another device.
  - To turn it off, set `"remoteControl": { "autoReconnect": false }` in config.json.

## 1.135.1 (2026-12-17)

- **Fix: a usage limit reset early now clears at once.** After an agent hit a usage limit, Agent Manager kept showing "at its limit" until the reset time in the limit message, even when the limit had been reset early. Now the next reading with room in every window (from a running session, or **Read now** in Usage) clears it. Agents that stopped at that limit continue straight away.

## 1.135.0 (2026-12-16)

- **Models scan: what your repo's AI costs, and what would cost less.** **Models scan** in an agent's side panel, or `agentmgr models-scan <agent>`, looks at the AI models the agent's repository uses.
  - **The models and where they're used:** LLMs, embedding models, rerankers, speech and image models, from OpenAI, Anthropic, Google, Bedrock, Cohere, Mistral, Voyage, open models and Hugging Face, each with file and line. It also lists the AI SDKs imported and the settings a model is read from.
  - **Their prices,** checked on the providers' own pricing pages, along with cheaper models of the same kind. Each price shows its source and date, and is reused for a week. A price it can't find shows as unknown, never a guess.
  - **Suggestions, call by call:** keep, switch to a cheaper model, or call it more cheaply (Batch API, prompt caching, a lower token cap). Each comes with the saving, the risk, and how to check before switching.
  - **What to do with them:** **Copy report**, **Send to agent**, or **Turn into backlog tasks**. `--list` finds the models without any price lookup or model call.

## 1.134.1 (2026-12-16)

- **Fix: Close in Ask on the side now closes the panel.** It did nothing before, on phones and computers alike, because it shared its id with the split pane's close button. A test now checks that the page doesn't use any id twice.

## 1.134.0 (2026-12-15)

- **Design discussion.** Work out a design with an AI design partner before any code is written. Tick **Discuss the design first** in New agent, open **Ask on the side → Design discussion** on any agent, or run `agentmgr side <agent> --design "…"`.
  - It reads the repository and proposes two or three options, each with how it works, trade-offs, risks and effort, plus its recommendation and the questions that would change the choice.
  - Reply in your own words and it revises the options.
  - **Settle on this** writes the agreed design as the agent's `DESIGN.md`. The options not taken appear under Decisions and risks, and those decisions reach the decision log.
  - **Build it** starts the agent on that design. An agent made to discuss first doesn't start until you say Build it.
- **Aikido security scans.** **Aikido scan** in the side panel checks the files an agent changed with [Aikido Security](https://aikido.dev): code issues (SAST), secrets and infrastructure-as-code.
  - **In the background:** the findings show in the panel, worst first, with Aikido's remediation and a message ready to **Send to agent**.
  - **In the agent's session:** the agent runs the scan, fixes what it finds and scans again.
  - **Its own Aikido server comes first.** If Aikido's MCP server is already set up for the agent (given to it, in the repo's `.mcp.json`, in Claude Code's settings, or through the Aikido plugin), that setup is used as it is. Otherwise keep a token in the vault as `AIKIDO_API_KEY`, or sign in through Aikido's link the first time.
  - From the command line: `agentmgr aikido [agent]`, with `--background` or `--session`.
- **Fix: a resumed session was closed again within seconds.** With **Close sessions idle for N hours** set in Settings, resuming an agent that had been quiet for hours (**Resume session**, or **Resume & open terminal**) closed it again within seconds, and Claude showed "exited with code 129". A session now counts as active from the moment it starts, so it gets the full idle time again.
- **Fix:** Ask on the side sent each question to the buddy twice. Each question now goes once.

## 1.133.0 (2026-12-15)

- **Ask on the side.** A new **Ask on the side** button on every agent, or `agentmgr side <agent> "…"`, opens a quick conversation with an AI buddy about what the agent is doing, while the agent keeps working. Ask why it chose an approach, what a change does, or whether there's a simpler way.
  - The buddy knows the agent's request, state, conversation so far, changes, brief, spec and plan.
  - It can read the agent's folder but changes nothing, and nothing you say reaches the agent until you send it.
- **Send to agent.** When the talk should change what the agent does, the buddy drafts a short message for it. **Message for the agent…** (`--draft`) drafts one from the whole conversation.
  - Read and edit it, then **Send to agent** (`--send`). It's typed into the session when the agent is idle.
- Each agent keeps one side conversation (the last 40 turns), including what was sent. **Clear** (`--clear`) starts over.

## 1.132.0 (2026-12-15)

- **Repo memory never fills up.** When a new learning doesn't fit in a repository's shared memory, it is added anyway.
  - The oldest learnings move to an archive next to the memory (`<repo>.archive.md`) until the memory is down to three quarters of its cap.
  - A tidy then runs by itself, at most once per repo every ten minutes. Turn it off with `"memoryTidy": false`.
- **Tidy** in the memory window, or `agentmgr memory <agent> --tidy`, shortens the memory with an AI pass: it merges duplicates and drops what's out of date or about a single task.
  - It's kept only if it comes out shorter, or the memory is left as it was.
  - Learnings added during the pass are kept.
  - Every dropped line is kept in the archive, so you can copy any back.
- **Choose the size.** `"memoryMaxKb"` in config.json sets the cap, from 4 to 128 KB (default 16 KB, about 4,000 tokens). Every agent in the repo reads the whole memory when it starts, so a bigger cap makes each agent's first prompt longer.
- The memory window now shows how full the memory is and how many learnings are in the archive.

## 1.131.0 (2026-12-15)

- **Settings opens at once, even when AI Agent Manager is busy.** Each part of Settings fills in as soon as its values arrive, instead of the whole window waiting for the slowest one. A line says what is still loading. A part can be changed only once it shows what is set now, so nothing from before is shown or overwritten.
- **Saving settings is reliable.** Save sends only what you changed, all at once, and shows that it's saving. If one part fails, the window stays open with the reason, everything else is saved, and Save tries the failed part again.
- **Fix:** reopening Settings quickly could leave it stuck, with parts never filling in and Save greyed out. The company section could also briefly show an old form that was replaced while you typed.
- **Finding out why it's slow.** `daemon.log` now notes each time the daemon was blocked for a second or more, and what it was last asked to do. When it's slow, `agentmgr doctor --profile` lists these stalls and records a few seconds of where the daemon spends its time, with the functions that take the most. The profile is saved in `~/.agentmanager/profiles/`.

## 1.130.0 (2026-12-13)

- **SSO through hub plugins.** A hub plugin can now add its own browser sign-in, such as single sign-on with your company's identity provider. Its login and callback pages are reached before anyone is signed in, the hub's login page shows its button, and it starts the hub's normal session with the person's email, name and roles. See `api.signIn` in [docs/plugins.md](docs/plugins.md).
- **Policies know who signed in.** For a browser signed in with Google or a plugin's sign-in, `hub.request` and `hub.terminal` policies and `GET /api/session` now include the person and their roles, so a plugin can give people different roles. The access token still names no one.
- **Hub container fixed.** The hub's Docker image (`hub/Dockerfile`, used on Railway) now includes every file the hub needs. Without them, a newly built hub image stopped at startup. A test keeps the image in step with the hub's code.

## 1.129.0 (2026-12-13)

- **Capture from anywhere.** You can send work to AI Agent Manager in seconds from anywhere: from the capture page (`/capture.html`, which you can add to your Home Screen), from an iPhone Share Sheet shortcut that uses a capture token, or with `agentmgr capture "…"`. Words, links, photos and files go to the backlog, start an agent now, or draft a skill. A shared Jira or GitHub link names the task after its ticket. The capture token is off until you create one, and only its sha256 is kept.
- **Bugs dashboard.** A new bugs dashboard is in the Jira window and in `agentmgr bugboard`. It shows open bugs by priority, age, status, assignee and component, and how many were created against resolved over 8 weeks. For each bug it shows the agent on it and its pull request; if there isn't one, you can choose Fix with an agent (to the backlog) or Start now. A JQL clause sets which bugs it covers, and Copy gives it as Markdown. It only reads Jira, unless you press **Make it in Jira**. That creates, or updates, a saved filter and a dashboard on your Jira site, private to you until you share them there.
- **For a company, in Settings.** The model gateway, the MCP server token and outgoing webhooks can now be set in Settings, as well as from the CLI.
- **Release notes in plans.** `agentmgr release --plan --notes <file>` now uses the notes you give.

## 1.128.0 (2026-12-12)

- **Model gateway.** You can route agents through your company's own model gateway: an Anthropic-API gateway (base URL, auth token, custom headers, model aliases), Bedrock, Vertex AI, or an OpenAI-API gateway for Codex. Set it with `agentmgr gateway set|show|off|test` or `GET/PUT /api/gateway`; agents, one-shots, MCP sessions, terminals and containers all use it, keys come from the vault and are masked in logs, and turning it off restores the previous values.
- **AI Agent Manager as an MCP server.** Other AI tools can list projects and agents, see what needs attention, start an agent, tell an agent something, or add to the backlog through MCP. It runs over stdio (`agentmgr mcp-server`) or `POST /mcp` with a bearer token made by `--new-token` (off by default, only the token's sha256 is kept), and every person-only check still applies.
- **Outgoing webhooks.** Send events to your own systems with `agentmgr webhooks` or `/api/webhooks/out*`. Payloads are signed with HMAC-SHA256 over `timestamp.body`, redacted, retried up to 3 times on network errors and 5xx, and only sent to allowed hosts; `*` leaves out `agent.message`, `mcp.run` and `agent.prompt.allowed`.
- **Attention event.** A new `agent.attention` event is sent when an agent needs you, whether Slack alerts are on or off.
- **Shareable change explanations.** Explanations of changes are now kept and shared with their code.

## 1.127.0 (2026-12-12)

- **Skills from photos and videos.** Turn photos and screen recordings into reusable skills: frames are taken from videos with ffmpeg (HEIC photos are converted too), and a read-only Claude Code drafts a skill from them, keeping real frames as reference files. From the draft you can edit it, read the pictures again, put it away, add it as a skill, give it to a running agent, or start a new agent with it. Use "From photos or a video" in Skills or `agentmgr skills learn <files...>` with `drafts`, `draft`, `keep`, `give`, `drop` and `relearn`; agents can create drafts, but only a person can edit, add, give or delete them.

## 1.126.1 (2026-12-12)

- **Secrets masked in logs.** The daemon's and hub's console output and both audit logs now hide credentials in URLs, Bearer/Basic/token headers, secret query parameters and key=value pairs, secret fields in JSON, known key formats, and any vault value once it has been set or read. The rest of each line is kept as before.
- **API errors logged.** When the API returns a 5xx error, `daemon.log` now records the method, the path (without the query string, which can hold a token), the calling agent if there is one, and the stack trace.

## 1.126.0 (2026-12-12)

- **Production readiness check.** A new Readiness page (under Plan in the sidebar, or `agentmgr readiness`) checks a project item by item against your organization's production readiness list, kept in `~/.agentmanager/readiness.md` and starting from a default of 27 items across Observability, Reliability, Security, Quality, Operations and Release. Items are checked by a read-only agent that must quote the file and line as evidence, by the app from Ops, Bugs, PRs, Runbooks or the repository, or by a person's sign-off; projects can add or skip items with a reason. The app gives the verdict (Ready, Ready with exceptions, or Not ready), sends gaps to an agent as backlog tasks, counts open items in the GA date's checklist, and lets you copy or download the report as Markdown.

## 1.125.1 (2026-12-11)

- **Renaming an agent renames its Claude session.** Renaming an agent in the app now also renames its Claude Code session, so the prompt box, `/resume` and the Remote Control session shown in the Claude apps show the new name. A running agent is renamed once it is idle, without starting a turn. A stopped agent takes the new name when it next starts. Agents open in the Claude desktop app are not renamed.

## 1.125.0 (2026-12-11)

- **Docs review.** Review a PRD, design doc or RFC, spec or runbook on its own, before anyone builds from it, by pasting it, attaching it (PDF, Word, Markdown, text, HTML), or reading it from a Google Docs or Drive link, a Confluence page or a Jira issue. You get a verdict, contradictions, findings that quote the doc with what to write instead, what's left out, questions for the author, and what works; the app checks every quote is in the doc and shows a contradiction only when both statements are in it. **Review again** says which findings are gone, new or still there, and the CLI has `agentmgr doc-review`.
- **Ways of thinking for agents.** When adding an agent you can tick Critical thinking, Systems thinking and Thinking differently to put them in its instructions, and its final summary says what they changed; `"lenses"` in config.json ticks some by default. CLI: `agentmgr add --think <lenses>`.
- **Think.** In a running agent's brief, Think reviews its work so far with those lenses in a separate one-off call, without touching the agent's session. **Send to the agent** asks it to check each suggestion against the code and to ask before changing direction. CLI: `agentmgr think <agent> [--lens …] [--send]`.
- **Google Drive links.** Google Docs and Drive links are read through the Drive connector of your Claude account, so the app holds no Google credentials, and the call may only use `get_file_metadata` and `read_file_content`.

## 1.124.0 (2026-12-10)

- **Only the tests a change touches.** Agents can now run just the test files that reach a change through imports (JS/TS, Python, Go), paths named in strings, or names, with the test command narrowed for npm/pnpm/yarn/bun, node --test, Jest, Vitest, Mocha, pytest, go test, or a `{files}` template in config. The whole suite still runs when the change reaches everything (manifests, lock files, config, CI) or no test is seen reaching it; review rounds use the narrowed command while fixing and the whole suite once before done, night watch and flaky hunts use it too, and `agentmgr tests-for [dir] [--run]` shows or runs the picked tests.
- **Check videos and flags.** `agentmgr look --video` records the page and each step as a WebM video using Chrome, with nothing to install, and `--flag <name>` looks at the page with a flag forced on and then off (by query, cookie, localStorage or header). The videos are shown in Proof, linked on the pull request and kept from cloud runs; when Chrome sends no frame a screenshot of the page stands in, and making the video is tried once more before giving up.
- **Agents and you.** A new view of merged pull requests by week, split into those by agents, by you with an AI assistant and by you by hand, with reviews and time to merge. Also available as `agentmgr productivity`; it shows no money figures.
- **Snippets.** Save text that is added under its name to new agents' requests, either ticked in New agents or added by itself for every agent you start or for some projects. Managed with `agentmgr snippets`.

## 1.123.0 (2026-12-09)

- **Big tasks across several repositories.** One big task can now span up to 5 repositories, such as a library and the app that uses it, with each task changing one of them. Each repository gets its own shared branch, check, integrator and pull request, and the pull requests link to each other; add them with `--also lib="npm test"` or **More repositories** in the dialog.
- **Big tasks on other machines when this one is full.** If you opt in (for example `--elsewhere hub,cloud --here 2`), ready tasks beyond the ones running here go to a hub machine, then to a cloud run, and their work comes back on a branch and lands with the same check. A conflict goes back to its agent, and a place that can't take a task is skipped for 10 minutes while the task waits for room here. The daemon calls the hub with `AGENTMGR_HUB_TOKEN`; the hub needs this version too, for its machines' new `push` action. Cloud workflow version 3 adds `open_pr: no` (with an older workflow, its pull request is closed when collected).
- **Open a big task as a stack of pull requests.** `big pr --stack` opens up to 5 pull requests, one per wave of landed tasks, with the top one holding the whole shared branch. When one part merges, the next moves onto the base and is brought up to date.
- **A big task's parts no longer open pull requests of their own.** Once review rounds approved a part, they pushed its branch and opened a pull request for it; the big task lands parts itself.
- **The hub forwards every action a machine allows.** Answering and dismissing waiting questions, dismissing overlaps and acknowledging AI reviews were refused by the hub; and a project added on a machine with no agents now reaches the hub at once.

## 1.122.1 (2026-12-09)

- **A network blip no longer stops a release.** A release step that fails on a network error (a timeout, a reset, or GitHub answering 502/503/504) is now tried again on the next tick, up to 3 times. Publishing is not retried, since it may have gone through.
- **The worktree survives the merge.** With gh 2.103, merging deleted the local branch and the worktree with it, so publishing found no worktree. The merge no longer asks gh to delete the branch; the branch on GitHub is deleted with git afterwards, and publishing makes the worktree again at the tag if it is missing, so Retry works too.
- **Shorter errors.** A gh error now shows what gh said, not the whole command line with the notes.
- **Better release notes drafts.** A fix to something new in the same release is folded into that feature's bullet instead of getting its own, and more of each pull request's description is read.

## 1.122.0 (2026-12-09)

- **Releases: from what merged to the registry, on one approval.** Plan → **Releases** (or `agentmgr release <project> --plan`) reads what merged into the default branch since the last version tag, and a model drafts the notes and says whether it is a major, minor or patch step; you can change the version and the notes. **Start** is your one approval; the app then opens the release pull request from a worktree of its own (the version in `package.json` and its lock, `Cargo.toml` or `pyproject.toml`, the notes on top of `CHANGELOG.md`) with your labels, waits for its checks and runs a cancelled or failed one again (twice at most), merges it, tags the merge commit, makes the GitHub release, runs your publish command (e.g. `npm publish`) and reads npm until the new version is the latest. A step that fails or needs you is in Today, with **Retry**. Agents can read releases but not plan, start or change one. This release was made with it.
- **Ops: keeping the product up.** **Ops** in the top bar (or `agentmgr ops`) runs read-only checks on schedules of their own: your deployed app's URLs every 5 minutes (down twice in a row is an incident, resolved when it answers again), CI on the default branch (a run GitHub never started is "didn't finish", not failing), Dependabot alerts, npm dependencies behind, pull requests with no activity for two weeks, new Jira issues for you and yours not moving, and review requests waiting on you and your pull requests waiting on others. New findings go to your alerts (**Ops found something**), serious ones to Today, and **Fix** puts one in its project's backlog for an agent, or by itself for an outage, failing CI or a security alert.

## 1.121.0 (2026-12-09)

- **More than one use case in one pull request.** The critics that review an agent's changes before its pull request now also list what the change does, use case by use case. When at least half of them find more than one that could be reviewed, shipped and reverted on its own (a fix and an unrelated feature, two features, a refactor the rest doesn't need), the agent's review rounds show **⚠ N use cases in one change** with each one and its files, and suggest a pull request per use case. **Split it…** opens Review changes, where **Split into a stack…** now splits by those use cases: shared groundwork first, then a part for each. The pull request's description starts with the same warning, and `agentmgr rounds <agent>` prints it. It is a warning, not a finding: it doesn't hold the pull request, and the agent isn't asked to change anything. In a real trial, an agent asked for a cart discount and an unrelated name fix was flagged by both critics with the two use cases named; one asked for the discount alone was not.

## 1.120.0 (2026-12-09)

- **Performance review: the level you aim for next.** Your inputs take **The level you aim for next** (e.g. Staff engineer, or `agentmgr my-review --next-level "<level>"`). The gaps section and the draft aim at that level instead of the top of your scale.
- **Beyond the record.** A new input lists what git and GitHub can't see: initiatives, blogs, articles, white papers, talks and presentations, and mentoring, one per line as `kind: title, date, link` (or `--beyond <file>`). Entries dated in the period appear in the review under **Beyond the record**, and their links can be cited. A kind with nothing in the period becomes a gap under **Beyond your own work**, e.g. "No blog posts, articles or white papers are recorded".
- **Gaps with suggested steps.** At the top of the review page a **To reach <level>** panel lists each gap, from the record and beyond your own work, with concrete steps drawn from your record: your busiest repository, your latest release, a roadblock you solved, a design decision you made. `agentmgr my-review --gaps` prints the same.
- **Reminders.** **Remind me** on a gap (or your own reminder, or `agentmgr my-review --remind "<text>" --on <date>`) sets a date. From 3 days before, it shows in Today under **Next level** with its steps, and Done, In a week and Gaps buttons. Open reminders are listed in the panel and in the Markdown, and `--reminder-done <id>` closes one.

## 1.119.1 (2026-12-09)

- **Performance review: examples you can edit.** Company values and the rating scale now open with an example filled in as real text, not faded placeholder text, so you can change it to yours and save. Until you save, Your inputs says "example values, not saved".
- **Performance review: actions at the top.** Write a first draft, Copy, Download and Save on this computer sit under the title, before Your inputs and the draft, instead of at the bottom of a long page. The × in the corner (or Esc) closes it.

## 1.119.0 (2026-12-09)

- **Big tasks.** One large piece of work in a project, done by many agents at once on one shared branch (Backlog → **+ Big task**, or `agentmgr big add "<request>" -p <project> --parallel 6 --check "npm test"`). A model plans it into a graph of tasks: the files each owns, what it provides to the others and which it waits for. Contracts come first, a task marked large is planned again into smaller ones, a circle of dependencies is refused, and two tasks that own the same files never run at once. Each task whose dependencies are merged gets its own agent (up to 12 at once), branched from the shared branch with the upstream agents' notes. Landing is one at a time: the shared branch is merged into the task's branch, your check runs there, then the shared branch moves forward. A conflict or failed check goes back to the same agent; after 3 failures the task is split. A merged task's session closes. When all are merged an integrator agent runs the full tests and checks the whole against the request, and a model adds tasks for anything still missing. You can review the plan before it starts, untick tasks, split or retry one, and copy a Markdown summary. Nothing is pushed until you click **Open pull request** (`agentmgr big pr`), which an agent can't. In a real trial a 3-part tool was planned into 6 tasks plus the integrator and merged in about 4 minutes, its 31 tests passing, with main untouched.
- **Skills and MCP servers for one agent.** New agent, the backlog and big tasks take skills (a `SKILL.md`, a skill's folder, or a folder of shared skills) and MCP servers (a JSON file like `.mcp.json`, or its JSON), with `--skill` and `--mcp` in the CLI. While an agent works, **More → Skills and MCP servers…** (or `agentmgr extras <agent>`) adds or removes them: a new skill is told to the agent at once, and a new MCP server loads when the session restarts, which you can do there and then (it resumes the same session). Your Claude Code servers still reach every agent; these are on top, for that agent only. MCP servers are for Claude agents; only you can attach either.
- **Performance review: skills to follow.** Your inputs take shared skills for the review (a skill file or folder someone shared, e.g. your team's review format), or `agentmgr my-review --skills <paths>`. The draft follows their structure and wording while keeping its rules on facts and references.

## 1.118.0 (2026-12-09)

- **Performance review: written for executives, with the data in the references.** The first draft (`agentmgr my-review --draft`) now describes the products and capabilities you delivered, what they do for their users and the business, and how each moved over the period, in plain words. No commit ids, file names or line counts in the text, and nothing about tests. Each claim is marked [1], [2]… and **References** at the end lists the pull requests, commits, release tags and numbers behind it; a link or commit id the record doesn't have is dropped. Under them is the record itself.
- **Aimed at the top rating.** The draft makes the case for the top level of your scale, leading with the strongest evidence and without inflating it. A new section, **To reach "<top level>"**, lists what stands between your record and that level. Each gap comes with an action that closes it, e.g. no goals recorded, no outcome measured after shipping, no committed dates, no reviews of others, short pull request descriptions. It is for you, not the form; the record-only version lists the gaps too.
- **What shipped.** Your releases are read from the tags you made, or made on a commit of yours, in the period. **Shipped** shows each repository's releases (first → last) and a month-by-month table of releases, pull requests merged, commits and lines added. Lines count shipping code only: not tests, docs, lock files or built code.
- **Beyond the code.** A section each for **Architecture and design**, **Communication**, **Collaboration and mentoring** and **Goals and impact**, or your form's own areas (**Beyond the code** in Your inputs, or `--areas <file>`). They draw on new evidence:
  - **From git:** design records (ADRs, RFCs, architecture docs), interface files, new code files and changes across parts of a repository.
  - **From GitHub:** how your pull request descriptions read, issues you opened, and your part in others' issues and pull requests.
  - **From the app:** the decisions recorded (plans reviewed, design decisions and trade-offs, questions answered), goals, project dates and whether they were met, and PRD reviews.
- **Missing GitHub data isn't read as absence.** When GitHub wasn't read, or was read with gaps, the draft says what couldn't be checked instead of concluding nothing was there.

## 1.117.0 (2026-12-08)

- **Flaky test issues.** A Flaky tests hunt can now keep a GitHub issue for each test CI shows flaky, by itself and without starting an agent (tick **Keep a GitHub issue for each test CI shows flaky**, or `agentmgr flaky-tests <project> --track`). A test whose first attempt failed in a GitHub Actions run that passed on a retry gets an issue, "Flaky test: <name>" labelled `flaky`, with the runs it failed in; each new failure is added to it and a closed one is reopened. It is closed once the test has been quiet for 14 days (`--quiet-days`, 1 to 90) over at least 10 runs of its workflow, since days alone say nothing when CI didn't run. An issue you close or reopen yourself is kept as you left it, one with the same title is reused rather than filed twice, and failures from before a quiet spell are recorded, not filed. Looked at hourly; off unless you turn it on, which an agent can't, and nothing is done while on hold. `--issues` lists them. A read-only run on this repository's real CI found 6 retried runs in 100 and 3 tests it would file.

## 1.116.1 (2026-12-08)

- **Sandbox for checks: git history.** A check in the sandbox now has the folder's git history: the copy is a repository of its own that reads the folder's git objects, mounted read-only, with its branch, tags and staged changes, so a proof command using `git log` or `git diff` works there (an agent's worktree and a shallow clone too). Only the objects are mounted; the rest of `.git`, its config with remotes and their tokens too, stays on this computer, and a commit made inside changes nothing here. An index the sandbox's git can't read (a split one) is made again from the head. About 0.15 seconds more per check.

## 1.116.0 (2026-12-06)

- **Sandbox for checks.** Off unless you turn it on (Settings → Sandbox for checks, or `agentmgr sandbox checks --on`): the checks Agent Manager starts by itself run in a throwaway Linux machine ([unkernel](https://unkernel.dev), Linux compiled to WebAssembly) instead of on your computer. By default a stack's **Check each part**, an agent's proof commands, the night watch and an outcome's read; **Test the tests** too if you tick it. The project is copied in read-only (without `.git`), links to dependency folders outside it are mounted read-only, your home folder and keychain aren't there, and the network is refused unless you list hosts it may reach (`--net registry.npmjs.org`). A sandbox that is on but can't start fails the check and says why; it never runs it on your computer instead. `agentmgr sandbox checks setup` installs unkernel (and Node 24 when this one is older) into `~/.agentmanager/sandbox`, nothing global; the first check makes the machine with the tools the project needs (git, Node, Python, Go, Rust, make) and keeps a snapshot, so later ones start in a fraction of a second. `agentmgr sandbox checks try <command>` runs one by hand. Stack results say "in the sandbox". It is 10–20 times slower for work that computes, and it keeps in careless or nosy checks, not code built to break out: for that, run the agent itself in a Docker container (`agentmgr sandbox`). In a real trial a stack's parts were checked in it (2 and 3 tests passing, a broken split caught), and a nosy test was refused the home folder, a write into the project and the network.

## 1.115.0 (2026-12-06)

- **Who started each update.** The history in About (and `agentmgr about`) now says how each Agent Manager update began: `Updated 1.114.0 → 1.115.0 by itself` (updating by itself), `from the app`, or `with agentmgr update`, failures too. A restart that updating by itself makes onto the release it installed reads "restarted by itself onto an update, once no agent was working"; About's Restart onto one installed earlier still reads "restarted by an update". An `agentmgr update` that installs in the terminal is now recorded at all. Entries from before say neither.
- **Fixes found by the full CI run:** Plan's Trend tab could break when an answer from another tab arrived after switching to it; Map and Architecture could be taken back to where they were by a refresh that answered late; the browser's Back could close nothing after a reload; and the terminal took the keyboard whenever it connected or reconnected, even from a text box or an open window. It now leaves it there.

## 1.114.0 (2026-12-06)

- **Stacks: a big change as small pull requests.** **Split into a stack…** in Review changes (`agentmgr stack <agent> --plan`): a model proposes 2 to 5 parts from the committed change (what others build on first, tests with their code), checked by the app so each changed file is in exactly one part. Move files and rename parts (`--move <file>=<n>`). **Check each part** (`--check "npm test"`) runs your command on each part with only the parts below it, in a checkout of its own; a failing part holds the stack back, and **Plan again** tells the model what failed (or **Open anyway**). **Open** builds each part as a commit with git's plumbing (the agent's folder untouched; the top must have exactly the tree of its branch), pushes them atomically to `<branch>-1`, `-2`, … and opens each pull request on the part below, every description listing the stack; **Replace** closes a pull request of the whole change with links to the parts.
  - **Merged bottom first:** no part merges before the one below, by Merge, the landing train, autopilot or Eval; **Land in order** (`--land`) puts every part on the train. Once a part merges, the next moves onto the base branch, and Update brings a part up to date on GitHub (update-branch, a merge), not in the agent's folder.
  - **Fixes from review:** what the agent commits afterwards goes to the part each file belongs to, as a new commit on that branch, by itself when the agent is idle (or **Update now**): parts own different files, so nothing is rebuilt or force-pushed and approvals on the other parts stay.
  - Compared with Graphite, GitHub's stacks, Devin and others; in a real trial an agent's discount-code change split into parser, cart and CLI, each passing its tests alone, and a later fix reached its parts as new commits.

## 1.113.0 (2026-12-06)

- **💬 Notes on a shared page.** A 🔗 Share link to an agent's page now carries a **💬 Note** button: whoever opens it points at the part they mean (or takes the whole page) and writes what should change, with their name if they like. The notes wait in your inbox on the agent (**Page notes**); **Send to the agent** types the ones you tick into its session, with where each points (the page, a CSS selector, the element's text, the screen size) and how to open it with `agentmgr look`, and **Dismiss** puts them away. Anyone with the link can write one, so nothing reaches the agent without you, and it is told they are comments from outside to weigh against its task. A link takes at most 30 notes. The button is added to the page's HTML as it passes the gate, in a shadow root the page's styles don't reach; compressed or non-UTF-8 pages and bodiless replies pass as they are. `"share": { "notes": false }` turns it off. In a real trial, two notes left through a headless Chrome on a cart page (a $NaN total, a grey checkout button) went to a real agent, which fixed both and looked at the page before and after.
- **Lessons that have had their day.** Each scorecard's verdict on a Standards lesson is kept with it, and its row shows how it has fared ("Scored in 14 changes: followed in 3, nothing to do with 10"). A lesson offers to retire when it **never comes up** (10 changes over 30 days, none touching it) or is **overruled** (scored as not followed in 3 or more changes, most of them merged anyway). **Retire** stops giving it to agents and keeps it under **Retired** to **Put back** (counted afresh); **Keep** stops the offer until its count doubles. `agentmgr standards lesson <repo> --retire|--keep|--unretire <id>`; `"standards": { "retire": { "minChecks", "minDays", "overruled" } }` or `false`.

## 1.112.1 (2026-12-05)

- **PRD review: PDF, Word and links.** A PRD (or design doc) can be a PDF or Word file, read on this computer with nothing sent anywhere: on macOS with PDFKit and `textutil`, elsewhere with `pdftotext` and `unzip` when installed (a `.docx` only); a scanned PDF says to paste its text. Or a link: a Jira issue (`ABC-123` or its link) or a Confluence page, read from your Atlassian site with the token in Settings → Jira and from that site only (a link to another host is refused). A Confluence page gives its body; a Jira issue gives the Confluence page its PRD field links to, else its description, with headings, bullets and table rows kept. `agentmgr prd-review <project> <prd.pdf | prd.docx | ABC-123 | link>`.
- **PRD review:** a PRD with no headings (the text of a PDF) has every statement counted for the lines no item checks, not only those with must or should; HTML headings keep their level.

## 1.112.0 (2026-12-05)

- **PRD review.** Under Review in the sidebar (`agentmgr prd-review <project> <prd.md> [--ref <branch>] [--design <design.md>] [--hint "where the work is"]`): a product requirements document checked against the work done, as a checklist with the evidence for each line. An agent, in a checkout of the project at the branch you name, changes nothing: it turns every statement of the PRD into an item, quoting it, and looks for each in the code, with the files, lines and tests that show it: **Met**, **Differs**, **Partial**, **Missing**, **Unclear** or **Not for code**.
  - **Inconsistencies first:** work that is there but not as the PRD expects (another threshold, metric name, receiver, order) shows what the PRD expects beside what the code does; where the PRD contradicts itself, both statements are quoted.
  - **From first principles**, beyond what the PRD lists: the requirements (measurable, testable, tied to the problem, rates with their denominator and window, failure behaviour said), the design and architecture as the code has it and against the design doc when given (one source of truth, failure modes, bounded growth, observability and security built in, reversible changes), and the implementation (edges, inputs left alone, the arithmetic right, errors not swallowed, tests of behaviour), each with its severity, its evidence and what to do.
  - **Usually expected:** what PRDs often leave unsaid for the work (metrics, logs, alerts, dashboards, error and empty states, permissions), listed apart.
  - **The app checks the agent, with no model:** every quote must be in the PRD or design doc, every piece of evidence in its file at that commit; a met or differs with none found is **Not shown**; and every line of the PRD that states something and that no item covers is listed, so a requirement passed over can't go missing quietly.
  - **Copy**, **Download .md**, **Fix the gaps** (an agent on what differs, what's missing and the design and code findings, with their PRD quotes) and **Check again** (what got better or worse since). One at a time, within its cost limit ($3 by default); started by you, not by an agent.
  - In a real trial on a monitoring page it caught the alert at 5% to Slack where the PRD says 2% to PagerDuty and the page metric under another name, the missing empty state, sort, timing metric and flag, the page computing what the design says the stats service owns, and three bugs in the code it ran (an input sorted in place, NaN at zero, a p95 off by one), each with its code found in the file.

## 1.111.0 (2026-12-05)

- **4D review.** Among each agent's documents (`agentmgr doc <agent> fluency`): how you handled a finished job, scored on Anthropic's AI Fluency framework, the four Ds by Rick Dakan and Joseph Feller. **Delegation** (was this work to hand to an agent, scoped and set up to fit), **Description** (did the request say what done looks like, how to go about it and when to ask), **Discernment** (was what came back checked before it was trusted) and **Diligence** (is what ships verified and reviewed) each get 1 to 5, with the moment in the conversation that shows it and one thing to do next time, for a total out of 20; the job's mode (automation, augmentation or agency) is named too. Then your request is shown beside the request as it could have been, with what the rewrite adds and how the run could have gone: the corrections it would have saved. **Copy** takes it, and **New agent with it** opens New agents with it in the same project. The app counts what it can first (your messages after the request and the corrections among them, the AI review, the scorecard, agreed points, pull requests) and the model scores against those. One call to the engine that writes the agent's documents. **Review every finished job this way** writes one by itself when an agent finishes (off by default; `"fluency": { "auto": true }`; set by you, not by an agent). In a real trial on a vague request with one correction, it scored the job 11/20 and its rewrite held everything the correction had to add.

## 1.110.0 (2026-12-05)

- **🎯 Flaky tests.** A button in **Bugs** and on the **Hunts** tab (`agentmgr flaky-tests <project> [folder] [-t "tests you know of"] [-c "npm test"] [--file-bugs] [--max-usd 5]`) starts an agent on its own branch that steadies tests which fail now and then. Before it starts, the app gathers what was seen failing, with no model: pull request checks that passed when Landing reran them, and GitHub Actions runs that passed on a later attempt, with the tests their first attempt failed. The agent makes each test fail on purpose (many runs, several at once, a busy computer), counts the failures, finds the cause and fixes the test to wait on the real thing; longer timeouts, retries, sleeps and skips don't count. A test that is flaky because the code has a race is not changed: the race is listed in **Bugs**, and filed as a GitHub issue when **File the races in the code it finds** is ticked. The fix goes out as a draft pull request only when nothing but tests changed, the agent's counts show failures before and none after, the project's test command passes 3 times in a row and the AI judge accepts it; otherwise the Hunts list says why. In a real trial it steadied three tests (16 failures in 100 runs before, none in 100 after), finding a shared-port clash that wasn't in the evidence.
- **Write tests:** the agent's request no longer repeats the mode in the name ("Write tests: tests: …").

## 1.109.1 (2026-12-04)

- **DOMPurify 3.5.1**, which cleans the markdown the app shows, for two advisories about its `SAFE_FOR_TEMPLATES` option. Agent Manager doesn't use that option, so it wasn't open to them; the version is now required all the same.
- **Tests:** the check that a daemon stuck shutting down exits at its limit sometimes failed on a busy CI runner. The shutdown could be asked before the stand-in agent had started listening for the hangup, so it closed at once and there was nothing to be stuck on. The test now waits for the agent to start, watches from the moment the shutdown is asked, and the limit is 4 s, under the agent's 5 s kill, so only the limit can end it. It passed 16 times out of 16 with four copies running at once on a loaded computer.

## 1.109.0 (2026-12-03)

- **🧪 Write tests.** A button in **Bugs** and on the **Hunts** tab (`agentmgr write-tests <project> [folder] [--changes] [-c "npm test"] [--file-bugs] [--max-usd 5]`) starts an agent on its own branch that measures coverage when the project can without installing anything, finds what the tests leave out (code no test reaches, edge cases, error paths) and writes tests in the project's own framework and style. It changes only test files. A new test that fails because the code is wrong is not fixed: it is taken out and the bug is listed in **Bugs** with the test as evidence, checked by the AI judge, with **Fix** and **File it** as for any bug; with **File the bugs its tests show** ticked, each confirmed one is filed as a GitHub issue. The tests go out as a draft pull request only when nothing but tests changed, the suite passes with the project's test command, and the judge finds them real; otherwise the Hunts list says why, naming the failing lines. It is a hunt mode, so it runs by hand or every night, within its cost limit. In a real trial on a small repo it wrote 27 tests, took coverage from 75.9% to 100% and its tests showed the bug planted in it.
- **Bugs:** a bug already listed is no longer listed or filed again when a later hunt words it differently; it is matched by file and line as well as by title.
- The hunt forms' checkboxes and radio buttons sit next to their labels on a phone again.

## 1.108.0 (2026-12-03)

- **Share the work, read-only.** **🔗 Share → Share the work** (`agentmgr share <agent> --work`) makes a link to one page showing what the agent was asked, its brief, its changes (files, commits and the diff) and the conversation, for a teammate or client without Agent Manager. The page is drawn again on each visit while the link lasts. It has the same secret key, time limit and **Stop** as Share, and is served by a small page server of its own, so nothing else of Agent Manager is reachable through it; the page runs no scripts. Keys, tokens and the vault's secret values are shown as "[hidden]". Work kept private can't be shared, and a link stops showing it once it is. **Post on the PR** works for it, worded "How this change was made".
- **Cloud runs check pages in a browser.** On GitHub's runner the agent can check pages it changed with `agentmgr look <url> --out …` in a headless Chrome. The screenshots come back as thumbnails in the run's window, and with **Continue here** they join the agent's own in **Proof**, marked "in the cloud". `agentmgr look --out <dir>` also works without the daemon, for CI.
- **Cloud runs ready sooner.** The workflow installs the project's dependencies (npm, pnpm, yarn, pip, Go) before the agent starts, from a cache kept between runs. A failed install doesn't stop the run; the agent and the run's window say so.
- **Update the workflow.** Projects set up with an older cloud workflow keep working; the Cloud runs window and `agentmgr cloud status` say so, and **Update the workflow** (`agentmgr cloud update <project>`) opens a pull request with the new one.
- The Share and Cloud runs windows have padding again, so their text no longer touches the border on a phone.
- **Tests:** the check that lists processes with `ps` has a larger output buffer, so a computer with many processes doesn't fail it.

## 1.107.0 (2026-12-03)

- **Notifications on your devices, privately.** **☰ → Notifications on this device → Turn on for this device**, on the phone (on an iPhone, from Agent Manager added to the home screen) or a computer. Alerts then arrive like an app's, and a tap opens the agent, also when the page is already open. Each alert is encrypted on your computer for that device alone (Web Push, RFC 8291) and signed with a key made on your computer (VAPID, RFC 8292). Apple, Google or Mozilla only carry it and can't read it, with no app, no account and no ntfy. It needs an address with a real certificate, such as your Tailscale one (`….ts.net`); the window says so on the self-signed Wi-Fi address, and how to add the app to the home screen on an iPhone in Safari. The window lists every device with **Test** and **Remove**; a device that turned them off is removed by itself. Only browsers' push services are sent to. ntfy still works as before.
- **Move to cloud.** **More → Move to cloud…** on an agent working on its own branch (`agentmgr cloud move <agent>`) hands its work to a cloud run on GitHub Actions before the computer goes off. Its changes are committed and pushed to its branch, its session closes, and the run starts from that branch, told the request, the brief so far and the end of the conversation. **Continue here** brings the run's commits back into the same agent by fast-forward and resumes it, told what the cloud agent did. It asks first when the agent is in the middle of a turn. When the push or the start fails, nothing moves and the agent carries on here. It uses the workflow you already set up for cloud runs.

## 1.106.2 (2026-12-02)

- **Restart anyway? when an agent is working.** Restarting from the app (**About → Restart**, **Restart to use …** in the top bar) or choosing **Update and restart** while an agent is in the middle of a turn (not waiting for you or stopped) now names it in the window and asks **Restart anyway**, since the restart interrupts its current step. The daemon enforces it: a restart asked without that confirmation while an agent works is refused, so one that starts working while the window is open is caught too, and the window asks again naming it. **Install now, restart later** and **Update by itself** are unchanged (the latter already waits for every agent to be idle).

## 1.106.1 (2026-12-02)

- **Icons in place of button words, for more room.** The terminal's bar shows its buttons as icons only (📎 Attach, ⌕ Find, ◫ Split, ⊞ Split screen, ⤢ Expand, ⛶ Full screen, ▶ Preview, 🎙 Talk, 🔗 Share); the words are in each tooltip and read out to screen readers. On a 1440px screen the bar no longer runs past the edge, cutting off Expand, Full screen and Hide terminal. Below 1100px wide the top bar shows ⏸, ⌕ and + for Hold, Go to and New agents, so on a phone the filter, Go to, New agents and the account menu share one row instead of two; and the terminal's bar, narrow next to the agent list on a tablet, wraps onto a second row instead of running off the side.

## 1.106.0 (2026-12-02)

- **Search agents.** One search over every agent's work, closed agents too: what each was asked, said and did in its sessions, and its task, brief, documents, pull requests, reviews and notes. **☰ → Search agents…**, or type in **Go to** (⌘K) and pick **Search every agent for "…"**; `agentmgr search <words>` in a terminal. Every word must match within one message or one part of the record, and "quotes" keep a phrase together. Results are grouped by agent, newest first, with the words marked; a click opens the agent, and a hit in a running agent's conversation opens its terminal with Find set to the words. Nothing is sent and no model is called. Transcripts are read once and kept as text, then only what was added is read: on a real history of 280 MB of sessions, the first read took under a second and each search a few milliseconds.
- **Update by itself when every agent is waiting or stopped.** A setting in **☰ → Settings → Updates** (`agentmgr update --auto on`), off by default. A new release is installed as soon as it is found while agents go on working; the restart onto it waits until no agent is working, seen twice a minute apart so the gap between two turns isn't taken for it, and the agents resume after it. **Restart to use …** in the top bar says which agent it is waiting for. A failed install is not tried again for that release.
- **Tests:** the check that a daemon stuck shutting down exits within its limit gave a busy CI runner too short a window to see it closing; the limit in that test is now 2.5 s instead of 1.5 s.

## 1.105.0 (2026-12-02)

- **Install now, restart later.** The update window has a third choice next to **Update and restart**: **Install now, restart later** (`agentmgr update --no-restart`). It installs the new version and leaves the running daemon and its agents as they are, so work in the middle goes on. The top bar then shows **Restart to use …**: the restart takes seconds when the agents are at a good point (also **About → Restart**, or `agentmgr restart`), and they resume after it. Until the restart, the daemon serves the page it started with, kept in memory, so an open page doesn't load the new version's files against the old daemon; this also covers pages loaded while an ordinary update is installing.

## 1.104.1 (2026-12-02)

- **Performance review reads your work from GitHub too.** A new input, **Your GitHub users** (the login `gh` is signed in as to start with; add a work account), next to the commit emails. For each user and email: the pull requests merged and reviewed, and your commits in every repository the agents worked on, every repository of your merged pull requests, every one you pushed to in the period, and any a commit search finds. A stale copy on this computer no longer cuts the history short, and repositories that are not on this computer count. An agent's repository on a company GitHub host is read from that host. Repositories are found first and then listed one by one with the API, a few at a time, waiting when GitHub asks to slow down. Each commit is counted once, with a local checkout's line counts when there is one.

## 1.104.0 (2026-12-02)

- **Performance review: your self review for a year, a half or a quarter.** **Work record → Performance review** (`agentmgr my-review`) drafts the sections a review form asks for: accomplishments and contributions, roadblocks and solutions, company values, strengths and development areas, and an overall rating. Your inputs are your own and kept on this computer: your company's values, its rating scale, the emails you commit with, extra folders to look in (such as `~/projects`), and whether to ask GitHub. The facts are your commits on any branch in every repository found, the pull requests you merged and reviewed, and the app's record (what was delivered, blockers and how they were solved, what held up, outcomes). It shows the record sorted into the sections; **Write a first draft** words it with one call on your own engine, each claim citing a pull request or commit, with a suggested level from your scale that you choose. Facts from another computer (a work laptop) come in as a file you export there and add here, counted once; nothing goes over the network. Private work is counted, not described. Nothing is sent.

## 1.103.1 (2026-12-01)

- **Settings opens right away.** It used to wait for a dozen requests one after another, including a Docker check that could take up to 30 seconds when Docker Desktop is installed but stopped or starting. The requests now run together, the dialog opens when the quick ones are back, and Docker and Start at login fill in after it opens ("Checking Docker…"). The Docker check gives up after 5 seconds ("Docker did not answer within 5 seconds") and its answer is kept for a minute.
- **Outcomes in the Weekly summary.** The week in one line says how many outcomes read after shipping were achieved, and a new Outcomes section lists each one, Achieved or Not achieved, with the number before and after against its target, and how many are still waiting to be read. Work that is kept private is listed without a description. A week with only outcome readings is no longer reported as having nothing recorded.

## 1.103.0 (2026-12-01)

- **Outcome proof: did the work do what it was for?** One number the work should move ("checkout errors a day"), a read-only command that prints it, and a target (`< 5`), agreed with you. It is read before the work merges and again some days after (7 by default), in a checkout of main of its own, and the result is the number against the target: **Achieved**, **Not achieved** or **Unclear**. No model decides it. Tick **Measure the outcome after it ships** in New agent (`agentmgr add --outcome`) and the agent proposes one in its spec, or set your own from **More → Measure the outcome…** (`agentmgr outcome`). A missed outcome shows in Glance under To fix.
- **Traceability:** **More → Traceability** (`agentmgr trace <agent> --full`) shows an agent's work as one chain: the request and its ticket; each point of what done means with its evidence, the changed code and tests that evidence names, its checks and its gap; the changed files no point names; the pull request; and the outcome. **Copy as Markdown** for an audit or a pull request.
- **Team bug hunts:** tick **Hunt as a team** on a hunt and pick 2 to 5 lenses (correctness and edge cases, error handling and failure paths, security and data by default; also concurrency and state, API contracts). A run starts one hunter per lens at once, each on an equal share of the cost limit. When all are done, the same bug found by several hunters becomes one finding, with the best evidence and the worst severity given, marked **found by N hunters** and listed first among bugs of its severity; the judge then checks each once. In a trial on a small repository with three planted bugs, three hunters each found all three, for $1.47 in all.
- **Fixed:** since 1.102.0, with a Browser tab open in an agent's terminal, its notes box could not take focus (a layout side effect of the terminal's Find bar).

## 1.102.1 (2026-11-30)

- **An update or restart no longer hangs on a daemon stuck shutting down:** with many agents open, an older daemon could wait forever on one that never reported closing, and the update window stayed on Restarting. Now each agent's close finishes even then, the daemon saves and exits after a minute however its shutdown is going (the log says which step was stuck), and a restart, `agentmgr shutdown` or a new daemon stops one still at it after two minutes; its agents resume. This also gets an update from an older version past a stuck shutdown, since the restart runs on the new version.
- **The update window says what the old daemon is doing** (closing agents, saving…), and after four minutes, what to run.

## 1.102.0 (2026-11-30)

- **Find in a terminal:** **Find** in the terminal's bar (⌘F in it on a Mac, Ctrl+Shift+F elsewhere; under **⋯** on a phone) searches everything the agent wrote, ignoring case. The newest match comes first, highlighted and scrolled to; **↑** or Enter goes to the ones before it, **↓** or Shift+Enter to the next, Esc closes. A line the terminal wrapped is searched as one.
- **↓ Latest:** scrolled up in a session, one tap goes back to the newest output.
- **Pinch to zoom, on a phone or tablet:** pinch the terminal to make its text larger or smaller. It is the same setting as **Terminal text** in the menu, kept on the device.

## 1.101.1 (2026-11-30)

- **Tables copied from a terminal paste as tables:** copy a table from an agent's session, a shell or a split-screen terminal (Claude Code's boxed tables, or markdown `| a | b |`) and paste it into an email or a document (Mail, Gmail, Google Docs, Word): it arrives with its rows and columns, the first row as the header. A cell wrapped over two lines is put back together. The plain text is copied as before, for a terminal or an editor; a copy without a table is unchanged.
- **The same on a phone:** **Copy** in the key bar, with **Copy all** or text selected with your finger.

## 1.101.0 (2026-11-30)

- **Answers in the agent's own words, on a phone:** when the agent waits on a question (a permission, a menu), its answers show above the reply box (**Yes**, **No**, **Esc**), with what it wants to run, instead of a bare 1–4. They go once answered.
- **A one-row terminal bar on a phone:** the agent's name, **N waiting ›**, **⋯** (the tabs, Attach and Fit) and **Hide**, so the agent's output gets a few more lines.
- **The next agent waiting, one tap away:** **N waiting ›** opens the next agent waiting for you, in the list's order, without going back to the list. A swipe across the bar goes to the next agent in the list, or the one before.

## 1.100.4 (2026-11-30)

- **One ✕ on every dialog:** Share, Cloud, Ready, Thinking and Vault showed two close marks (××) at the top. They show one now, and a test checks every close button.

## 1.100.3 (2026-11-30)

- **The keyboard stays out of the terminal's way on a phone:** tapping the terminal no longer brings up the keyboard over it, and puts it away if it is up. You write in the reply box, and the key bar has the keys. A keyboard attached to a tablet still types into the terminal.
- **Swipe down to put the keyboard away:** over the terminal, the key bar or the reply box. The terminal still scrolls with the swipe.
- **Above the keyboard:** whenever the keyboard is up, the terminal panel is the part of the screen above it, so the agent's output isn't covered.

## 1.100.2 (2026-11-30)

- **Keys to show or hide:** on a phone, **Keys** at the left of the reply box puts the key bar (Copy, Paste, Esc, arrows…) away for more of the session, and brings it back. The choice is kept on that device.

## 1.100.1 (2026-11-30)

- **Replying from a phone:** the reply box under an agent's terminal works as in Claude's app. Return starts a new line and **Send** sends (Cmd or Ctrl+Enter with a keyboard attached). While you type, the key bar and tabs step aside, the box grows to a few lines, and the panel stays above the keyboard. Its text is 16px, so iOS no longer zooms the page in when you tap it. The key bar takes two rows instead of three.
- **Unsent text kept for each agent:** what you've typed and not sent stays with that agent. Before, it stayed in the box when you opened another agent and could be sent to the wrong one.

## 1.100.0 (2026-11-30)

- **Post a preview on the pull request:** when a 🔗 Share link is live and the agent has an open pull request, **Post on the PR** (or `agentmgr share <agent> --pr`) posts the link as a comment so reviewers can try the change. It's posted only when you press it, once per pull request. When the link ends, the comment is edited to say the preview has ended.
- **Feedback (Plan → Feedback, `agentmgr feedback`):** paste user reports, choose a text, CSV or JSON export (App Store reviews, support tickets), or bring in open GitHub issues labelled `feedback`. Reports that say the same thing in different words are grouped, and a group two or more people reported is proposed with their quotes. **Add to backlog** hands it to an agent, asked to reproduce it with a failing test first; **Not now** sets it aside until more people report it.
- **Trend (Plan → Trend, `agentmgr trend`):** where each codebase is heading, week by week over 8 weeks: merged work and the share that held up, small breaks the tests caught, changes whose tests passed without them, and changes against the system design. Also the parts where agents' work most often needed fixing, files from different parts that keep changing together (from the Debt scan), and a few sentences on what moved. Test strength and drift are now recorded as each pull request merges.

## 1.99.0 (2026-11-30)

- **Tests run without the change:** Test the tests also undoes the agent's code changes, keeps its new and changed tests, and runs them. If they still pass, they don't test the change; Proof, the scorecard, the checklist and `agentmgr test-tests` say so, and **Tell the agent** asks for a test that fails without the change and passes with it. The folder is put back exactly as it was afterwards, and after a crash when Agent Manager next starts.
- **Lessons from corrections you repeat:** when you tell two or more agents of a repository much the same thing ("don't…", "always…", "use X instead"), Standards → Lessons proposes it, in your own words, for you to accept, reword or dismiss. It's read from their Claude Code sessions on this computer; messages Agent Manager sent are left out.
- **Your answers become design decisions:** System design lists what you decided for the project's agents (answers to their questions, trade-offs, decisions you added) that the design doesn't say yet. **Add to Decisions** puts one in the design's Decisions section.

## 1.98.0 (2026-11-30)

- **Share links through Tailscale Funnel:** when this computer has Tailscale with Funnel turned on, 🔗 Share makes an `https://<computer>.<tailnet>.ts.net:10000` link. Only port 10000 is used; other Funnel ports are left alone. One such link can be live at a time; otherwise, a Cloudflare quick tunnel is used as before. Set `"share": { "via": … }` to always use one of them.
- **A secret key in every link:** the tunnel reaches a gate in Agent Manager, not the page. The gate lets in a browser with the link's key (with a cookie, so the page's own links and live reload work) and turns away anyone else, even someone who knows the address. The page never sees the key, and it isn't logged.
- **Links end cleanly:** a Funnel link is stopped with Ctrl+C, which takes its address down, and a tunnel left by an Agent Manager that was killed is ended when it next starts.

## 1.97.1 (2026-11-30)

- **Trust questions answered for the agent's own folders:** when Claude Code asks whether to trust one of the agent's own folders (its workspace, or its brief folder), Agent Manager now answers yes itself. Pre-trusting usually prevents the question, but when many agents start together, Claude Code can overwrite `~/.claude.json` and drop folders that were just trusted. A folder that isn't the agent's own still waits for you.
- **About:** Engines and History are folded to one line each, with a short summary such as "1 update out" or "7 · last 4 hours ago". Engines opens by itself when an update is out.
- Tests: an Acceptance browser check and two end-to-end checks no longer depend on timing or on which tests ran before them.

## 1.97.0 (2026-11-30)

**Time to think: you design, agents build.**

- **System design:** each project's design, written by you (**☰ → System design…**, `agentmgr design`): goals, parts with where their code lives and what each may and may not use, constraints and decisions.
  - Every agent of the project follows it.
  - **Critique** asks a sparring partner for risks, alternatives, open questions and contradictions; it doesn't write the design.
  - A change you save becomes proposed work, added to the backlog in one go. Earlier versions are kept.
- **Drift:** an agent's change is checked against the design. Imports of a part the design says it never uses are flagged on the agent's page and given to the review scorecard.
- **◐ Focus** (☰ → ◐ Focus…): for a while, only what needs your judgement reaches you, and other alerts arrive as one digest at the end. It can start from a calendar event called Focus, Deep work or Thinking. Its minutes count as thinking time in Your time.
- **Judgement and chores:** the inbox splits what needs your judgement from chores.

## 1.96.0 (2026-11-30)

- **Secrets:** an agent asks for a key by name (`agentmgr secret request NAME`) instead of asking you to paste it into its chat.
  - You give it in the inbox and allow it for that agent or its whole project.
  - The agent reads it inside its commands with `$(agentmgr secret get NAME)`.
  - Values are kept in the macOS keychain, and only the agent they're allowed for can read them, from this computer. **☰ → Secrets…** lists them.
- **🔗 Share:** a public link to one of an agent's pages, for a teammate or a client, for 30 minutes to a day, through a Cloudflare quick tunnel. Only you make or stop one.
- **🎙 Talk:** a spoken conversation with an agent, on the phone too.
  - Ask how it's going, say yes or no to what it waits on, or "stop".
  - Anything else is sent to it.
- **Slack:** mention the app with a request to start an agent, and reply in its thread to talk to it. Its questions and its finish come back to the thread.
  - It's a Slack app in Socket Mode, and only the people you list can use it.
- **Cloud runs:** agents on GitHub Actions, so work goes on while this computer is off.
  - Set a project up once (the token secret, and the workflow in a pull request you merge).
  - Each run comes back as a branch and a pull request with the agent's brief, and **Continue here** picks it up locally.
- **Phone apps:** `agentmgr look --ios` and `--android` take screenshots and logged errors from the iOS Simulator or an Android emulator.
- **Network limits per project:** the hosts Claude Code agents' commands may reach, through Claude Code's own sandbox. Anything else asks you, or is refused when strict.

## 1.95.1 (2026-11-30)

- **No more silent stop at Claude Code's trust question:** newer Claude Code also asks about the extra folders an agent is given (its brief, uploads). Agent Manager now trusts those by default too, like the agent's own folder, so agents start without stopping. `"trustAgentFolders": false` turns this off.
- **When Claude Code does ask, it's in the inbox:** the folder is named, with **Yes, I trust this folder** or **Yes, add it**, and **No, exit**, from the phone too.
  - Before, the extra-folder question wasn't noticed at all, and the main one showed no buttons because newer Claude Code draws it without numbers.

## 1.95.0 (2026-11-30)

- **Agents check their own pages in a browser:** `agentmgr look <url>` opens one of the agent's local pages in a headless Chrome of the daemon's own.
  - It follows steps such as click, type, a key and waiting for something, then saves a screenshot.
  - It answers with the title and status, console errors, failed requests and the screenshot's path, so the agent can look at the page.
  - Agents changing something you'd see in a browser are asked to take one before and one after.
- **Before and after in Proof:** an **In a browser** row in the Results, and each page's before and after side by side under **Open**, with its errors.
  - The scorecard is told what they showed, as the app's own finding.
- **On the pull request when you ask:** **Add them to the pull request** puts them in a ref of their own in the repository, not a branch, and comments on the agent's pull request with before and after.
- **Limits:** only local addresses, and only the agent's own pages. Agents in containers aren't asked. `"look": false` turns it off.

## 1.94.0 (2026-11-30)

- **History in About:** when Agent Manager started and why, with the time, newest first.
  - Why it started: restarted from the app, with `agentmgr restart` or by an update (with how long it was down), after `agentmgr shutdown`, after the system stopped it, or after it stopped unexpectedly (a crash, a forced quit, power loss).
  - Updates, with how long the install took; engine updates with their versions; failures with their error.
  - The last 50 are kept across restarts. `agentmgr about` prints the latest, and `--history` prints all of them.
- **Times in the daemon log:** each line of `daemon.log` starts with its time.

## 1.93.1 (2026-11-30)

- **Updating right after a release:** an update started in the first minutes after a release could fail with "No matching version found" (ETARGET). That happened because npm already named the new version while its version list, or this computer's npm cache, didn't have it yet.
  - The install now asks npm for the version list instead of its cache.
  - If the new version still isn't listed, it waits and tries again three times over about two minutes, and the update window says so.
  - Engine updates through npm also ask npm instead of its cache.

## 1.93.0 (2026-11-29)

- **Restart from the app:** **About → Restart** restarts the daemon without an update, from the phone too. It asks first, running agents resume, and the page reloads when it's back.
- **Engines in About:** each agent engine on this computer (Claude Code, Codex, Gemini CLI…) with its version and whether a newer one is out.
  - **Update** runs the engine's own update the way it was installed: Homebrew, npm, or `claude update` for Claude Code's own installer. Anything else shows its version and no button.
  - New agents start on the new version. Running ones keep theirs until restarted, and About names them with a **Restart Agent Manager** button.
  - Only you can restart or update; agents are refused.

## 1.92.0 (2026-11-29)

- **Ready worktrees:** a new agent's worktree is made ready before the agent starts, so it doesn't spend its first minutes on installs.
  - Files your checkout's `.worktreeinclude` names, like `.env`, are copied in when git ignores them.
  - `node_modules` is cloned from your checkout by copy-on-write when the lockfile matches. It takes a second and no extra disk.
  - Each project can have a setup command (**⚙** on the project, or `agentmgr project setup cc "npm ci"`). If it fails, the agent starts anyway and is told.
  - **Keep one worktree ready** sets up the next agent's worktree ahead of time, so it starts at once. It's off by default.
  - The agent is told what is already installed, and its detail shows **Ready** with the setup log.
- **▶ Preview:** one press opens what an agent is running in a browser tab, on the phone too. It finds the port the agent's session, shells or lane of ports listen on. The address box also lists what is **Listening now**.
- **Speak instead of typing:** a 🎤 shows in the corner of the text box you're in. Your words go in where the cursor is, and you send them yourself. It uses the browser's own speech recognition, on the iPhone too.

## 1.91.0 (2026-11-29)

- **What you approved is what merges.**
  - **Changed after you put it on:** if its agent changes a pull request on the landing train after you put it on, to fix it or to bring it up to date, the train stops and asks you again. **What changed** shows just those commits, and **Again** approves it as it is now. You can turn this off.
  - **Not every check passed:** sometimes GitHub would merge a pull request even though not every check passed. The train, autopilot and Merge on the Eval no longer merge it by themselves. The train waits up to 30 minutes, then hands it to you.
- **Hold:** **⏸ Hold** by the connection light, or `agentmgr hold on`, stops what the app does by itself. It works from the phone too.
  - Nothing starts by itself: the backlog, schedules, triggers, nightly bug hunts, the assistant, team handoffs, and resuming after a limit or a restart.
  - Nothing lands by itself: the landing train and autopilot.
  - Nothing is sent to agents for you: failing checks, reviews, and answers to their questions.
  - Running agents keep working, and what you do by hand still works.
  - A bar on every view says it's on hold. **Release** lets each one go on where it was. It's kept across restarts, and only you can set it.

## 1.90.0 (2026-11-29)

- **One at a time,** in Read first: **Go through them one at a time** shows each finished piece on its own screen, heaviest first. You see what it did, the scorecard, its size, checks and proof, what it left out, and why it is ranked as it is.
  - **Approve** marks it as reviewed and puts its pull request on the landing train.
  - **Send back…** sends its agent a note.
  - **Skip** leaves it for later.
  - Keys and swipes move between pieces.
- Read first redraws by itself while it is open.
- **What agents needed you for,** in Your time: hours on permission prompts, questions, usage limits and errors, and what cuts the biggest. Each agent's pulse records why it needed you.
- **Backlog work on another engine when one is held:** with **Then start backlog work on another engine** in Usage, an item whose engine is held for new work starts on another installed engine that isn't, instead of waiting for the reset; the item says where it went. Off by default (`"usage": { "spill": true }`).
- **The landing train:** **On the train** on a pull request in Land (or **Land all in order**) merges them one after another per repository: each brought up to date and its checks waited for, then merged, then the next, so CI runs once for each. Failing checks, requested changes and conflicts go to its agent and it goes again once the agent pushed; after 3 goes, a merge GitHub refuses, or 30 minutes not brought up to date, it waits for you (**Again**). Putting one on is yours to do, not an agent's.
- **Your time,** in Results: agent hours for each hour of yours, your time and how often you stepped in, your time per merged pull request, and the hours agents needed you (a prompt, a question, a limit, a crash) or sat idle; a bar for each of the last 14 days, and the same by project. Your time is what you pressed or typed in the page (here or on the phone) and in terminals, with actions under 2 minutes apart as one stretch; agents' time is from their pulse. `GET /api/your-time`.

## 1.89.0 (2026-11-29)

- **Background problems shown, not dropped:** a chip by the connection light when GitHub is rate limiting, unreachable or signed out (so pull request states shown are old, and from when), or when background jobs failed (refreshing an agent, a checkpoint, a handoff, saving terminal history, the backlog, autopilot, playbooks, the AI judge): pressed, what failed, how often, since when and the last error. Kept for an hour after the last failure. `GET /api/background`.
- **GitHub rate limits:** when gh is rate limited, its calls wait (a minute at first, doubling up to 30) instead of making it worse; git refreshes go on.
- **Refreshing a few agents at a time:** running agents are refreshed four at a time (`refreshConcurrency`) instead of all at once, and a pass still going when the next is due finishes first.
- **Terminals connect again by themselves** after the daemon restarts, the network drops or the phone sleeps (1 s, doubling up to 15 s, at once when the page is back in view), and redraw.
- **Saving:** the changes of one moment (a pass over every agent, a request that changes several things) are written to the state file once instead of once each; a failed write (a full disk) is shown and tried again every 10 seconds. The state file of the last three starts is kept (`state.json.bak`, `.bak.1`, `.bak.2`), and `daemon.log` is kept to about 10 MB.
- **The title goes home from anywhere:** clicking **AI Agent Manager** at the top now also closes Map, Architecture, Watch or a view docked beside the page, back to the Agents list with no agent open (it used to switch the tab only). Which columns you show stays as you set it.

## 1.88.0 (2026-11-28)

- **What it changes in Reviews:** a reviewed pull request (someone else's) gets the same view as in Land: the diagram of the components it touches and the links that came, went or call other routes, its features and links, read from the head in the reviewer's folder (fetched from `pull/N/head` when it isn't there). Nothing is posted from here.
- **Size and risk bar** on each pull request in Land and Reviews: a bar that grows with its lines changed (`+193 −12`), split into lines under a high-risk path (red, striped), other code, tests, docs, and lock files and the like. The high-risk paths are those marked in Standards; in a repository with none, the usual ones (migrations, auth, payments, CI workflows, SQL) stand in, in yellow, marked as a guess. From the line counts GitHub gives for each file.
- **Overlaps at the level of features:** two agents in one repository that change the same feature from different files (one the route's code, another the page that calls it) are flagged like agents changing the same file: in the agent's **Overlaps**, the inbox, alerts and the note **Tell** sends ("agree on how they fit together before either of you lands"). Features are Architecture's; a shared helper on the way of most of them doesn't count.
- **Architecture rules,** in Architecture → Logical: what must not use what, with why (or **Not allowed…** on a link). Agents in the project are told them when they start; a link that breaks one is drawn red; a pull request that adds one says so first in What it changes (Land and Reviews) and in the comment it posts; and an agent whose changes add one is told when it says it is done, with ⛔ by its name. Set by you only. `PUT /api/logical/rules`.
- **Untested features:** What it changes marks each feature a pull request changes **tested** or **no test**, and says which no test reaches: a test reaches a feature when it calls one of its routes, or names one of its functions with the file that holds it. Read from the tests at its head; a hint, not coverage.
- **Flow before code:** with plan review on, the agent also writes `FLOW.json`, the calls between the project's components its change will add or go through, and it is drawn above the plan: each step numbered, green when new to the code, grey when there already, red when it breaks an architecture rule; a new component dashed. `GET /api/agents/<id>/plan-flow`; `"planFlow": false` leaves it out.
- **Plan steps:** an agent's plan shows in its Brief as a bar of its steps (done, the one it is on now, to do) that opens to the list. Plans under review are written as task lists too, and the agent is asked to tick each step as it finishes it.
- **Meters for usage:** the usage chip by the connection light shows a small meter for each limit beside its number, and an agent's cost a meter against its budget.

## 1.87.0 (2026-11-28)

- **A diagram in Land's What it changes:** the components the pull request touches, callers above what they use, with the links that came (green), went (dotted) or call other routes (yellow, the route named on the arrow), and the components whose functions changed outlined with how many. Components with only functions changed sit in a row below, so no arrow runs behind them. A legend under it; each arrow's full link on hover.
- **Back stays in the app:** the browser's Back closes Map, Architecture or a dialog over the page, one at a time, instead of leaving the app. One closed by its own Close takes its step back off, so the next Back isn't wasted. Dialogs docked beside the page are left alone.

## 1.86.0 (2026-11-28)

- **Pulse,** a thin strip under each agent in the agents list: what it did over the last 6 hours, now at the right. Green is working, blue waiting for you to say more, red with ticks needing you (a permission prompt, a question, a usage limit or a crash), empty off. Hovering shows each stretch's times and a summary (working 3h 36m, waiting for you 1h 36m, needs you 18m), which screen readers read too. The daemon records each change of state (a day of it, kept with the agent); time it was down shows as off. An agent off the whole time has no strip.

## 1.85.0 (2026-11-28)

- **Close is a ✕ at the top right** of every view and panel (Architecture, Map, Today, Jira, Actions, Bugs, Reviews, Designs, Plan, Decide, Quality, News, Skills, Usage, OS, Board, Standup, Docs, Import, Team, Playbooks, Files, Screen and the others). On a phone it stays on the first line of the bar, however the bar's buttons wrap, so it is one tap away. Dialogs whose Close was only at the bottom (Glance, Read first, Alerts, Assistant, Triggers, Weekly summary, Work log, Clean up, About and the others) have a ✕ at the top right too, which does what their Close does. Hovering says Close (Esc); screen readers still read Close.

## 1.84.0 (2026-11-28)

- **What it changes,** on each pull request in **Land**: the features whose flow it changes (routes added or removed; functions changed, new or gone, with files and lines; callers) and the links between components that came, went or call other routes. It compares the pull request's head commit with where it branched from its target branch, both read from git, so the agent's uncommitted work is left out. **Post on the pull request** adds it as a comment, as you. See "Landing" in the [README](README.md).

## 1.83.0 (2026-11-27)

- **Architecture** is its own button at the top, beside Map (`A`, or `#architecture`), with the **Logical** view and the **Code** view (what was Map's Design view). Map keeps Agents, Bugs and Speed. Each button opens on the view it was last on; an agent's **Where its changes sit** opens Architecture's Code view.

## 1.82.0 (2026-11-27)

- **What an agent's changes touch,** in Map's Logical view. See "Logical view" in the [README](README.md). With an agent picked under **Changes of**, its code is compared with its code when it started (its changed files read from the base commit):
  - **Features** whose flow changed: routes added or removed, functions changed, new or gone. Following one marks its steps and callers new, changed or gone.
  - **Links between components** that came (drawn green), went (dashed) or call other routes now.
- **Change this…** on a feature, a component or a link: say what should change, and it is written as a request with what the code shows of it (a feature's callers, routes and steps with files and lines; a component's files and links; a link's routes and where they are called). Read and edit it, pick the agent, and **Send**. It is kept on the view with what changed since in the functions it covers in that agent's code; **Put away** hides it. `POST /api/logical/request`, `DELETE /api/logical/request/<id>`.
- Fixes: the Design and Logical views now see a file an agent changes again; a function's body ends where its indentation comes back (not at the next definition), so flows and changes are read more closely; URL paths in comment lines are no longer taken as calls.

## 1.81.0 (2026-11-27)

- **Follow a feature** in Map's Logical view. See "Logical view" in the [README](README.md). The **Follow** picker lists the project's features: its HTTP routes grouped by their main path part (`/api/agents/:id/timeline` is "timeline"), and each file where the program starts. Picking one shows it as a flow:
  - **Called from:** each page function or CLI command whose code calls the feature's routes.
  - **Through the code:** each function it passes through, by depth, with its component and what it does outside the code (uses SQLite, runs git, writes files…). Each step opens in the Code tab at its line.
  - **Reaches:** the outside systems at the end. On the diagram, the components on the path and the hops between them are lit; the rest are dimmed.
  - **Find components with AI** now also names each feature in plain words ("Agent timeline: Show what an agent did over time").
  - Calls are followed by name, within a file, the files it imports, the file named like what it's called on, or the same Go package. Calls through variables, callbacks and events aren't followed.
  - `GET /api/logical?feature=<key>`.

## 1.80.0 (2026-11-27)

- **Logical view.** Map's new **Logical** tab draws a project as components and the links between them that imports don't show. See "Logical view" in the [README](README.md).
  - **Found in the code:** a web page or CLI calling the server's HTTP routes (the URL paths in the code matched to the routes, with a router's mount), live streams, programs run (git, gh, docker…), hosts called, services used (PostgreSQL, Redis, SQLite…), and files read and written. Routes for Express-style servers, Flask and FastAPI, and Go's net/http, gin, echo and chi. Tests are left out.
  - **Find components with AI:** one model call on names, definitions and the links found (not the code) groups the files into named components by what they do, from any folder, and names the data on each link and which way it moves. Links only the model sees are dotted, marked guessed. Kept for the project; before it, the components are the top-level folders.
  - **Rows:** callers on top, servers next, the rest, then the outside. Only the main links are drawn (**Show all** for the rest). Tap a box for its files (each opens in the Design view) and links, an arrow for its data, routes and where in the code. **Changes of** lights up an agent's changes.
  - `GET /api/logical`, `POST /api/logical/describe`.

## 1.79.0 (2026-11-27)

- **Change the design** in Map's Design view. See "Design layers" in the [README](README.md). On a folder layer:
  - **Draw:** drag from one box to another (or tap one, then the other) for "this should use that"; tap an arrow to cut it; **Move into** puts a file or folder into another folder; **New part** adds a dashed box to connect.
  - **Write the request** turns the drawing into numbered points naming the files and imports each one touches, asking for a careful refactor that keeps behaviour, runs the tests and asks first about a bad change. Edit it and pick the agent; nothing is sent until **Send**.
  - **After sending,** the layer shows the request with a tick on each point the agent's code now does, and, with that agent's code shown, the arrows that came (green) and went (dashed) since. **Put away** hides it.
  - `POST /api/layers/request`, `DELETE /api/layers/request/<id>`.
- **Jump in at a box:** a box's **⋯**, or **Ask or debug** on a file, asks an agent of the project about that part, or starts **Debug** in its session there, with what the part holds, uses and is used by. `POST /api/layers/ask`.
- **Timeline** fixes: a long message no longer shows as a `<pasted_content …>` wrapper, and the agent's own brief files are no longer listed as changed files (which also made a plain question count as a change).

## 1.78.0 (2026-11-27)

- **Describe with AI** in Map's Design view. See "Design layers" in the [README](README.md). One model call about the layer on screen:
  - **A summary** of what the layer is, above its boxes, and **a line in each box** on what it does.
  - **Named groups:** a folder with more than 12 entries is split into 3 to 9 groups, each a box you can open, with the imports between them.
  - **Kept for the project,** so everyone looking sees it; when files are added or removed it says so and offers **Describe again**.
  - The model sees only file and folder names, what each file defines and the imports between them, not the code. It uses the engine and model of Explain; `"design": { "ai": false }` in config.json turns it off. `POST /api/layers/describe`.

## 1.77.0 (2026-11-27)

- **Design layers.** Map's new **Design** view draws a project's code as nested boxes, from the outside in. See "Design layers" in the [README](README.md).
  - **System:** the top-level parts, where the program starts, and what it talks to (PostgreSQL, Redis, AWS, HTTP APIs…, from the packages it imports).
  - **One layer in at a click,** down to a file's functions and classes; the crumbs go back out. **Open the code**, or a function, opens the agent's Code tab at that line.
  - **Arrows** are the imports between boxes, thicker for more, callers above what they use.
  - **An agent's changes:** pick it under **Changes of**, or **More → Where its changes sit** on its page. What it changed is filled; code that uses what it changed, but that it did not touch, gets a yellow edge, and the arrows into its change turn yellow. In a busy layer only those show (**Show all** for the rest).
  - From the code's imports (JavaScript and TypeScript, Python, Go, Java, Kotlin); no model is called. `GET /api/layers`.
- **Code tab** can open a file at a line.

## 1.76.0 (2026-11-27)

- **Timeline.** See [Timeline](README.md#timeline). **Timeline** on an agent's page, or `agentmgr timeline <agent>`, shows its work from its start to now as dated milestones in a thread, each dated when it closed:
  - **Started:** the request, with its branch.
  - **Ask done:** each ask that changed something. Open it for what the agent said, the files changed and the commits.
  - **Asks with no changes:** questions and chat, folded into one line.
  - **Pull requests** opened, merged or closed, with their links.
  - **Finished**, and **Now · Working on** while it works.
  - **Copy as Markdown** for a status update or a pull request; `--json` and `GET /api/agents/<id>/timeline` give the data.
  - From the session transcripts (Claude Code), the branch's commits and the pull requests; no model is called. Other engines show their commits and pull requests.
- **Pull request close dates** are recorded from now on.

## 1.75.2 (2026-11-27)

- **Map in the pane at the right.** In the three columns Map shows beside the agent list, like the other views, instead of over the list too; picking a view or an agent takes the pane back.
- **Agents by priority.** The agent list's order menu has **By priority**: P0 first and P3 last, each agent with its priority shown; within a priority, open sessions first, then the most recently used. Each browser remembers the choice.
- **Clearer groups** in the views column: Work, Review, Plan, Insights and This computer are bold and larger.
- **Fixed:** a view closed and opened again at once could open over the page instead of in the pane.

## 1.75.1 (2026-11-27)

- **Views open in the pane at the right.** With the views in the column, picking one (Today, Glance, Reviews, Value, …) shows it beside the agent list instead of over the page, and its name is marked in the column. Another view, an agent, its Close or Escape puts it away; its expand button (`f`) widens it over the list. Narrower windows, phones and the views in the top bar open them over the page as before.
- **Hide any column.** Three buttons left of the logo hide or show the views, the agent list and the page; each device remembers. Hidden views go to the top bar; the list and the page can't both be hidden; picking an agent or a view shows the page again.
- **Fixed: Watch and Map** were partly under the views column.

## 1.75.0 (2026-11-27)

- **A more professional look.** See "Three columns" in the [README](README.md).
  - **Three columns, as in Claude's app:** on a wide window the views are a column at the left, in groups (Work, Review, Plan, Insights, This computer) with their counts, beside the agent list and the agent's page. The button left of the logo puts them back in the top bar; each device remembers. Narrower windows and phones are unchanged.
  - **An agent's actions:** the main ones in its bar (Open terminal, Close session, Open shell, Review changes, Edit); the rest under **More**, with Delete last and set apart.
  - **Calmer colors and controls:** a softer palette with one indigo accent, light buttons with a thin border, a focus ring for the keyboard, one button size, a faint shadow on cards; the same in dark.
  - **Top bar:** the name on one line with a logo mark, "Connected" for the connection, the views as quiet navigation, **+ New agents** the one button that stands out.
  - **Fewer emoji:** Debug, Security audit, Reverse engineer and Keep have plain labels; Done and Blocked are small colored marks in the list and a colored label in Results. Open sessions have a green edge instead of a green background, and the list's counts stay on one line.

## 1.74.0 (2026-11-26)

- **Skills kept up.** See [Skills kept up](README.md#skills-kept-up).
  - **Proposed by the agent.** When it finishes, an agent that worked out a procedure the next one will need writes it as a **Skill proposal** in its brief: a name, when to use it, and the steps it ran. It can also propose a corrected version of a skill it found wrong. It never writes the skill itself.
  - **You decide.** A **Skill proposal** card in the inbox shows the steps. **Add skill** writes the SKILL.md to its project or to yours, and **Dismiss** puts it away. Only you can add one. Also `agentmgr skills accept|dismiss <agent>`.
  - **Out of date with the code.** A skill that names an npm script, make target, file or folder no longer in its project is flagged in Skills and gets a **Skill out of date** card in the inbox. No model is asked. Also `agentmgr skills drift`.
  - **A newer version upstream** is looked for once a day, one fetch per repository; **Check all** in Skills looks now.
  - **Not used lately:** a skill no agent has used in a month says so.
  - **Fewer false alarms.** A file the skill says to make, or one git ignores, is not flagged. Commands are checked where they run (`cd web &&`, `--prefix`, `make -C`), and workspace commands are not checked.
  - **Renamed or deleted, from git.** **Fix renamed paths** (`agentmgr skills fix <id>`) puts renamed files right in the skill. **Ask an agent…** opens a task to find what works and propose the corrected skill.
  - **Told at the start.** Agents are told which skills in their project are out of date.
  - **Looked at before you add it.** A proposal with what looks like a key or token is not added. The card says what it names that is missing and which skill it replaces. One the same as the skill there is not offered.
- **Skills for a team.** See [Skill policy, history and pull requests](README.md#skill-policy-history-and-pull-requests).
  - **Changes as pull requests:** with `"skillPolicy": { "projectChanges": "pr" }`, every change to a project's skills opens a pull request from its own branch, made in a temporary worktree. Your checkout is never touched.
  - **Policy:** where changes may go (`places`), where skills may be installed from (`sources`), and which projects' agents propose skills (`proposals`). `agentmgr skills policy` shows it.
  - **History:** every change, with who made it, from where, the agent that proposed it, and the pull request. **History** in Skills, `agentmgr skills history`, `GET /api/skills/history`.
  - **Plugins** can refuse skill changes (`skill.add`, `skill.install`, `skill.update`, `skill.remove`, `skill.fix`) and hear each one (`skill.added`, …).
  - **Agents can't change skills:** installing, updating, removing, fixing and dismissing are refused when an agent asks.
  - **Clearer wording** on the skill cards: "Skill proposal", "Dismiss", "References not found in the project".
- **Brief reminder.** An agent asked for a brief that stops without one, or says done without its self-review, is reminded once after a quiet minute. Not when it ended on a question. Off with `"briefReminder": false`.
- **Self-review: Conventions.** A ninth question: the skills and project rules that apply were followed, and one found wrong or out of date is named. The app checks it against the skills the agent's session used: a "holds" that leaves out a used skill the app found out of date is contradicted. Agents started before this were not asked, so it is not counted as missing for them.

## 1.73.1 (2026-11-26)

- **Self-review: fewer answers taken on the agent's word, and a way to act on them.**
  - **Asked** is checked against what done means, point by point. A point not met contradicts it. A point with no recorded run leaves it unbacked, even when the scorecard says ready. Before, the scorecard alone could back it while a point had nothing behind it.
  - **Safe** is backed or contradicted by the quality bar's scan of the added lines for keys and tokens, and **Tests** by its "tests changed with the code" check, when the repository has a bar.
  - **Written before its latest changes.** The work is fingerprinted when the agent writes its answers. If it changes the code afterwards, the list says so and Read first counts it.
  - **Ask it to fix these.** One tap sends the agent just the answers that say No and the ones the facts contradict (`agentmgr self-review <agent> --send`). Only you can send it.
  - **An honest No.** When the agent says No and the facts say the same, the app shows that it agrees instead of calling it contradicted.
  - **In Glance.** A "holds" the facts contradict is named under **To review**.
  - **Fixed: agents started before 1.73 counted as having skipped it.** They were never asked, so Read first no longer counts a missing self-review against them, and their Results say nothing about it.
- **Fixed: a flaky test.** The Night watch check in the phone test read the setting before the page's request had saved it.

## 1.73.0 (2026-11-25)

- **Self-review: a first-principles checklist, verified.** Before it calls its work done, each agent answers the same eight questions in its brief, in the same order, each with its evidence: **Asked**, **Scope**, **Works**, **Tests**, **Edges**, **Ripple**, **Safe**, **Undo**.
  - **Backed or Contradicted.** The app sets each answer against what it measured itself: what the agent lists as not done, the scope fence, its recorded proof and whether it held when run again, its tests tested, CI and Night watch. Each one is marked with the reason.
  - **Quick to review.** It shows in the agent's Results as **Self-review** ("6 hold, 1 no · the app backs 3, contradicts 1"), open when something needs a look.
  - **Read first** counts a No, and more so a "holds" the facts contradict.
  - **Also:** agents put the list in their pull request's description, and `agentmgr self-review <agent>` prints it.
  - **Off:** `"selfReview": false`.
## 1.72.0 (2026-11-25)

- **Try the other path.** Agents write down the paths they weighed, the one they take first. Each other path now has **Try this path** (or `agentmgr try-path <agent> <n>`). It starts a second agent from the same commit the first one started from, told to take that path and not the first, and races the two. You get the race scoreboard (outcome, checks, size, cost, time), a test command run in both, and keep the one you pick. More paths join the same race. Only you can start one, not an agent.
- **Why is this line here?** In Review changes, each added line has a **?** that shows the moment in the agent's conversation that wrote it: what it had been asked, what it said just before, the commands it had just run, and how many times it wrote that line. It is read from the agent's own transcripts and its subagents', so a line no edit wrote is said to be not found rather than guessed. Also `agentmgr why <agent> <file>:<line>`. Claude Code agents for now.
- **Scope fence.** An agent changing code outside what it was asked and planned shows under **To fix** in Glance and in its Results: "Drifting: changes src/payments (2 files, 65 lines), not in its task". The areas of code it changed are set against its intent, spec, plan and brief; tests, docs and config never count, nor does a line or two. **Allow** an area (in scope from then on), or **Pull it back** (it is told to stay within the task and undo those changes unless they are needed). No model is asked, and a task that names no area is not judged. Also `agentmgr fence <agent>`.
- **Bug echo.** When you accept a lesson in a repository's standards (such as the one proposed from an incident), every agent at work in that repository with changes is checked for the same mistake: a model reads its diff against the lesson. One that repeats it shows under **To fix** with where, and you **Tell it** or say **Not the same**. A diff is not checked twice against the same lesson.
- **Night watch.** For work merged in the last 14 days, the agent's recorded proof commands are run again against the latest main, in a checkout of their own (the agent's folder is left alone, its installed dependencies lent). One that no longer gives the recorded result shows under **To fix**, with the commits since its merge that changed the same files. Off until you turn it on: **Night watch** at the foot of Glance (on or off, the hour, Run now, and what it found), or `agentmgr night-watch --on` (every night at 3) and `--run` to run it now. Commands that change things are never run.
- **Your calibration.** When you start an agent you can guess, privately: whether it finishes, how long it takes, and how much reading its work will need. Once the work settles, **Your calibration** (in Glance, or `agentmgr calibration`) sets your guesses against what happened, says which kind of work you misjudge most, and how the agents' own confidence held up on the same work. It stays on this computer. Also `agentmgr guess <agent>`.
- **A message typed into an agent is sent, not left in its input box.** The box under the terminal sent the text and then Enter as two keystrokes. On a phone, where keystrokes go one request at a time and are joined while one is on its way, the two could arrive together as one paste, and Claude Code took the Enter as a line break inside it. The daemon now types the text and presses Enter itself. The longer the text, the longer it waits before pressing Enter. If the text is still in the input box a few seconds later and the agent is not working, it presses Enter again, at most twice. The same goes for messages from the assistant and the app, where an Enter could also be taken by a suggestion list (a message ending in `@name` or `/path`).

## 1.71.0 (2026-11-24)

- **At a glance.** A new **Glance** button in the top bar, and `agentmgr glance`, show every agent on one line, grouped by what it needs from you: needs you now (a prompt, a question it stopped at, a sign-in, an error, stuck), to fix (failing checks, changes requested, a merge conflict, blocked, the same files as another agent), to review (with its Read first level, or a pull request ready to merge), to answer (questions it asked without stopping), working, follow up, tidy up, and idle. Each line says why, from what the app already knows. The badge counts what needs you now and what is to fix, and a click opens the agent. `--all` lists the idle ones too, `-o` writes Markdown, and the command exits with 1 when something needs you.

## 1.70.2 (2026-11-24)

- **Split screen: two views that take the lead at once end up at one size.** 1.70.1 stopped sending a view the size it had just set. When two views took the lead at the same moment, each then followed the other's size, and both stayed shrunk. Every view is sent the size the session took again, so they all end up at the last one. A view still ignores a size it sent itself a moment ago, which was the fix for 1.70.1's problem.

## 1.70.1 (2026-11-24)

- **Split screen: a view no longer starts following itself.** The daemon sent a new terminal size back to every view, including the one that set it. When that view fitted itself twice in a row, the first size came back after the second, was taken for another view's, and the view shrank to follow it. The daemon no longer sends a view its own size, and a view ignores a size it sent a moment ago. Found from the sizes the split screen test now reports when it fails.

## 1.70.0 (2026-11-24)

- **Production signal: incidents from your monitoring tool.** Any tool, a script or you can report an incident (`agentmgr quality incident "<title>"`, or `POST /api/quality/incident`). It is linked to the merged pull request it belongs to: the one it names, the one that merged as the commit it was seen on, or the latest that changed a file in its stack trace. That pull request then shows **Incident in production** and counts as one that did not hold up in Quality, the track record and the weekly summary. The same id is counted once. An agent cannot report one.
- **Delegation map.** The track record sorts work by kind (features, bug fixes, tests, documentation, upgrades, refactoring, investigation), read from each request's words, with how it held up and how much ran without you. It names the next kind worth handing over more of, and the kinds worth keeping close. It sees only work given to agents.

## 1.69.0 (2026-11-24)

- **Read first: where your attention goes.** **Read first** in the top bar, or `agentmgr read-first`, ranks finished work waiting for your review by how much it needs reading: **Read closely**, **Look** or **Skim**, with the reasons and where to start. The ranking adds up facts the app already measured: high-risk files, the scorecard, checks and CI, breaks the tests did not notice, recorded commands that gave a different result, what was left out, risks not checked, the agent's own confidence, size, and questions answered for you. No model decides it.
- **In an agent's Results.** A **Review** line with the level and the first reasons; **Why** opens the full list.
- **Mark as reviewed.** A piece leaves the queue when its pull request merges or when you mark it as reviewed (`--reviewed <agent>`), and comes back if the agent changes its work again. Everything finished more than 14 days ago can be cleared at once.
- **Limits.** "Skim" means nothing measured speaks against it, not that it is correct. The points are a fixed table chosen by judgement.
- **Understanding check.** **Check my understanding** on a piece in Read first, or `agentmgr understand <agent>`, asks two or three questions about what the change does: what happens on a failure, an empty input, or what depends on it. Answer first, then show the answer and where to read it, and say whether you knew it. Nothing grades you. One model call.
- **Requirement trace.** In the Proof dialog, or `agentmgr trace <agent>`: each point of what done means followed to the scorecard's finding, the checks recorded for it (and whether they held when run again), and what is missing. Points with a gap count in Read first.
- **Monthly and quarterly summaries.** The weekly summary also covers a month or a quarter (`--month`, `--quarter`, and tabs in the dialog), written by itself as drafts when the period ends.
- **Model fit.** The track record compares models by share that held up, scorecard and cost per piece against the most used one, and suggests a cheaper model that held up as well, with at least 5 settled pull requests behind both.
- **Fixed: a point typed in What done means could be lost.** When the dialog's load finished after you had started typing a new point, the list was drawn again without it. What is typed is now read back first.
- **Fixed:** a test that failed in the first minutes after midnight; the split screen test now reports the sizes it saw when it times out.

## 1.68.0 (2026-11-24)

- **Weekly summary: technical, with no money amounts.** The AI cost and the dollar value are gone. Under each delivered piece the summary now says **How** it was done (from the agent's brief), what was **Changed** (files, lines, folders, test files) and how it was **Checked** (checks passed, commands recorded with their output, breaks caught by the tests, the scorecard, named risks avoided, reviews).
- **Technical summary for the week.** Files and lines changed, the areas of the code touched, verification, tests tested, the average review scorecard, risks named and avoided, change requests, and the engines and models used.
- **The hours estimate covers exactly the pieces listed**, and says how many of them it is for.

## 1.67.0 (2026-11-23)

- **Weekly summary for management.** **Work record → Weekly summary**, or `agentmgr weekly`, gives one page on a week's work and achievements: the week in one line, highlights, what merged and finished by project with links, bugs fixed, the numbers against the week before, the estimated value, how the merged work held up, what is in progress and what is blocked. Last week, or this week so far (`--current`).
- **Copy, download or save.** Copy it as Markdown, download it, or save it on this computer (`--save`, `-o <file>`). When a week is over its summary is also written to `~/.agentmanager/reports/weekly-<monday>.md`. Nothing is sent.
- **Private work is not described.** Work that is kept private is counted and listed as "(kept private)", with no title, link or description.

- **Split screen: a view that follows another fits when the other one resizes.** The same timing as the text size fix in 1.66.0, in the other place it applied: a following view could be measured before the terminal had taken the new size in, and stay too large without its note.

## 1.66.0 (2026-11-23)

- **Possibly patentable work is noticed without asking.** When an agent finishes, Insights is now made by itself, so the kind of idea (a task, worth a white paper, possibly patentable) is read for every finished task. `"insights": { "auto": false }` in config.json turns it off; it is one more model call per finished agent.
- **It waits in your inbox.** Work that Insights reads as possibly patentable, or that the agent flags as new, shows as **Possibly patentable** in the inbox and in `agentmgr inbox`, with **Keep it private** and **Allow sharing**. Until you decide, it is kept private as before.

- **Split screen: a view that follows another keeps fitting after the text size changes.** Changing the terminal text size could leave the following view at the full size, measured before the terminal had taken the new size in. It is now fitted again over the next moments.

## 1.65.0 (2026-11-23)

- **Test the tests: would the agent's tests notice a mistake?** The app breaks the lines the agent changed, one at a time and in a small way (`===` becomes `!==`, `&&` becomes `||`, a number goes up by one), runs the tests on each, and puts the line back. A break the tests still pass on is a line nothing checks. In the agent's **Proof** dialog under **Test the tests**, or `agentmgr test-tests <agent> --run` (`-c` for the test command, `--max` for how many lines). The Results show **Tests tested**, for example "5 of 6 breaks caught".
- **Tell the agent.** **Tell the agent**, or `--send`, sends the lines whose breaks went unnoticed and asks for tests that fail when they are wrong.
- **The scorecard uses it.** When no break was caught the tests score is at most 35; when more than half went unnoticed, at most 55. A run before the latest changes is not counted.
- **The folder is kept as it was.** The tests run first with nothing changed. One line is different at a time and is written down first, so a daemon that stops halfway puts it back when it starts. A run does not start while the agent works, messages to it wait, and typing to it stops the run.
- **Limits.** Only you can ask for it (it runs commands on your computer and changes the agent's files for a moment). A break that went unnoticed is a pointer, not a verdict: some change nothing a test could see. The breaks are made on the text of a line, in 14 languages; agents in containers are not covered.

Found by running real agents:

- **A permission prompt that lost letters to a redraw is seen again.** Claude Code redraws only the screen cells that changed, so a prompt could arrive as "Do you want to pro eed?" with its first choice as "1 Yes". It was not recognised: the agent sat at the prompt while the app showed nothing to answer. The prompt is now also recognised by its choices and footer, and its choices are read without the dot.
- **Insights: value now against later, the kind of idea, and paths ranked.** Below Why / What / How / Now, Insights adds three cards. **Value** rates what the work is worth as soon as it ships and what it is worth over time, with what waiting costs and which should drive the design. **Kind of idea** says whether it is just a task, worth a white paper, or possibly patentable, what is new and what to do next. **Paths** lists the 2 to 4 real ways to go, preferred first, each with its value now and later, cost, risk and when it is the right pick. The kind is a first read without a prior-art search, not legal advice.
- **Agents weigh the paths while they design.** When a task has more than one reasonable way, the agent lists them under **Options** in its brief, preferred first, and its Results show **Paths it weighed**. Something that seems new is said in one line and kept inside the repository. `"valueLens": false` in config.json turns it off.
- **Kept private: possibly patentable work is not sent out.** When the agent says part of its design is new, Insights reads the work as possibly patentable, or you mark it (`agentmgr private <agent> --keep`), the app holds every way out: publishing to Google Drive, updates and Slack, the scorecard comment, opening the pull request (also without you and on autopilot), and a merge without you. The agent is told to keep it inside the repository. Only you lift it: **Allow sharing**, or `agentmgr private <agent> --allow`. It guards what the app sends, not what an agent can run in its terminal.
- **Pre-mortem: how could this go wrong?** Before it changes anything, each agent writes **Risks** in its brief: the 3 to 5 most likely ways the task could go wrong. At the end it marks each as avoided (with how it knows), happened, or not checked. The Results show **Risks it named before starting**; the scorecard is given the list and notes the ones that happened or were not checked. `"premortem": false` in config.json turns it off.
- **Track record: was the confidence right?** As a pull request merges, the app keeps what was said about it: the agent's own confidence, the scorecard's recommendation, whether its tests were tested, the model, and how far it ran without you. **Quality → Track record**, or `agentmgr quality record`, compares that with what happened after the merge: "90 to 100%: 6 of 10 held up, said 92% on average: said more than held up". Rows with fewer than 5 settled pull requests say "too few to say".
- **Earned autonomy.** Per project, the record says which level of "Without you" it supports: up one step after 5 settled pull requests with 9 in 10 held up and none of the last 5 a problem (10 for "Run to merge"); down one step when one of the last 3 did not hold up. It only suggests: the level changes when you press **Set** or run `agentmgr autonomy --project <name> --default <level>`. A project's level applies to its new agents when none is named.

## 1.64.0 (2026-11-22)

- **Proof: what the agent ran, kept so you can check it.** Next to its brief each agent keeps `PROOF.md`: for every check it ticked and every agreed point of what done means, the exact command, its exit code and the last lines of real output. The agent's Results show a **Proof** row; **Open** lists each check with its command and output. `agentmgr proof <agent>` prints it.
- **Run it again.** **Run these again here**, or `agentmgr proof <agent> --run`, runs the recorded commands in the agent's folder and marks each "Same result" or "Different result" by its exit code (the command exits with 1 when one differs). Only you can ask for it; an agent's own call is refused. A command that changes things (deleting, committing, pushing, installing, publishing, deploying, reaching the network, writing to a file) is not run and is listed with the reason.
- **Not done: what the agent left out.** Under Results the agent lists what the request asked or implied that it skipped, stubbed, left untested or only assumed, or says there is nothing. It is shown above what was delivered.
- **Reviews use it.** The scorecard and the review when an agent finishes are given the proof and what the app saw when it ran the commands again. A command that gave a different result caps the tests score at 40. A merge without you (Run to merge, autopilot) is left to you when something is listed as not done or a recorded command gave a different result.
- **Limits.** The record is the agent's own until you run it again. Running again uses your rights on your computer, without the agent's permission prompts; the list of what is not run is a filter on the command's text, not a sandbox. `"proof": false` in config.json turns the instructions off.

Found by running real agents at "Agree, then run":

- **A message sent while the agent shows a question menu is no longer lost.** Claude Code's current question menu was not recognised as a prompt, so text sent to the agent (your agreement on what done means, an answer, a nudge) was typed into the menu and Enter picked its highlighted option. The menu now counts as **Needs input**: the inbox shows the question with its options as buttons, and messages wait until it is answered.
- **Without you: a menu question is answered by picking an option.** For an agent that runs without you, the option is chosen from what is already decided and picked with its key. A menu where several can be ticked, or where no option is right, is left for you.
- **Without you: a permission prompt is never sent to a model.** When the screen reader took a permission prompt for a question, the answering model was asked about it (it left it for you, but that was its judgment). The app now recognises these itself and leaves them for you without asking.
- **Without you: nothing is answered while your agreement is pending.** While what done means or a plan waited for you, the agent's "do these look right?" was looked at by a model twice and listed as "left for you". It is now skipped.
- **Without you: permission prompts still stop it, and the app says so.** New agent shows a hint with **Use Auto** when a level past "Ask me" is chosen in a mode that asks for each command; the agent's "Without you" dialog and `agentmgr add --autonomy` say the same.
- **`agentmgr restart` with a second daemon.** For a daemon on another home or port than the login service's (a trial, a test), restart asked the login service to start it and then reported "Daemon did not come back". It now starts that daemon itself.
- **`agentmgr inbox`** labels answers given for you as "done for you" with the answer and the commands to accept or change it (it printed "undefined"), and shows a menu's question instead of the word "Question".
- **Open Terminal on a phone: a swipe scrolls.** The terminal on this computer (Open Terminal) and the terminals in groups did not move under a finger, so what had scrolled off could not be read from a phone or tablet. They now scroll like an agent's terminal: a swipe moves through what was printed, a flick keeps going, and in a full-screen program the swipe scrolls the program.

## 1.63.0 (2026-11-21)

- **Acceptance: agree on what done means.** Tick **Agree on what done means first** in New agent or the backlog (or `agentmgr add --acceptance`). The agent reads the code, writes three to six points you could check, and stops before changing anything. The points wait in the inbox as **Done means**, with a notification.
- **You change them and agree.** **Change points** opens the list to reword, remove or add your own, sized for a phone; **Agree as written** takes the agent's list; **Skip** stops waiting. After that the points are kept by the app, not in a file the agent can edit, and the agent's own calls to agree or skip are refused. The agent is told them word for word, and the agreement goes into the decision log.
- **Each point is checked.** The review scorecard now reports every agreed point as Met, Not met or Not verified with the evidence, in your wording and order. A point the model skips counts as not verified. One point not met makes the work "Not ready". The agent's Brief panel shows the count, for example "2 of 3 met, 1 not met".
- **Also without asking first.** Any agent with a spec has **What done means** in its Brief panel, with the points it wrote for itself. You can change and agree on them at any time; a running agent is told, and work already scored is scored again (for a running agent, when it next says it is done).
- **From a terminal:** `agentmgr acceptance <agent>` with `--agree`, `--set n=text`, `--remove n`, `--add text`, `--check`, `--skip` and `--json`. It exits with 1 when an agreed point is not met. `"acceptance": true` in config.json asks for it on every new agent.
- **Limits.** The verdict on each point is a model's reading of the changes, not a test the app ran. The agent waiting is an instruction it follows, as with plan review, not a lock on the repository.
- **Without you: how far an agent goes on its own.** Each agent has a level: **Ask me** (the default, nothing changes), **Agree, then run**, **Run to pull request**, **Run to merge**. Choose it in New agent, on a running agent's Brief panel, with `agentmgr add --autonomy <level>`, or as the default in Settings. Past "Ask me", what done means is agreed first.
- **What is handled for you.** A question the agent asks without stopping, or a plan waiting for review, is decided by Decide at its "Most things; ask when unsure" level whatever the project's level is. A question it stopped on in its terminal is answered from what is already decided (your request, the agreed points, your ground rules, the repository's lessons, your earlier answers). A stuck agent gets the judge's nudge, and a quiet one is told to carry on. At "Run to merge" the pull request is merged when checks pass, the review rounds approved, the scorecard says ready, no high-risk path is touched and the agent's own confidence is not low; otherwise it is held and the inbox says why.
- **You see all of it.** Each answer given for you is in the inbox as **Done for you**, with what it was based on: **OK**, or **Change answer…** to give your own. The agent's **Without you** dialog and `agentmgr autonomy <agent>` list everything answered, sent, merged or left for you.
- **Never done for you:** answering a permission prompt, or a question about deleting, rewriting history, publishing or merging, credentials, money, personal data, messages to others or the scope of the task. An agent cannot set its own level.
- **Models in order.** What is decided in your place runs on `fable`, then `opus`, then `sonnet`: the next one is used when a call fails. Change the list in Settings or with `agentmgr autonomy --models`.
- **Ground rules.** **Settings → Ground rules** (or `agentmgr ground-rules`): your own rules for every agent in every repository, one per line, given with each agent's instructions next to the repository's memory. Only you set them. **Also tell the agents running now** sends a change to open sessions.
- **Confidence.** Every agent now states its own confidence in what it built (`Confidence: 85% - why`) in its Results, shown in the Brief panel beside the scorecard. Under 70%, "Run to merge" and autopilot's Merge level leave the merge to you.
- **Drop to start.** Drag tickets, requirements, designs and files onto the page: New agents opens filled in. Issue links become the request, document and design links its context, a repository link the repository, files the attachments. The form has a drop box that says what was added, with **Paste what you copied** and **Choose files** for a phone.
- **Changed for everyone:** agents are now asked for a confidence line in their brief. Decide's recommendations are given the agreed points, your ground rules and the repository's lessons.
- **Fixed:** on a narrow phone the buttons at the bottom of New agents no longer push the form wider than the screen.
- **Limits.** An answer given for you is a model's reading of what you decided before, and can be wrong. Autonomy needs the AI judge and Decide on, and does not change the permission mode. Ground rules and the confidence line are instructions and the agent's own statement, not checks. A phone has no drag and drop; use paste or the file picker there.
- **Tried:** unit, end-to-end and browser tests with stand-in models, and the views at phone width in desktop Chrome. The prompt that answers for you was tried on the real `fable` model with three made-up questions (a routine detail, one decided by an agreed point, one that changes the database): it answered the first two and left the third for the person. Not yet with a real agent or on a phone.

## 1.62.0 (2026-11-19)

- **Claims check: what the documents say, against the work.** A new document on every agent, **Claims** (or `agentmgr claims <agent>`), checks the statements of fact in the agent's brief and in what was written about its work (the update for the people who asked, Explanation, Insights, Analysis, Documentation) and shows each with what backs it: Contradicted, Not backed, Only the agent says so, Backed.
- **Another model checks, and the app checks that model.** A different model than the writer (another engine when one is installed) lists the statements and quotes a source for each. With no model, the app then drops statements that are not in the text, and marks as not backed any statement whose quote is not in the sources or that names a file, link, pull request, ticket, commit, version or number found in none of them. What only the agent says (brief, spec, plan, conversation) is not counted as backed, and the brief is never a source for itself.
- **Changed for everyone: updates written by themselves are checked before you are told.** When an agent finishes or opens a pull request and its update is written, the update and the brief are checked first (and the Explanation, Insights, Analysis or Documentation if written): one more model call for each, and the alert comes that much later. The alert says how many statements are not backed, and the Update shows it over the drafts. Turn it off with `agentmgr claims --auto off`.
- **Limits.** Whether a quote really shows a statement is the checking model's reading. A true statement can be "Not backed" when the source was cut (the diff after 60,000 characters) or is not on this computer. Standups and Value estimates are not checked.
- **Fixed:** the daemon no longer prints a "MaxListenersExceededWarning" at start.
- **Tests:** unit, end-to-end and browser tests with stand-in models. Tests that turn on remote access now try another port when the first does not start, and print why. The prompt was also tried once with a real model on a made-up update with four planted errors: it found all four, and its reply had malformed JSON, which is why replies are now read statement by statement when the whole does not parse.

## 1.61.0 (2026-11-19)

- **Quality: what happened after the merge.** A new view (top bar, or `Q`) shows what became of the agents' pull requests once they merged: the share that held up, and the ones reverted, fixed afterwards, or with failed checks on the commit they merged as. From before the merge it shows how many had a reviewer ask for changes and the median time from opened to merged. By day, week, month, quarter and year, with the change against the period before.
- **How it knows.** Each merged pull request is watched for 14 days (1 to 90, in its settings). GitHub is asked through the `gh` CLI as you, a few pull requests every two minutes and each again every six hours. No model is called.
- **A guess you can overrule.** "Fixed afterwards" is a later pull request whose title says it fixes something and that changes one of the same files, or names it. **Not a problem** overrules it, **It was a problem** records one nothing here saw, **Undo** goes back.
- **Also:** `agentmgr quality` (`show`, `mark`, `report`, `set`), **Copy report** as Markdown, and **Only the ones with a problem**.
- **Standards: what every change in a repository has to meet.** A second tab in Quality, per repository, with three parts. `agentmgr standards` (`show`, `lesson`, `risk`, `bar`, `run`) does the same from a terminal. Only you set them: an agent's own calls are refused.
- **Lessons that stick.** A lesson is proposed whenever a merged pull request is reverted, fixed afterwards, fails its checks or had changes requested. You word it in one line (**Suggest wording** asks a model, from the pull request and what reviewers wrote) and accept or dismiss it; you can also add your own. Agents started in that repository from then on are told to follow the accepted ones, and the review scorecard checks each against the changes: one not followed means "Not ready", and Improve sends it back to the agent.
- **High-risk paths.** Mark paths such as `src/auth/**`, `**/migrations/**` or `*.sql`. A change that touches one cannot be scored "Ready to approve", is held by autopilot for you (Ship it opens the pull request; autopilot never merges it), is not merged on its Eval, and is reviewed by another model when the agent finishes, also with review rounds turned off. Agents are told which paths they are and to say what they will change there before they do.
- **A quality bar the app runs itself.** Per repository: your commands (lint, types, tests, a dependency scan), "code changes need a test file changed too", and "no keys or tokens on the added lines". They run in the agent's folder before its changes are scored, once per state of the changes. A failed check caps the Tests score at 30 and means "Not ready" whatever the agent says; its output goes back to the agent. Commands found in the repository (`npm run lint`, `go vet ./...` and the like) are offered with one click.
- **Changed for everyone:** the scan for keys and tokens is on for every repository unless you turn it off there, so a change that adds something that looks like one is now "Not ready".
- **Limits:** the scorecard's check of a lesson is a model's reading of the diff. The instruction to describe a high-risk change first is an instruction, not a gate; the gates are at shipping and merging. Coverage of changed lines is not measured unless one of your commands does it. The bar's commands run on this computer as you, not in a sandbox.
- **Tests:** a test that fails with a connection left open no longer keeps `npm test` running for ever; the run ends and shows the failure.
- **Tried:** in desktop Chrome with stand-ins for GitHub and the model. The lookups were tried read-only against this repository's own merged pull requests. Not yet with real agents, and not on a phone.

## 1.60.0 (2026-11-19)

- **Value: pull requests merged.** Next to the value delivered, how many pull requests merged in the period and how many a day, with the change against the period before. Each counts in the period it merged in, so a second pull request on the same work is counted when it lands. It is on the page, in `agentmgr value`, in the report (Markdown and Slack) and as a `pull_requests` column at the end of `value.csv`.
- **Value by year.** **Year** joins Day, Week, Month and Quarter, on the page and as `--period year` and `report --kind year`. There is no scheduled yearly report.
- **How far back it goes.** Value keeps work delivered from about 100 days before you first opened it, so a year's count starts there, and delivered work whose agent you have since deleted counts as one pull request.

## 1.59.0 (2026-11-19)

- **Updates for the people who asked.** When an agent finishes or opens a pull request, what to tell the requester and other stakeholders is written from its work: a Slack message of a few lines, a short email with its subject, and the details both point to. An **Update to send** card appears in the inbox and the alert says it is ready. **Update** with an agent's documents (or `agentmgr announce <agent>`) writes one at any time, for work under way too.
- **Drafts, sent by you.** Change the text in place, then **Copy**, **Post to Slack** (asked twice; to a webhook for updates, `agentmgr announce --webhook <url>`, or where the Slack alerts go) or **Open in mail**, which fills in your own mail program. Nothing is sent to anyone by itself.
- **The details as a link.** Paste where they can be read, or **Publish to Google Drive** makes a Google Doc of them; the link goes under both messages.
- **Cost and turning it off.** Each update is one more tool-less model call on the agent's engine. `agentmgr announce --auto off` stops writing them by themselves.
- **Tried:** in desktop Chrome with a stand-in Slack webhook, and the wording once with a real model on made-up work. Not yet on a real agent's work, a real Slack channel, a phone's mail program or Google Drive.
- **Tests on CI stop at the first failure.** A failing slice ends the others, so a failure is known as soon as it happens and not when the slowest slice is through.

## 1.58.0 (2026-11-18)

- **Screen: Pad, the screen as a trackpad.** A fingertip covers the button it aims at. With **Pad** on, a drag anywhere moves a pointer drawn on the screen (a slow finger moves it finely, a quick one crosses the screen) and a tap clicks where the pointer is. Two fingers scroll or, tapped, right-click; a finger held still, then dragged, drags. Zoomed in, the screen follows the pointer. The button appears on a touch screen and the choice is remembered. Tried in desktop Chrome with made-up touches, not yet on a phone against a real Mac.
- **Alerts on the phone.** `agentmgr notify phone` (or **Alerts** on the computer) sends the alerts Slack gets as notifications to the phone, through the [ntfy](https://ntfy.sh) app: the agent as the title, a tap opens it, and what waits for an answer is high priority. It needs no Slack. The text passes through ntfy.sh unless you give a server of your own (`--server`), and whoever knows the topic can read it, so the topic made for you is one nobody can guess. ntfy.sh accepts what is sent; not yet seen arriving on a real phone.
- **Screen: Clip, the computer's clipboard.** Type or paste text on the phone and **Send and paste** puts it on the computer's clipboard and pastes it there: a password, a link, a one-time code. **Fetch** brings back what was copied on the computer. Text only, and only while screen access is on. Tried on a Mac's clipboard and in desktop Chrome, not yet from a phone.
- **Keep this computer awake.** In the Screen dialog, or `agentmgr awake always` (or `working`: while an agent works, and five minutes after). A sleeping computer runs no agents and cannot be reached from the phone. The display may still sleep and lock, and a closed lid still puts a laptop to sleep. Tried on a Mac; on Linux it uses `systemd-inhibit`, untried.
- **Files on this computer.** **Files** in the Screen bar, the Terminal bar and the ☰ menu lists this computer's folders, starting in Downloads. Send files from the phone into the folder shown (photos too, up to 250 MB each, never over a file that is there), and tap a file to fetch it to the phone. It reaches what the terminal on this computer reaches. Tried in desktop Chrome, not yet from a phone.
- **Inbox, one at a time.** On a phone the inbox shows one card filling the screen; answered, the next takes its place. Swipe to step through them, or **‹ ›**; **Show all** brings the list back. Tried in desktop Chrome with made-up swipes; there a swipe on the card no longer goes back a page, as Chrome on Linux (and Android) otherwise does.
- **Go to.** `Ctrl+K` or `⌘K`, or **⌕ Go to** in the top bar: one box that finds a view, a list, a menu item or an agent by name and opens it. Agents that wait for you come first. On a phone it saves looking through the More menu.
- **Fixed: the first click after closing Screen did nothing.** After a mouse click in the screen, an unseen layer stayed over the page and took the next click once the dialog was closed. Found by a test here; a phone's taps did not leave it.
- **Not the browser's own notifications:** a phone allows those only from a site whose certificate it trusts, and remote access uses a self-signed one.

## 1.57.3 (2026-11-18)

- **Screen: taps from a phone.** A tap did nothing on a Mac. It was sent as move, press and release in the same instant; it is now spaced out as a hand on a mouse would, and a ring shows where the tap landed, so you can see the page took it. Not yet confirmed against a real Mac from a phone.
- **Screen: the phone's keyboard stays open.** A tap in the screen closed it, so every word meant going back to **Type here**. Now tap **Type here** once, then tap a field on the computer and type. A mouse click still gives the screen the focus, for the computer's own keyboard.
- **Screen: above the keyboard.** While the phone's keyboard is up, the dialog is the part of the page above it, so the screen is not hidden behind it. Not tried on a phone yet.

## 1.57.2 (2026-11-18)

- **The More menu scrolls on a phone.** It was longer than the screen and cut off, so its last items (Terminal, Screen) could not be reached. It now ends at the bottom of the screen and scrolls.
- **Screen: Return from a phone's keyboard.** Letters typed in **Type here** arrived but Return did not: it was sent only when the phone reported it as a key press. It is now sent however the phone reports it, once; delete the same.
- **Screen: Keys….** A list in the bar sends shortcuts and keys a phone's keyboard does not have: ⌘Space, ⌘Tab, ⌘`, copy, paste, cut, select all, undo, save, close window, quit, force quit, the arrows, delete and Space (Ctrl and Alt ones where the computer is not a Mac). Not yet tried against a real Mac: Command is sent as the Super key.
- **Shortcuts:** `Shift+S` opens Screen and `Shift+T` the Terminal on this computer; both are in the **?** list.

## 1.57.1 (2026-11-18)

- **Screen: zoom.** **−** and **+** in the bar draw the screen at 150% to 400%, and the button between them goes back to **Fit**. Zoomed in, **Move** lets a drag move around the screen; with it off, a tap clicks in the computer as before.
- **Screen: show the password.** The sign-in has a **Show the password** box: typed blind on a phone, a password goes wrong easily, and the Mac only says it was refused.
- **Screen: a Mac with Remote Management on.** Such a Mac lets in only the users on its own list and refuses anyone else as if the password were wrong. When this computer's user is not on it, the Screen dialog says so before you sign in, with where to add the user and the command that does it.
- **Tried:** Screen now works past a real Mac's sign-in, from a real phone. Zoom, Move and the password box are tried in desktop Chrome only; the Remote Management note is not tried in a browser.

## 1.57.0 (2026-11-17)

- **Screen: this computer's desktop in the page, from the phone too.** A pop-up that waits for an answer, another program you want to watch: **Screen** in the top bar shows the computer's whole screen, and your clicks, taps and typing go back to it. It works on the computer itself and on any device signed in through remote access. On a phone the bar has a **Type here** field for the keyboard, and **Esc**, **Tab** and **⏎**.
- **How.** It does not capture the screen: the computer's own screen sharing does (macOS: System Settings → General → Sharing → Screen Sharing; elsewhere a VNC server on port 5900 of `127.0.0.1`), and asks for its own sign-in every time (on a Mac, your Mac user name and password, which are not kept). AI Agent Manager relays that connection to signed-in pages and draws it with noVNC.
- **Off until you turn it on, on the computer itself.** Whoever uses it controls the whole computer, not only the agents. **Screen → Turn on** works only on the computer; a signed-in device cannot turn it on from the page. From a remote device, the **Terminal** button runs on the computer: `agentmgr screen --on` there turns it on.
- **Who is looking.** While another device views the screen, the Screen button shows a dot and names the device and its address, as does `agentmgr screen`. **Turn off** ends every view at once. The relay connects to this computer only.
- **Tried so far** against a stand-in screen sharing service in the tests, and against real macOS Screen Sharing up to its sign-in. Not yet tried: past a real Mac sign-in, on a real phone, and how fast it feels over remote access.
- **Tests:** the fakes' logs are read without parsing a line still being written, which failed a run now and then.

## 1.56.2 (2026-11-17)

- **Terminal text size.** ☰ → **Terminal text** has A− / 13 / A+ (10 to 22 px, kept per browser). It applies to an agent's session, split-screen groups and Open Terminal; the Watch tiles keep their own size.
- **Why a terminal is sometimes very small, said on the terminal.** A session open in two places (a split-screen group, another window, another device) is shown at the size of the one last typed or clicked in, and the other scales its text to fit, down to 6 px. A view shrunk this way now carries a note: "Small to match another window or group showing this session · click here to fit it". A click fits it again, as before.

## 1.56.1 (2026-11-17)

- **Review rounds and the AI judge are easier to find.** Their switches were two lines under the inbox cards. They are now one short row at the top of the inbox, each with its Turn on / Turn off button and the explanation in its tooltip, and a link to Settings.
- **☰ → Settings → Review and judging** is new: the review rounds switch, the number of rounds (1 to 5) and critics (1 to 3), whether the pull request opens when the critics approve, and the AI judge switch. The numbers could only be changed with `agentmgr rounds` or in config.json before.

## 1.56.0 (2026-11-17)

- **Review rounds before a pull request.** A pull request's reviewers, people or GitHub Copilot, should not be the ones who find the bugs. When an agent says it is done, critics on other models read its changes in the background and report what is wrong or missing: wrong results and missed cases, error handling, behavior callers relied on, security, missing tests, and what the task asked for that isn't there. The findings go to the agent's session as one message, it fixes them and says done again, and the critics look again, until no blocker or major finding is open or the rounds run out (4 by default, 5 at most).
- **Approved:** the changes are committed, pushed and opened as a pull request whose description starts with *Reviewed before opening*: the round, the critics, and what was found and dealt with. **Not approved in time:** nothing is opened; it waits in your inbox with what is still open (**Another round**, **Open the pull request anyway**, or leave it).
- **The critics** are other models of the engine the agent runs on, without the model it runs on when that is known: a Claude Code agent on opus is read by sonnet and haiku. No other provider is needed. To use one, name it in config.json (`"preReview": { "models": [{ "engine": "codex" }] }`). A critic that fails is replaced by the next model. For an engine other than Claude Code, list its review models (`"engines": { "codex": { "reviewModels": [...] } }`); without that one critic reads each round.
- **This is on by default, and changes two things.** Each round is one call per critic on your own plan: two calls for a change approved at once, eight for one that needs four rounds. And agents are now told to leave the pull request to the review, so it opens after approval, not when the agent decides. Turn it off with the line under the inbox or `agentmgr rounds --off`; keep the rounds but open pull requests yourself with `agentmgr rounds --pr off`.
- **Where to see it.** The agent's page shows each round, each critic's verdict and every finding. `agentmgr rounds` shows the settings (`--rounds`, `--critics`), and `agentmgr rounds <agent>` an agent's rounds (`--start`, `--again`, `--open`, `--stop`). The AI review and the scorecard are made once, after the rounds. Backlog work on autopilot is reviewed first, and held when the rounds don't approve it.
- **Not for** reviewers of others' pull requests, bug hunts and their fixes, teams and races. An agent on a local model or an ACP agent is read by Claude Code when it is installed, and has no rounds without it.
- **Tried so far** on small changes, in up to two rounds; opening the pull request on GitHub is covered by tests against a stand-in for `gh`. A very large diff is cut to fit, and the critics say so.
- **Fixed:** when opening a pull request or posting a scorecard failed, the message was the whole `gh` command with its description. It is now what `gh` said.

## 1.55.1 (2026-11-16)

From running a real task on `gpt-oss:20b` (Ollama) through each harness.

- **Local models: OpenCode is now the default harness.** `--engine local` picks OpenCode when it is installed, then Codex, then Claude Code. This changes what you get if you have OpenCode installed and relied on the default: it was Codex in 1.55.0. To keep Codex, run `agentmgr models --harness codex`. The reason: the model finished the same task on OpenCode in 5 of 6 runs and on Codex in about 5 of 14.
- **Local · Codex no longer asks before every command.** Open models asked to leave the sandbox even for `ls` and `cat`, nine prompts for a four-line fix. The model is now told its commands need no approval.
- **Known, not fixed:** with `gpt-oss:20b` on Ollama, Codex's file edits often fail (the model writes a tool call Ollama can't read, and the turn stops). Use OpenCode or Claude Code for that model.
- **ACP agents (OpenCode and others):** a permission menu that named only a folder ("Permission needed: /etc") now names the tool first ("read /etc").

## 1.55.0 (2026-11-16)

- **Local models.** Agents can run on a model served from this computer: Ollama, LM Studio, llama.cpp or MLX. The app finds the servers on their usual ports and lists their models in **OS** and with `agentmgr models`, with a note on which an agent can use; a model that can't call tools is not offered. An agent's model names the server, say `ollama/qwen3-coder:30b`.
- **Three harnesses to choose from**, each an engine: **Local · Codex** (`local-codex`), **Local · OpenCode** (`local-opencode`) and **Local · Claude Code** (`local-claude`; Anthropic doesn't support Claude Code on other models, and the server has to speak Anthropic's API, which Ollama does). Each needs its own CLI installed. Sessions, resume and the inbox work as with the harness's own engine; nothing is costed, and summaries and reviews stay with your usual engine.
- **Room for an agent's context.** Ollama starts a model with a few thousand tokens of context, too little for an agent, so the app makes a copy of the model with more (32k by default; `agentmgr models --context`). Codex runs local models from a home of its own without your plugins and MCP servers, and Claude Code leaves MCP servers out, since those would fill a small context before the task starts. Your Codex sessions folder and AGENTS.md are still used.
- **Settings:** `agentmgr models --add name=address`, `--remove`, `--default`, `--harness`, `--on`, `--off`. Tried so far with a small model on Ollama only: a capable model (20 GB or more of memory) is what a real task needs.
- **Git:** the app's background `git status` no longer takes the index lock, which could make an agent's own `git add` or `git commit` fail with "index.lock: File exists" now and then.

## 1.54.0 (2026-11-15)

- **Repeat runs: flaky or broken.** One test run can pass or fail by chance, so the app's own test runs (the Eval's, and a race's) can be repeated on the same code. By default a run that passes is believed and a run that fails is run once more, which tells a flaky test from a broken one. **Runs** (1 to 5) beside the test command, in the Eval (kept for the project) or in a race (`agentmgr race test <race> --runs 3`), makes that many runs every time. Passed in some runs and failed in others is **flaky**: in the Eval it counts for part of the tests' weight, is listed as pending and keeps confidence under 100%, so nothing merges on it automatically; in a race the attempt shows `≈ flaky 2/3`. A failing test command now takes twice as long, since it is run again.

## 1.53.0 (2026-11-15)

- **Lanes: each agent's own ports.** Worktrees keep agents' files apart, but two dev servers still want the same port. Every agent now gets a range of ten ports (from 21000) and a name ending (`_a1`, `_a2`) no other agent has, in its environment (`AGENT_PORTS`, `AGENT_SUFFIX`, and `PORT` set to its first port) and in its instructions. A lane is given when a session next starts, stays across restarts, and is free again when the agent is deleted. **OS** has a **Ports** column with each open session's lane and what it listens on now; a port outside the lane is marked, and a click opens it in a browser tab. On by default; switches in OS, or `agentmgr lanes` (`--off`, `--port off` if your projects use `PORT` for something else, `--base`, `--size`). Not for agents in containers.
- **Board.** **Board** in the top bar (or `B`, `#board`): every agent as a card in the column for where its work stands: Starting, Working, Needs you, Waiting, In review, Done, Closed. Cards move by themselves. Drag one onto Closed to close its session, or from Closed onto Waiting to resume it; the Close and Resume buttons on the cards do the same.

## 1.52.0 (2026-11-14)

- **Lean output.** A switch in **Usage** (off by default; `agentmgr usage --lean on`): long command output (test runs, installs, builds) is trimmed before the agent reads it, so a plan's limits last longer. Colour codes and progress redraws go, runs of near-identical lines are folded, and of a long middle only the lines that look like errors or warnings stay. The start and end are kept, and the whole output is saved to a file the agent is told about and can read. Usage shows how many outputs were trimmed and about how many tokens were not read. Claude Code only, for sessions started after you switch it on.
- **Skills.** **Skills…** in the menu (or `agentmgr skills`) lists the Agent Skills Claude Code has here, yours and each project's, with which agents used them. Add more from a git repository (`anthropics/skills`, or any https address): you see what it offers first, with each skill's scripts flagged, then pick. A skill added here remembers its repository and commit: **Check** says when a newer version is there, **Update** brings it, and one you edited is marked. A project's skills are files in its repository, so commit them for agents in their own worktrees to get them.
- **Security audit.** **🛡 Security audit** in an agent's detail (or the **Security** tab of the split, or `agentmgr audit`): the agent maps where untrusted input comes in, follows it through the code, runs the project's own dependency audit, and checks every finding a second time before listing it. The report beside its session has the attack surface as an animated diagram, findings by severity with evidence and a fix, what was checked and found sound, and what was not covered. No code changes until you press **Fix findings**. It does not replace a penetration test.

## 1.51.1 (2026-11-14)

- **Usage: Read now.** The Usage window's ↻ only re-read the last saved reading, which is as old as the last reply of a session started here; Claude Code used elsewhere moved the real numbers on meanwhile. **↻ Read now** (or `agentmgr usage --now`) takes a reading on the spot. Claude Code only reports its limits to a session that has had a reply, so it starts a short session that says one word on its smallest model (a very small amount of usage) and removes it after. The chip and the once-a-minute update never start a session.
- **The engine new agents start on** shows a pressed **✓ New agents start here** button where the other engines have **Start new agents here**, instead of a label that looked like a button that did nothing.
- **Debug:** the examples no longer name E2E tests.

## 1.51.0 (2026-11-14)

- **Usage: what is left of each engine's plan.** A chip by the connection light shows the engine new agents start on with what is used of its limits (`Claude Code 5h 23% · wk 41%`), amber then red as a limit nears. Click it (or **Usage…** in the menu, `z`, `agentmgr usage`) for every engine: each limit's percent used, percent left, and when it resets.
- **Where the numbers come from.** Claude Code's 5-hour session and 7-day limits, which it hands a session's status line (Pro, Max and Ultra plans, once a session has had a reply): sessions started here get a status line that records them, and your own status line still shows. Codex's limits from its session logs, when it reports them. For any engine, a limit an agent actually hit, until it resets. No service is asked and no model is called.
- **Alert, hold, switch.** An alert once per limit at 80% used (adjustable; the new *usage* alert). **Hold new work at** a percent (off by default): no new agent starts on an engine at or past it, and agents already running carry on. **Start new agents here** makes another installed engine the default for new agents.
- Turn it off with `"usage": { "enabled": false }` in config.json.

## 1.50.0 (2026-11-14)

- **Reverse engineer.** **🔍 Reverse engineer** in an agent's detail (or the **Reverse** tab of the split, or `agentmgr reverse`) puts the agent's session on the left and a pane on the right. Name a target (an app's folder, a binary's path, a website's address) and what you want to understand; the agent investigates in its own session with the tools of [REA](https://github.com/morluto/rea), the "Reverse Engineer Anything" MCP server, and changes nothing.
- **The report.** Drawn beside the session as the agent writes it: what the target is, how the feature works as an animated diagram, the data and interfaces, findings with their evidence marked confirmed or inferred, what could not be determined, and a plan for building your own version.
- **Build it in my project.** The agent writes your own version from the behaviour the report describes, with tests: its own code, nothing copied from the target.
- **REA is set up by you.** The pane says whether REA is registered with Claude Code for the agent's folder; if it isn't, run `npx rea-agents setup` in a terminal and restart the agent's session. The app installs nothing. Native binaries also need Hopper, Ghidra, IDA or Kuna.
- **What it is for.** Software you own or are allowed to analyse. The agent is told to analyse only, not to work on getting around licence checks, copy protection or sign-in, and not to collect credentials or personal data.

## 1.49.0 (2026-11-14)

- **Decide.** **Decide** in the top bar (or `q`, `#decide`, `agentmgr decide`) helps with the decisions, not only the tasks. A plan waiting for review or an agent's question comes with its options, the one recommended, why, the evidence, the risk, how sure it is, and whether it is hard to undo; one click carries out any option, and the same recommendation is on the item's Inbox card. The reasoning is the AI judge's, on your own plan, within its daily budget; with the judge off nothing is recommended or decided.
- **Standing decisions and autonomy.** A call you keep making is offered as a standing decision once three of your decisions agree (or write your own); when one applies it is carried out for you and reported under **Handled for you** and by the new *decided* alert. Per project you choose how much may be decided without you: ask everything, only standing decisions (the default, so nothing changes until you make one), what is sure and easy to undo, or most things. Anything hard to undo always waits for you unless a standing decision covers it.
- **Try both.** A question's options, each tried by its own agent as a race, so you decide from the results.
- **Priority by impact.** Each project's open backlog ranked by what it is worth now (the nearest date, what it unblocks, risk removed), with the reason beside each item; **Use this order** reorders the queue.
- **Dates at risk as choices.** A date that is at risk or late is laid out as three choices: hold the least valuable queued items until after it, move the date, or run more agents. One is recommended; picking one carries it out and records it in the decision log.
- **Looking back.** Two days after a decision, what followed it; for the ones that went badly the judge writes the lesson, and the lessons are given to the next recommendation. The decision log now also says why, who decided, and how it held up.
- **Runbooks for the support team.** **Plan → Runbooks** (or `agentmgr runbook`) writes a runbook from a release ticket (with what it links to and its fix versions), every ticket of an epic, or a project's code changes in a time frame: what changed, what customers may see, how to check it, troubleshooting, rolling back, when to escalate, and replies to send. It states only what the tickets and code support and lists the rest under *To confirm with engineering*. Edit it, revise it with a note, copy or download it as Markdown, or print it.
- **Fix.** AI News showed a weekday instead of "Today" for a release dated today ahead of your time zone.

## 1.48.0 (2026-11-13)

- **OS.** **OS** in the top bar (or `u`, `#os`, `agentmgr os`) shows the computer the agents run on and how loaded it is right now: the processor in use and the load average against the number of cores, memory and swap, and the free space on your disks, with a line of the last ten minutes for processor and memory. A tag sums it up: light load, busy or heavy load.
- **What takes it.** Each open agent session with the processor and memory it takes, counting everything it started (click a name to open the agent), and the busiest processes on the whole computer. Also the basics: name, system, kernel, processor and cores, memory, uptime, addresses and the app's version. It reads again every 3 seconds while open; nothing leaves the computer.
- **Running, as a filter.** **N running** above the agent list is clickable: it lists only the agents whose session is open; click again for all.

## 1.47.1 (2026-11-13)

- **Lists scroll on a small screen.** In AI News, Plan and Bugs the list ran past the bottom of the window on a phone (or any screen shorter than the list) and was cut off; it now scrolls inside the window.

## 1.47.0 (2026-11-13)

- **Plan.** **Plan** in the top bar (or `c`, `#plan`) has three tabs: Dates, Decisions and Debt. Its badge counts dates that are late or at risk.
- **Dates.** Give a project its code complete, RC and GA dates. Each has a checklist: the app counts agents still working, unfinished backlog, open or failing pull requests and critical or high bugs, and you tick the rest (scope agreed, release notes, docs). A date is on track, at risk (a week or less away with counted work open), late or reached. **Show** opens what is behind a count; **Have an agent do it** puts an item on the project's backlog. Reminders come 14, 7, 3 and 1 days ahead, on the day and once when a date passes, with what is still open; dates show in Today from two weeks out. `agentmgr dates [project] --cc --rc --ga`.
- **Decisions.** One log of what was decided and why: plans you approved or sent back with your notes, your answers to agents' questions, and the decisions in each agent's design doc. Entries stay after the agent is deleted. Add your own, filter by project or words, copy as Markdown. `agentmgr decisions [project] --md`.
- **Debt.** Files ranked by how often they changed in 90 days, how many of those changes were fixes and how tangled they are, from git history, scanned weekly. **Hand to an agent** queues a refactor task; **Not debt** sets a file aside. `agentmgr debt [project] --scan`. Turn it off with `"debt": { "enabled": false }`.
- **Your day.** Paste your calendar's private iCal address (Google or Outlook) in Today and it opens with your meetings, the free time between them with what needs you placed in it, and the agents or issues each meeting names. Read-only; the address stays on this computer and isn't shown again.
- No model calls are added by any of this.

## 1.46.0 (2026-11-13)

- **Debug.** **🐞 Debug** in an agent's detail (or the **Debug** tab of the split) puts the agent's session on the left and a debug pane on the right. Say what goes wrong (a failure, E2E instability at max scale, slowness under load) and the agent investigates in its own session: it reads the code and logs, reproduces and measures where it can, and changes no code yet.
- **The report.** Drawn beside the session as the agent writes it: animated diagrams of the code path and the data flow, with where it breaks outlined red and what is only suspected dashed amber; the order of events for timing and load problems; findings with evidence, marked confirmed or suspected; the likely causes; and recommended fixes with how to verify each.
- **Follow-ups and fixes.** **Ask** continues the investigation and brings the report up to date. **Apply fixes** has the agent make the fixes you name (or the ones it recommends), verify each and record the result before and after. From the terminal: `agentmgr debug <agent> "<what goes wrong>"`, and `--fix`.

## 1.45.0 (2026-11-13)

- **AI News.** **AI News** in the top bar (or `l`, `#news`, `agentmgr news`) lists what the frontier labs released in the last 30 days, newest first and grouped by day. Each entry has its lab, a summary of a sentence or two, a link to the release and the links from the note. Filter by lab or by words; what arrived since you last looked is marked *new* and counted on the button.
- **Where it comes from.** The release notes of the Claude Platform, Claude Code, the OpenAI API and the Gemini API, read every 6 hours, and a web search once a day for the other top labs (xAI, Meta, Mistral and the rest). **Refresh** and **Search top labs** look now. Add release notes of your own with `"news": { "custom": [...] }` in config.json.
- **Model calls, on your Claude plan.** One tool-less call per 25 new entries for the summaries (each entry once), and one Claude Code call a day for the web search, allowed only to search and read the web. What the search finds is as reliable as a web search: check the link. Turn either off with `"news": { "summaries": false, "search": false }`.

## 1.44.0 (2026-11-12)

- **Whose session is this?** Expanded, in full screen and on a phone, the terminal bar shows the agent's name on the left, on every tab (Claude, Code, Shell, Browser). It follows a rename, and its tooltip has the agent's task.
- **Due in Actions.** A **Due** tab lists every action with a due date that isn't done or removed, soonest first with overdue ones at the top; ones without a fixed date ("next sprint") come last. Due dates read "overdue 3 days", "due tomorrow", "due Friday" (the tooltip has what was said), overdue ones are red, and the tab is outlined red when something is overdue. `agentmgr actions --due` prints the same list.
- **Due dates are read from when they were asked.** "By Friday" asked last week is that Friday, now overdue, not the next one; Actions and Today agree.
- **Overlaps in a panel of their own.** An agent's overlaps with other agents are behind **⚔ Overlaps** (with the count) in its detail, next to Overview and Questions, instead of taking room on the page. The agent list's ⚔ marker and the Inbox are unchanged.

## 1.43.0 (2026-11-11)

- **An MCP session of its own.** Each folder (your home folder or an agent's workspace) gets one Claude Code process for MCP, separate from any agent's session. Listing servers, signing in, reconnecting and calling a tool make no model call and don't interrupt an agent. It closes after 15 minutes unused; **Refresh all** starts a new one.
- **Sign in to MCP servers.** A server that needs it shows **Sign in** (or `agentmgr mcp signin`), which opens its sign-in page. Claude Code keeps the tokens; the app never sees them. From another device, paste the address the browser ended on.
- **Reconnect one server** with **↻** (or `agentmgr mcp reconnect`), leaving the others alone.
- **Run a tool directly.** **Run** with JSON arguments (or none) calls the tool with no model call and shows its output as it is; plain words still go through a one-off Claude Code call allowed only that tool, and **Run in agent session** asks the agent. The last 30 runs are kept with their results, and **↗ Window** opens the panel on its own (`#mcp`). The `mcp.run` plugin policy now gets `where`.
- **Update from the app** shows an in-page dialog with live progress (install, restart, reload) instead of a browser confirm and a short toast.

## 1.42.0 (2026-11-11)

- **MCP servers and tools.** **MCP** in the top bar (or **MCP tools** in an agent's detail, or `agentmgr mcp [agent]`) lists the MCP servers Claude Code has in your home folder or an agent's workspace: your own, the project's `.mcp.json`, claude.ai connectors and plugins' servers. Each shows its status, where it comes from and its tools. Listing makes no model call, and secrets are never shown.
- **Run a tool.** **Run in session** tells the agent to use it, with its conversation and context. **Run once in workspace** (or `agentmgr mcp run`) is a separate one-off call that may use only that tool and shows what it returned, without interrupting the agent. Destructive tools need a second click, and plugins can refuse one-off runs with the `mcp.run` policy.

## 1.41.0 (2026-11-11)

- **Estimate.** A human time estimate for planning any Jira fix or feature: how long one experienced developer would take to do it by hand, without an AI agent. It's split into tasks of a day or less, each with optimistic, likely, pessimistic and expected hours and a total. Work over about 3 days gets a suggested split into tickets, and it lists the roles, assumptions and risks.
- **Documentation.** The docs for the change, written from the actual diff: what's new, how to use it, configuration, upgrade notes and which docs to add or update. When the change touches an HTTP API, it includes an OpenAPI 3.0 spec of the changed endpoints; **Download OpenAPI** saves it as a .yaml file.
- Both sit with the other documents (Analysis, Design and the rest), and are included in **Write all**, `agentmgr doc`, Google Drive publishing and the side pane.

## 1.40.0 (2026-11-11)

- **A calmer agent list.** No summary line under each name (it's the name's tooltip, and search still finds it); the engine, container, assistant and playbook tags move to the line below. The project name shows where the branch was (the branch is in its tooltip).
- **Open sessions stand out** with a green background, a little stronger while the agent is working and when selected.
- **Overview and Questions panels.** In an agent's detail, **Overview** (the AI review, marked *new* until you've seen it) and **Questions** (open questions with their answer buttons, and what you answered) sit next to **Review changes**, each in its own panel, instead of filling the page. Prompts, limits, stuck warnings and overlaps still show on the page.

## 1.39.0 (2026-11-11)

- **Limits: agents carry on after a usage limit.** When an engine stops at a usage limit or exhausted quota ("5-hour limit reached ∙ resets 3pm", Codex's "try again at 3:05 PM") or a busy or failing service (429, 529 overloaded, 5xx), the inbox shows a **Limit** card with the message and when it resets, read in the time zone it names. A minute after the reset the agent is told to continue (a busy service: after 5 minutes), at most three times an hour; `"limits": { "autoResume": false }` turns that off. **Continue now** does it at once.
- **Continue on another engine.** From the Limit card, **Continue on Codex** (or any other installed engine), or `agentmgr continue-on <agent> <engine>`: a new agent in the same folder and branch, started with the request, the brief and the end of the conversation. It owns the folder from then on; the old agent is closed, says where the work went, and deleting it leaves the folder.
- **Approval rules for every repo.** Once you've allowed a command in 2 repos, the inbox offers it for every repo; accepted, agents in any repo stop asking about it.
- **Read-only commands never ask:** `ls`, `pwd`, `wc`, `git status`, `git diff`, `git log`, `git show`, `git blame`, `git rev-parse`, in every repo (plain commands only; chained or redirected ones still ask). `"rules": { "readOnly": false }` turns it off.
- **Codex agents learn approval rules too:** their "run the following command?" prompt names the command in the inbox, your yeses count toward a rule, and allowed rules answer them.
- **Close idle sessions after hours.** Settings → Open agents → "Close sessions idle for N hours" (or `agentmgr cleanup --idle-hours 4`): open sessions quiet that long close on the same rules as the open-agent limit, and resume with their conversation when you open them. Off by default.

## 1.38.0 (2026-11-11)

- **The top bar fits the window.** View buttons that don't fit go, in order, into a **More ▾** menu at the end of the row (with a dot when one of them has a count); the filter gives up its room first, and below 1100px the title and connection text step aside for the logo and a coloured dot. **+ New agents** and your menu always stay in view.
- **Split screen: one session in two views.** When a session shows in more than one place (the main panel, a group, another window), the view you type in or click sets its size; the others show it at that size with the font scaled to fit, instead of wrapping oddly.
- **Split screen keys**, also from inside a terminal: **Cmd+\\** on a Mac or **Ctrl+Shift+\\** splits right (add Shift on a Mac, or Alt, to split down), **Ctrl+Shift+1…6** goes to a group, **Ctrl+Shift+X** closes the active one. They're listed under **?**.
- Fixed: plain **Ctrl+\\** in a terminal split the screen *and* reached the agent as Ctrl+\\, a quit key. It now only goes to the terminal.
- Fixed: a terminal reconnecting in the main panel took the keyboard away from the split-screen group you were working in.
- Tests now drive the page in headless Chrome (`test/browser.test.js`, skipped without Chrome): the top bar at several widths, and the split screen end to end.

## 1.37.0 (2026-11-10)

- **Split screen, as in VS Code.** The area beside the agents list splits right or down into groups, each showing an agent's session or one of its shells, next to the usual panel with the agent's details. Split with **⊞ Split screen** in the terminal bar, **Ctrl+\\** (Ctrl+Shift+\\ splits down) or the buttons on a group; up to six groups. Load a session into a group by dragging an agent onto it (onto its right or bottom edge to split there), from the group's menu (open sessions first), or by clicking an agent in the list while that group is active. In a group you can switch to its shells or open a new one, resume a closed session, or move it to the main panel. Dividers resize; the layout and what each group shows are kept per browser. Narrow screens show the main panel only.
- Fixed: a built agent's test run or package that finished after the agent was deleted could crash on saving its state.

## 1.36.0 (2026-11-10)

- **Open sessions are always at the top of the agents list.** Agents needing your input come first, then working ones, then open sessions waiting for a prompt, in every list order. In **By project**, projects with an open session come first and, inside each project, open sessions come before the rest. The *last N days* filter no longer hides an older agent whose session is open. The **Running first** order is gone, since every order now does this; a saved choice falls back to **Recently used**.
- Fixed a flaky end-to-end test: the Eval's one-minute timer could redo an Eval the test had set by hand.

## 1.35.0 (2026-11-09)

- **Flaky CI is caught before it reaches the agent.** When GitHub Actions checks fail on an agent's pull request, the failed jobs are run once more on the same commit (`gh run rerun --failed`) before the agent is told. If they pass, the checks are marked **Flaky** on the pull request's row in the Land tab and nothing is sent; if they fail again, the agent is told, and that it failed twice. Checks from other CI systems, and a re-run GitHub refuses, go to the agent straight away as before. Once per commit; turn it off in the Land tab's settings.

## 1.34.0 (2026-11-08)

- **Merge on the Eval.** A pull request is *sure to merge* when its agent's Eval is 100%, the app's own test run passed on the very commit the pull request is at with nothing left uncommitted, a reviewer approved it, and GitHub has it ready. The Land tab lists these first, marked **Sure to merge** with the Eval's percentage; a ready pull request that isn't sure says why (for example "The tests ran on a different commit than the pull request is at"). Turn on **Merge on the Eval** in the Land tab's settings and these merge on their own: each commit is tried once, your policies and branch protection still apply, and a merge that fails says why on the pull request's row. Off by default; the approval requirement can be turned off.

## 1.33.0 (2026-11-08)

- **Eval for each Jira change, with a confidence.** When an agent on a Jira issue says it's done, the app runs the project's tests again itself, on the change as it is (the test command is found in the project's files, or set once per project), and works out an *Eval* from evidence, not from the agent's word. It covers:
  - the tests the agent actually ran in its session and their results;
  - the app's own test run;
  - each acceptance criterion and what proves it;
  - CI on the pull request and the AI judge's review;
  - the brief's checks and the micro benchmarks;
  - what is still pending.
  The **confidence** comes from fixed rules over these: it is **100% only when** the tests pass when run again on the code as it is now, every criterion is met, CI and the judge agree, and nothing is pending. A change made after the run takes it below 100% until the tests run again. It shows as a percentage on the agent, in the Jira list and, for issues done but under 100%, in Today. From the Eval: *Close the gaps* sends what's pending to the agent, *Run tests again*, *Copy for Jira* (Markdown), and *Post to PR* (a comment, only when you press it).

## 1.32.0 (2026-11-08)

- **Micro benchmarks per module, for Jira issues.** The Map has a *Speed* view: click a folder where speed matters, *Benchmark this folder*, and optionally name the Jira components or labels that mean it. An agent on a Jira issue then benchmarks that module when its issue names it (a component or label, or the folder in the request), or when its change touches it: if it says it's done without having measured it, it's asked to once. It runs every case before and after its change on the same machine, and adds cases for what it changed. A module's benchmarks are kept on this computer, outside the repository, so the next issue on it runs the same ones and the numbers line up. Each issue's numbers show on the module (case, before, after, change), and the folder is coloured by what the last issue did to its speed. A case more than 5% slower shows in Today as *Slower*, with *Ask to fix* (the agent makes it as fast as before, or says why it can't be) and *It's fine*. Jira issues' components and labels are now read along with their summary.

## 1.31.0 (2026-11-08)

- **Bugs on the Map.** The Map has a *Bugs* view (next to *Agents*): each folder is coloured by the bugs hunts found in it, the worst weighing most, plus a little for how often it changed in the last 30 days, and its bug count shows on it. Bugs that come with their path through the code (`file:line` steps) are drawn as arrows from folder to folder along it: the hot paths, thicker where more (and worse) bugs go the same way. Folders no hunt has looked at are hatched. Click a folder or an arrow for its bugs, with *Fix* and *Evidence*, or *Hunt here* to start a hunt on that folder.

## 1.30.0 (2026-11-07)

- **Bug hunts fix what they find.** Turn on *Fix automatically* on a hunt, and the bugs it finds at or above the severity you pick (high and up by default) are fixed without you: each by its own agent on its own branch, which must add a test that fails before the fix and passes after, and pass the whole suite. The hunt's test command (optional) is run on the fix too, and the AI judge, when it's on, reviews the change. Only then is a **draft** pull request opened, with the bug, the test and the checks in its description; nothing is merged. They show in Today as *Fix ready* and under Bugs → *Draft PRs*. At most 3 a run, within the hunt's cost limit. A fix that doesn't hold up stays in the list with the reason, and with *file it as an issue* on, it's filed on GitHub so it isn't lost.

## 1.29.0 (2026-11-07)

- **Questions for you, with answers ready.** The assistant now also finds questions put to you in Slack (and email and meeting notes, with those on), including ones you're only copied or mentioned on, and prepares an answer for each: it reads the thread and checks the code of your projects, Jira and docs. They show in Today (*Asked you* is pressing, *CC'd* can wait) and under Actions → Questions, with the draft to *Copy*, *Edit*, or *Draft again*, and *Thread* to open where it was asked. A question without a draft has *Draft an answer*, which starts a session that researches it. Nothing is ever sent for you. (`agentmgr actions add --question … [--cc]`, `agentmgr actions answer <id> "<text>"`.)
- **Answer agents right in Today.** An agent's question shows the choices it offered as buttons (or press 1–6) and a box to type an answer; a permission prompt shows its options. No need to open the session.
- **Finish work with no pull request.** When an agent is done but opened no pull request, Today and the Jira list offer *See changes* (the diff), *Open PR* (commits what's left, pushes and opens one, titled after the issue) and, in Today, *Send back* with a note.
- **Snooze everywhere.** Actions, Jira issues and questions can be snoozed until tomorrow 9am (*Snooze*, or `z`); they come back by themselves. Snoozed ones are under the new *Snoozed* filters and in Today's *Set aside*, with *Bring back*.
- Typing in a box in Today, the Jira, Actions or Bugs list is no longer interrupted when the list refreshes.

## 1.28.0 (2026-11-07)

- **Bug hunts.** *Bugs* (or `b`) runs agents that look for bugs in the background, in a project or one folder of it: in what changed since the last run, or the whole module a part at a time, for any bug or the kinds you pick (races, error handling, leaks, security, data). A hunt runs by hand (*Hunt now*) or every night, one at a time, and stops at its cost limit. The hunter reads the code and runs the tests on its own copy and never commits or pushes. Each bug must come with evidence (a failing test, or the path through the code), and the AI judge checks each one against the code: only those that hold up are listed, worst first, and nothing is reported twice. On each: *Fix* starts an agent with the finding and its test, *File it* opens a filled-in GitHub issue (or copies it as Markdown), *Not a bug* keeps it from coming back, *Snooze* hides it until tomorrow or Monday. Critical and high ones show in Today.

## 1.27.0 (2026-11-07)

- **Jira on your company's own address.** With your site saved in Settings → Jira, every issue's summary and status are asked of that site, whatever address its link has (links often use the company's own domain, like `jira.company.com`, while the API answers on `company.atlassian.net`). A site that sends the API on to its Atlassian address is followed there (and only there). When Jira says it can't find an issue, the Jira list says so: usually the email in Settings isn't the one you sign in to Jira with.
- **Bring back what you set aside, and undo.** Today has a *Set aside* section listing what you skipped, marked done or removed, each with *Bring back*, and *Bring all back*. Skip, Done and Bring back offer *Undo* on their message (or press `u` in Today). The Jira and Actions lists offer *Undo* after each change too, and *Bring all back* on their Skipped, Done and Removed filters. Messages now show over an open window, so their buttons can be clicked.
- **Report a problem or idea.** In the menu (☰), *Report a problem or idea…* takes a title, the details and a screenshot: paste it (⌘V), drop an image, choose a file, or capture the screen. The report is kept on your computer (`support/` in the home folder), and GitHub opens with a new issue filled in, including the version, OS and which lists are on (no names, folders or tokens). The screenshot is put on your clipboard to paste there. Nothing is posted until you submit it on GitHub.

## 1.26.1 (2026-11-07)

- **Jira says why it isn't working.** When your Jira site can't be used (the token isn't accepted, the site sends a sign-in page, it can't be reached), the Jira list and Today say so in words instead of just showing no summaries or statuses. Settings → Jira has a **Check Jira** button that asks the site for your open issues and says how many it found, or why it couldn't.
- **Jira Server and Data Center.** With no email, the API token is sent as a personal access token, and the older API those sites have is used when Jira Cloud's isn't there. The site address may have a port and a path (`https://jira.company.com:8443/jira`).
- **Skip, Done and Remove work on every issue in the list.** Before, an issue listed through its agent, whose request named it after other words rather than starting with its link, could fail with "not on the list".
- **↻ asks Jira again.** Refreshing the Jira list or Today fetches statuses again rather than using those from the last few minutes.

## 1.26.0 (2026-11-07)

- **Today: what needs you, in one list.** The Today button (or `y`) gathers what the other lists know and puts the most pressing first: agents stopped at a prompt or waiting for your answer, overdue and due-today action items, issues and pull requests ready for your review, review requests, then the rest (actions due later, new Jira issues, stuck agents, follow-ups). Each says why it's there ("due today · asked by Pat · in Slack", "Blocked: staging credentials"), and the usual decision is a click or a key away: Done, Skip and Discuss for actions, Assign for new issues, Review it for a requested pull request, Open for the rest. Listen reads the top of it aloud. Lists turned off in Settings are left out. The button's count is the pressing ones.

## 1.25.2 (2026-11-07)

- **Designs, Reviews and Value: bigger too.** Drag the corner to any size, or fill the window with ⤢ (or `f`), as in the Jira and Actions lists.
- **Fixed: Close all could leave an agent open without saying so.** An agent busy when you clicked, which finished while the others closed, was neither closed nor listed as left working; it's now listed as left open.
- For contributors: `npm test` runs the end-to-end tests in parallel slices, each with its own daemon (`E2E_PARTS=1` for one), about three times faster; several timing-dependent tests no longer fail now and then.

## 1.25.1 (2026-11-06)

- **Jira and Actions lists: bigger.** Drag the corner to any size, or fill the window with ⤢ (or `f`); it's remembered. Filled, an issue's summary and synopsis show in full.
- **Fixed: choosing an action with the mouse didn't stick.** The list redraws every few seconds while agents work, which threw away an open dropdown before you chose; it now waits until you've picked.
- **Fixed: a key could act on the wrong issue.** Clicking a row now selects it for the keys, a key pressed in a row's dropdown acts on that row, and when the selected issue leaves the list (skipped, removed) the one now in its place is selected instead of the top one.
- **The Jira summary on every row**: an agent's issue shows its summary and synopsis from your assigned-issues search too, and messages name issues by summary.

## 1.25.0 (2026-11-06)

- **Actions: what's asked of you in Slack and in meeting notes, in one list.** The assistant reads your Slack messages and mentions and your meetings' Notes by Gemini on its checks, and lists what's asked of you (or what you agreed to do) with who asked, where (a link), when and any due date. Decide on each on the left (assign to an agent, skip, done, remove), kept across restarts and changeable any time; **Discuss** talks one through with Claude in a session of its own, which suggests what to do and drafts any reply, but never sends anything. Turn it on under Assistant (on by default for new and existing setups); `agentmgr actions` lists them.
- **Turn off what you don't use**: Settings → What you use has Jira, Slack and Meeting notes. Off, its list and button are hidden and the assistant stops looking there; changes reach a running assistant with its next check. Settings also has your name and email, so the assistant knows what's asked of you.
- **More keyboard shortcuts**: `o` Actions, `h` Assistant, `,` Settings. In the Jira and Actions lists, `j`/`k` move between rows, `a` `s` `d` `x` assign, skip, mark done or remove, `c` discusses an action, Enter opens the source, `[` `]` switch filters. In the standup, Space plays or pauses and ← → move between agents. `?` lists them all.

## 1.24.0 (2026-11-06)

- **Your action on each Jira issue: assign, skip, done or remove.** A picker on the left of every issue in the Jira tab. Your choice is kept by the daemon, so a restart or an update doesn't ask again, and you can change it any time (a removed issue is under Removed, to bring back). Assign starts an agent for an issue not started yet. The assistant doesn't propose or start agents for issues you skipped, marked done or removed. Also `agentmgr issues set <assign|skip|done|remove|clear> <keys...>`.
- **Every open Jira issue assigned to you is listed**, epics too, until it's closed or integrated, with or without an agent. Needs your Jira site, email and API token in Settings → Jira.
- **A synopsis under each issue**: what it's about in a sentence or two, from its Jira description (or the agent's design doc).
- **A clearer standup voice.** The standup used a different voice for each agent, picked from every voice installed, and on a Mac that includes the old robotic ones. Now it uses only the clearest on-device voices (Premium, Enhanced and Siri voices first), names are read as words, and you can pick one voice under the player; it's used for everything read aloud. Online voices (Chrome's Google ones) are offered but never picked for you, since they send the text to Google.

## 1.23.1 (2026-11-06)

- **Diagrams that fail to draw no longer litter the page.** Mermaid's "Syntax error" picture was left at the bottom of the page when an agent's diagram didn't parse. Now the diagram's own spot says it couldn't be drawn and shows its source. A diagram whose node labels have unquoted parentheses or braces (`A[GetView(s)]`, which agents often write) is drawn again with those labels quoted, so most of them now draw.
- **The page reloads itself after an update.** While restarting, the old daemon keeps serving the old version until its agents are closed, so a reload during that time (even Shift+Reload) still showed the old one. Now any open page, including one on a phone over remote access, reloads by itself as soon as the new version is up.

## 1.23.0 (2026-11-06)

- **Reviews.** Reviewer agents for other people's pull requests. **Reviews** (or `g`) lists PRs where your review is requested; tick them, or paste any PR link. A reviewer works read-only on the PR's head: a verdict (approve, approve with nits, blocked), the approval blockers with file, line, why and what would resolve them, critical questions for the author, risks, test gaps and nits. Tick what to send and **Post as pending review** (a draft review under your name that you submit on GitHub), or **Copy**. When the author pushes, the reviewer re-checks its blockers. **🔊 Explain** reads it aloud. The assistant's GitHub reviews source starts reviewers, or only lists them when you pick. `agentmgr review <PR>`, `agentmgr reviews` (`show`, `post`, `dismiss`).

## 1.22.0 (2026-11-06)

- **Value.** A **Value** button (or `v`) shows what the delivered work is worth, by day, week, month and quarter: engineering hours saved (valued at your loaded hourly rate), other savings, potential revenue and strategic weight, against the AI cost and your own time (leverage, value per AI dollar). Each delivered item (its pull request merged, or done without one) gets an estimate from one short model call, with reasons; correct any figure and yours win, marked ✎ in reports. Weekly, monthly and quarterly reports (daily if you like) go to Slack and, if you choose, a Google Doc, and are saved in `~/.agentmanager/value` with `value.csv`. `agentmgr value` (`edit`, `estimate`, `report`, `set`).
- **Jira summary.** A **Jira** button (or `i`) lists every Jira or Linear issue an agent works on, the ones waiting for your review first, with a count on the button: the issue and its Jira status, where the work stands (ready for your review, needs your answer, approved but not merged, checks failing, merged), its plan (steps done, approval) and design doc (read it here, its page and Google Doc), its pull request and checks, and a link to the agent's session. **Copy** puts the list on the clipboard as a Markdown table. From the terminal: `agentmgr issues` (`--all`, `--markdown`, `--json`).
- **Pick which Jira issues get agents.** **Let me pick** in **Assistant** (`agentmgr assistant set --pick-issues on`): the assistant lists new Jira and Linear issues assigned to you under **Jira → Not started** instead of starting agents for them. Tick the ones you want and **Start**; agents start only for those. **Dismiss** takes the rest off the list for good. Also `agentmgr issues propose`, `start` and `dismiss`.
- **Explain the review, by voice.** **🔊 Explain** on each pull request (in Jira, Land and the agent's AI review) reads a short briefing for the person about to review it: the issue, what the PR does (from its design doc or walkthrough), its state and checks, what the AI review found met, missing and risky, the high-risk changes, open questions, and what's left before it can merge. It starts at once (no model call); Review's change-by-change walkthrough goes deeper.
- **Designs.** A **Designs** button (or `d`) lists every agent's design doc, the ones waiting for your review first: its name and summary from DESIGN.md, the agent and its issue, and links to read it here, its design page, its Google Doc and the specs it builds on. Search, filters and **Copy** as Markdown. `agentmgr designs` (`--waiting`, `--markdown`, `--json`).

## 1.21.0 (2026-11-06)

- **Map: where agents are in the code.** A **Map** page (or `m`) shows a project's folders as tiles with each agent on the folders it's changing or reading now. Two agents that changed the same file are joined in red; one reading a file another changed is joined with a dashed line, the warning before they collide, and each is spelled out above the map.
- **Standup.** Every weekday morning (or on demand: **Standup**, or `p`), each agent's news is read aloud in its own voice: what it did, what it's on and what it needs from you, the ones that need you first. It stops on those with their questions beside it: answer by tap, or by voice (read back, sent on "send"). Worded by one short model call; a Slack alert says when it's ready.

## 1.20.0 (2026-11-06)

- **Review comments reach the agent while its pull request is open.** New comments, reviews and line comments on an agent's open pull request are sent to it in one message (waking it if closed), checked every couple of minutes; it makes the changes, pushes and replies on the pull request. Only the repo's owners, members and collaborators (and review bots on the code) count; approvals, resolved threads and the agent's own replies don't. On by default: **Send new review comments** in the Land tab, `agentmgr land set --fix-comments off`, or `"landing": { "fixComments": false }`.
- **Demo page and micro benchmarks, as options.** Tick **Demo page** on the new-agent form (`--demo-page`) and, once the change works, the agent makes a self-contained sample page showing it with real inputs and outputs, published as a claude.ai Artifact and opened here (sandboxed) with **Demo page ↗**. Tick **Micro benchmarks** (`--benchmarks`) and it times the code it changed before and after, writing a results table you open with **Benchmark**, also folded into the pull request description. Both are off by default (`"demoPage"`, `"benchmarks"` in config.json).
- **Watch: agents side by side.** A **Watch** page (top bar, or `#watch`) shows every running agent's live session at once, up to 12, so you can follow them without clicking from one to another. **Fit** puts them all on screen; an agent waiting on you gets a red border and a count at the top; click a tile and type to answer it in place, or click its name to open the agent. Filter by running, waiting on you or working, and by project.
- **Keyboard shortcuts.** Quick actions without the mouse: `j`/`k` to move through agents, `Enter` for the terminal, `r` review changes, `s` resume, `Shift+X` close, `e` edit, `n` new agents, `a` Ask Agent, `/` filter, `w` Watch, `1`-`5` tabs; `Ctrl+Shift+↓`/`↑` jump between agents' terminals and `Ctrl+Shift+L` leaves one. **?** (or **Keyboard shortcuts…** in the menu) lists them.
- A live browser tab keeps trying for its first picture and title for up to 15 seconds when Chrome is slow to start, instead of staying blank.

## 1.19.0 (2026-11-05)

- **Design docs, written automatically.** Once its plan is settled, a task agent writes a short design doc and publishes it as a claude.ai Artifact; the link goes in its brief. The doc covers a summary, the architecture, the design, the data flow and the decisions and risks, with at most three small diagrams and no repeats of the spec or plan. When the work is done, the agent brings it up to date at the same link. It's on by default; untick **Design doc** on the new-agent form, use `agentmgr add --no-design-doc`, or set `"designDoc": false`. View it under **Design doc** next to Intent · Spec · Plan; it's also folded into the pull request description.
- **Publish to Google Drive.** One button (or `agentmgr publish <agent>`) puts all of an agent's documents in a Google Drive folder, one Google Doc each: the brief, intent, spec, plan, design doc and any documents written. It goes through your Claude account's Google Drive connector. Publishing again replaces them with the latest, moving the earlier ones to the trash.
- A live browser tab you open always shows the page: when the page is holding still and Chrome sends no picture, a screenshot is taken instead of leaving the view blank. Its title is fresh too.

## 1.18.2 (2026-11-05)

- **Show one project's agents.** A project picker above the agents list shows only that project's agents (**All projects** for everyone). Each browser remembers it.
- **Newest first** orders the agents list by creation date, the newest on top.

## 1.18.1 (2026-11-04)

- **Planning moves into the repo by itself once it's cloned**, even with its terminal open: no more waiting for **Continue in repo**. It still waits until Claude is idle and you haven't typed for 15 seconds, so nothing is cut off. **Continue in repo** still moves it right away.

## 1.18.0 (2026-11-04)

- **Goals.** Give an outcome for today, this week or no deadline, across one or more projects (**+ Goal** in the Backlog tab, or `agentmgr goal add`). It's planned into tasks, one agent each, which go to the backlog and run until done; autopilot ships them where it's on. When all are finished, the outcome is checked against what was delivered and what's missing is queued, for up to 2 more rounds. Each goal keeps **completed**, **pending** and **follow-ups** current, with **Copy summary**, **Carry over** when overdue, and an optional look at the plan before agents start.
- **Work record.** What your agents got done is appended, as it happens, to `~/.agentmanager/worklog.csv`: pull requests opened, merged and closed, bugs fixed, issues filed and agents finished, with dates, links and costs. A weekly summary goes to `worklog-weekly.csv`. **Work record…** in the menu shows a period's totals, the weeks and the events, with **Copy summary** (Markdown for a review) and the files to download; `agentmgr worklog`. Agents now list issues they open as `- Filed:` lines in their brief.
- **Follow-up reminders.** The Inbox reminds you about recent agents that went quiet: work that isn't finished (still open, or closed by itself, the session cap or clean up), with a nudge to send, Resume or Close session; and finished agents whose session is still open, to close. **Later** snoozes a reminder for a few hours, **Not needed** until the agent is used again (`agentmgr remind`). Timing in config.json under `reminders`.
- **Close all** next to the agent counts closes every open session at once. The assistant stays open, and so do agents working right now unless you also choose **Close them too**.
- **Autopilot ships at a score.** Per project, choose when autopilot ships: when the scorecard says ready, as before, or at 80+, 85+, 90+ or 95+ (`agentmgr backlog autopilot <project> merge --target 85`). With a score set, work that isn't there yet, *Look at these first* included, goes back to its agent with its scorecard to improve, and ships once it's ready at the target. It waits for you when the tries run out (3) or when a try raised the score by less than 3 points. Items show their scores so far (*72 → 81 → 87*).
- Autopilot sends not-ready work back with the full scorecard, as **✨ Improve** does, instead of only the reasons, and up to three times instead of two (`"autopilot": { "rounds": 3 }`).
- **The agents list puts the most recently created or used agents on top.** It's one list now, each agent tagged with its project. Above the list, switch to **Running first** (running agents on top, then the rest) or **By project** (the grouped view as before). Each browser remembers the choice.

## 1.17.0 (2026-11-03)

- **Sessions go both ways with the Claude desktop app.** **Open in Claude desktop** on a Claude agent (and `agentmgr desktop <agent>`) continues its conversation in the desktop app through Claude Code's `claude --desktop --resume`. The agent's session here closes first, messages for it wait until you resume it here, and **Resume** picks up what was said in the desktop app. **Import** now lists sessions started in the desktop app's Code tab (marked **Claude desktop**, with their title there) and in editors. Before, it only listed sessions started from a terminal. A session open in the desktop app is protected like one open in a terminal: close it there, or continue a copy.

## 1.16.0 (2026-11-03)

- **Faster typing and switching with many agents:** the page no longer redraws everything on every agent update. Updates are drawn once per frame, only the views they touch are redrawn (another agent's update leaves the open agent's details and terminal alone), and lists change only the cards that changed. With 40 busy agents, the page's redraw work went from about 870 ms to 35 ms per 10 seconds. Add `?perf` to the address to see how long redraws take.
- Switching agents with a terminal open no longer leaves the previous agent in the address (a reload opened the wrong one).
- **Improve before review:** the review scorecard's score shows on the agent's row (📊 75), in its Results and on backlog items in review, before you open anything. **✨ Improve** sends the agent its own scorecard to fix: the low scores with why, the acceptance criteria not met or not verified, and where a reviewer would look. It's in Results, the scorecard, Review changes, backlog items in review, the inbox, and `agentmgr improve <agent>`. When the agent marks its brief done again, the changes are scored again, and the score shows how far it moved (*82 ↑7*).
- **The scorecard and the AI judge's review now run when an agent marks its work done, as documented.** Neither ever did: the brief was saved before the check for "newly done", so that check never saw the change. Expect one scorecard call per finished task agent (turn it off with `"scorecard": { "auto": false }`).
- A reopened backlog item's note of several lines arrives as one message instead of being sent line by line. This covers Autopilot's send-backs too.

## 1.15.0 (2026-11-03)

- **Autopilot for the backlog:** finished items go on to a pull request, and merged, without you, when the review scorecard says they're ready. Per project (🛫 in the Backlog tab, `agentmgr backlog autopilot <project> off|pr|merge`), off by default. *Open PRs* commits, pushes and opens the pull request. *Merge* also merges it once checks pass, updating a branch that fell behind. Not-ready work goes back to the agent with the scorecard's reasons (twice at most). Anything else waits in the Inbox as *Autopilot held*, with **Ship it**, **Review changes** and **Send back**. An item whose pull request merges is done. **Ship it** is on every item in review.
- **Requests you keep making become playbooks:** when you've typed alike requests 3 times (new agents and backlog items, with numbers, names, URLs and issue keys set aside), the Inbox offers **Make it a playbook?**. **Save as playbook…** opens the editor prefilled: the shared words become the request, the part that changes becomes `{{what}}`, and the projects they ran in become its projects. **Not now** stops offering it. Requests already saved as a playbook aren't offered. `"repeats": { "suggestAfter": 3, "enabled": true }` in config.json.
- **Commit all** no longer fails with `index.lock: File exists` when it lands on the app's own background `git status` of the same worktree. It retries for a moment.

## 1.14.0 (2026-11-02)

- **Fewer questions: approval rules.** When you allow the same command 3 times in a repo (`npm test`, an MCP tool, fetching from a site), the inbox offers **Always allow**. Allowed rules go to every Claude Code agent in that repo at launch and answer its open prompts, including the ones waiting when you allow it. Never offered for compound commands or ones that delete, escalate, publish or reach the network. Settings → Approval rules and `agentmgr rules` list them, with how many prompts each answered, and remove them.
- **Prompt cards say what they ask about:** "Wants to run `npm test`" (from the session's transcript) instead of only "Do you want to proceed?".
- **Yes to all:** several agents waiting on the same command get one card that answers them together.
- **Built agents' tests run in a throwaway copy** of the agent's folder: what a run writes (summaries, changed fixtures, memory) no longer stays in the agent or changes the next test's starting point. The copy keeps the agent's memory, not its engine sessions or run logs. A `workdir` outside the agent's folder is still used in place.

## 1.13.0 (2026-11-01)

- **Agents are built in an agent session.** **+ Build an agent** now starts an agent session that works in the new agent's folder (`~/.agentmanager/built/<name>/`) and goes straight to it. The session writes the analysis (`analysis.json`), `agent.yaml`, `instructions.md` and `tests.yaml`, and checks that the agent loads. You keep shaping the agent in that conversation, like any other session (terminal, resume, inbox).
- The session's page has a panel for its agent: status, tests, **Run tests**, **Start**/**Stop**, its chat, **Details**. Failing tests go back to the session with **Ask this session to fix them**.
- In the Built tab, each agent links to its session. The details dialog has a box that sends a change request to the session. Agents built before this get **Open a session for it**.
- Test results and executables built before the agent's latest change are marked as out of date. Deleting a built agent closes its session; the conversation is kept.
- **Fixes from building a real agent:**
  - A permission prompt is now flagged when newer Claude Code blinks a ⏺ beside the pending tool call. The blinking used to keep the session looking busy, so the prompt never reached the Inbox. This affects every session, not just build sessions.
  - agentkit agents can write files under a folder they're allowed: Claude Code ignores `Write(<path>)` allow rules, so each one now also gets its `Edit(<path>)` rule.
  - The test judge sees the files each test run created or changed, not only the agent's reply, and the Tests list shows them.
  - Build sessions read the agentkit reference without asking, and write the agent's files with their file tools.
- The build dialog takes an optional name; otherwise the name comes from the task's first words. `POST /api/builder/:name/change` sends a change request to the session from scripts.

## 1.12.0 (2026-11-01)

- **agentkit (phase 1): agents you build and run.** An agent is a folder with `agent.yaml` (goal, instructions, engine, MCP tools, allow/approve lists, triggers, loop, memory, interfaces); `agentkit run <agent>` runs it continuously. Each input is a run of plan → act → check (acting again on what's left, up to `maxSteps`) → reflect into memory, through an engine's CLI (Claude Code, Codex, Muse Code or an ACP agent), self-contained (only its own MCP servers; none of your personal Claude settings). Triggers: `every`, `cron`, `webhook`, `watch`. Interfaces: a chat page and HTTP API, A2A (agent card and `message/send` / `tasks/get`), ACP on stdio (`agentkit acp`), and an MCP tool (`agentkit mcp`, one tool `ask_<name>`). `agentkit init`, `check`, `run --once`. See [docs/agentkit.md](docs/agentkit.md).
- **Agent builder:** a **Built** tab with **+ Build an agent**: describe a task or workflow (attachments welcome) and pick an engine; one call designs the agent: an analysis (problem, inputs, outputs, risks), its `agent.yaml` and instructions, suggested MCP tools and 3–5 test cases. Review and edit the spec (checked on save), **Run tests** (each through the real runtime, judged against its expectation), **Start** it on this computer (its chat page and API), **Download** its folder. Built agents live in `~/.agentmanager/built/<name>/`; `/api/builder` for scripts.
- **Single executables and background service for agents:** `agentkit package <agent> [--platform]` makes one file (macOS arm64/x64, Linux x64/arm64) that runs the agent with no Node or agentkit installed: a Node single executable with the agent's files embedded, built on the official Node binary (downloaded from nodejs.org, checksum-verified, cached). Linux ones build on a Mac. The executable unpacks to `~/.agentkit/<name>/` and takes the same commands (`--once`, `acp`, `mcp`, `check`). `service install|status|uninstall` keeps an agent running in the background (launchd or a systemd user service: started at login, restarted after a crash). In the Built tab: **Build executable** for a platform, with download links.
- **Approvals and monitoring for agents:** tools on an agent's `approve` list now ask a person instead of being unavailable (Claude Code engine, through `--permission-prompt-tool` and the agent's own approver), on its chat page and in AI Agent Manager's **Inbox**; the first answer decides, silence past `approveTimeout` is a no, and the approve list wins over `allow`. Agents report to AI Agent Manager (runs, cost, results, open approvals; every 30s, at once after a run): the **Built** tab lists them under *Reporting in*. Agents started here report automatically; others connect with `AGENTKIT_REPORT_URL`, `AGENTKIT_REPORT_TOKEN` and, over remote access, `AGENTKIT_REPORT_CERT` (certificate pinning).

## 1.11.1 (2026-11-01)

- **Copy and paste in terminals on phones:** **Copy** and **Paste** in the terminal's key bar (and in the Terminal's bar). A phone can't select the terminal's text or paste into it directly, so Copy opens its recent output as plain text you can select (or **Copy all**), and Paste reads the clipboard (the phone asks first) or offers a box to paste into, then inserts it as one paste without pressing Enter.

## 1.11.0 (2026-11-01)

- **Inbox:** permission menus that newer Claude Code draws as one run of text ("Do you want to proceed? ❯ 1. Yes 2. … 3. No") get their choices again, so they can be answered from the inbox.
- **Cloud runners:** run AI Agent Manager headless on a server so agents keep working with the laptop closed: `docker/runner.Dockerfile` (AI Agent Manager, Claude Code, Codex, git, gh; data on a `/data` volume), `docker/compose.runner.yml`, and a Railway recipe in [docs/cloud-runner.md](docs/cloud-runner.md). It joins the hub by itself from `AGENTMGR_HUB_URL` and `AGENTMGR_HUB_CODE`, with the hub's new reusable **runner token** (`AGENTMGR_HUB_RUNNER_TOKEN`, at least 24 characters, compared in constant time) or an invite, and keeps its link across restarts; `AGENTMGR_HUB_ALLOW` sets what the hub may do. Move agents to it from the hub. `AGENTMGR_HUB_ALLOW_HTTP=1` allows a plain-http hub on a private network.
- **ACP agents:** any agent that speaks ACP (the Agent Client Protocol) is an engine: Gemini CLI, OpenCode, Goose and Qwen Code are offered when installed, and `"acp": { "<name>": { "command": ["…"], "label": "…" } }` in config.json adds others as `acp-<name>`. AI Agent Manager runs its own terminal client (`bin/acp-client.js`) in the agent's terminal: messages, tool calls and the plan as text, permission requests as a menu the inbox answers (Bypass allows them by itself), file writes kept inside the agent's folder, resume with `session/load`, and a session log it reads for usage, PR links, stuck detection and Explain.
- **Agents in containers:** **Run each agent in its own container** in New agents (or `agentmgr add --container`, or by default from Settings): the agent runs in Docker and sees only its own folder (at the same path), its repository's git data, its brief and uploads, not the rest of the computer. Its files are written as you. Sessions, resume, tracking and usage work as on the host; **Open shell** opens inside the container; stopping stops the container. Claude Code (signed in with a token from `claude setup-token`, saved in Settings → Containers or `agentmgr sandbox token`) and Codex (its auth.json, read-only). The image (Node, git, ripgrep, Claude Code, Codex) is built from `docker/agent.Dockerfile` with **Build image** or `agentmgr sandbox build`; `agentmgr sandbox status`. Limits and extras in config.json: `"isolation": { "cpus": 2, "memory": "4g", "network": "…", "mounts": […], "env": […] }`.

## 1.10.0 (2026-10-31)

- **Review scorecard:** an agent's changes scored 0-100 for Intent, Spec (each acceptance criterion met / not met / unverified, with evidence), Tests, Safety, Scope and Plan, with an overall readiness, a recommendation (Ready to approve / Look at these first / Not ready) and **Where to look**: the few hunks a person should read. Facts the app measures cap the model's scores (failing CI, failing checks, code without tests, plan steps ticked, unassessed criteria) and the recommendation follows fixed rules. At the top of Review changes, as a **Scorecard** document, as a badge in Land, in the PR description, and posted on the PR with **Post to PR** (posting again updates the comment). Runs by itself when the agent marks its work done (`"scorecard": { "auto": false }` turns that off); `agentmgr doc <agent> scorecard`.

## 1.9.0 (2026-10-31)

- **Intent, spec and plan:** each task agent now has INTENT.md (the request as given, its Jira summary, attachments and who started it; written by AI Agent Manager), SPEC.md (requirements, acceptance criteria, out of scope; the agent writes it before changing code) and PLAN.md (steps it ticks off), next to its brief. **Intent · Spec · Plan** buttons and the split view's Docs menu show them; Explain, the documents and AI review read the spec and plan; **Push & open PR** puts them in the pull request's description (intent in full, spec and plan folded). `"specs": false` in config.json turns the spec and plan instructions off.
- **Export diagrams:** every drawn diagram has **Copy image** (paste into Slack, a PR comment or a doc), **PNG** and **SVG**; a document with diagrams also downloads as one self-contained **.html**. Diagrams now use SVG text labels so they export as images.
- **Listen:** **🔊 Listen** reads Explain, the documents and the change walkthrough aloud with the browser's own voices (nothing leaves the device; works on phones). The walkthrough is read change by change, showing each as it's read. Pause, stop and speed (0.85× to 1.75×).

## 1.8.0 (2026-10-31)

- **Update from your phone:** **Update to …** and **About → Update and restart** now show over remote access too; the install and restart run on the computer and the page reloads when it's back. It installs only the official release, from where this copy came from.
- **Jira summaries:** an agent created from a Jira link shows the issue's summary as its description (in the list and its header, and as the issue's title under Bugs), fetched in the background from Jira Cloud. Until then, or when it can't be fetched, the words after the link. **Settings → Jira** takes your site, email and API token for private issues (also `JIRA_SITE` / `JIRA_EMAIL` / `JIRA_API_TOKEN`); only `*.atlassian.net` and that site are contacted, and the token goes only to that site. Saving fills in agents already created.
- **Theme:** Auto / Light / Dark in the ☰ menu, remembered in the browser; diagrams redraw in the theme's colors.

## 1.7.0 (2026-10-31)

- **Split view:** **◫ Split** in the terminal bar: the terminal (or a shell, or a browser tab) on the left, and Code, Docs (Diagrams by default, or any other document) or Changes on the right. Resizable and remembered.
- **Review: changes explained one by one:** **Explain changes** in Review changes puts an explanation above each hunk (what, why, risk, what to check) and **◀ / ▶** or **[ / ]** step through them in reading order, skipping hunks that moved since. A notice and **Explain again** when the code changed after.

## 1.6.0 (2026-10-31)

- **Changes explained one by one:** `agentmgr doc <agent> walkthrough` explains each hunk of an agent's changes (what, why, risk, what to check) in the order a reviewer should read them, from the same diff the review screen shows. The review screen and a split view for it come next.
- **Start at login:** a switch in ☰ → Settings installs (or removes) the login service, so the daemon and running agents come back by themselves after a restart, without a terminal command. Getting started lists it until it's on, and `agentmgr ui` mentions it when it's off. Same service as `agentmgr service install` (launchd on macOS, systemd on Linux).
- **Attachments:** **📎 Attach files** in New agents and Ask Agent: pick, drop or paste screenshots, logs and documents. Each agent gets its own copy, listed in its request, in a folder Claude Code and Codex can read without a prompt (a team or race shares one copy). Backlog items keep theirs until they start. CLI: `--file-attach <path>` on `agentmgr add` and `agentmgr ask`.
- **Ask Agent:** **Ask Claude** is now **Ask Agent**, with an Engine choice (Claude Code, Codex, Antigravity, Muse Code) and the engine's notice, if any. `agentmgr ask --engine <engine>`.

## 1.5.0 (2026-10-31)

- **Muse Code engine:** Meta's Muse Code CLI (`muse`) as a fourth engine: `--engine muse` or **Muse Code** in the Engine picker. Session adoption, resume (messages typed once idle), conversation and usage, trust and approval questions in the inbox, a clean stop, and Explain. The picker warns when Muse is in contributor mode. Stuck detection from commands and edits isn't there yet for Muse.
- **Terminals:** reloading the page no longer types the terminal's answers to old color and cursor queries into the program (seen with Muse Code), in agents' terminals and the Terminal. The agent's terminal tab is named after its engine (Codex, Antigravity, Muse Code).
- **One agent or one per line:** New agents asks whether each line starts its own agent (a list of tickets) or the whole text goes to one agent (a long description, kept as written). The button shows how many agents it will create, and the choice is remembered.
- **Diagrams:** a **Diagrams** button beside the documents draws the problem and its solution for a quick grasp, diagrams only: the problem, architecture (changes highlighted), design, data flow with animated arrows, the key interaction and the plan. Drawn from the analysis, design, flow, proposal and plan already written, plus the agent's work and the repo layout. Also `agentmgr doc <agent> diagrams`.
- **Home page:** shows what you can do (agents, teams and races, Inbox, Code, shells and the browser, Terminal, review and Land, Backlog and the assistant, Results, your phone, several machines), each with a button to it, and stays after Getting started is done or hidden. It scrolls when it doesn't fit.
- **Restart from the app's own terminal:** `agentmgr restart` or `agentmgr update` typed in an agent's shell or the Terminal no longer dies halfway (daemon stopped, never started) when the restart closes that terminal; it finishes, and the terminal can be reopened.
- **Remote typing:** over remote access, typing or a paste whose request fails (a network blip) is retried in order instead of dropped, and you're told if it still can't get through.

## 1.4.0 (2026-10-31)

- **Move an agent to another machine:** **Move to…** on the hub (or `agentmgr fleet move <machine>/<agent> --to <machine>`) continues an agent elsewhere with its conversation, branch and uncommitted work. The work goes through the repo's remote on a temporary handoff branch; the conversation goes through the hub in pieces (not stored). Both machines must allow the new `move` permission. A failed move puts everything back; the copy left behind is marked moved and can't be resumed.
- **Code:** a **Code** tab on every agent: the agent's files in a tree, tabs and Monaco (the editor inside VS Code). Save (refused if the agent changed the file meanwhile, unless you overwrite), search the folder, compare with where the agent started, create, rename and delete. Open files pick up the agent's edits. Paths can't leave the agent's folder. Plugins can check changes with the `agent.files` policy.
- **Open in VS Code or Cursor:** opens the agent's folder and file in the editor installed on this computer.
- **Terminal:** a shell on this computer in your home folder, from the top bar, from any signed-in device (phone included). Several at once; they keep running when hidden.
- **Update from the app:** when a new release is out, **Update to …** appears in the top bar (checked twice a day; can be turned off), and one click installs it and restarts; running agents resume. **About → Update and restart** does the same, and so does `agentmgr update`. A clone at a release tag moves to the newest tag (dependencies installed when they changed); an npm install runs `npm install -g`. A clone on a branch or with uncommitted changes is left alone.
- **☰ menu:** the top bar's menu shows who this runs as (your Claude account and organization, and the computer's user) and holds **Settings**, **Clean up**, **Alerts**, **Remote access** and **About**.
- **A limit on open agents:** keep at most N agents open (**Settings**, or `agentmgr cleanup --max-open N`); above it, the ones idle longest are closed and resume when opened. Agents working, waiting for an answer, active in the last 5 minutes, marked Keep or in a running team are never closed for it. Off by default.
- **Drag to move:** drag an agent onto another project in the list to move it there.
- **Home:** clicking **AI Agent Manager** in the top bar goes back to the agent list with nothing open.

## 1.3.1 (2026-10-31)

- **Restart comes back:** `agentmgr restart` waits for the old daemon to exit (it closes every agent first, which takes a while with many), instead of giving up after 20 seconds and reporting success with no daemon left. `serve` started while one is shutting down waits for it instead of exiting, and `shutdown` returns once the daemon has stopped. `/api/health` says `closing` while it shuts down.
- **Pull request status is current:** checking an agent's pull requests while a check is already running (after an update, a stop or a push) waits for it and checks again, instead of returning what that earlier check read, so a pull request ready to merge could still show as needing fixes.

## 1.3.0 (2026-10-31)

- **Review changes:** each agent's changes in one screen: changed files, the diff file by file (new files included), line comments sent to the agent as one message, **Commit all**, and **Push & open PR** with `gh`. `agentmgr changes`, `comment`, `commit`, `pr`.
- **Land tab:** every agent's open pull request by what it needs: ready to merge, needs fixes, behind its base, waiting, drafts, with **Merge**, **Auto-merge**, **Update** (merge the base branch in and push, or ask the agent) and **Ask to fix**. `agentmgr land`.
- **Failing checks and requested changes go back to the agent:** once per commit, at most 3 times per pull request (`landing` in config.json).
- **Pull request status:** checks, review decision and conflicts on each agent's pull requests.
- **Triggers:** labeled GitHub issues start agents (in the repos or owners you list, once per issue), `/agent …` comments on an agent's pull request from the repo's owners, members or collaborators reach the agent, and `POST /api/hooks/agents` with a token starts agents from Jira automation, CI or scripts. No session watches, so no tokens are spent. **Assistant → Triggers…**, `agentmgr triggers`.
- **Linear:** Linear issue links are recognized like Jira's (the agent is named `ENG-42`, one agent per issue for the assistant), and the assistant can watch Linear issues assigned to you.
- **Repo memory:** agents record what they learn about a repository (`agentmgr learn`, allowed without a prompt), and every later agent there starts with it. **Repo memory** on an agent to view and tidy it, `agentmgr memory`.
- **Playbooks:** saved requests with `{{values}}` filled in at run time, run in several projects at once (one agent each), by hand or on a schedule (every hour, day, weekday or week). **Backlog → Playbooks**, **Save as playbook…** in New agents, `agentmgr playbook`.
- **Results:** **Results** in the top bar shows how agents did over a period: PRs opened and merged, merge rate, median time to a first PR and to merge, cost per merged PR, by engine and model, by source and by project. `agentmgr stats`.
- **Spend and budgets:** the same dialog shows today's cost, the last two weeks and the costliest agents. A budget per agent (an alert at 80%, the session closed at 100% until you raise it) and a daily limit that stops new agents from starting. `agentmgr spend`, `agentmgr edit --budget`.
- **Getting started:** with no agent open, a checklist shows what is set up (first agent, Slack alerts, assistant or triggers, phone access, a budget), each with the button that does it, and anything this machine is missing (from `agentmgr doctor`).
- **Refresh** no longer does nothing when a background refresh is already running; it waits and then checks pull requests.

## 1.2.1 (2026-10-30)

- **Edit an agent:** **Edit** on an agent changes its name, its request (and can tell the agent about the change), priority, permission mode and model (from its next launch). `agentmgr edit`.
- **Move an agent to another project:** **✎ Move** next to its project, the Edit dialog, or `agentmgr move <agent> <project>`. Pick any known project, a new project name, or its own repo again. Only where it is listed changes; its code stays in its own repo and branch.

## 1.2.0 (2026-10-30)

- **Assistant:** an always-on session that works on your behalf. Every few minutes it checks Jira (new assignments, comments and mentions), GitHub (review requests, failing checks on your PRs) and Slack with its own tools, and starts agents for new work, or passes the news to the agent already on it. The daemon enforces a daily cap, a cap on its running agents and one agent per Jira key; agents it starts are marked **by assistant**, and Slack alerts can announce them. **Assistant** in the top bar, or `agentmgr assistant`.
- **Project names** in the agent list are larger and bold, so they stand out from the agents under them.

## 1.1.0 (2026-10-30)

- **Teams:** give one problem to a team of agents in roles. An analyst writes the analysis and critics challenge it until they agree; an implementer builds it, a tester tests it, and a reviewer approves it or sends it back to the implementer. They hand off through files with a verdict line, which you can read in the team view. The team asks you only at the end (open a PR, keep the branch, or send it back) or when they can't agree within the round limits. **+ New agents → Team**, or `agentmgr team start`.
- **One lead session by default:** a team is one agent whose Claude Code sub-agents play the roles, so your list shows one agent instead of five. **Separate agents** (one per role, any engine) is still available: the form's "How the team runs", or `--separate`.
- **The lead decides:** it runs a whole request without asking you between steps, records its decisions in the handoff files, and stops only when the reviewer approves or it needs something only you can give. Sub-agents return their work as text and the lead saves it (Claude Code doesn't let sub-agents write report files).
- **The lead stays:** after a request is done, ask the lead for more in its terminal (or **New request** in the team view, `agentmgr team ask`), and it runs the same team flow again as the next quest. Earlier quests stay in the team view.
- **Gap rounds:** the reviewer also checks the work against the whole request and lists what isn't built yet. When good work still has gaps, the team shows them to you and asks: **Run a gap round** (`agentmgr team fix-gaps`) builds them in another round, from analysis to review. To let it run some rounds without asking: **Gap rounds without asking** in the form, `--gap-rounds`, `teams.gapRounds`. The form also sets the analysis and build round limits.
- **Clean up old agents:** close agents with no activity for a while (14 days by default) and delete ones that stayed closed long after that (14 more days), with their worktrees. Pick the strategy in **Clean up** (top bar) or `agentmgr cleanup --strategy`: close then delete automatically, close automatically and delete when you say (the default), manual, or off. Agents marked **Keep**, working agents, members of a running team, and agents with an open pull request or work found only in their worktree are left alone.
- **Only recent agents:** **Created in the last N days** above the agent list hides older agents (the open one stays). The list says how many it hides, with **Show all**. Remembered in this browser.
- **Agent counts per project:** each project in the list shows how many agents it has ("2 of 5 agents" while some are hidden), and how many are running.
- **Jira names:** an agent whose request starts with a Jira link is named after the issue (`OPS-7`), not the link.
- **Teams on a new project:** with no repository or folder, a team starts a new project: a folder with a git repository and an empty first commit, so it still gets its own branch. At the end, merge the branch into the local `main`, publish to a new private GitHub repository with a pull request, or keep the branch.

## 1.0.2 (2026-10-28)

- **Resize and expand:** drag the edge of the agent list, or the line between the brief and the terminal; double-click a line to reset it. **Expand** (Ctrl+Shift+E) fills the window with the terminal, shell or browser tab, and **Full screen** fills the screen.
- **Active agents first:** agents that did real work or got your input in the last day sort to the top, and projects with active agents come before idle ones. Idle agents are dimmed and show how long they've been idle. A restart that resumes an agent doesn't count as activity.
- **`agentmgr doctor`:** checks Node.js, Claude Code and its sign-in, git, `gh`, the data folder, the daemon's port and Chrome, and says how to fix what's missing.
- **Clearer first run:** when Claude Code (or another engine) isn't installed or isn't on the daemon's PATH, the agent says so and how to fix it, instead of `spawn claude ENOENT`. Running from a git checkout without `npm install` says to run it, instead of `Cannot find package`.
- **AI judge:** no longer reads Claude Code's status bar ("accept edits on", "shift+tab to cycle", "update available") as a question, which raised false "waiting on you" items.
- **Install as an app:** Chrome and Edge can install AI Agent Manager as an app (the install icon in the address bar), so it opens in its own window with a Dock or taskbar icon.

## 1.0.1 (2026-10-26)

- **Name:** the product is now called **AI Agent Manager**, matching the `ai-agentmanager` package. The command is still `agentmgr`.
- **About:** the version next to the title opens an About box with the release date, author, license, links and this daemon's details; **Check for updates** asks npm for the newest version. `agentmgr about` (`--check`) in a terminal.
- **Dependencies:** DOMPurify 3.4.17, body-parser 2.4.0, Mermaid 12.

## 1.0.0 (2026-10-25)

- **License:** Apache-2.0 (was MIT).
- **Remote access is off until you turn it on** (`agentmgr remote on`). Installs that had it on keep it on.
- **AI judge visibility:** the bottom of the Inbox shows today's calls with **Turn off** / **Turn on**; also `agentmgr judge [on|off]`.
- **Hub:** `agentmgr hub serve` also listens on this Mac's Tailscale address, and **Add machine** gives a join command other machines can reach (or says why they can't).
- **Linux:** a clear message when Chrome's sandbox can't start; `browserNoSandbox` to run without it.
- **Upgrades:** the state file is versioned, backed up at startup, migrated with a backup, and never overwritten by an older version.
- **Plugins:** policies that can refuse actions, audit listeners, extra API routes and engines on the daemon; sign-in methods, request policies and audit on the hub ([docs/plugins.md](docs/plugins.md)).
- **Packaging:** `npm i -g ai-agentmanager` (the command is `agentmgr`), `agentmgr --version`.
- **Installer:** the site's `install.sh` puts the program in `~/.local/share/agentmanager` and never touches `~/.agentmanager`, where your agents and workspaces live. It used to replace that folder.
- **Start at login:** `agentmgr service install` keeps `AGENTMGR_PLUGINS` and `AGENTMGR_HUB_PLUGINS`.
- **UI:** long agent names stay on one line, with the buttons below.
- **Project:** CI on macOS and Linux, SECURITY.md, CONTRIBUTING.md, code of conduct, architecture notes.

## 0.5.0 (2026-10-23)

- **AI judge:** rules decide when to look, a fast model decides what is going on: stuck agents (with a specific nudge), idle screens no rule matched, whether "done" work meets the intent, colliding changes, backlog order and splits, and which alerts interrupt you. Learns from your reactions.
- **CLI sign-in links:** `railway login`, `gh auth login --web` and similar open where the callback reaches the waiting CLI, from any device.
- **Live browser tabs:** a real Chrome on the machine, streamed into the tab, with typing, scrolling, popups as tabs, the phone keyboard, sharp frames on retina screens and one-way sound.
- **Continue terminal sessions:** import Claude Code sessions started with a plain `claude` and continue them as agents.

## 0.4.0 (2026-10-21)

- **Engines:** Codex CLI and Antigravity CLI next to Claude Code, behind one adapter.
- **Browser tabs:** open any address next to an agent's terminals, relayed over HTTPS to signed-in remote devices.
- **Human vs AI** review with a second-model critique; optional plan review before an agent implements.
- **Hub sign-in links:** open a machine's own page signed in, with a one-time ticket.

## 0.3.0 (2026-10-18)

- **Hub:** one place for agents on several machines: fleet view, control, a shared backlog that starts work where there's room, Google sign-in.

## 0.2.0 (2026-10-18)

- **Decision inbox, conflict radar, stuck detection, checkpoints and forks, races.**

## 0.1.x (2026-10-03 to 2026-10-09)

- First release: one background agent per intent, CLI, daemon and web UI, worktrees per agent, briefs, results, phone access, multiple shells and file attachments, swipe to scroll on phones.
