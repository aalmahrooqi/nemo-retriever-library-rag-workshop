"""Turn Markdown lesson files into page HTML plus server-held graders.

A course is a directory holding a ``course.yaml`` and its lessons. A lesson is
a Markdown file with a YAML front-matter block (``title``, ``subtitle``,
``minutes``, and optionally ``kernel: python`` and ``keys``). ``keys`` lists the
API keys the lesson's cells receive as environment variables once the learner
has saved them in the page. Bash cells get the listed keys and nothing else, so
a lesson without ``keys`` gives its bash cells none. A Python kernel gets the
listed keys when the lesson has a ``keys`` entry (``keys: []`` means none) and
every saved key when it has no entry, because that learner's own code is what
calls the model.
Some fenced blocks get special treatment:

* ``bash`` / ``sh`` / ``shell`` fences render as cells: editable code with a Run
  button, whose output appears underneath, like a notebook cell. Each one runs
  as its own shell process.
* ``python`` fences are cells too when the lesson sets ``kernel: python``. They
  all run in one long-lived Python process, so names defined in one cell are
  available in the next. Without a kernel, ``python`` is plain code.
* ``terminal`` fences are for interactive commands that need a real terminal
  (a hidden prompt, a TUI). They get a "Run in shell" button that types the
  command into the page's live shell instead. A course with ``shell: false``
  has no live shell, so its lessons may not use them.
* ``check`` fences define a graded check: YAML with ``task``, either
  ``command`` (bash, passes on exit code 0) or ``python`` (run in the lesson's
  kernel, passes when it does not raise), and optionally ``hint`` and
  ``success`` (the message shown on a pass). The task and hint are in the
  page; the grading code stays on the server and is looked up by id.
* ``key`` fences render a field for one API key: YAML with ``name``, ``label``,
  and optionally ``placeholder``, ``hint``, ``optional``.
* ``solution`` fences render collapsed, behind a "Show solution" toggle.
* ``diagram`` fences draw an SVG file from the course's ``diagrams/`` folder
  into the page: YAML with ``file``, ``alt`` (one sentence that says what the
  diagram shows, for screen readers) and optionally ``caption``. The SVG is
  part of the page, not an image, so it takes its colours from the site's
  ``d-`` classes and follows light and dark mode. See ``load_diagram`` for
  what a diagram file may contain.
* ``document`` fences show the top part of one page of a PDF in the lab's
  ``data`` folder, as the site draws it: YAML with ``file`` (the PDF's name),
  ``alt`` (one sentence that says what the picture shows) and optionally
  ``page`` (counted from 1, which is also the default) and ``caption``.
  Selecting the picture opens the document at that page in the page's viewer.

Links to other sites (``https://...``) open in a new tab; links to lessons and
assets open in place. A link to one of the lab's own documents
(``/data/<name>.pdf``, or ``/data/<name>.pdf#page=3`` for one page of it) opens
the document in the page's viewer, over the lesson. It is still an ordinary link
that opens the PDF in a new tab, which is what it does wherever the viewer
cannot work. A link written ``[text](port:7860)`` opens that port of
the machine the site runs on: the page works out the address when it loads.

Any other fence (``yaml``, ``text``, ...) is shown as plain code. Raw HTML in a
lesson is escaped, so use Markdown: ``![alt](/assets/...)`` for images served
from the repository's ``assets/`` directory, and ``> `` block quotes for
callouts. An image on a line of its own with a title,
``![alt](/assets/... "Caption")``, is shown with that title as its caption.
Every image is a link to its own file, which opens at full size in a new tab.
"""

import html
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, replace
from pathlib import Path

import mistune
import yaml

