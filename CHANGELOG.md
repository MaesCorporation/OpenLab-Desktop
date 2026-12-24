# Changelog

All notable changes are listed here. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

The database is updated at the first start, after a copy (`pre-v35`). An older OpenLab cannot open it afterwards.

### Added
- Studies: the sheet of an application is written for someone who never made one: a short summary first, everyday words, the exact
  fields, rules and technical choices behind “See the detail”, and “Build my application” always in view.
- Studies: a few **optional questions** before the launch, and for each specialist at most one **skill** and one **MCP server** to
  add. The search sends only the words shown, to the catalogues alone; a server found is called only when you press “Test”.
- Studies: when a search engine asks to prove you are human, **you choose**: do the check, take another engine for this study, or go
  on without the web. OpenLab never changes engine by itself.
- Studies: a report says which sources were planned, asked or answered, from the requests that really left.
- Studies: **a complete application** from one sentence. You agree to a short sheet; OpenLab then makes a real one, in several
  files, that keeps your data on your computer, tests it, tries it in a window, corrects what fails, and gives its archive,
  its documents and its limits. Open it, stop it, or change its sheet for a new version: your data stay.
- Studies: **tick what you want to receive**, right after your sentence: report, comparison, business plan, financial Excel,
  slides, requirements, prototype, complete application, site, dashboard, data, bibliography. One search, the same figures everywhere, each result
  given as soon as it is ready, and nothing you did not tick. One that fails says why, and only it is made again.
- Studies: **a financial Excel that recalculates**, with its hypotheses marked. The launch fits one screen, the team and the
  sources are one click away, and a time that was never measured with your model is not guessed.
- Studies: **follow a subject**, every day, week or month, from a finished study or from Tasks, with a limit of time or money. OpenLab first looks without a model: nothing new costs nothing. Otherwise only the parts that stand on what changed are written again, “What changed” comes first, documents that say an old figure are marked, and you are told once.
- **A library of sources.** What a study reads is kept once and offered to the next one before the web, while it is still
  fresh (prices and news a week, reference texts two years). A document of yours stays in its project unless you say so.
- **Shared recipes.** Make your own kind of study from a sentence or a finished study (its data taken out, everything shown
  first), try it, change it, and share it as a file. A recipe is only data: a study that follows one is given no tool.
- **Code by sessions.** Each session keeps its folder, its conversation, the files its agent changed and the commands that
  ran; they are listed by folder, searched, pinned, put away and taken up again where they were. The branch, the last
  commit and what is not committed are in sight.
  - What the agent wants to change is shown as cards in the conversation, file by file, with the differences. You apply,
    refuse, or go back. A file changed meanwhile is never overwritten, neither by a change nor by going back.
  - The tests and the commands are cards too: how many passed, the output one press away, and “Ask for a fix”, which gives
    the end of the output to the agent. A command of the agent runs in the folder of the session, after your consent.
  - The agent can list the files of the folder and look for a word in them, and change one passage of a long file.
  - A file opens beside the conversation, from a card or from the explorer, to be read or changed.
- **One page for the Markdown files of an agent**: what each is for, its state, size and date, reading, writing, earlier
  versions, differences. Files or a whole folder are brought in, and when one is already there you keep yours, replace it
  or merge both. A Markdown file never gives a right.
- **One same panel to choose a model**, everywhere: free, paid, on this computer, online; by price or context; by the words
  of the model or of its provider. Free models online are never hidden behind the paid ones. When a provider has none, it
  says so, with two ways out.
- The Library has folders by project, agent and study, seven kinds, and favourites.
- Catalogues of skills and MCP servers are sorted by relevance, downloads, stars or date, with more pages, and a
  description is translated when asked.
- A first plugin is written for you in a folder of yours.
- **A study searches until it has its answers.** It splits the subject into questions and shows a table: answer found, to
  confirm, sources disagree, no answer. OpenLab decides it from exact passages, never a model. Only what is open is searched
  again, 1 to 3 rounds by level; a first answer with its source comes before the report, and what stays open is said with
  the searches made. An instruction given on the way is always answered, or refused with the reason.
- **Every fact of a report has its verdict**, the general ones too, written with neither a source nor a figure. OpenLab finds
  their passage and adds the number of the source once it is confirmed; “more than half” is compared with the checked
  figure. Links, introductions, advice and opinions said as such need none.
- **One study, several results.** From a finished study: a business plan, slides, a prototype, a site and more, with the same
  figures and no new search. OpenLab keeps the facts of the study, each checked, not verified or a hypothesis, and puts the
  figures itself in Word, Excel, PowerPoint, PDF and pages. What a result lacks is named, and searched alone if you ask.
