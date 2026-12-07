<!-- SPDX-License-Identifier: Apache-2.0 -->

# Talk to Your Documents: a Local NIM and NeMo Retriever Library

A short, self-contained Brev lab, about 55 minutes. Learners download an LLM as a NIM, host
it on their own GPU, read PDFs with NeMo Retriever Library, and build a small
question-answering app on top. The PDFs are four real, public documents about Egypt:
property, housing and the economy.

The lab is a web site of lessons with runnable cells, in the same style as the Agentic AI 101
workshop site. The second lesson, hosting the model, runs its commands in the terminal at the
bottom of the page. The lessons explain with diagrams, which are SVG files drawn into the
page.

**Status: fifth draft, 6 December 2026.** The third draft (four lessons, made-up sample
documents) ran end to end on one L40S on 5 December 2026. The fourth draft replaced the
sample documents with four real documents about Egypt and added a lesson about them; its
first four lessons ran on the L40S on 6 December 2026. The fifth draft, the same day, shows a
page of each document in the lessons, opens a document in a viewer on the page, and rebuilds
the web app as one question and one answer next to the chunks the search found. **All five
lessons of the fifth draft ran on the L40S on 6 December 2026**, and the app, the page
pictures and the viewer were used there in a browser. See "What was checked on the L40S" and
"Not checked yet" below.

## What is in this folder

| Path | What it is |
|---|---|
| `web/courses/01_documents/` | The five lessons, as Markdown |
| `web/courses/01_documents/diagrams/` | The lessons' eight diagrams, as SVG files (see "Diagrams" below) |
| `web/` | The site: server, Python kernel for cells, page templates and styles |
| `lab/` | The learner's working folder: `lab_config.py`, `app.py`, and the documents in `data/` |
| `lab/data/` | The four PDFs, and `SOURCES.md`: where each came from and on what basis it may be copied |
| `lab/lab_config.py` | Every model name and address, in one place |
| `lab/app.py` | The web app from the last lesson |
| `setup.sh` | Prepares a fresh GPU instance and starts the site |
| `start_site.sh` | Starts or restarts the site on an instance |
| `requirements.txt` | Python packages |

## The lessons

| Lesson | Minutes | What the learner does |
|---|---|---|
| Start Here | 5 | Learns the page, saves an NGC API key |
| Host the Model Yourself | 15 | In the terminal: logs in to `nvcr.io`, pulls the NIM, lists its profiles and starts it. Then waits for it and chats with it from cells |
| Meet the Documents | 6 | Looks at the four documents: a page of each, what it is, who published it, what is in it, and what it cannot tell you |
| Give the Model Your Documents | 20 | Sees the model invent answers, reads PDFs with NRL, embeds and searches them, gets grounded answers |
| Put It Behind a Web App | 8 | Runs the same steps as a small web app: asks one question at a time, reads the chunks the search found next to the answer, switches between the local and the hosted model, and ends with links to the models and documentation |

## What runs where