RUNNABLE_LANGUAGES = frozenset({"bash", "sh", "shell"})
TERMINAL_LANGUAGES = frozenset({"terminal"})
KEY_NAMES = frozenset({"NGC_API_KEY"})
_FRONT_MATTER_RE = re.compile(r"\A---\n(.*?)\n---\n", re.DOTALL)
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_INLINE_LINK_RE = re.compile(r"\[([^\]]+)\]\(((?:https?://|/)[^)\s]+)\)")
_ORDER_PREFIX_RE = re.compile(r"^\d+[_-]")
_PORT_URL_RE = re.compile(r"port:(\d{1,5})")
# The name of one of the lab's PDFs (no folders) and the number of one of its pages, counted
# from 1. The server's /data routes use the same two rules.
DOCUMENT_FILE = r"[A-Za-z0-9][A-Za-z0-9._-]*\.pdf"
DOCUMENT_PAGE = r"[1-9][0-9]{0,4}"
# A link to one of those PDFs, with or without a page.
_DOCUMENT_URL_RE = re.compile(rf"/data/({DOCUMENT_FILE})(?:#page=({DOCUMENT_PAGE}))?")

# Diagram files: what load_diagram() checks.
_DIAGRAM_FILE_RE = re.compile(r"[a-z0-9][a-z0-9-]*\.svg")
_SVG_NS = "{http://www.w3.org/2000/svg}"
# What a diagram may be made of. Anything not named here is refused: links, scripts,
# animations, filters, images, and HTML tags, which would end the drawing early.
_SVG_ELEMENTS = frozenset(
    "g defs marker symbol use path rect circle ellipse line polyline polygon "
    "text tspan title desc clipPath".split()
)
_SVG_PAINTS = frozenset({"fill", "stroke", "color", "stop-color"})
_SVG_URL_RE = re.compile(r"url\(#([^()\s]+)\)")


class LessonError(ValueError):
    """A lesson or course file is malformed."""


def load_diagram(path: Path, alt: str) -> str:
    """Read a diagram file and return its ``<svg>`` element, ready to sit in the page.

    The file is parsed, checked element by element and written back out, so the page
    gets only what was checked:

    * one ``<svg>`` root with ``xmlns``, ``viewBox``, ``width`` and ``height`` and nothing
      else (the lesson's ``alt`` becomes its label);
    * only the elements in ``_SVG_ELEMENTS``: shapes, words, groups and markers;
    * no ``style``, no event handlers, no ``xlink:`` or other prefixed attributes;
    * colours come from the site's ``d-`` classes: ``fill``, ``stroke``, ``color`` and
      ``stop-color`` may only say ``none``, ``currentColor`` or ``url(#id)``;
    * every ``id`` starts with the file's name and a hyphen (``chunking-arrow`` in
      ``chunking.svg``), and every ``href`` and ``url(#...)`` names an id of the same file.
    """
    name = path.name
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as exc:
        raise LessonError(f"diagrams/{name} cannot be read as UTF-8 text: {exc}") from exc
    if "<!doctype" in text.lower() or "<!entity" in text.lower():
        raise LessonError(f"diagrams/{name} may not contain a doctype")
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        raise LessonError(f"diagrams/{name} is not well-formed: {exc}") from exc
    if root.tag != f"{_SVG_NS}svg":
        raise LessonError(
            f'diagrams/{name} must be one <svg xmlns="http://www.w3.org/2000/svg"> element'
        )
    if set(root.attrib) != {"viewBox", "width", "height"}:
        raise LessonError(
            f"diagrams/{name}: the <svg> element takes xmlns, viewBox, width and height, "
            "and nothing else. The lesson's 'alt' becomes its label."
        )

    prefix = f"{path.stem}-"
    ids = {element.get("id") for element in root.iter()} - {None}
    for element in root.iter():
        tag = element.tag.removeprefix(_SVG_NS)
        if element is not root and tag not in _SVG_ELEMENTS:
            raise LessonError(f"diagrams/{name} may not contain <{tag.rpartition('}')[2]}>")
        for attribute, value in element.attrib.items():
            key = attribute.lower()
            if "}" in key or key == "style" or key.startswith("on"):
                shown = attribute.rpartition("}")[2]
                raise LessonError(f"diagrams/{name} may not contain the attribute {shown}")
            if key == "id" and not value.startswith(prefix):
                raise LessonError(f'diagrams/{name}: id "{value}" must start with "{prefix}"')
            paint = _SVG_URL_RE.fullmatch(value.strip())
            if key == "href":
                target = value[1:] if value.startswith("#") else None
            else:
                target = paint.group(1) if paint else None
            if (key == "href" or "url(" in value) and target not in ids:
                raise LessonError(
                    f'diagrams/{name}: {attribute}="{value}" must point at an id in this file'
                )
            if key in _SVG_PAINTS and not paint and value.strip().lower() not in (
                "none",
                "currentcolor",
            ):
                raise LessonError(
                    f'diagrams/{name}: colour "{value}" is fixed. Use the d- classes, '
                    "which follow light and dark mode."
                )
        element.tag = tag

    # The page gets the checked tree written back out, never the file's own text.
    root.attrib = {"role": "img", "aria-label": alt, "focusable": "false", **root.attrib}
    return ET.tostring(root, encoding="unicode").strip()