- **A study stays alive.** Correct a figure, or let the study find another one: the documents that say it are marked “To be
  updated”, and no other, with the totals worked out again. Update, keep the old value, or see the difference: nothing
  changes without you. What you wrote by hand in Word, Excel, PowerPoint or a page is kept; the same place waits for your choice.
- **A study gives what you ask for**: a very detailed report whose outline you can change, a prototype that is really shown
  and tried before it is given, a comparison, slides, requirements, a data set. In doubt, one question. Each part of a long
  report is searched, written and checked apart, and its searches always carry the subject.
- Search of a setting in every level of an agent: it opens the block that holds it.

### Changed
- The Advanced page of an agent is made of blocks that open one at a time and say in a line what is set in them; the one
  you left open is remembered for each agent. Medium is made of the same blocks, and Simple is set in place.
- Permission of a tool: Forbidden, Ask, Always, taken back in one press. Temperature: Precise, Balanced, Creative, or the
  exact value.
- Studies: compact cards for the team, the settings of one member at a time under them.
- The Plug-ins page says what each thing is for, and keeps the technical part folded.
- Sessions of code are in Code, no longer among the recent chats of the sidebar.

### Fixed
- Studies: a year that the subject does not give is taken out of the questions a model writes (“population of Lille in 2024”, asked in 2026), and a year in a worked out table is written 2023, not “2 023”.
- Measured: `tests/bench/RESULTS.md`: twenty questions, one model alone against the team, failures included.
- A study with a local model goes on when the server cuts off or closes the connection: local requests wait for each
  other, a shorter one is tried, then the part is said “Not treated” and the report is still made. “Continue the study”
  only does what is missing, and then removes that mention.
- Verdicts that a local model wrote as “1. : YES” were not read: ten sentences at a time stayed unchecked. A true fact
  followed by a remark (“which does not match…”) is no longer refused with it.
- Faults are said in plain words; the exact message is folded under them.
- The browser uses the search engine of the settings in its address bar too, and starts a search again by itself once you
  have passed a check.
- Models of OpenRouter with a price for each request were said to be free.

## [1.3.0] — 2026-12-23

The database is updated at the first start, after a copy (`pre-v32`). An older OpenLab cannot open it afterwards.

### Added
- Every file opens in OpenLab, the ones you send as the ones that are made, in the same window everywhere: chat, study,
  agent, Library, project. Its kind, size, origin, agent, model and date are shown.
  - Excel, OpenDocument and CSV: sheets, amounts with their currency, charts, search, sort, filters, figures of a column.
    Cells, rows, columns and sheets can be changed, formulas are worked out again, a chart added. Macros never run.
  - Word, OpenDocument, RTF and PowerPoint: read as laid out, changed, searched. PDF: pages, thumbnails, zoom, search; a
    scanned one says so. Web pages: seen without scripts or network. Archives: looked into without being unpacked.
  - Pictures: size, zoom, hidden data (such as the place) said, never sent. Sound and video: player, written down on this
    computer. An unknown file says what it seems to be and shows its readable words. Nothing in a file is ever run.
  - Each change is a new version: what differs is shown (in a table: which line, which column, before, after), and an
    old one can come back. Files are exported to PDF, CSV, Excel, Markdown or text, and a model can be asked to change
    one. A program runs in the closed box, on your click.
- A question that mixes units (mm of water on m², km/h and m/s, Mbit and MB...) comes to the model with the exact
  conversions, as small models get them wrong.
- “A one-page PDF”, “four slides”: OpenLab counts them in the file, has it made again when it is wrong, and says it when it
  is still wrong.
- The Library holds all of them: search by name or by the words inside, by kind, origin, agent, project and date.
- Up to 20 photos, videos and documents at once, with none forgotten. When they are too many for the model, it looks at
  them one by one, then answers on all; progress is shown, and it can be stopped and taken up again. A file that fails is
  named, and the others are treated.
  - The models of the built-in engine see pictures: their sight is a second file, checked like the first one, and it can
    be added to a model already installed. Where the memory has no room for it, the model is installed without it.
  - What is said in a video is written down on this computer, with its times. The pictures of a video are taken when it
    changes. Old formats (AVI, MKV, WMV, HEVC...) are converted on this computer, in the closed box, by an LGPL build of
    FFmpeg without x264 nor x265; a film made by a telephone held upright stays upright.
  - A model that cannot see pictures: another one describes them, on this computer if possible, or you switch to it. When
    nothing here sees, a light model that does is offered, with its size.
