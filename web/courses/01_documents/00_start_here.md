---
title: "Start Here"
subtitle: "How this page works, and the one key you need"
minutes: 5
kernel: python
keys: [NGC_API_KEY]
---

In this lab you host a language model on your own GPU, watch it guess at questions about
documents it has never seen, and then fix that by letting it read the documents.

## What you will do

| Lesson | What happens |
|---|---|
| Host the Model Yourself | You download an LLM as a NIM container, start it on this machine's GPU, and chat with it |
| Meet the Documents | You look at the four real documents about Egypt that the lab uses |
| Give the Model Your Documents | Your model makes things up about those documents. You read the PDFs with NeMo Retriever Library, make them searchable, and it answers from them |
| Put It Behind a Web App | You run the same steps as a small web app |

## What runs where

```diagram
file: what-runs-where.svg
alt: "This machine holds your cells (your Python session, where NeMo Retriever Library runs), the NIM container with the LLM on the GPU, and the vector store (LanceDB, a folder), while build.nvidia.com holds three models that read PDF pages (nemotron-page-elements-v3, nemotron-table-structure-v1 and nemotron-ocr-v2) and one that turns text into vectors (nemotron-3.5-embed-1b). Your cells call the NIM container at localhost:8000, use the vector store, and call the hosted models over the internet with your NGC API key."
caption: "You start the NIM container yourself, in the next lesson."
```

Every model name and address the lab uses is in one file, `lab_config.py`, in your lab folder.

## How this page works

Each box of code on this page is a **cell**, like a cell in a Jupyter notebook.

- Press **Run** (or Shift+Enter) to run it. The output appears underneath.
- You can edit a cell before running it. **Reset** puts the original back.
- `python` cells in a lesson share one Python session. A variable you create in one cell is
  still there in the next, so run them in order, top to bottom.
- `bash` cells each run on their own, in your lab folder.
- **Restart kernel**, at the top of the page, clears every variable in this lesson.

Try it. Run this cell:

```python
greeting = "Cells share state"
len(greeting)
```

Now run this one. It uses `greeting` from the cell above:

```python
greeting.upper()
```

At the bottom of the page there is also a **Terminal**: a real shell on this machine. The next
lesson runs its commands there.

## Your NGC API key

You need one key from NVIDIA. It does two jobs in this lab:

- it lets you download the model container from NVIDIA's registry, NGC
- it lets your code call the hosted models on build.nvidia.com

Get one for free at [build.nvidia.com](https://build.nvidia.com): sign in, open any model's
page, and choose **Get API Key**. It starts with `nvapi-`. Paste it here:

```key
name: NGC_API_KEY
label: NGC API key
placeholder: nvapi-...
hint: The site keeps it in memory for this browser until the site restarts, never writes it to disk, and hands it to your cells as the `NGC_API_KEY` environment variable.
```

Confirm your cells can see it. This prints whether the key is set, never the key itself:

```python
import os

"NGC_API_KEY" in os.environ
```

```check
task: "Your cells can see `NGC_API_KEY`."
python: |
  import os
  assert os.environ.get("NGC_API_KEY", "").startswith("nvapi-"), "The key is not set yet. Paste it in the field above and press Save."
hint: "Paste the key into the field above and press Save, then run the check again. If the site was restarted, the key has to be entered again."
success: "The key is in place."
```

## Your GPU

Look at the GPU you have been given:

```bash
nvidia-smi
```

You should see one GPU. Find the `Memory-Usage` column, in the middle of the table. It reads
a few MiB out of `46068MiB`: almost none of the GPU's memory is in use. That is about to
change.

## Next

Continue to [Host the Model Yourself](/learn/host-the-model).
