---
title: "Put It Behind a Web App"
subtitle: "The same search and answer steps, as a web page"
minutes: 8
kernel: python
keys: [NGC_API_KEY]
---

`app.py`, in your lab folder, is the search and answer code from the last lesson in one file,
with a web page in front of it.

```diagram
file: web-app.svg
alt: "Your browser sends each question to app.py, the web app on port 7860 of this machine. The app searches by sending the question to the hosted embedding model nemotron-3.5-embed-1b on build.nvidia.com and its vector to the LanceDB store on this machine, then answers from the 4 closest chunks by sending the prompt to the NIM container on this machine's GPU, or to the same LLM, Nemotron 3.5 Lightning, hosted on build.nvidia.com."
caption: "What the app does with each question."
```

Read the file. You will recognise the search and the prompt. The rest lays out the page.

```bash
cat app.py
```

It reads the vector store you built in the last lesson, so finish that lesson first.

## Start the app

```python
import os
import subprocess
import sys
import time

import requests

import lab_config as cfg

app_file = str(cfg.LAB_DIR / "app.py")
app_url = f"http://{os.environ.get('LAB_APP_HOST', '127.0.0.1')}:7860"

subprocess.run(["pkill", "-f", app_file])  # stop an earlier copy, if there is one
app = subprocess.Popen(
    [sys.executable, app_file],
    stdout=open("app.log", "w"),
    stderr=subprocess.STDOUT,
    start_new_session=True,
)

for _ in range(30):
    time.sleep(1)
    try:
        if requests.get(app_url, timeout=2).ok:
            print("The app is running on port 7860.")
            break
    except requests.RequestException:
        pass
else:
    print("The app did not start. Its log:\n", open("app.log").read()[-1500:])
```

```check
task: "The web app is running."
command: curl -sf "http://${LAB_APP_HOST:-127.0.0.1}:7860/" > /dev/null
hint: "Run the cell above. If it prints a log instead of 'The app is running', the last lines of the log say what went wrong. The most common cause is an empty vector store: finish the previous lesson first."
success: "Your app is up."
```

## Open it

[Open the app](port:7860). It opens in a new tab, on port 7860 of this machine.

If the link does not open, the app's address on Brev is this page's address with `7860-` in
place of `3000-`.

In the app:

1. Select an example question, or type your own, and press **Ask**. Each question stands on
   its own: the app does not remember the one before.
2. Look at **What the search found**, on the right: the four chunks closest to your question.
   They are all the model was given. Find the answer's figures in them. A chunk can be a
   whole page, so a long one scrolls.
3. Remember the line under the answer: it says how many tokens the model wrote, and in how
   many seconds. Then switch **Answer with** to the hosted model and press **Ask** again. It
   is the same model, running on build.nvidia.com instead of on your GPU. Compare the new
   line with the first. For a short answer the two are about the same. The hosted time
   changes from one press to the next, because that copy is shared.

The code that asks the model is the same for both. Only the address, the model's name and
the key differ. That is what serving a model behind a standard API buys you.

When you are done, stop the app.

```python
import subprocess

import lab_config as cfg

subprocess.run(["pkill", "-f", str(cfg.LAB_DIR / "app.py")])
print("App stopped.")
```

## What you built

- You downloaded an LLM from NVIDIA's registry and deployed it on your own GPU with one
  `docker run`.
- You talked to it through the standard OpenAI client.
- You saw it invent answers about documents it had never read.
- You read PDFs, tables included, with NeMo Retriever Library.
- You embedded the chunks, stored them in LanceDB, and searched them by meaning.
- You gave the model the chunks the search found, and it answered from them, or said the
  answer was not there.
- You ran the same pipeline as a web app, and switched between your own model and a hosted
  one.

## Clean up

Stop the model to free the GPU. The weights stay on disk, so the next start skips the
download.

```bash
docker stop nim-llm
```

## Resources

The models you used, each with its page on build.nvidia.com:

| Model | What it did in this lab |
|---|---|
| [`nemotron-3.5-lightning-30b-a3b`](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b) | The LLM that wrote the answers. Its NIM container is in the [NGC catalog](https://catalog.ngc.nvidia.com/orgs/nim/teams/nvidia/containers/nemotron-3.5-lightning-30b-a3b). |
| [`nemotron-page-elements-v3`](https://build.nvidia.com/nvidia/nemotron-page-elements-v3) | Found the tables, charts and titles on each page |
| [`nemotron-table-structure-v1`](https://build.nvidia.com/nvidia/nemotron-table-structure-v1) | Worked out each table's rows and columns |
| [`nemotron-ocr-v2`](https://build.nvidia.com/nvidia/nemotron-ocr-v2) | Read the characters |
| [`nemotron-3.5-embed-1b`](https://build.nvidia.com/nvidia/nemotron-3_5-embed-1b) | Turned text into vectors |
| [`nemotron-3.5-rerank-1b`](https://build.nvidia.com/nvidia/nemotron-3_5-rerank-1b) | Put search results in order, in the optional section |

Where to read more:

- [NVIDIA NIM for LLMs](https://docs.nvidia.com/nim/large-language-models/latest/): how to
  run a NIM on your own machines, including
  [model profiles](https://docs.nvidia.com/nim/large-language-models/latest/profiles.html).
- [NeMo Retriever Library](https://docs.nvidia.com/nemo/retriever/latest/extraction/overview/):
  its documentation, and [its code on GitHub](https://github.com/NVIDIA/NeMo-Retriever).
- [The model catalog on build.nvidia.com](https://build.nvidia.com/models): more models you
  can call with the same key.
- [LanceDB's quickstart](https://docs.lancedb.com/quickstart), for the vector store, and
  [Gradio's guide to Blocks and event listeners](https://www.gradio.app/guides/blocks-and-event-listeners),
  for the library behind the app's page.