- The file made by a scheduled task is under what the agent says in its conversation.
- The files an answer makes are joined to it, in chats, studies and agents, whether a program, a skill or an MCP server
  made them: name, kind, size, preview inside OpenLab (Excel, CSV, Word, PDF, slides, pictures, sound, text, archives,
  nothing in them ever run), download, keep in the Library or in a project. A file made again is a new version joined to
  the new message; the old one stays with the old message.
  - Each family of files has its own logo and colour, with its ending written on it. A picture is seen in the message.
  - Slides are drawn as slides, with their texts, tables and pictures; programs are coloured; `.zip`, `.tar` and `.gz`
    archives show their list. The card of the closed box only names the files: they are with the answer.
  - The figures of these files are checked. A total that is missing, or that is not the sum of its amounts, is asked for
    once more; when it is still not right, OpenLab says so. Amounts a model worked out in its head are sent back to a
    program, and never replace those a program worked out. A table of the answer that differs from the files is removed.
  - An Excel file written by a program shows its results, not its formulas. A PDF made with fpdf knows the euro sign, the
    accents and the other alphabets.
  - A file is what its name says: text saved under the name of an Excel, Word or PDF file is made into a real one, or is
    not joined. A table with a wrong total is made again from the right one of the same answer.
  - A small model that writes its call as text instead of making it still gives the file. When a file was never made, the
    answer says so, whatever the model claims.
  - The files made by a skill, an MCP server or a specialist are under the answer too. The model is told what they hold, so
    that it does not make them up again; an online model only gets their headings and their size.
  - The specialists of an agent work when you talk to it, not only in its tasks. They calculate and make files in the
    closed box; they still do nothing outside.
  - Windows: an MCP server started with `npx` answers at its first start, even when Node.js is in Program Files.
- OpenLab makes the Excel, Word, PDF, CSV and text files itself from what the model writes. It needs no Python and no
  library, so a small model can do it. Totals are worked out by the code; a wrong formula is given back to the model. A
  file you asked for and that was forgotten is asked for once more, then made from the table already worked out.
- Python comes with OpenLab, with 46 libraries for programs written by models: Word, Excel, PowerPoint, PDF, tables,
  charts, statistics, pictures. Nothing to install, no network needed. Your own Python is still used for a library that
  only you have.
- A study delivers the files its question asks for, and its report in Word and PDF. Its figures are worked out by
  programs, twice, in one table: the report, the CSV, the Excel, the Word and the PDF show the same ones.
  Its last message is its short answer, with its files under it.
- A study has no limit of its own: it goes to its end, in the background. A maximum time or budget is yours to set, or
  not. Its length and cost are announced before, from the model, the team, the subject and your earlier studies; when it
  would be very long, a smaller team or a faster model is offered in one click. You are told when it becomes very long.
  - Before a limit you chose, a notice says who still has to work, and one click gives more time or money.
  - At the limit, on pause or stopped, the report can be read, in Word and PDF at the end. A specialist who could not work
    is “Not covered”, never “Finished” nor “nothing to report”, and the summary comes first.
  - “Continue the study”: only those who could not work have their turn, with the time, budget and model you choose. What
    is done is not done again; the checking and the summary are, in a new version of the report. The old one is kept.
  - The words of a specialist are kept as they are written: a pause or a crash does not lose them. A model that says
    nothing any more is asked again with a shorter instruction, and you can start one again or change its model.
- Under an answer, what has no proof is said: a file that does not exist, a link that was in nothing read, a figure that
  was neither read nor worked out.
- How far an agent, a specialist or a study goes alone, chosen by you and changed at any time: read only; read freely and
  act with your consent (the default); or full freedom within your limits (money, time, folders, sites, channels,
  recipients). Each tool can also be forbidden, asked, or always allowed for that agent, and taken back in one click.
  - A payment alone is possible only under a cap you set and to the payees you named. Otherwise you are asked, with the
    exact amount and payee. There is no lasting consent for money without a cap.
  - Everything done alone is written in a journal you can read again, without any key.
  - Under an answer, OpenLab says itself which payment or message did not happen, and whether an act was done with your
    consent, alone as you allowed, or refused by your settings.
  - An agent can write to a channel as soon as you link it, without waiting for a first message from you.
- Two questions at most when an agent is made from a sentence, and OpenLab chooses its tools by rules, whatever the
  model. The model that makes it is shown and can be changed.