@dataclass(frozen=True)
class Check:
    """One graded check: a bash ``command`` or ``python`` run in the lesson's kernel."""

    id: str
    task: str
    command: str = ""
    python: str = ""
    hint: str = ""
    success: str = ""


@dataclass(frozen=True)
class Lesson:
    slug: str
    title: str
    subtitle: str
    minutes: int
    html: str
    checks: tuple[Check, ...]
    kernel: str = ""
    course: str = ""
    shell: bool = True
    # API keys this lesson's cells are given, once saved in the page.
    keys: tuple[str, ...] = ()
    # Whether the front matter had a ``keys`` entry at all (``keys: []`` counts).
    keys_declared: bool = False
    # How many blocks need the live shell.
    terminal_blocks: int = 0

    def check(self, check_id: str) -> Check | None:
        return next((check for check in self.checks if check.id == check_id), None)

    def kernel_sees(self, name: str) -> bool:
        """Whether this lesson's Python kernel is given the saved key ``name``."""
        return name in self.keys if self.keys_declared else True


@dataclass(frozen=True)
class Course:
    slug: str
    title: str
    summary: str
    lessons: tuple[Lesson, ...]

    @property
    def minutes(self) -> int:
        return sum(lesson.minutes for lesson in self.lessons)


def _opens_new_tab(url: str) -> bool:
    """Another site, or one of the lab's own PDFs: /data/name.pdf, with or without #page=3."""
    path = url.split("#", 1)[0].split("?", 1)[0]
    return url.startswith(("http://", "https://")) or (
        path.startswith("/data/") and path.lower().endswith(".pdf")
    )


def _link_attributes(url: str) -> str:
    """What a link gets besides its address, ready to sit inside the ``<a`` tag."""
    if not _opens_new_tab(url):
        return ""
    attributes = 'target="_blank" rel="noopener noreferrer" '
    document = _DOCUMENT_URL_RE.fullmatch(url)
    if document:
        # Which document and page the link is for, so the page can show it in its viewer.
        attributes += f'data-doc="{document.group(1)}" data-page="{document.group(2) or 1}" '
    return attributes


def _anchor(match: re.Match) -> str:
    text, url = match.group(1), match.group(2)
    return f'<a {_link_attributes(url)}href="{url}">{text}</a>'


def _inline(text: str) -> str:
    """Escape text for HTML, keeping `backtick` spans and [text](url) links.

    Used for the short fields of check and key blocks (task, hint, label), which
    are YAML strings and so do not pass through the Markdown renderer.
    """
    escaped = _INLINE_LINK_RE.sub(_anchor, html.escape(text.strip()))
    return _INLINE_CODE_RE.sub(r"<code>\1</code>", escaped)


def _yaml_mapping(code: str, block: str, allowed: set[str]) -> dict:
    try:
        fields = yaml.safe_load(code)
    except yaml.YAMLError as exc:
        raise LessonError(f"{block} block is not valid YAML: {exc}") from exc
    if not isinstance(fields, dict):
        raise LessonError(f"{block} block must be a YAML mapping")
    unknown = set(fields) - allowed
    if unknown:
        raise LessonError(f"{block} block has unknown keys: {', '.join(sorted(unknown))}")
    return fields


