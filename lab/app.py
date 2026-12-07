# SPDX-License-Identifier: Apache-2.0
"""A web page in front of the lab's search and answer steps: one question in, one answer
out, next to the chunks the search found. It keeps nothing from one question to the next.

It reads the vector store that the lesson "Give the Model Your Documents" builds,
so finish that lesson first. The last lesson starts this file for you. To start it
by hand, from the lab folder:

    NGC_API_KEY=nvapi-... ../.venv/bin/python app.py     # then open port 7860

It listens on the address in LAB_APP_HOST, or on this machine only when that is not set.
"""

import html
import os
import time

import gradio as gr
import lancedb
from openai import OpenAI, RateLimitError, UnprocessableEntityError

import lab_config as cfg

KEY = os.environ["NGC_API_KEY"]
nvidia = OpenAI(base_url=cfg.EMBED_URL, api_key=KEY)
store = lancedb.connect(cfg.DB_DIR).open_table(cfg.TABLE_NAME)

# The same model in two places. Only the address, the model's name and the key differ.
LLMS = {
    "Local NIM on this GPU": (OpenAI(base_url=cfg.LOCAL_LLM_URL, api_key="not-needed"), cfg.LOCAL_LLM_MODEL),
    "Hosted on build.nvidia.com": (OpenAI(base_url=cfg.HOSTED_LLM_URL, api_key=KEY), cfg.HOSTED_LLM_MODEL),
}

EXAMPLES = [
    "How many vessels transited the Suez Canal in the third quarter of fiscal year 2025/26, and what were the canal's revenues?",
    "How long does a taxpayer have to appeal an estimated rental value, and what deposit must be paid?",
    "How many properties may a non-Egyptian own in Egypt for private residence, and how large can each be?",
]

# build.nvidia.com limits how often one key may call it. This is what the app says then.
BUSY = "build.nvidia.com is not taking more requests on this key right now. Wait a minute and ask again."

# Each chunk's text sits in a box that scrolls, in a fixed-width font so a table keeps its rows.
CSS = """
.chunks .html-container { padding: 0; }  /* line the chunks up with the heading above them */
.chunks pre {
    max-height: 16em; overflow: auto; white-space: pre-wrap; font: var(--text-sm) var(--font-mono);
    background: var(--background-fill-secondary); border: 1px solid var(--border-color-primary);
    border-radius: var(--radius-md); padding: var(--spacing-lg); margin-bottom: var(--spacing-xxl);
}
"""


def search(question, k=4):
    """Return the k chunks whose vectors are closest to the question's."""
    reply = nvidia.embeddings.create(
        model=cfg.EMBED_MODEL, input=[question], extra_body={"input_type": "query", "truncate": "END"}
    )
    return store.search(reply.data[0].embedding).limit(k).to_list()


def to_html(hits):
    """Lay the chunks out as HTML for the right side of the page, closest first."""
    parts = []
    for place, h in enumerate(hits, start=1):
        label = f"{place}. {h['source']}, page {h['page']}, {h['kind']}, distance {h['_distance']:.2f}"
        # The text comes out of a PDF, so escape it before it goes into the page.
        parts.append(f"<p><b>{html.escape(label)}</b></p><pre tabindex='0'>{html.escape(h['text'])}</pre>")
    return "".join(parts)


def respond(question, where):
    """Find the chunks for a question, show them, then stream the LLM's answer."""
    yield "", ""  # clear the chunks and the answer from the question before
    if not question.strip():
        yield "", "Type a question first."
        return
    try:
        hits = search(question)
    except UnprocessableEntityError:
        # The hosted embedding model screens what it is sent, and now and then refuses a text.
        yield "", "The hosted embedding model refused this question. Reword it and ask again."
        return
    except RateLimitError:
        yield "", BUSY
        return
    found = to_html(hits)
    yield found, ""  # show the chunks before the answer starts
    context = "\n\n".join(f"[{h['source']}, page {h['page']}]\n{h['text']}" for h in hits)
    prompt = (
        "Answer the question using only the context below. "
        "If the answer is not in the context, say so. Name the document you used.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    client, model = LLMS[where]
    start = time.time()
    text, tokens = "", 0
    try:
        stream = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
            max_tokens=500,
            stream=True,
            stream_options={"include_usage": True},
            extra_body={"reasoning_effort": "none"},
        )
        for piece in stream:
            if piece.usage:
                tokens = piece.usage.completion_tokens
            if piece.choices and piece.choices[0].delta.content:
                text += piece.choices[0].delta.content
                yield found, text
    except RateLimitError:
        # The chunks stay on the page. Your own NIM has no such limit.
        yield found, BUSY + " Or switch **Answer with** to the local NIM."
        return
    seconds = time.time() - start
    yield found, f"{text}\n\n*{where}: {tokens} tokens in {seconds:.1f} s.*"


with gr.Blocks(title="Ask your documents") as demo:
    gr.Markdown(
        "# Ask your documents\nEach question is answered on its own, from what the search finds. "
        "The app does not remember earlier questions."
    )
    with gr.Row():
        with gr.Column(scale=3):
            question = gr.Textbox(label="Your question")  # pressing Enter in it asks, like the button
            ask = gr.Button("Ask", variant="primary")
            where = gr.Radio(list(LLMS), value=next(iter(LLMS)), label="Answer with")
            gr.Examples(EXAMPLES, question, label="Example questions")
            gr.Markdown("### Answer")
            answer = gr.Markdown(min_height=40)  # room for Gradio's "Error" sign if a call fails
        with gr.Column(scale=2):
            gr.Markdown("### What the search found\nThe model is given these chunks and nothing else.")
            chunks = gr.HTML(elem_classes="chunks")
    gr.on([ask.click, question.submit], respond, [question, where], [chunks, answer], show_progress_on=answer)

if __name__ == "__main__":
    host = os.environ.get("LAB_APP_HOST", "127.0.0.1")
    demo.launch(server_name=host, server_port=7860, css=CSS, run_history=False, show_error=True)