- Programs run in a closed box, in chats, studies, agents and skills (Settings › Sandbox).
  - A program sees its own folder only: no file of yours, no key, no network except the sites you agree to, never the
    local network without asking. Time, memory, number of programs and disk are limited. You see it live and can stop it.
  - OpenLab tries the box for real on your computer and says when it does not hold. Leaving the box is asked every time.
  - The script of a skill is tried in the box with the agent, before it is activated: without a key, without a site.
  - The files it makes can be kept in a project or in the Library, and a run can be started again.
  - Windows, Linux (needs `bubblewrap`) and macOS. Node.js and Python are shipped for it: the installer grows by about
    140 MB, and the installed application by about 430 MB.
- What the model thought and did is gathered above its answer, folded, with the time it took. A setting shows more or less.
- The lock screen is easier to live with: see the password, stay signed in for a time you choose, and unlock with the
  computer where the system allows it.
- Agents are made in the page, from one sentence, and the same agent opens at three levels: Simple, Medium, Advanced.
  - Simple: say what it must do; OpenLab writes its name, mission, tools, schedule and limit, and shows what it will and
    will not be able to do before it is activated. Without a model that answers, a simple agent is proposed and it is said.
  - Medium: the path on the left (the agent, the trigger, then the blocks read, search, decide, ask, act, tell), the
    settings of what is clicked on the right. A changed setting updates the block at once. When the agent works by
    itself, OpenLab runs the blocks one by one, gives each one only the tools of its kind, stops at a “no”, and waits
    for your answer where you asked for it. A skill from elsewhere shows its scripts and what it asks for before it is
    given to an agent.
  - Advanced: eleven sections in two columns, with a search for a setting. Instructions, a model and a temperature for
    each step, a permission for each tool, sub-agents that only read, the graph, an evaluation on frozen questions
    compared by the code, versions and going back, and an export without secrets, checked before it leaves. Each
    Markdown file (AGENT.md, SOUL.md, TOOLS.md…) sits in its section and follows the fields; when both have changed,
    both versions are shown and nothing is overwritten. No file gives a permission.
- Trying an agent before activating it: it reads and searches for real, and anything that would send, change or delete is
  refused and listed. Figures of its answer that are in nothing it read are named.
- Drafts of agents, kept when you leave the page, and importing an agent from a file, always as a draft.
- Studies, right under Agents: a team of experts for one subject, and a sourced report at the end.
  - Three screens to create one: the subject and your documents, the team, the launch. Five basic roles and a simple
    orchestrator are proposed; a specialist is added from a list, in one sentence, or from your agents. A slow computer
    gets a smaller team. The budget and the time are always shown, with an estimate.
  - OpenLab runs the searches and reads the pages by itself, and numbers the sources: a model never writes one. The
    members only hold the closed box, unless you give them more.
  - The members speak to each other through a shared journal you can read live: requests, answers, disagreements. You can
    pause, ask a question, add a document or a specialist, change a model, settle a disagreement, or stop.
  - The code compares each figure with the text of its source and marks what is not verified, whatever a model says.
    Disagreements, unknowns and limits are always in the report. It goes to the Library and to the project, as a page, a
    PDF or Markdown; it can be run again later to see what changed, and a conclusion can become a task.
  - A member can compute in the closed box of the study. Files written in an answer are kept as text and never run.
- Models chosen for your computer. OpenLab reads its memory, graphics card and free disk space, on the computer and
  without sending anything, and proposes three models at most: the recommended one, a lighter one, and a more powerful
  one only when it really fits. A graphics memory that cannot be read reliably is said to be unknown, never guessed. The
  memory counted includes the conversation and a margin; the speed is an estimate, in words. A model you already have
  and that fits comes first. The whole catalogue stays one click away.
- What a model is, in less than a minute, at the first start and wherever a model is chosen.
- The language on the very first screen, French or English, the one of the system being offered. Everything follows at
  once.
- “Fits your computer” in the lists of models, and a warning, without forbidding, for a model larger than its memory.

### Changed
- **Local MCP servers run in the closed box, those you already have too.** They see their own folder, no key and no
  network until you give them folders and sites, one by one, on their card in Plug-ins. A server that worked before may
  therefore need a folder or a site; letting it out of the box is asked, for that exact command.
- Programs written with `require` run in the box as well as those written with `import`.
- Scripts of skills run in the closed box: they see their own folder, no longer your files. What they print is cleaned of
  their keys.
- A command in the terminal of an agent is asked every time: the lasting permission is gone for it.
- The thinking level is the real one of each model: OpenRouter, Anthropic, Gemini, OpenAI, Ollama and the models run by
  OpenLab give their own levels, from none to maximum, or an on/off switch, or a number of tokens. Each level says what it
  really changes. It is kept for each model and can be set for each agent. A level that a model does not know is not
  shown and not sent; a model without one says so. The parameter really sent is written under the answer.
- The “New agent” window is gone: the page above replaces it, with the same starters, fields and checks.
- A download asks first: its size, and what will be left on the disk.