_COPY_BUTTON = '<button type="button" class="btn btn-copy">Copy</button>'

# Small icons drawn into a document figure: a page for the name strip, a
# diagonal arrow for the "Open" hint. currentColor follows the text around them.
_DOC_ICON = (
    '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" '
    'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    '<path d="M4 1.8h5L11.8 4.6v9.6H4z"/><path d="M9 1.8v2.8h2.8"/>'
    '<path d="M6 7.4h4M6 9.8h4"/></svg>'
)
_EXPAND_ICON = (
    '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" '
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    '<path d="M9.6 2.4h4v4M13.6 2.4 9.1 6.9M6.4 13.6h-4v-4M2.4 13.6l4.5-4.5"/></svg>'
)


def _code_head(label: str, buttons: str) -> str:
    """The header strip of a code block: its language on the left, actions on the right."""
    return (
        '<div class="code-head">'
        f'<span class="code-lang">{html.escape(label)}</span>'
        f'<span class="code-actions">{buttons}</span>'
        "</div>"
    )


def _plain_block(body: str, label: str) -> str:
    return (
        '<div class="codeblock">'
        f"{_code_head(label, _COPY_BUTTON)}"
        f'<pre class="code"><code>{body}</code></pre>'
        "</div>\n"
    )


def _cell(body: str, kind: str) -> str:
    rows = body.count("\n") + 1
    buttons = (
        '<button type="button" class="btn btn-cell-reset" hidden>Reset</button>'
        f"{_COPY_BUTTON}"
        '<button type="button" class="btn btn-cell-stop" hidden>Stop</button>'
        '<button type="button" class="btn btn-cell-run">Run</button>'
    )
    return (
        f'<div class="cell codeblock" data-kind="{kind}">'
        f"{_code_head(kind, buttons)}"
        f'<textarea class="cell-code" rows="{rows}" spellcheck="false" '
        'autocapitalize="off" autocomplete="off" aria-label="Code cell" '
        # The page template holds the note this names: which keys run and leave a cell.
        f'aria-describedby="cell-keys">{body}</textarea>'
        '<pre class="cell-output" hidden></pre>'
        # Shown after every run, so a cell that prints nothing still visibly ran.
        '<div class="cell-foot" hidden><span class="cell-status" role="status"></span>'
        '<span class="cell-elapsed"></span></div>'
        "</div>\n"
    )


# What mistune writes for an image's alt text, which is already escaped.
_IMAGE_ALT = re.compile(r' alt="([^"]*)"')
# An image inside the link that image() below puts around it.
_IMAGE_LINK = re.compile(r'<a class="image-link"[^>]*>(<img [^>]*/>)</a>')
# A linked image written as ![alt](url "title"); alt and title are already escaped.
_TITLED_IMAGE = re.compile(r'(<a [^>]*><img src="[^"]*" alt="[^"]*") title="([^"]*)" /></a>')


