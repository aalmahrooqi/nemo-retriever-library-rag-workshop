---
title: "Host the Model Yourself"
subtitle: "Download a NIM, start it on your GPU, and chat with it"
minutes: 15
kernel: python
keys: []
---

A NIM is a container that holds a model together with the server that runs it. You download
it once, start it with one `docker run`, and it then answers on the same API that OpenAI
clients use.

The model you will host is Nemotron 3.5 Lightning (`nemotron-3.5-lightning-30b-a3b`), a
30-billion-parameter LLM from NVIDIA. It has a
[model page on build.nvidia.com](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b),
and its NIM container is listed in the
[NGC catalog](https://catalog.ngc.nvidia.com/orgs/nim/teams/nvidia/containers/nemotron-3.5-lightning-30b-a3b).

```diagram
file: nim-pull-and-run.svg
alt: "docker login and docker pull copy the 28 GB image from NVIDIA's registry, nvcr.io, to this machine's disk, and docker run starts it as a NIM container, which holds the LLM on the GPU. Your cells, also on this machine, use the OpenAI client to call the container at localhost:8000."
caption: "The path this lesson follows, from NVIDIA's registry to a model your cells can call."
```

This lesson's commands run in the terminal at the bottom of the page, the same way you would
run them on any machine of your own. Press **Run in shell** on a command: the terminal opens
and the command is typed for you.

This is the address of the image you will download:

```terminal
echo $NIM_IMAGE
```

You should see one line that ends in the model's name and a version number.

## Download it

The container image lives in NVIDIA's registry, `nvcr.io`. Log in to it first.

```terminal
docker login nvcr.io
```

The registry asks two questions. Answer them in the terminal:

| It asks | You type |
|---|---|
| `Username:` | `$oauthtoken`, exactly like that, with the dollar sign |
| `Password:` | Paste your NGC API key and press Enter. Nothing shows while you paste. |

You should see `Login Succeeded`. If it says `unauthorized`, the key did not paste completely:
run the command again.

Why paste the key a second time? The terminal is its own shell, and it does not see the key
you saved in the page.

Now download the image. It is 28 GB, so this takes about 4 minutes. You can watch each layer
arrive.

```terminal
docker pull $NIM_IMAGE
```

When you see a line that starts with `Status: Downloaded newer image`, the download is done.

```check
task: "The NIM image is on this machine."
command: docker image inspect "$NIM_IMAGE" > /dev/null 2>&1
hint: "Wait for `docker pull` in the terminal to finish. If it stopped with `unauthorized`, run `docker login nvcr.io` again first."
success: "The image is here. Next you start it."
```

## Pick the version that fits your GPU

The same image can run the model in several versions, called profiles. Ask it which ones this
GPU can run. The `grep` at the end keeps the part of the answer about this GPU. This takes
15 to 30 seconds.

```terminal
docker run --rm --gpus all $NIM_IMAGE list-model-profiles 2>/dev/null | grep -A 5 runnable
```

Read the names in brackets:

- `int4` is the model with 4-bit weights. It needs 32 GB of GPU memory.
- `bf16` is the model at full precision. It needs 66 GB.

An L40S has 46 GB, so the 4-bit profile is the one that fits. The lab names that profile
explicitly, so the NIM does not have to choose.

## Start it

First make a folder for the model's weights. This command prints nothing.

```terminal
mkdir -p ~/.cache/nim
```

This is the whole deployment:

```terminal
docker run -d --name nim-llm \
  --gpus all \
  -e NIM_MODEL_PROFILE=$NIM_PROFILE \
  -e NIM_MAX_MODEL_LEN=32768 \
  -v ~/.cache/nim:/opt/nim/.cache \
  -p 127.0.0.1:8000:8000 \
  $NIM_IMAGE
```

Docker prints the new container's id and hands the terminal back. If it says the name
`nim-llm` is already in use, the container exists from an earlier run, and
`docker start nim-llm` starts it again.

| Part of the command | What it does |
|---|---|
| `--gpus all` | Gives the container the GPU |
| `NIM_MODEL_PROFILE` | Picks the 4-bit profile from the list above |
| `NIM_MAX_MODEL_LEN=32768` | Caps one request at about 32,000 tokens, a size this GPU handles comfortably |
| `-v ...:/opt/nim/.cache` | Keeps the downloaded weights (21 GB) on disk, so the next start skips the download |
| `-p 127.0.0.1:8000:8000` | Makes the model's API reachable at `localhost:8000`, from this machine only |

This model's weights download without a key, but most NIMs need yours for that too and take
it as `-e NGC_API_KEY`.

The container is running, but the model is not ready yet. It first downloads the weights,
then loads them into GPU memory, then warms up. Expect 3 to 4 minutes the first time and
2 to 4 minutes after that.

```diagram
file: nim-startup.svg
alt: "After docker run, the NIM container downloads the weights (21 GB, on the first start only), loads them into GPU memory, warms up, and is then ready and waiting for requests. A first start takes 3 to 4 minutes, and later starts skip the download and take 2 to 4 minutes."
caption: "The weights stay in `~/.cache/nim`, so only the first start downloads them."
```

This cell waits until the model says it is ready:

```python
import time

import requests

import lab_config as cfg

start = time.time()
while True:
    try:
        if requests.get(f"{cfg.LOCAL_LLM_URL}/health/ready", timeout=2).ok:
            break
    except requests.RequestException:
        pass
    time.sleep(15)
    print(f"Still loading... {time.time() - start:.0f} s")
print(f"The model is ready ({time.time() - start:.0f} s).")
```

If it is still loading after 6 minutes, press **Stop** and look at what the container is
doing: run `docker logs --tail 20 nim-llm` in the terminal.

Look at the GPU again:

```terminal
nvidia-smi
```

Find the `Memory-Usage` column. It read only a few MiB before the model started, and now
reads about `42385MiB / 46068MiB`. That is about 42 GB: the model is sitting in GPU memory,
waiting for requests.

```check
task: "Your model is running and ready for requests."
command: curl -sf http://localhost:8000/v1/health/ready > /dev/null
hint: "Run the `docker run -d` command above in the terminal, then the cell that waits for the model. The first start takes 3 to 4 minutes."
success: "You are hosting an LLM."
```

## Chat with it

The client below is the standard OpenAI client, pointed at your own machine.

```python
from openai import OpenAI

llm = OpenAI(base_url=cfg.LOCAL_LLM_URL, api_key="not-needed")


def ask_llm(prompt, client=llm, model=cfg.LOCAL_LLM_MODEL):
    """Send one prompt to an LLM and return its answer."""
    start = time.time()
    reply = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0,
        max_tokens=400,
        extra_body={"reasoning_effort": "none"},  # answer directly instead of thinking out loud first
    )
    seconds = time.time() - start
    tokens = reply.usage.completion_tokens
    print(f"[{model}: {tokens} tokens in {seconds:.1f} s, {tokens / seconds:.0f} tokens per second]\n")
    return reply.choices[0].message.content


print(ask_llm("In two sentences, what is a GPU?"))
```

You should see how fast your GPU produced the answer, well over 100 tokens per second, and
then the answer itself.

**Try it:** change the prompt and run the cell again. Nothing you type leaves this machine.

## Next

Your model can talk. Before you ask it about documents, look at the documents themselves in
[Meet the Documents](/learn/meet-the-documents).