### Fixed
- First start on a slow computer: the welcome opened again after “Later”, and a message sent at once went to a model
  that is not there. It now waits for the model of the user.
- Ollama: long results of tools get the room they need, and are cut in the middle, said to the model, when it is not
  enough. Before, Ollama dropped the oldest messages without a word, and some models answered with an error.

## [1.2.0] — 2026-12-18

The database is updated at the first start, after a copy (`pre-v23`). An older OpenLab cannot open it afterwards.

### Added
- Projects, in the sidebar, gather everything about one subject:
  - Chats, agents, artifacts, documents, scheduled tasks and studies on one page, with a goal, a state and a journal. What
    exists already can be put in a project, or taken out, without a copy. An agent stays in the recent chats.
  - Notes written in OpenLab, and a choice for each document: read by the models, or kept in the project only.
  - The extracts given to the model are shown under its answer, with the name of the document.
  - Measured studies: the same questions to one or more models, with the expected answers and the criteria frozen before
    the first run. The verdict is computed by the code, with a 95% interval, and says when it is fragile. No model gives
    a mark. Your own opinion is kept apart. The report and the raw answers can be exported.
  - Export to a single file without keys or paths, and import after a preview.
- An artifact can be changed by hand: what you write becomes a new version.
- OpenNova, your personal assistant, offered first at the start with its small companion: its tone, how often it may
  speak, and a morning brief. It keeps at once a goal, a preference or a deadline you tell it, says so, and you see,
  correct or erase it in Memory; anything sensitive stays a proposal. It follows your deadlines, prepares before them,
  and says why it speaks.
- A catalogue of agents, one for each domain of life, after the personal assistant: family and home, work and office,
  money and paperwork, learning and creating, small business and freelancers. Each one knows several things (the work
  agent: e-mail, meetings, research, writing, spreadsheets) and its tools stop at its domain; only the personal
  assistant covers them all. Each sheet says what the agent does, what it needs, what it cannot do yet, what it never
  does without you, and what it costs. Money, health, law, paperwork and people have stronger rules: the agent explains
  and prepares, and a payment or a transfer happens only after your consent to that exact operation, asked each time.
- Models know the date, and the days to come, so that “on Friday at six” is understood.
- An API for other programs, and OpenLab as an MCP server for Claude Code and the other tools (`docs/api.md`). A token
  is made in Settings › API and MCP for one use: it does only what was ticked, ends, is journaled, refused once revoked,
  and only works on this computer. What an agent does on its behalf asks for consent as always.
- The icon next to the clock says how many agents are active, what runs and what waits for your consent. Quitting
  from it says first what would stop. Activity › Health shows what the engine takes: processor, memory and model calls.
- A server mode, prepared but not yet put online (`docs/hosting.md`): OpenLab without a window, in Docker, behind
  Caddy for HTTPS. Nothing starts before its passphrase, which alone opens the keys; every client logs in with the
  account made at the first start. Scripts of skills, the shell and the terminal are off on a server until scripts have
  a sandbox. Backups, restore and moving in from a computer are commands of the server.
- Speaking with a model. Press, speak, and the answer is read aloud from its first sentence. A click, the space bar or
  Escape cuts it. Speed and voice can be chosen, and the time it took is shown. Hands free only when you turn it on. The
  voice is transcribed on this computer and not kept; the answer is read by a voice installed there.
- Voice notes in a project: transcribed, corrected by you, kept with their sound, and turned into a task or an artifact.
- Voice messages sent to an agent on Telegram are transcribed on the computer. The agent says what it heard, then answers
  in writing.
- A shortcut to speak from anywhere (Ctrl + Alt + Space), off at first.
- Moving in from ChatGPT or Claude, with the official export and nothing else (no password, no connection to the account):
  - Everything is shown first: chats, projects, documents, memories, and what is left out and why. You tick what you want.
  - Claude projects come with their instructions, documents and chats. ChatGPT projects come without a name, which you
    write. Pictures and documents of a ChatGPT export are taken when they are in it.
  - Memories wait for your consent, one by one. No model reads them before.
  - A newer export only adds what is new. An import can be taken away in one gesture.
  - A damaged archive is explained, and what can still be read is kept.
- Agents can browse with OpenLab's browser, which you can watch in a window with tabs, and take over at any time
  (`docs/browser.md`). They read pages through their structure first, and take a picture when a page says too little.
  Sending a form, booking, signing up, publishing, deleting, downloading or paying is asked of you each time, with no
  lasting permission for a payment; typing a password, a card number or a code, never: you do it yourself. Sites can be forbidden to all agents, a run has a cap of
  actions, and a journal keeps every page and action, with a picture of each act you agreed to. Logins you choose to
  save are encrypted, and filled in on your click only. The profile can be erased in one gesture.