class _LessonRenderer(mistune.HTMLRenderer):
    def __init__(self, kernel: str = "", diagrams: Path | None = None) -> None:
        super().__init__(escape=True)
        self.kernel = kernel
        self.diagrams = diagrams
        self.checks: list[Check] = []
        self.terminal_blocks = 0

    def image(self, text: str, url: str, title: str | None = None) -> str:
        """An image is a link to its own file, so a diagram can be opened at full size."""
        image = super().image(text, url, title)
        alt = _IMAGE_ALT.search(image).group(1) or "Image"
        return (
            f'<a class="image-link" href="{self.safe_url(url)}" target="_blank" '
            f'rel="noopener noreferrer" aria-label="{alt} (opens at full size in a new tab)">'
            f"{image}</a>"
        )

    def paragraph(self, text: str) -> str:
        """An image with a title, alone in its paragraph, shows the title as its caption."""
        image = _TITLED_IMAGE.fullmatch(text.strip())
        if image is None:
            return super().paragraph(text)
        return (
            f'<figure class="lesson-figure">{image.group(1)} /></a>'
            f"<figcaption>{image.group(2)}</figcaption></figure>\n"
        )

    def link(self, text: str, url: str, title: str | None = None) -> str:
        """Links to other sites open in a new tab, so the lesson and its output stay open."""
        # An image that the lesson made a link keeps that link, and not its own inside it.
        text = _IMAGE_LINK.sub(r"\1", text)
        if url.lower().startswith("port:"):
            port = _PORT_URL_RE.fullmatch(url)
            if port is None or not 0 < int(port.group(1)) < 65536:
                raise LessonError(
                    f"a link to a port is written (port:7860), the number and nothing else: ({url})"
                )
            # Another port of this machine. Its address depends on how the page was
            # reached, so the page fills in the href when it loads.
            return (
                f'<a class="port-link" data-port="{port.group(1)}" href="#" target="_blank" '
                f'rel="noopener noreferrer">{text}</a>'
            )
        rendered = super().link(text, url, title)
        # Another site, or one of the lab's own PDFs (/data/name.pdf), opens in a new tab,
        # so the lesson and its Python session stay where they are. The page shows a PDF
        # in its viewer instead, where it can.
        return rendered.replace("<a ", f"<a {_link_attributes(url)}", 1)

    def block_code(self, code: str, info: str | None = None) -> str:
        language = info.split()[0] if info and info.strip() else ""
        if language == "check":
            return self._check_block(code)
        if language == "key":
            return self._key_block(code)
        if language == "diagram":
            return self._diagram_block(code)
        if language == "document":
            return self._document_block(code)

        body = html.escape(code.rstrip("\n"))
        if language == "solution":
            return (
                '<details class="solution"><summary>Show solution</summary>'
                f"{_plain_block(body, 'solution').rstrip()}</details>\n"
            )
        if language in RUNNABLE_LANGUAGES:
            return _cell(body, "bash")
        if language == "python" and self.kernel == "python":
            return _cell(body, "python")
        if language in TERMINAL_LANGUAGES:
            self.terminal_blocks += 1
            run_in_shell = '<button type="button" class="btn btn-run">Run in shell</button>'
            return (
                '<div class="cmd codeblock">'
                f"{_code_head('terminal', _COPY_BUTTON + run_in_shell)}"
                f"<pre><code>{body}</code></pre>"
                "</div>\n"
            )
        return _plain_block(body, language or "text")

    def _check_block(self, code: str) -> str:
        fields = _yaml_mapping(code, "check", {"task", "command", "python", "hint", "success"})
        if not isinstance(fields.get("task"), str) or not fields["task"].strip():
            raise LessonError("check block needs a non-empty 'task'")
        graders = [key for key in ("command", "python") if str(fields.get(key) or "").strip()]
        if len(graders) != 1:
            raise LessonError("check block needs exactly one of 'command' or 'python'")
        if graders == ["python"] and self.kernel != "python":
            raise LessonError("a 'python' check needs 'kernel: python' in the lesson front matter")

        check = Check(
            id=f"check-{len(self.checks) + 1}",
            task=fields["task"].strip(),
            command=str(fields.get("command") or "").strip(),
            python=str(fields.get("python") or "").strip(),
            hint=str(fields.get("hint") or "").strip(),
            success=str(fields.get("success") or "").strip(),
        )
        self.checks.append(check)

        hint = ""
        if check.hint:
            hint = (
                '<button type="button" class="btn btn-hint" aria-expanded="false">Hint</button>'
                f'<p class="check-hint" hidden>{_inline(check.hint)}</p>'
            )
        return (
            f'<section class="check" data-check-id="{check.id}">'
            '<div class="check-label">Check</div>'
            f'<p class="check-task">{_inline(check.task)}</p>'
            '<div class="check-actions">'
            '<button type="button" class="btn btn-check">Check my work</button>'
            f"{hint}"
            "</div>"
            '<p class="check-result" role="status" hidden></p>'
            "</section>\n"
        )

    def _diagram_block(self, code: str) -> str:
        fields = _yaml_mapping(code, "diagram", {"file", "alt", "caption"})
        name = fields.get("file")
        if not isinstance(name, str) or not _DIAGRAM_FILE_RE.fullmatch(name):
            raise LessonError("diagram block needs a 'file' such as what-runs-where.svg")
        alt = fields.get("alt")
        if not isinstance(alt, str) or not alt.strip():
            raise LessonError("diagram block needs 'alt': one sentence on what the diagram shows")
        path = self.diagrams / name if self.diagrams else None
        if path is None or not path.is_file():
            raise LessonError(f"diagram file not found: diagrams/{name}")
        caption = ""
        if fields.get("caption"):
            caption = f"<figcaption>{_inline(str(fields['caption']))}</figcaption>"
        return f'<figure class="diagram">{load_diagram(path, alt.strip())}{caption}</figure>\n'

    def _document_block(self, code: str) -> str:
        fields = _yaml_mapping(code, "document", {"file", "page", "alt", "caption"})
        name = fields.get("file")
        if not isinstance(name, str) or not re.fullmatch(DOCUMENT_FILE, name):
            raise LessonError(
                "document block needs a 'file': the name of a PDF in the lab's data folder, "
                "such as gdp-note-q3-fy2025-26.pdf"
            )
        page = fields.get("page", 1)
        # In YAML "page: yes" is True, which Python counts as the number 1.
        if (
            isinstance(page, bool)
            or not isinstance(page, int)
            or not re.fullmatch(DOCUMENT_PAGE, str(page))
        ):
            raise LessonError("document block 'page' must be a whole number, 1 or more")
        alt = fields.get("alt")
        if not isinstance(alt, str) or not alt.strip():
            raise LessonError("document block needs 'alt': one sentence on what the picture shows")
        alt = html.escape(alt.strip(), quote=True)
        caption = ""
        if fields.get("caption"):
            caption = f"<figcaption>{_inline(str(fields['caption']))}</figcaption>"
        # The picture is a link to the PDF at that page, which works on its own. The page
        # makes it a button that opens the viewer, where the viewer can work.
        url = f"/data/{name}"
        return (
            '<figure class="document">'
            f'<a class="doc-open" {_link_attributes(f"{url}#page={page}")}href="{url}#page={page}" '
            f'aria-label="{alt} (opens the document at page {page})">'
            f'<img src="{url}/page/{page}.png" alt="{alt}" loading="lazy" decoding="async">'
            '<span class="doc-open-meta" aria-hidden="true">'
            f"{_DOC_ICON}{html.escape(name)} &middot; page {page}"
            "</span>"
            '<span class="doc-open-hint" aria-hidden="true">'
            f"{_EXPAND_ICON}Open"
            "</span>"
            f"</a>{caption}</figure>\n"
        )

    def _key_block(self, code: str) -> str:
        fields = _yaml_mapping(code, "key", {"name", "label", "placeholder", "hint", "optional"})
        name = fields.get("name")
        if name not in KEY_NAMES:
            raise LessonError(f"key block 'name' must be one of: {', '.join(sorted(KEY_NAMES))}")
        label = str(fields.get("label") or name)
        placeholder = html.escape(str(fields.get("placeholder") or ""), quote=True)
        optional = ' data-optional="true"' if fields.get("optional") else ""
        hint = (
            f'<p class="key-hint">{_inline(str(fields["hint"]))}</p>' if fields.get("hint") else ""
        )
        return (
            f'<form class="key-form" data-key-name="{name}"{optional}>'
            f'<label class="key-label" for="key-{name}">{_inline(label)}</label>'
            '<div class="key-row">'
            f'<input id="key-{name}" class="key-input" type="password" autocomplete="off" '
            f'spellcheck="false" placeholder="{placeholder}">'
            '<button type="submit" class="btn btn-check">Save</button>'
            '<span class="key-status" role="status"></span>'
            "</div>"
            f"{hint}"
            "</form>\n"
        )


