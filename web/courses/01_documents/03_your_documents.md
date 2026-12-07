---
title: "Give the Model Your Documents"
subtitle: "It makes things up. Read the documents, make them searchable, and it stops."
minutes: 20
kernel: python
keys: [NGC_API_KEY]
---

Your model is running. In this lesson you ask it about documents it has never seen, watch
what it does, and then fix it.

Each lesson has its own Python session, so start by making the client for your local model
again, and a second one for the hosted models on build.nvidia.com.

```python
import os
import time
from pathlib import Path

import lancedb
import requests
from openai import OpenAI, UnprocessableEntityError

import lab_config as cfg

llm = OpenAI(base_url=cfg.LOCAL_LLM_URL, api_key="not-needed")
nvidia = OpenAI(base_url=cfg.EMBED_URL, api_key=os.environ["NGC_API_KEY"])


def ask_llm(prompt, client=llm, model=cfg.LOCAL_LLM_MODEL):
    """Send one prompt to an LLM and return its answer."""
    start = time.time()
    reply = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0,
        max_tokens=400,
        extra_body={"reasoning_effort": "none"},
    )
    seconds = time.time() - start
    tokens = reply.usage.completion_tokens
    print(f"[{model}: {tokens} tokens in {seconds:.1f} s, {tokens / seconds:.0f} tokens per second]\n")
    return reply.choices[0].message.content
```

## Ask it something it cannot know

The four documents from the last lesson are in the `data` folder. One of them, the GDP note,
covers January to March 2026, the third quarter of Egypt's fiscal year 2025/26. The model was
trained before that, so it has never seen those figures.

Ask it about them anyway.

```python
question = "How many vessels transited the Suez Canal in the third quarter of fiscal year 2025/26, and what were the canal's revenues?"

print(ask_llm(question))
```

The answer reads well, and it is invented. Across test runs, the vessel count it gave ranged
from 735 to more than 21,000. You will see the real figures shortly.

The model is not broken. It has nothing to go on, so it fills the gap with something
plausible. Now try a question that none of the four documents answers:

```python
print(ask_llm("How much did Egypt earn from tourism in the third quarter of fiscal year 2025/26?"))
```

The model may give you a figure for another year, or tell you that the period has not
happened yet. Either way it is answering from what it learned in training. The GDP note talks
about tourism, but it does not say how much Egypt earned from it.

The fix is not a bigger model. The fix is to put the right page in front of the model before
it answers. That takes three steps: read the documents, make them searchable, and hand the
model what the search finds.

```diagram
file: the-plan.svg
alt: "Three steps in a row: read your PDFs into text and tables, make them searchable as vectors in a store, and hand the model what the search finds. Your question goes in at the third step, and an answer from your PDFs comes out."
caption: "The next three sections take these steps one at a time."
```

## Read the documents with NeMo Retriever Library

NeMo Retriever Library (NRL) turns PDFs into rows you can search: the text of every page, and
every table rebuilt as rows and columns.

It runs right here, in your Python session. For each page it calls three models hosted on
build.nvidia.com:

| Model | What it does |
|---|---|
| [`nemotron-page-elements-v3`](https://build.nvidia.com/nvidia/nemotron-page-elements-v3) | Finds the tables, charts and titles on the page |
| [`nemotron-table-structure-v1`](https://build.nvidia.com/nvidia/nemotron-table-structure-v1) | Works out each table's rows and columns |
| [`nemotron-ocr-v2`](https://build.nvidia.com/nvidia/nemotron-ocr-v2) | Reads the characters |

```diagram
file: reading-a-page.svg
alt: "On this machine, one PDF page goes into NeMo Retriever Library, which calls three models on build.nvidia.com with your key: nemotron-page-elements-v3 finds tables, charts and titles, nemotron-table-structure-v1 works out rows and columns, and nemotron-ocr-v2 reads the characters. NRL returns one row per page, holding the page's text and its tables."
```

These are the documents:

```python
pdfs = sorted(str(p) for p in cfg.DATA_DIR.glob("*.pdf"))
print(*pdfs, sep="\n")
```

Read them. There are 74 pages, and the library has to load first, so this takes up to a
minute.

```python
from nemo_retriever import create_ingestor

os.environ["NVIDIA_API_KEY"] = os.environ["NGC_API_KEY"]  # the name NRL looks for the key under

start = time.time()
pages = (
    create_ingestor(run_mode="inprocess")
    .files(pdfs)
    .extract(
        extract_text=True,
        extract_tables=True,
        extract_charts=True,
        page_elements_invoke_url=cfg.PAGE_ELEMENTS_URL,
        ocr_invoke_url=cfg.OCR_URL,
        table_structure_invoke_url=cfg.TABLE_STRUCTURE_URL,
    )
    .ingest()
)
print(f"Read {len(pages)} pages in {time.time() - start:.0f} s")
```

`pages` is a table with one row per page. This is the top of page 14 of the GDP note:

```document
file: gdp-note-q3-fy2025-26.pdf
page: 14
alt: "The top of page 14 of the GDP note: Table 2, GDP at factor cost at current prices, with one row per economic activity and a column for each of two quarters."
caption: "The top of page 14 of the GDP note"
```

And this is the table NRL rebuilt from that page:

```python
gdp_note = pages[pages["path"].str.endswith("gdp-note-q3-fy2025-26.pdf")]
page = gdp_note[gdp_note["page_number"] == 14].iloc[0]

print(page["table"][0]["text"])
```

Most figures are still next to their activity, which is what a question about one activity
needs. Find Construction: its two figures match the picture.

Further down, a few rows came apart, Information for one, with figures on the line above or
below the activity's name. The hosted models read the page as a picture, the way you would
read a scan.

Charts are a different story. This is what comes back for the chart on page 3 of the same
note:

```python
chart_page = gdp_note[gdp_note["page_number"] == 3].iloc[0]

print(chart_page["chart"][0]["text"])
```

You get the chart's title and the numbers printed on it, run together, with nothing to say
which number belongs to which bar. Part of the paragraph under the chart comes along too,
with a few words garbled. So this lab searches page text and tables, and leaves charts out.

## Make the documents searchable

An embedding model turns a piece of text into a list of numbers, called a vector. Texts that
mean similar things get vectors that sit close together. Finding the right passage for a
question then becomes finding the nearest vectors.

First cut the documents into chunks: one per page of text, and one per table.

```diagram
file: chunking.svg
alt: "Page 14 of the GDP note is cut into two chunks: one holds the page's text, the other Table 2. Each chunk goes through the embedding model nemotron-3.5-embed-1b on build.nvidia.com and becomes a vector of 2048 numbers, and LanceDB stores each chunk in one row with its vector."
caption: "What the next three cells do to page 14 of the GDP note."
```

```python
chunks = []
for _, page in pages.iterrows():
    where = {"source": Path(page["path"]).name, "page": int(page["page_number"])}
    if page["text"].strip():
        chunks.append({**where, "kind": "text", "text": page["text"]})
    for found in page["table"]:
        chunks.append({**where, "kind": "table", "text": found["text"]})

n_tables = sum(c["kind"] == "table" for c in chunks)
print(f"{len(chunks)} chunks: {len(chunks) - n_tables} pages of text and {n_tables} tables")
```

You should see 125 chunks: 72 pages of text and 53 tables. Two of the 74 pages are blank, and
a table that runs over several pages is found once on each page.

Now turn every chunk into a vector with the hosted embedding model,
[`nemotron-3.5-embed-1b`](https://build.nvidia.com/nvidia/nemotron-3_5-embed-1b).

The hosted model screens what it is sent, and now and then it refuses a harmless text. `embed`
gives a refused text `None` in place of a vector, so one refusal does not stop the rest.

```python
def embed_batch(batch, input_type):
    """One call to the hosted embedding model: a list of texts in, one vector per text out."""
    reply = nvidia.embeddings.create(
        model=cfg.EMBED_MODEL,
        input=batch,
        extra_body={"input_type": input_type, "truncate": "END"},
    )
    return [item.embedding for item in reply.data]


def embed_one(text, input_type):
    """Embed one text. A text the hosted model refuses gets None in place of a vector."""
    try:
        return embed_batch([text], input_type)[0]
    except UnprocessableEntityError:
        return None


def embed(texts, input_type):
    """Turn texts into vectors. input_type is "passage" for documents and "query" for questions."""
    vectors = []
    for i in range(0, len(texts), 32):
        batch = texts[i : i + 32]
        try:
            vectors += embed_batch(batch, input_type)
        except UnprocessableEntityError:  # a text was refused, so send these one at a time
            vectors += [embed_one(text, input_type) for text in batch]
    return vectors


vectors = embed([c["text"] for c in chunks], "passage")

kept = [v for v in vectors if v is not None]
print(f"{len(kept)} vectors of {len(kept[0])} numbers each")
for c, v in zip(chunks, vectors):
    if v is None:
        print(f"Refused: {c['source']}, page {c['page']} ({c['kind']})")
```

When this lab was written, one page was refused: page 10 of the tax regulation. The model's
safety screen mistakes one of its lines, "should include the following data:", for an
instruction. The search cannot find anything on that page, and the same can happen with any
document you load.

Store the chunks and their vectors. LanceDB is a vector store that lives in a folder, so
there is no server to start.

```python
db = lancedb.connect(cfg.DB_DIR)
db.drop_table(cfg.TABLE_NAME, ignore_missing=True)  # so the cell can be run again
rows = [{"vector": v, **c} for c, v in zip(chunks, vectors) if v is not None]
store = db.create_table(cfg.TABLE_NAME, data=rows)
print(f"{store.count_rows()} rows stored in {cfg.DB_DIR}")
```

Search it with the question the model got wrong. The number on the left is the distance
between the question and the chunk: smaller is closer.

```python
def search(question, k=4):
    """Return the k chunks whose vectors are closest to the question's."""
    vector = embed([question], "query")[0]
    if vector is None:
        raise ValueError("The hosted embedding model refused this question. Reword it and ask again.")
    return store.search(vector).limit(k).to_list()


print(question, "\n")
for hit in search(question):
    preview = " ".join(hit["text"].split())[:50]
    print(f"{hit['_distance']:.2f}  {hit['source']:32} page {hit['page']:<3} {hit['kind']:5}  {preview}")
```

The first result should be page 6 of the GDP note. The search did not look for the words
"Suez Canal". It compared vectors, and found the chunk whose meaning is closest to the
question.

```check
task: "Your documents are stored, and a search for the Suez Canal question finds the GDP note first."
python: |
  assert store.count_rows() >= 100, "The store is empty or too small. Run the cells above in order."
  assert search(question)[0]["source"] == "gdp-note-q3-fy2025-26.pdf", "The first search result is not from the GDP note."
hint: "Run every cell from the top of the lesson in order. `store`, `search` and `question` all have to exist."
success: "The documents are searchable."
```

## Answer with the documents

Now join the two halves. Search for the chunks, paste them into the prompt, and let your
local model answer from them.

```python
def answer(question, client=llm, model=cfg.LOCAL_LLM_MODEL):
    """Find the chunks for a question, then let the LLM answer from them."""
    hits = search(question)
    context = "\n\n".join(f"[{h['source']}, page {h['page']}]\n{h['text']}" for h in hits)
    prompt = (
        "Answer the question using only the context below. "
        "If the answer is not in the context, say so. Name the document you used.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    return ask_llm(prompt, client, model)


print(answer(question))
```

You should now see 3,324 vessels and 1.15 billion US dollars, which is what page 6 of the GDP
note says. It is the same model as before. The only thing that changed is what it was given
to read.

Ask the other question again, along with two new ones.

```python
for q in [
    "How much did Egypt earn from tourism in the third quarter of fiscal year 2025/26?",
    "How long does a taxpayer have to appeal an estimated rental value, and what deposit must be paid?",
    "What was the construction sector's GDP at current prices in the third quarter of fiscal year 2025/26?",
]:
    print(q)
    print(answer(q), "\n")
```

The tourism question is the one to notice. The documents do not hold that figure, and the
model does not make one up. At most it quotes the growth of restaurants and hotels, which is
not what you asked for.

The appeal answer, 60 days and a deposit of 50 pounds, comes from the 2009 tax regulation.
The construction figure, 547,833.4 million pounds, is read out of the table you printed
earlier.

**Try it:** ask your own question. Some ideas: the average monthly rent under the new rent
system compared with the old one, how many passengers used Egypt's airports, what share of
households own the home they live in and what share rent, the exemption limit for a home by
annual rental value (you will get the 2009 answer, 6,000 pounds, because that is the text
the model was given).

```python
print(answer("How many properties may a non-Egyptian own in Egypt for private residence, and how large can each be?"))
```

**Try it with your own document:** copy a PDF into the `data` folder, run this lesson's cells
again from "Read the documents", and ask about it.

## Optional: a second opinion on the order

Search returns the chunks whose vectors are nearest to the question. A reranking model does
something slower and more careful: it reads the question together with each chunk and puts
the chunks in order of how well they answer it. The one used here is
[`nemotron-3.5-rerank-1b`](https://build.nvidia.com/nvidia/nemotron-3_5-rerank-1b), also
hosted on build.nvidia.com.

Compare the two orders for one question. The left side is the search order, the right side
is the order after reranking.

```python
def rerank(question, hits):
    """Ask the reranking model to order the hits by how well they answer the question."""
    reply = requests.post(
        cfg.RERANK_URL,
        headers={"Authorization": f"Bearer {os.environ['NGC_API_KEY']}"},
        json={
            "model": cfg.RERANK_MODEL,
            "query": {"text": question},
            "passages": [{"text": h["text"]} for h in hits],
        },
        timeout=60,
    )
    reply.raise_for_status()
    return [hits[r["index"]] for r in reply.json()["rankings"]]


q = "What share of people who want to buy a home would use a mortgage?"
hits = search(q, k=6)

print(f"{'Search order':44}   After reranking")
for before, after in zip(hits, rerank(q, hits)):
    left = f"{before['source']} p{before['page']} {before['kind']}"
    right = f"{after['source']} p{after['page']} {after['kind']}"
    print(f"{left:44}   {right}")
```

With 74 pages, the search usually has the best chunk first already, so the top line rarely
changes. Look further down: the two chunks from page 32 of the housing survey, the page with
the mortgage share, move up from fourth and fifth place to second and third, past two pages
that only touch on the subject.

That reordering matters once a collection has thousands of pages and only the first few
chunks fit in front of the model.

## Next

Everything you built lives in this page's Python session. Turn it into something other
people can use in [Put It Behind a Web App](/learn/web-app).