- OpenLab's own browser searches the web, without any key: the Chromium of the app opens the result page of the
  engine you choose (DuckDuckGo, Bing, Google or Startpage) and reads it, in a profile apart from your personal browser.
  It is the engine by default, in place of DuckDuckGo's instant answers. A site that asks for a check (“I am not a
  robot”) is shown to you: you do it, give control back, and the search goes on. OpenLab does not solve it for you, and
  never changes the engine by itself. The engine you chose is the one used, and an agent cannot open another engine's
  result page. Tavily, Brave and SearXNG stay as options.
- Web search that can be trusted:
  - A query already sent in the same answer is not sent again. Two searches in a row without a result, or a refused key,
    end the searches. Each agent has its own limit (5 by default). The model is told why, and always ends with an answer.
  - An empty or failed search is said: to the model, under the answer, and on the phone.
  - The sources are listed under the answer, and at the end of a Telegram, Discord, Slack or WhatsApp message. They come
    from what the search returned, never from the model.
  - The connector says what each engine really does, whether it needs a key and where the query goes. Its test is a real
    search, with the number of results and the time it took.
  - Activity › History lists every search (query, engine, results, time) and the counters of the day. It can be erased.
  - Optional price for each search, counted in the budgets. Warning before the monthly quota of Tavily or Brave is used up.
- Skills from elsewhere (`docs/skills.md`): install from ClawHub, GitHub, a folder or a zip archive, in the open
  AgentSkills format, without changing them. Everything is shown first: the files, what the skill asks for, where it comes
  from, and the signs worth a look. A skill is given to agents one by one, gets no tool by itself, and its scripts ask for
  your consent. An update shows its differences before it is applied.
- The Library, in place of the Artifacts screen: what you and your agents made (pages, components, pictures, diagrams
  and the results of tasks), with a search and filters by type, agent and project, the date and where each came from.
- Code mode: the Code switch opens the code screen, with the open folder, its Git branch, the changes to accept or refuse,
  and a button that runs the tests found in the folder.
- Catalogues in Plug-ins: skills of ClawHub, opened in the usual preview, and servers of the official MCP registry,
  added in one click and stopped, their keys in the encrypted store. Adding by hand stays under Advanced options. Nothing
  is called safe.
- Scheduled tasks in four fields: a name, when in plain words, the agent and the instruction. The rest is under Advanced
  options. The cron expression is no longer shown.
- One bot per agent on every channel: the bot of an agent answers as that agent only, in its own conversations, with its
  own key. The main bot of each channel still serves all agents.
- New channels, each with a guided setup and the same rules (a code links you, strangers are ignored, groups only when
  allowed and mentioned, keys in the encrypted store):
  - Signal, through the signal-cli-rest-api service on your computer;
  - Matrix, through your homeserver (unencrypted rooms);
  - Microsoft Teams and Google Chat, through an address Microsoft or Google must reach; each message must be signed by
    them for your bot;
  - e-mail (IMAP and SMTP), where only your own mail is read, and only when the receiving server vouches for you.
- An agent says when it is not ready: search without a key or failing, a mission that needs the web without the tool, a
  model that is not there, a skill that lacks something.

### Changed
- Two starting points only at the start, OpenNova and the project agent; the whole catalogue stays in Agents.
- The Channels screen says how bots, tokens and agents go together.
- A deadline is reminded the day before at nine, or two hours before, instead of at the very moment it falls.
- The former import of chats, without a preview, is replaced by the new one. Chats it brought are recognised and not doubled.
- Deleting a chat no longer erases its artifacts. They stay in their project, or among all the artifacts, and only you can
  delete them.
- Choosing a project under a chat that exists moves the chat at once. Before, only new chats followed the choice.
- DuckDuckGo is named for what it is: instant answers only, often no result. Tavily is recommended to start, SearXNG to
  stay local.
- Local-only mode: a SearXNG instance is used when it is on this computer, or at an address you confirmed as yours. The
  address you already used is kept, and asked about the first time. Redirections are not followed.
- After eight turns of tools the model gives its answer, instead of stopping without a word.

### Removed
- The Design screen and its starting templates. Artifacts are still made in a chat and found in the Library.

### Fixed
- The agent could not take a picture of a page while the browser window was closed.
- A money field could show an amount that was no longer kept.
- The key of one search engine is no longer sent to another one when the engine is changed.
- The test of the web search went out even in local-only mode.