def slug_for(path: Path) -> str:
    """``05_what_makes_an_agent.md`` -> ``what-makes-an-agent``."""
    return _ORDER_PREFIX_RE.sub("", path.stem).replace("_", "-").lower()


def parse_lesson(text: str, slug: str, diagrams: Path | None = None) -> Lesson:
    """Parse one lesson. ``diagrams`` is the folder its ``diagram`` blocks read from."""
    match = _FRONT_MATTER_RE.match(text)
    if not match:
        raise LessonError("lesson must start with a '---' front-matter block")
    try:
        meta = yaml.safe_load(match.group(1))
    except yaml.YAMLError as exc:
        raise LessonError(f"front matter is not valid YAML: {exc}") from exc
    if not isinstance(meta, dict) or not isinstance(meta.get("title"), str):
        raise LessonError("front matter needs a 'title'")
    kernel = str(meta.get("kernel") or "")
    if kernel not in ("", "python"):
        raise LessonError("front matter 'kernel' must be 'python' when set")
    keys = meta.get("keys") or []
    if not isinstance(keys, list) or any(name not in KEY_NAMES for name in keys):
        raise LessonError(f"front matter 'keys' must list any of: {', '.join(sorted(KEY_NAMES))}")

    renderer = _LessonRenderer(kernel=kernel, diagrams=diagrams)
    render = mistune.create_markdown(renderer=renderer, plugins=["table", "strikethrough"])
    body = render(text[match.end() :])

    return Lesson(
        slug=slug,
        title=meta["title"].strip(),
        subtitle=str(meta.get("subtitle") or "").strip(),
        minutes=int(meta.get("minutes") or 0),
        html=body,
        checks=tuple(renderer.checks),
        kernel=kernel,
        keys=tuple(keys),
        keys_declared="keys" in meta,
        terminal_blocks=renderer.terminal_blocks,
    )