| Piece | Where it runs |
|---|---|
| LLM, `nemotron-3.5-lightning-30b-a3b` (4-bit) | On the instance's GPU, in a NIM container the learner starts |
| `nemotron-page-elements-v3`, `nemotron-table-structure-v1`, `nemotron-ocr-v2` | build.nvidia.com, called by NeMo Retriever Library to read each page |
| Embedding model, `nemotron-3.5-embed-1b` | build.nvidia.com |
| Reranking model, `nemotron-3.5-rerank-1b` (optional section) | build.nvidia.com |
| The same LLM, hosted (the web app's second choice) | build.nvidia.com |
| Vector store, LanceDB | A folder on the instance |

Each learner needs one key, an NGC API key from build.nvidia.com (it starts with `nvapi-`).
They save it in the page for their cells, and paste it once more in the terminal for
`docker login nvcr.io`. The model container itself is started without the key: this model's
weights download without one.

## Running it on Brev

1. Create an instance with one L40S (a 48 GB card; `nvidia-smi` reports 46 GB) and at least
   100 GB of disk. The NIM image is 28 GB and the model weights are 21 GB.
2. Give the instance two HTTP ports: `3000` for the lab site and `7860` for the learner's
   web app.
3. Copy this folder to the instance and run:

   ```bash
   ./setup.sh
   ```

4. Open the instance's port `3000` link and sign in to Brev if asked.

After an instance restart the site is not running. Bring it back with:

```bash
./start_site.sh
```

## Running the site on your own machine

The pages, cells, key field and terminal work anywhere. The model steps need the GPU.

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python tornado terminado mistune pyyaml requests pypdfium2 pillow
```

`pypdfium2` and `pillow` are what the site draws document pages with. Without them the site
still runs: a lesson shows a plain box in place of each page picture, and a document link
opens the PDF itself.

```bash
.venv/bin/python -m web.server --dev
```

Then open `http://localhost:3000`. With `--dev`, an edited lesson shows up when you refresh
the page.

## Measured on one L40S

Brev, Crusoe `l40s-48gb.1x`, 4 and 5 December 2026. The model and document steps were run
through the site: lesson 2's commands in its terminal, the rest in lesson cells. The image
pull and the 52-page read were run by hand.

| Step | Result |
|---|---|
| `setup.sh` | 6 s with the Python packages already downloaded; a new instance has to download them first |
| Pull the NIM image | 228 s, 28 GB |
| List the model profiles | 15 to 29 s |
| First model start, including the 21 GB weight download | 185 to 225 s |
| Later model starts | 110 to 130 s (213 s right after the instance itself restarts) |
| GPU memory with the model loaded | 42 of 46 GB |
| Generation speed | 170 to 200 tokens per second |
| Read 52 pages in one go | 9 s, no rate limiting |

With the Egypt documents, 6 December 2026:

| Step | Result |
|---|---|
| `setup.sh`, packages already in the instance's cache | 4 to 5 s |
| Read the 74 pages with NRL | 11 to 16 s on the instance; 16 to 54 s from a laptop |
| Chunks | 125: 72 pages of text and 53 tables |
| Embed the 125 chunks | about 12 s from a laptop, including the one refused chunk |
| The whole documents lesson, all 15 cells and its check | 22 to 24 s on the instance |
| Model ready after `docker start nim-llm`, right after the instance started | 210 to 255 s |
| An example question in the web app, local model | 35 tokens in 0.4 s, every time |
| The same question, hosted model | 0.3 to 0.5 s usually, up to 3.8 s |
| A long answer in the web app (about 260 tokens) | 1.5 s local; 2 to 4 s hosted, sometimes longer |
| A page picture, as the site sends it | 75 to 210 KB |

## Things the lab works around

- **Docker and the GPU.** On the Crusoe L40S image, `docker run --gpus all` fails until the
  NVIDIA container runtime is switched to legacy mode. `setup.sh` checks for this and makes
  the switch.
- **Thinking out loud.** The model prints its reasoning into the answer unless the request
  sets `reasoning_effort` to `none`. The lessons and the app both set it.
- **Embedding.** NRL 26.8.2 does not accept the embedding model that is live on
  build.nvidia.com, so the lab uses NRL to read the documents and calls the embedding model
  directly.
- **Charts.** NRL returns a chart as one line of text: its title and the numbers printed on
  it, run together. The lab shows this once and leaves charts out of the search.
- **Refused texts.** The hosted embedding and reranking models screen what they are sent, and
  refuse some harmless text with a 422, "input rejected by content safety screening". One line
  of the tax regulation, "should include the following data:", is refused, which takes the
  text of its page 10 out of the search. The lesson's `embed` gives a refused text `None` and
  carries on, and `search` and the web app tell the learner to reword a refused question.
- **Ports that answer without a login.** On Brev, a port that listens on every address also
  answers on the instance's public address. The site listens on loopback and Brev's
  private-network address, the learner's web app on the private-network address, and the
  model's API on loopback only.
- **Progress bars.** A cell's output shows every redraw of a progress bar as a new line, so
  the site sets `TQDM_DISABLE=1` for cells. NRL then prints nothing while it reads.
- **Too many requests.** build.nvidia.com answers 429 when one key calls it too often. With
  several people asking through one key, the hosted choice in the web app failed about one
  time in five. The app then says so in a sentence and keeps the chunks on the page. The
  local model has no such limit.
- **The same table, read differently.** The L40S and a laptop read a few hard tables in the
  housing survey differently, although both send the pages to the same hosted models. Two
  readings on the same machine are identical, chunk for chunk. Test a question about those
  tables on the machine the learners will use.
- **Answers are not word for word repeatable.** At temperature 0 the local model still words
  an answer differently from one ask to the next. The figures stayed the same.

## What was checked on the L40S

On 5 December 2026:

- On an instance put back to its factory GPU runtime setting, `setup.sh` found that Docker
  could not reach the GPU, made the switch, and started the site on loopback and the
  private-network address. `start_site.sh --restart` works.
- Lesson 2's terminal commands, pressed one by one with **Run in shell** in a browser:
  `docker pull`, the profile listing and the multi-line `docker run`. The model came up in
  about 110 s from cached weights, with no key in the container, and its API answered on
  loopback and not on the private-network address.
- The same commands, typed in a shell with no key and an empty weights folder: the model
  downloaded its weights and was ready in 185 s.
- `docker login nvcr.io` accepted a key made on build.nvidia.com, typed by hand in the
  page's terminal.
- Every cell and every check of the four lessons ran through the site and passed, with the
  key saved in the page.
- The web app, started by its lesson cell, answered questions with both the local and the
  hosted model, and the lesson's "Open the app" link led to it.
- In a browser, through SSH tunnels: the lesson pages with their diagrams, cells, the key
  status and the terminal.

On 6 December 2026, with the Egypt documents:

- The lab folder was copied to the instance and `setup.sh` was run on it: a new Python
  environment from the instance's package cache, and the site started, in 5 s.
- Every cell and every check of the first four lessons ran through the site and passed, with
  the model on the GPU: Start Here, Host the Model Yourself (its cells and checks; the model
  was started with `docker start nim-llm`), Meet the Documents, and Give the Model Your
  Documents.
- In the documents lesson the local model gave the answers the lesson states: 3,324 vessels
  and USD 1.15 billion, 60 days and 50 pounds, 547,833.4 million pounds, two properties of
  4,000 square metres, and "not in the documents" for tourism revenue. One chunk was refused,
  page 10 of the tax regulation, as on the laptop.
- Without the documents, the local model invented 1,015 vessels and USD 2.1 billion for the
  Suez Canal. For tourism revenue it said there was no data, because it took the period to be
  in the future. The hosted copy sometimes gives a figure for another year instead. The lesson
  text was changed to hold for both.
- The last lesson, "Put It Behind a Web App", was not run: the instance was stopped first.

Later on 6 December 2026, the fifth draft:

- The folder was copied to the instance and `setup.sh` was run: 4 s. The model was started
  with `docker start nim-llm` and was ready after 255 s. Lesson 2's terminal commands were not
  pressed again; they have not changed since 5 December.
- Every cell and every check of all five lessons ran through the site and passed, twice: once
  as copied, and once more after the fixes below. That includes the last lesson: its cell
  started the new app, its check passed, and its last two cells stopped the app and the
  model.
- The web app, in headless Chrome through a tunnel: the lesson's three steps as written, the
  three example questions and the tourism question on the local model, the hosted choice, an
  empty question and a refused one, light and dark, 1280 and 390 wide. The four chunks arrive
  before the answer, and a new question clears the one before.
- The site as the instance serves it: the course list, all five lessons, the five page
  pictures, and the document viewer (56 checks, at 1280 wide in light and 390 wide in dark).
- Every question the lessons give a learner was asked at least four times on the local
  model. One was wrong every time: "What share of Egyptian households own their home?" came
  back as 62%, because the search never found the page with the figure (76.1%). It now reads
  "What share of households own the home they live in, and what share rent?", which was right
  12 times in 12.
- The rent question that the laptop run had taken out was right every time on the L40S, in
  more than 60 asks, and two separate readings of the documents there were identical, so it
  is back in lessons 2 and 3.
- Other fixes from this run: the lessons no longer quote an exact idle memory figure; later
  model starts are given as 2 to 4 minutes; the tourism sentence in the documents lesson
  holds for every wording the model gave; the app says a plain sentence when
  build.nvidia.com answers 429; and page pictures are sent with 256 colours, at less than
  half the size.
- Left as it is: the prompt asks the model to name the document it used, and the model
  almost never does. The search results and the app's chunks show the source instead.
  Changing the prompt would mean testing every answer again.

## What was checked without the GPU

On 6 December 2026, on a laptop, with `http://localhost:8000` passing each request to the
same model hosted on build.nvidia.com:

- The four PDFs were read with NRL through the hosted models: 74 pages, 125 chunks.
- Every cell and the check of "Give the Model Your Documents" ran through the site and
  passed, and so did "Meet the Documents" and "Put It Behind a Web App" (apart from its last
  step, `docker stop`, which needs the instance).
- About forty questions were tried with and without the documents, to pick the lessons'
  examples and to find the ones that go wrong. The lessons use only questions that came out
  right every time.
- The **Reset progress** button, in a browser: it asks first, clears one course only, and a
  lesson open in another tab follows.

The fifth draft, the same day and the same way:

- "Meet the Documents" and "Put It Behind a Web App" ran through the site and passed (apart
  from `docker stop`). The lesson's cell started the new app on port 7860, its check passed,
  and its last cell stopped the app.
- The app, in headless Chrome: an example question and a typed one were each answered, with
  the four chunks on the right before the answer began. A new question cleared the one
  before. An empty question and a refused one each got a plain sentence. The hosted choice
  answered too. Light and dark, 1280 and 390 wide, nothing in the browser console.
- The document viewer, in headless Chrome: it opens from every page picture and every
  document title, pages by button and by arrow key, and closes with Escape, **Close** or a
  press outside, after which the keyboard is back where it was. The wheel moves the document
  page and not the lesson behind it. On a machine without `pypdfium2` the pictures become
  plain boxes and the links open the PDF.
- On the laptop, one suggested question went wrong about one run in four: the average monthly
  rent under the new rent system compared with the old one came back as 1,125 and 559 pounds
  instead of 761 and 96, because the laptop misread a row label in the first table the search
  finds. The L40S reads that label correctly and the question is right there every time (see
  above).

## Not checked yet

- **Lesson 2's terminal commands on the fifth draft.** `docker login`, `docker pull` and
  `docker run` were last pressed on 5 December 2026. Nothing in them has changed since.
- **Other browsers.** The viewer and the app were tried in headless Chrome only: not Safari
  or Firefox, not on a real phone, and not with a screen reader.
- **The Brev links.** Ports `3000` and `7860` were opened on the test instance on 6 December
  2026 with `brev ports open <instance> <port> --protocol http`, behind Brev's login. Both
  links send a visitor who is not signed in to the login page, and the "Open the app" link
  builds the `7860-` address from the `3000-` one. What happens after signing in (pages,
  cells, the terminal) has not been confirmed.
- **`setup.sh` on a brand-new instance.** The test instance already had `uv` and the Python
  packages in its cache.
- Rate limits when many learners share one API key, and whether free credits run out during
  a class. With three or four people asking through one key, the hosted model refused about
  one request in five, and several in a row for part of a minute. Reading the documents (lesson 3) was never refused.
- A long document. The four documents have 74 pages between them.

## Where the site code came from

`web/` is a copy of the workshop site in `claw-training-distilled` at commit `bfcc105`, with
these changes: the agent diagrams are removed, the one key the site knows is `NGC_API_KEY`,
the site's settings are named `LAB_WEB_*`, cells run in `lab/` and can import files from it,
and the NIM image and profile from `lab/lab_config.py` are given to bash cells and the
terminal. Added for this lab: a `diagram` block that draws an SVG file into the page, links
written `port:7860` that open another port of the machine the site runs on,
`TQDM_DISABLE=1` for cells, a **Reset progress** button in each course on the course list,
and a `/data/<name>.pdf` address that serves the PDFs in `lab/data/`. Its tests were not
copied.

The site also draws those PDFs' pages as pictures, with pypdfium2 and Pillow:
`/data/<name>.pdf/page/<n>.png` is one page, and `/data/<name>.pdf/info` is the page count.
A lesson shows the top of a page with a `document` block: `file`, `page`, an `alt` sentence,
and an optional `caption`. Every page picture, and every lesson link to one of these PDFs,
opens the document in a viewer on the page, one page at a time, with a link to the PDF
itself. `web/lessons.py` describes the block.

Reset progress clears what the browser remembers for that course's lessons: the checks that
passed and the lessons read to the end. It asks first, and it changes nothing on the
machine: the model, the vector store and the saved key stay as they are.

The fonts in `web/static/fonts` are NVIDIA Sans. Their notice says they may not be reused
outside the site they came with without NVIDIA's permission, so check that before publishing
this folder.

## Diagrams

A lesson draws a diagram with a `diagram` block: the name of an SVG file in
`web/courses/01_documents/diagrams/`, an `alt` sentence for screen readers, and an optional
`caption`. The SVG is drawn into the page itself, so it follows light and dark mode.

A diagram file holds shapes and words only. Its colours come from the `d-` classes at the
end of `web/static/style.css` (`d-box`, `d-box-accent`, `d-zone`, `d-line`, `d-title`,
`d-sub`, `d-mono` and a few more). The site refuses a file that sets a colour itself,
carries a `<style>` or a script, or has an `id` that does not start with the file's name;
`load_diagram` in `web/lessons.py` has the rules. All eight files are 760 wide.

To change one, run the site with `--dev` as above, edit the file, and refresh the page.

## The documents

`lab/data/` holds four PDFs, unchanged copies of public documents, fetched on 6 December
2026:

| File | What it is | Pages |
|---|---|---|
| `gdp-note-q3-fy2025-26.pdf` | The Ministry of Planning and Economic Development's note on the economy in January to March 2026 | 16 |
| `building-tax-regulation-2009.pdf` | The executive regulation of Egypt's Building Tax Law, in the Real Estate Taxation Authority's English, as first issued in 2009 | 18 |
| `foreign-home-ownership-2026.pdf` | A GAFI summary sheet on non-Egyptians owning homes, quoting Law 230 of 1996 and Decree 548 of 2005 | 6 |
| `housing-demand-survey-2019.pdf` | The World Bank's Housing Demand Survey for Egypt, run with CAPMAS | 34 |

`lab/data/SOURCES.md` has each file's address and checksum, and what was found about copying
it. **Read that before this folder is published or handed on outside the workshop:** only the
World Bank survey carries an explicit open licence. The two legal texts rest on Egypt's rule
that official documents are not protected, and the GDP note has no licence statement at all.

Two of the documents are out of date in ways the lesson "Meet the Documents" tells the
learner about: the tax regulation is the 2009 text (the law has been amended since), and the
survey is from 2019.

Any PDF copied into `lab/data/` is picked up the next time the documents lesson runs. If you
swap the documents, the questions, the expected answers and the check in
`03_your_documents.md` have to change with them, and so does `02_meet_the_documents.md`.