### Security
- A public address that leads to the local network through its name (DNS) is refused, like a private address.
- No skill can be installed without its preview any more: the old route that took a `SKILL.md` directly is removed, and the
  one that saves a skill you write no longer accepts commands.

## [1.1.0] — 2026-12-17

The database is updated at the first start, after a copy (`pre-v18`). An older OpenLab cannot open it afterwards.

### Added
- Local models: download and run a model from the app, no other program needed. Voice dictation on the device.
- Edit a message, retry an answer, temporary chats, import of a ChatGPT or Claude data export, answers read aloud.
- Photos, videos (a few still pictures, without the sound), PDF, Word and text files joined to a message, also by paste
  or drag and drop. They stay readable for the following questions.
- A click on a joined photo, video or document opens it. Videos up to 500 MB are kept on the computer until their chat is
  deleted; they are not part of the automatic backups.
- Proactive agent (design in `docs/proactive-agent.md`):
  - Scheduled tasks use the project, its documents, skills and previous results, and keep their artifacts and tool calls.
  - Runs survive a crash, a restart and the computer's sleep. Time limit, cost limit, retries, cancellation.
  - An action with an effect waits for your consent, even after a restart. Lasting permissions have a scope, an end and
    a number of uses.
  - Activity: messages, requests, runs, permissions, health. Native notifications with the window closed, quiet hours,
    daily summary, Telegram.
  - Goals, follow-ups and memory: nothing is kept without your consent, everything can be corrected or deleted.
  - Optional periodic check, watched feeds, pages, folders and GitHub repositories, model routing, helpers.
- One switch pauses everything, also in the tray menu.
- Agents: each has a mission, a model, its own memory, tools, folders, budget and tasks. They are created on one page
  (name, mission, model, initiative; the rest under "Personalise") and talked to in Recents like any chat.
- Model picker: local servers first (Ollama, llama.cpp, LM Studio, vLLM, custom endpoint), with a search and a refresh.
  A server that does not answer is shown as not detected, with the models it last offered.
- Memory in Markdown files (`USER.md`, `MEMORY.md`, `GOALS.md`, daily notes) that can be edited by hand. A change made in
  two places is merged line by line, or shown as a conflict. Nothing is overwritten.
- Talk to the agents from Telegram: choose an agent, pause it, start a task, answer a request, receive files. Groups
  have to be allowed on the computer, and see nothing private.
- Discord, Slack and the official WhatsApp API, off by default and tested against simulated services only. See
  `docs/agents-guide.md` for the limits of WhatsApp.
- Agents can take the first step (discreet, balanced, eager). Every message says why it came, and can be made rarer.
- What an agent proposes can be started from the phone, once.
- Starting another copy of OpenLab while one is open asks which one to keep, instead of showing the old one.
- Command palette (Ctrl+K), icon sidebar, pinned chats.
- Tasks: week view, and a pause for each task. Projects: list and detail, with their agents, chats and tasks.
- Settings: grouped sections, accessibility (very large text, higher contrast, no animation), help.

### Changed
- "Always allow" in a request now gives a limited permission. The old ones still work and are listed in Activity.
- A paired device can allow an action once, but can no longer give a lasting permission.
- Local-only mode, capabilities, connector permissions and "keep history" are now really applied by the local engine.
- The engine restarts by itself when it stops unexpectedly.
- "Goals and memory" is now Memory, "Scheduled tasks" is Tasks, and watched sources moved there from Activity.
- Telegram is set up in Settings › Messaging.
- Amounts and limits are in euros in French, in dollars in English, unless a currency was chosen. The rate is fixed and
  can be changed in Settings › Usage.
- A chosen model whose server is stopped stays chosen. OpenLab no longer takes the first online model in its place.
- Deleting a project, a document, a task, a server, a skill, a key or a device says what is lost before doing it.
- Updated libraries: Electron 45.7, PDF reading (unpdf 3), Word reading, task schedules, WebSocket.

### Removed
- "Anonymize telemetry logs": there is no telemetry.

### Fixed
- Joined photos were never sent to the model, and PDF or Word files were sent as unreadable text.
- Ollama gets enough room for joined files instead of silently cutting them.
- Editing a scheduled task deleted its history.
- Numbers and bullets were missing from lists in answers.
- MCP servers imported together changed places in the list when one of them was edited.
- Escape in a list or a question inside a window closed the whole window.
- A local model could hang for ten minutes while loading when the system picked a port that is blocked.
- Removing the local account made the web search key unreadable.

### Security
- MCP environment values and headers are encrypted, and no longer sent to paired devices or written in exports.
- What an agent may use is checked by the engine at each call, not only in the interface.
- The network guard also recognises private IPv4 addresses written inside IPv6.