def load_lessons(directory: Path) -> list[Lesson]:
    """Load every ``*.md`` lesson in ``directory``, ordered by file name."""
    lessons = []
    for path in sorted(directory.glob("*.md")):
        try:
            text = path.read_text(encoding="utf-8")
            lessons.append(parse_lesson(text, slug_for(path), directory / "diagrams"))
        except LessonError as exc:
            raise LessonError(f"{path.name}: {exc}") from exc

    slugs = [lesson.slug for lesson in lessons]
    if len(slugs) != len(set(slugs)):
        raise LessonError("two lesson files resolve to the same slug")
    return lessons


def load_courses(directory: Path) -> list[Course]:
    """Load every course directory (one holding a ``course.yaml``), ordered by name."""
    courses = []
    for path in sorted(p for p in directory.iterdir() if (p / "course.yaml").is_file()):
        try:
            meta = yaml.safe_load((path / "course.yaml").read_text(encoding="utf-8"))
        except yaml.YAMLError as exc:
            raise LessonError(f"{path.name}/course.yaml is not valid YAML: {exc}") from exc
        if not isinstance(meta, dict) or not isinstance(meta.get("title"), str):
            raise LessonError(f"{path.name}/course.yaml needs a 'title'")

        slug = slug_for(path)
        shell = bool(meta.get("shell", True))
        try:
            lessons = [replace(lesson, course=slug, shell=shell) for lesson in load_lessons(path)]
        except LessonError as exc:
            raise LessonError(f"{path.name}/{exc}") from exc
        if not lessons:
            raise LessonError(f"{path.name} has no lessons")
        stranded = [lesson.slug for lesson in lessons if lesson.terminal_blocks and not shell]
        if stranded:
            raise LessonError(
                f"{path.name} sets 'shell: false', but these lessons have 'terminal' blocks "
                f"that need the live shell: {', '.join(stranded)}"
            )
        courses.append(
            Course(
                slug=slug,
                title=meta["title"].strip(),
                summary=str(meta.get("summary") or "").strip(),
                lessons=tuple(lessons),
            )
        )

    slugs = [lesson.slug for course in courses for lesson in course.lessons]
    duplicates = sorted({slug for slug in slugs if slugs.count(slug) > 1})
    if duplicates:
        raise LessonError(f"lesson slugs must be unique across courses: {', '.join(duplicates)}")
    return courses