## [1.0.1] — 2026-12-03

### Added
- First-launch wizard: finds the local AI servers that answer on this computer (Ollama, LM Studio, llama.cpp, custom
  endpoint) and lets you pick a model, or add a cloud key. Nothing is enabled without a click.
- Search highlights the matching words, ranks results by relevance and works with the keyboard (↑ ↓ Enter Esc).
- Editable keyboard shortcuts (Profile menu → Keyboard shortcuts), with conflict detection.
- Notification sounds (the existing "Sound effects" setting now works) and the "Native alerts" setting is honoured.
- Settings → Tool permissions: every tool with its kind (read-only, side effect, diff-reviewed) and a per-tool choice
  (default, always allow, always ask, deny).
- Code mode terminal: run your own commands in the workspace folder, streamed output, stop button, history. The model
  has no access to it and paired devices are refused.

- Plugins (API v2): JavaScript plugins that add tools for the model, composer buttons and a side panel, installed from
  GitHub (pinned to a commit, every file hashed) or a local folder after a review of their permissions. They run in a
  sandboxed frame that can only reach the hosts they declare. Example in `examples/plugins/word-tools`, guide in
  `docs/plugins.md`.

- Remote control secured with Tailscale: when Tailscale is installed, OpenLab serves itself at an HTTPS address on
  your private Tailscale network (encrypted, reachable only by your devices). Tailscale is optional; the local network
  without Tailscale (plain HTTP, not encrypted) is now a separate option, off by default, enabled only after a warning.

- Full English interface (Settings › Appearance › Language): every screen, server message, tool description,
  built-in connector and skill, date and amount follows the chosen language. Scheduled tasks understand English
  phrases ("every Monday at 8:30am"). README screenshots are now in English.
- Chat: the model's reasoning is shown live; a clear message when the output limit is reached; response length
  "Auto" by default (the model's own maximum) with an optional limit up to 128K tokens; Chat/Code switch in the
  sidebar.

### Fixed
- One live answer per conversation, and Stop really stops the model.
- The page language (`<html lang>`) matches the interface from the first paint; the settings window is announced as
  a dialog to screen readers.

### Security
- N4/N4b: remote control no longer opens the unencrypted local network by itself; Tailscale recommended and explained.
- P1–P6: plugin isolation, declared network hosts enforced by CSP, approval for plugin tools, integrity checks,
  disabled-on-install and on permission growth, refused to paired devices.
- C9: the HTTP connector checks the address again when connecting (DNS rebinding).
- N13: local paths and the user name are removed from error messages sent to paired devices.
- E2: IPC sender check moved to `electron/ipc-guard.cjs` and unit-tested.
- C1: tool results reach the model wrapped as untrusted data.
- C5: on a paired browser, artifacts run only after a click.

## [1.0.0] — 2026-12-02

First public version.

### Added
- Chat with local (Ollama, LM Studio, vLLM, llama.cpp) and cloud providers (OpenAI-compatible APIs, Gemini,
  OpenRouter…) with streaming, tools, reasoning effort and per-message usage.
- Artifacts (React/TSX, HTML, SVG, Mermaid) rendered offline in a sandboxed frame: preview, code, side by side,
  version diff, full screen, own window, gallery with live thumbnails, model updates of existing artifacts.
- Design workspace: Desktop/Tablet/Mobile frames, version history, pinned comments sent to the model, TSX/HTML and
  PNG export.
- Real token and cost accounting (provider-reported usage, OpenRouter prices or your own), monthly budget alerts,
  usage widget and settings.
- Projects with a local knowledge base (PDF, DOCX, text; optional Ollama embeddings).
- Scheduled tasks (cron or French phrases), run history, catch-up.
- MCP servers, skills, file and web-search connectors with Auto/Ask/Plan approval policy.
- Optional local account lock (password + recovery code) sealing API keys; phone pairing for remote control.
- Themes (dark/light/system, six accents, text size, compact), French/English interface, profile menu, keyboard
  shortcuts.
- Customization layers (`theme.json`, `layout.json`, `user.css`, declarative extensions), hot reload, restore
  points, `.olprofile` export/import, "Personnaliser avec l'IA", `--safe-mode`.
- Tray, launch at login, auto-updates from GitHub Releases.
- Data integrity: WAL, migrations, integrity check with automatic recovery, daily and pre-migration backups.

### Security
- Hardened Electron (sandbox, context isolation, fuses, CSP), per-launch API secret, origin/host checks, SSRF guard,
  path confinement, encrypted secrets, fuzzed API. See SECURITY_MODEL.md.
