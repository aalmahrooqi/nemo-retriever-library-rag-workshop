// Lesson page behaviour: runnable cells, graded checks, API key fields, the document viewer,
// and the terminal drawer.
// The course list loads this file too: its progress bars read the same saved passes.
(() => {
  "use strict";

  const lesson = document.body.dataset.lesson;
  const API_HEADERS = { "Content-Type": "application/json", "X-Requested-With": "nrl-lab-web" };

  // ---- browser session ----------------------------------------------------
  // A random id that ties this browser to its Python kernels and to the API keys
  // it entered. It is not a login; the keys themselves stay on the server.
  // crypto.randomUUID exists only on HTTPS and localhost pages; getRandomValues works on
  // plain HTTP too, which is how the site is reached when it is served with LAB_WEB_TOKEN.
  function randomId() {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID().replaceAll("-", "");
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function sessionId() {
    const KEY = "nrl-lab:session";
    try {
      let id = window.localStorage.getItem(KEY);
      if (!id) {
        id = randomId();
        window.localStorage.setItem(KEY, id);
      }
      return id;
    } catch {
      // Storage is unavailable: keep one id for as long as this page lives.
      if (!sessionId.fallback) sessionId.fallback = randomId();
      return sessionId.fallback;
    }
  }
  const session = sessionId();

  function post(path, body) {
    return fetch(path, { method: "POST", headers: API_HEADERS, body: JSON.stringify(body) });
  }

  // Why the server refused: the "message" of its answer when it sent one, else the status.
  async function failureText(response) {
    const body = await response.json().catch(() => null);
    const message = body && typeof body.message === "string" ? body.message : "";
    return message || `The server answered ${response.status}.`;
  }

  // A button that is busy stays in the tab order, so the keyboard keeps its place on it:
  // it is dimmed by attribute, not disabled, and a press while it is busy does nothing.
  function setBusy(button, busy) {
    if (busy) button.setAttribute("aria-disabled", "true");
    else button.removeAttribute("aria-disabled");
  }
  const isBusy = (button) => button.getAttribute("aria-disabled") === "true";

  // Says to screen readers what a button did, where the page shows it only as a label
  // that changes for a moment. Emptied when the label changes back, so the same words
  // are news the next time.
  const announcer = document.getElementById("announce");
  function announce(text) {
    if (announcer) announcer.textContent = text;
  }

  // ---- links to another port of this machine --------------------------------
  // A lesson writes [text](port:7860). Behind a Brev link the port is the first label of
  // the host name (3000-abc.example becomes 7860-abc.example). Anywhere else it is the
  // port of the address.
  for (const link of document.querySelectorAll("a[data-port]")) {
    const { protocol, hostname, port } = window.location;
    // A Brev link has no port of its own. An address that has one is used as it is.
    const behindLink = port === "" ? hostname.match(/^\d+-(.+)$/) : null;
    link.href = behindLink
      ? `${protocol}//${link.dataset.port}-${behindLink[1]}/`
      : `${protocol}//${hostname}:${link.dataset.port}/`;
  }

  // ---- document viewer ------------------------------------------------------
  // A lesson links to the lab's PDFs, and a `document` block shows the top of one page as
  // a link to it. Each of those links opens the PDF in a new tab, and carries the
  // document's name and the page (data-doc, data-page). Where the site can draw the
  // document's pages, selecting one opens the viewer instead: a dialog over the lesson
  // that shows one page at a time, as a picture.
  const viewer = document.getElementById("doc-viewer");
  const docLinks = [...document.querySelectorAll("a[data-doc]")];

  // A page picture the site could not draw is shown as the words that describe it, in a
  // plain box. It is still a link to the PDF.
  for (const image of document.querySelectorAll(".doc-open img")) {
    const missing = () => {
      image.closest(".doc-open").classList.add("doc-open-missing");
      image.replaceWith(image.alt);
    };
    // The picture may have failed before this script ran.
    if (image.complete && !image.naturalWidth) missing();
    else image.addEventListener("error", missing, { once: true });
  }

  if (viewer && typeof viewer.showModal === "function" && docLinks.length) {
    const title = document.getElementById("doc-viewer-name");
    const previous = document.getElementById("doc-viewer-previous");
    const next = document.getElementById("doc-viewer-next");
    const pdfLink = document.getElementById("doc-viewer-pdf");
    const sheet = document.getElementById("doc-viewer-sheet");
    const picture = document.getElementById("doc-viewer-page");
    const note = document.getElementById("doc-viewer-note");
    const goto = document.getElementById("doc-viewer-goto");
    const total = document.getElementById("doc-viewer-total");
    const spinner = document.getElementById("doc-viewer-spinner");
    const zoomOut = document.getElementById("doc-viewer-zoom-out");
    const zoomIn = document.getElementById("doc-viewer-zoom-in");
    const zoomLevel = document.getElementById("doc-viewer-zoom-level");

    // How many pages each document has. A document is in here once the site has answered
    // for it. Until then, and where the site cannot draw pages at all, its links are left
    // as they are: they open the PDF.
    const pageCounts = new Map();
    let file = "";
    let page = 1;
    let opener = null;

    // The page's width as a share of its box. Over 100% it scrolls sideways too.
    const ZOOM_MIN = 0.5;
    const ZOOM_MAX = 2.5;
    const ZOOM_STEP = 0.25;
    let zoom = 1;

    const applyZoom = () => {
      const percent = Math.round(zoom * 100);
      picture.style.width = `${percent}%`;
      zoomLevel.textContent = `${percent}%`;
      // At either end a button is dimmed and a press does nothing. It keeps the keyboard.
      setBusy(zoomOut, zoom <= ZOOM_MIN);
      setBusy(zoomIn, zoom >= ZOOM_MAX);
    };
    const setZoom = (value) => {
      zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
      applyZoom();
    };

    const pageUrl = (number) => `/data/${file}/page/${number}.png`;

    const show = (number) => {
      const pages = pageCounts.get(file);
      page = Math.min(Math.max(number, 1), pages);
      goto.value = page;
      total.textContent = pages;
      // At either end a button is dimmed and a press does nothing. It keeps the keyboard.
      setBusy(previous, page === 1);
      setBusy(next, page === pages);
      pdfLink.href = `/data/${file}#page=${page}`;
      picture.alt = `Page ${page} of ${file}`;
      // The page on screen stays there, dimmed, until this one has loaded.
      picture.classList.add("is-loading");
      spinner.hidden = false;
      picture.src = pageUrl(page);
    };

    const step = (by) => {
      const target = page + by;
      if (target >= 1 && target <= pageCounts.get(file)) show(target);
    };

    picture.addEventListener("load", () => {
      // A page that arrives after the viewer has closed is not shown.
      if (!viewer.open) return;
      spinner.hidden = true;
      note.hidden = true;
      picture.hidden = false;
      picture.classList.remove("is-loading");
      sheet.scrollTop = 0;
      sheet.scrollLeft = 0;
      // Fetch the page after this one now, so that Next page has it ready.
      if (page < pageCounts.get(file)) new Image().src = pageUrl(page + 1);
    });
    picture.addEventListener("error", () => {
      if (!viewer.open) return;
      spinner.hidden = true;
      picture.hidden = true;
      picture.classList.remove("is-loading");
      note.textContent = "This page cannot be shown here, so open the PDF to read it.";
      note.hidden = false;
    });

    // While the viewer is open the wheel moves its page, wherever the pointer is. Over the
    // bar or the dimmed area it would move the lesson behind instead. The listener is on the
    // document because the browser does not ask the dialog about its dimmed area. With Ctrl
    // held the wheel zooms, as usual.
    const onWheel = (event) => {
      if (event.ctrlKey || sheet.contains(event.target)) return;
      // Some mice report lines, not pixels.
      sheet.scrollBy(0, event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY);
      event.preventDefault();
    };

    const openViewer = (link) => {
      opener = link;
      file = link.dataset.doc;
      title.textContent = file;
      title.title = file;  // the full name stays readable on hover when the bar cuts it
      viewer.showModal();
      document.addEventListener("wheel", onWheel, { passive: false });
      setZoom(1);  // every document opens fitted to the window
      show(Number(link.dataset.page));
      // The page takes the keyboard: Up, Down, Space and Page Down scroll it at once.
      sheet.focus();
    };

    viewer.addEventListener("close", () => {
      // Opened again before this ran: the viewer is already showing its new page.
      if (viewer.open) return;
      document.removeEventListener("wheel", onWheel);
      // The picture goes, so the next document does not open showing this one.
      picture.hidden = true;
      picture.removeAttribute("src");
      spinner.hidden = true;
      note.hidden = true;
      if (opener) opener.focus();
      opener = null;
    });

    // After a press with the mouse the page takes the keyboard back, so Space and the arrow
    // keys go on reading it. A press from the keyboard (its detail is 0) stays on the button.
    const turn = (by) => (event) => {
      step(by);
      if (event.detail) sheet.focus();
    };
    previous.addEventListener("click", turn(-1));
    next.addEventListener("click", turn(1));
    document.getElementById("doc-viewer-close").addEventListener("click", () => viewer.close());

    // The zoom buttons work like the page buttons: after a mouse press the page takes
    // the keyboard back, and a press at a limit does nothing.
    const zoomBy = (by) => (event) => {
      setZoom(by === null ? 1 : zoom + by);
      if (event.detail) sheet.focus();
    };
    zoomOut.addEventListener("click", zoomBy(-ZOOM_STEP));
    zoomIn.addEventListener("click", zoomBy(ZOOM_STEP));
    zoomLevel.addEventListener("click", zoomBy(null));

    // A page number typed into the field goes to that page on Enter. Escape puts the
    // current page back and leaves the field; it does not close the viewer.
    const jump = () => {
      const target = parseInt(goto.value, 10);
      const pages = pageCounts.get(file);
      if (Number.isInteger(target) && target >= 1 && target <= pages && target !== page) {
        show(target);
      } else {
        goto.value = page;
      }
      sheet.focus();
    };
    goto.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        jump();
      } else if (event.key === "Escape") {
        event.preventDefault();
        goto.value = page;
        sheet.focus();
      }
    });
    goto.addEventListener("change", jump);

    // Left and Right turn the page, + and - zoom it, 0 fits it again. Escape closes the
    // dialog on its own. The keys that scroll move the page from anywhere in the viewer:
    // with the keyboard on one of the bar's controls they would move the lesson behind it.
    viewer.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      // The page-number field keeps its own keys: the goto keydown stopped them first,
      // and this guard covers any other input ever added to the bar.
      if (event.target instanceof HTMLInputElement) return;
      // Space scrolls as Page Down does, except on a button, which it presses.
      const onButton = event.target instanceof HTMLButtonElement;
      const key = event.key === " " && !onButton ? "PageDown" : event.key;
      const scroll = {
        ArrowUp: -40,
        ArrowDown: 40,
        PageUp: -0.9 * sheet.clientHeight,
        PageDown: 0.9 * sheet.clientHeight,
        Home: -sheet.scrollHeight,
        End: sheet.scrollHeight,
      }[key];
      if (event.key === "ArrowLeft") step(-1);
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "+" || event.key === "=") setZoom(zoom + ZOOM_STEP);
      else if (event.key === "-") setZoom(zoom - ZOOM_STEP);
      else if (event.key === "0") setZoom(1);
      else if (scroll && event.target !== sheet) sheet.scrollBy(0, scroll);
      else return;
      event.preventDefault();
    });

    // A press on the dimmed area around the dialog closes it. The press has to start out
    // there too, so that a drag which ends outside the dialog does not close it.
    const outside = (event) => {
      const box = viewer.getBoundingClientRect();
      const { clientX: x, clientY: y } = event;
      return x < box.left || x > box.right || y < box.top || y > box.bottom;
    };
    let pressedOutside = false;
    viewer.addEventListener("pointerdown", (event) => {
      pressedOutside = event.target === viewer && outside(event);
    });
    viewer.addEventListener("click", (event) => {
      if (pressedOutside && event.target === viewer && outside(event)) viewer.close();
      pressedOutside = false;
    });

    document.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-doc]");
      if (!link || !pageCounts.has(link.dataset.doc)) return;
      // With a modifier key held the click is the browser's: a new tab or window, or a download.
      const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
      if (event.button !== 0 || modified) return;
      event.preventDefault();
      openViewer(link);
    });
    // A page picture is a button once the viewer works for it, and Space presses a button.
    document.addEventListener("keydown", (event) => {
      if (event.key !== " " || !event.target.matches('a.doc-open[role="button"]')) return;
      event.preventDefault();
      openViewer(event.target);
    });

    for (const name of new Set(docLinks.map((link) => link.dataset.doc))) {
      fetch(`/data/${name}/info`)
        .then((response) => (response.ok ? response.json() : null))
        .then((info) => {
          if (!info || !Number.isInteger(info.pages) || info.pages < 1) return;
          pageCounts.set(name, info.pages);
          for (const link of docLinks) {
            if (link.dataset.doc !== name) continue;
            link.setAttribute("aria-haspopup", "dialog");
            if (link.classList.contains("doc-open")) link.setAttribute("role", "button");
          }
        })
        .catch(() => {});
    }
  }

  // ---- terminal drawer (only on lessons whose course has one) ----------------
  // A bar at the bottom of the page that opens into a real shell. It starts closed:
  // xterm is not loaded and no shell is started until the reader opens it. The server
  // speaks terminado's protocol: JSON arrays such as ["stdin", text] and
  // ["set_size", rows, cols] going up, ["stdout", text] coming down.
  const drawer = document.getElementById("terminal-drawer");
  let runInShell = () => {};

  if (drawer) {
    const OPEN_KEY = "nrl-lab:terminal";
    const toggle = document.getElementById("terminal-toggle");
    const panel = document.getElementById("terminal-panel");
    const terminalEl = document.getElementById("terminal");
    const statusEl = document.getElementById("shell-status");
    const reconnect = document.getElementById("shell-reconnect");

    let term = null;
    let fit = null;
    let socket = null;
    let loading = null;
    let styled = false;
    const queued = [];

    const setStatus = (state, text = state) => {
      statusEl.textContent = text;
      statusEl.dataset.state = state;
    };

    // Whether the drawer was left open, so it stays open from lesson to lesson.
    const remember = (open) => {
      try {
        window.localStorage.setItem(OPEN_KEY, open ? "open" : "closed");
      } catch (error) {
        // No storage in this browser: the drawer starts closed on the next page.
      }
    };
    const remembered = () => {
      try {
        return window.localStorage.getItem(OPEN_KEY) === "open";
      } catch (error) {
        return false;
      }
    };

    // The page names a hash beside each CDN address. With it the browser refuses a file
    // that is not byte for byte the one the hash was taken from.
    const pin = (element, integrity) => {
      if (!integrity) return;
      element.integrity = integrity;
      element.crossOrigin = "anonymous";
    };

    const loadScript = (src, integrity) =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        pin(script, integrity);
        script.src = src;
        script.onload = () => resolve();
        script.onerror = () => {
          script.remove();
          reject(new Error(`could not load ${src}`));
        };
        document.head.appendChild(script);
      });

    // xterm comes from the CDN the first time the drawer opens, once per page.
    const loadXterm = () => {
      if (!styled) {
        const sheet = document.createElement("link");
        sheet.rel = "stylesheet";
        pin(sheet, drawer.dataset.xtermCssIntegrity);
        sheet.href = drawer.dataset.xtermCss;
        // One that failed to load is asked for again on the next try.
        sheet.onerror = () => {
          sheet.remove();
          styled = false;
        };
        document.head.appendChild(sheet);
        styled = true;
      }
      if (!loading) {
        loading = loadScript(drawer.dataset.xtermJs, drawer.dataset.xtermJsIntegrity)
          .then(() => loadScript(drawer.dataset.xtermFit, drawer.dataset.xtermFitIntegrity))
          .catch((error) => {
            loading = null;
            throw error;
          });
      }
      return loading;
    };

    const send = (message) => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
        return true;
      }
      return false;
    };

    const resize = () => {
      if (!term || panel.hidden) return;
      // Ignore the near-zero sizes reported while the page is still laying out;
      // sending them would make the shell wrap its prompt one character per line.
      const size = fit.proposeDimensions();
      if (!size || size.cols < 20 || size.rows < 5) return;
      fit.fit();
      send(["set_size", term.rows, term.cols]);
    };

    const connect = () => {
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      setStatus("connecting");
      const scheme = window.location.protocol === "https:" ? "wss" : "ws";
      const current = new WebSocket(`${scheme}://${window.location.host}/ws/term`);
      socket = current;

      current.onopen = () => {
        setStatus("connected");
        resize();
        while (queued.length) send(["stdin", queued.shift()]);
      };
      current.onmessage = (event) => {
        const [kind, data] = JSON.parse(event.data);
        if (kind === "stdout") term.write(data);
      };
      current.onclose = () => {
        if (socket === current) setStatus("disconnected");
      };
    };

    // Load xterm, put a terminal in the panel, and start a shell behind it.
    const start = () => {
      setStatus("connecting", "loading");
      return loadXterm().then(
        () => {
          if (!term) {
            term = new Terminal({
              cursorBlink: true,
              fontSize: 13,
              fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
              scrollback: 5000,
              theme: { background: "#0d1110", foreground: "#d7e0d8", cursor: "#76b900" },
            });
            fit = new FitAddon.FitAddon();
            term.loadAddon(fit);
            term.open(terminalEl);
            // The terminal keeps Tab for the shell, so the keyboard needs another way out.
            if (term.textarea) term.textarea.setAttribute("aria-describedby", "terminal-keys");
            term.attachCustomKeyEventHandler((event) => {
              if (event.type === "keydown" && event.key === "Escape" && event.shiftKey) {
                // Handled here, so the browser does not also act on it (Shift+Escape opens
                // the browser's task manager on Windows and Linux).
                event.preventDefault();
                toggle.focus();
                return false;
              }
              return true;
            });
            term.onData((data) => send(["stdin", data]));
            new ResizeObserver(() => resize()).observe(terminalEl);
          }
          connect();
        },
        () => setStatus("disconnected", "could not load the terminal"),
      );
    };

    const setOpen = (open, { focus = true, save = true } = {}) => {
      panel.hidden = !open;
      statusEl.hidden = !open;
      reconnect.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("terminal-open", open);
      if (save) remember(open);
      if (!open) return;
      // The shell keeps running while the drawer is closed, so reopening shows it as it was.
      (term ? Promise.resolve() : start()).then(() => {
        resize();
        if (focus && term) term.focus();
      });
    };

    // ---- the drawer's height ----
    // The open drawer's top edge is a handle. Dragging it, or the arrow keys while it has
    // the keyboard, makes the terminal taller or shorter, and a double-click gives back the
    // usual height. The height is kept, so it is the same from lesson to lesson.
    const HEIGHT_KEY = "nrl-lab:terminal-height";
    const MIN_HEIGHT = 120;
    const HEIGHT_STEP = 24;
    const resizer = document.getElementById("terminal-resize");
    const root = document.documentElement;
    // The height the reader chose, in pixels, or null while the stylesheet decides it.
    let chosen = null;
    let drag = null;

    // However tall the terminal is asked to be, the top of the page stays in view.
    const maxHeight = () => Math.max(MIN_HEIGHT, window.innerHeight - 120);
    const clampHeight = (height) =>
      Math.round(Math.min(Math.max(height, MIN_HEIGHT), maxHeight()));
    const panelHeight = () => Number.parseFloat(window.getComputedStyle(panel).height) || 0;

    // What a screen reader is told about the handle: where it is, and how far it can go.
    const describeHandle = () => {
      if (panel.hidden) return;
      const height = Math.round(panelHeight());
      resizer.setAttribute("aria-valuemin", String(Math.min(MIN_HEIGHT, height)));
      resizer.setAttribute("aria-valuemax", String(Math.max(maxHeight(), height)));
      resizer.setAttribute("aria-valuenow", String(height));
      resizer.setAttribute("aria-valuetext", `${height} pixels`);
    };

    // The page's space under the lesson and the terminal's rows both follow this one value.
    const setHeight = (height) => {
      chosen = height;
      if (height === null) root.style.removeProperty("--terminal-height");
      else root.style.setProperty("--terminal-height", `${clampHeight(height)}px`);
      describeHandle();
    };
    const rememberHeight = () => {
      try {
        if (chosen === null) window.localStorage.removeItem(HEIGHT_KEY);
        else window.localStorage.setItem(HEIGHT_KEY, String(chosen));
      } catch (error) {
        // No storage in this browser: the terminal is its usual height on the next page.
      }
    };
    const rememberedHeight = () => {
      try {
        const stored = window.localStorage.getItem(HEIGHT_KEY);
        return stored !== null && /^\d+$/.test(stored) ? Number(stored) : null;
      } catch (error) {
        return null;
      }
    };

    // The panel also changes size when the drawer opens and when the window does.
    new ResizeObserver(describeHandle).observe(panel);

    resizer.addEventListener("pointerdown", (event) => {
      // The main button only, and not with Control held: on a Mac that press opens the
      // browser's menu, and the page never hears the button let go.
      if (event.button !== 0 || event.ctrlKey) return;
      // Nothing else starts with this press: no text selection, no focus ring on the edge.
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      // A second finger on the edge starts over: what the first one reached is kept first.
      endDrag();
      drag = { from: event.clientY, height: panelHeight(), moved: false };
      document.body.classList.add("terminal-resizing");
    });
    resizer.addEventListener("pointermove", (event) => {
      if (!drag) return;
      drag.moved = true;
      // Up is taller: the edge follows the pointer.
      setHeight(clampHeight(drag.height + drag.from - event.clientY));
    });
    const endDrag = () => {
      if (!drag) return;
      const { moved } = drag;
      drag = null;
      document.body.classList.remove("terminal-resizing");
      if (moved) rememberHeight();
    };
    resizer.addEventListener("pointerup", endDrag);
    resizer.addEventListener("pointercancel", endDrag);
    resizer.addEventListener("lostpointercapture", endDrag);

    resizer.addEventListener("dblclick", () => {
      setHeight(null);
      rememberHeight();
    });

    resizer.addEventListener("keydown", (event) => {
      const height = panelHeight();
      let target;
      if (event.key === "ArrowUp") target = height + HEIGHT_STEP;
      else if (event.key === "ArrowDown") target = height - HEIGHT_STEP;
      else if (event.key === "PageUp") target = height + 5 * HEIGHT_STEP;
      else if (event.key === "PageDown") target = height - 5 * HEIGHT_STEP;
      else if (event.key === "Home") target = MIN_HEIGHT;
      else if (event.key === "End") target = maxHeight();
      else return;
      event.preventDefault();
      setHeight(clampHeight(target));
      rememberHeight();
    });

    // A smaller window can ask for a shorter terminal; a larger one gives the height back.
    window.addEventListener("resize", () => {
      if (chosen !== null) setHeight(chosen);
    });
    // Back and Forward can show this page again as it was. The height may have been
    // changed on another lesson since then.
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) setHeight(rememberedHeight());
    });

    setHeight(rememberedHeight());

    toggle.addEventListener("click", () => setOpen(panel.hidden));
    reconnect.addEventListener("click", () => {
      if (!term) {
        start().then(() => term && term.focus());
        return;
      }
      term.reset();
      connect();
      term.focus();
    });

    // The browser may keep a page the reader has left, to show it again as it was on Back or
    // Forward. Its shell ends when the page is left, so no shell runs for a page nobody is
    // looking at, and a new one starts when the page is shown again.
    window.addEventListener("pagehide", () => {
      if (!socket) return;
      socket.onclose = null;
      socket.close();
    });
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted || !term) return;
      term.reset();
      connect();
    });

    // Type a command block into the shell, one Enter per line. Opens the drawer if needed.
    runInShell = (text) => {
      const input = text.replace(/\s+$/, "").replace(/\r?\n/g, "\r") + "\r";
      if (!send(["stdin", input])) {
        queued.push(input);
        if (term) connect();
      }
      if (panel.hidden) setOpen(true);
      else if (term) term.focus();
    };

    if (remembered()) setOpen(true, { focus: false, save: false });
  }

  // ---- cells --------------------------------------------------------------
  // A cell is editable code with a Run button. The server runs it and streams
  // the output back as newline-delimited JSON: {"output": text} ... {"exit": code}.
  // Bash cells each run on their own; Python cells share one kernel per lesson.
  const MAX_OUTPUT_CHARS = 200000;

  function autosize(area) {
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + 2}px`;
  }

  function setCellState(cell, state, text) {
    cell.dataset.state = state;
    cell.querySelector(".cell-foot").hidden = false;
    cell.querySelector(".cell-status").textContent = text;
  }

  async function runCell(cell) {
    if (cell.controller) return;
    const output = cell.querySelector(".cell-output");
    const runButton = cell.querySelector(".btn-cell-run");
    const stopButton = cell.querySelector(".btn-cell-stop");
    const controller = new AbortController();
    const started = performance.now();
    let text = "";
    let exitCode = null;

    cell.controller = controller;
    output.hidden = false;
    output.textContent = "";
    setBusy(runButton, true);
    stopButton.hidden = false;
    setCellState(cell, "running", "Running…");
    // Count the seconds, so a cell that prints nothing for a while still shows it is alive.
    // The count sits beside the status, not in it: the status is announced by screen
    // readers whenever it changes, and a count would be announced every second.
    const clock = cell.querySelector(".cell-elapsed");
    const ticker = setInterval(() => {
      if (clock) clock.textContent = ` ${Math.floor((performance.now() - started) / 1000)}s`;
    }, 1000);

    try {
      const response = await fetch("/api/run", {
        method: "POST",
        headers: API_HEADERS,
        body: JSON.stringify({
          code: cell.querySelector(".cell-code").value,
          kind: cell.dataset.kind || "bash",
          lesson,
          session,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(await failureText(response));

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, newline);
          pending = pending.slice(newline + 1);
          if (!line) continue;
          const event = JSON.parse(line);
          if (typeof event.output === "string") {
            text = (text + event.output).slice(-MAX_OUTPUT_CHARS);
            output.textContent = text;
            output.scrollTop = output.scrollHeight;
          }
          if (typeof event.exit === "number") exitCode = event.exit;
        }
      }

      // The footer always reports the run, so a cell that prints nothing still visibly ran.
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      const quiet = text ? "" : " · no output";
      if (!text) output.hidden = true;
      if (exitCode === 0) setCellState(cell, "pass", `✓ Done in ${seconds}s${quiet}`);
      else if (exitCode === null) setCellState(cell, "fail", "✗ The run ended without a result.");
      else if (cell.dataset.kind === "python") setCellState(cell, "fail", `✗ Error after ${seconds}s`);
      else setCellState(cell, "fail", `✗ Exit code ${exitCode} after ${seconds}s`);
    } catch (error) {
      if (controller.signal.aborted) setCellState(cell, "stopped", "■ Stopped");
      else setCellState(cell, "fail", `✗ Could not run the cell. ${error.message}`);
    } finally {
      clearInterval(ticker);
      if (clock) clock.textContent = "";
      cell.controller = null;
      setBusy(runButton, false);
      // Stop is about to go: if it has the focus, hand that to Run.
      if (document.activeElement === stopButton) runButton.focus({ preventScroll: true });
      stopButton.hidden = true;
    }
  }

  for (const area of document.querySelectorAll(".cell-code")) autosize(area);

  // A bash cell wraps its long lines, so its height depends on its width: the cells are
  // sized again when the window's width changes. A phone's toolbar sliding away changes
  // only the height, and nothing needs doing then.
  let sizedAtWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === sizedAtWidth) return;
    sizedAtWidth = window.innerWidth;
    for (const area of document.querySelectorAll(".cell-code")) autosize(area);
  });

  document.addEventListener("input", (event) => {
    if (!event.target.classList.contains("cell-code")) return;
    const area = event.target;
    autosize(area);
    area.closest(".cell").querySelector(".btn-cell-reset").hidden = area.value === area.defaultValue;
  });

  document.addEventListener("keydown", (event) => {
    if (!event.target.classList.contains("cell-code")) return;
    const area = event.target;
    if (event.key === "Enter" && event.shiftKey) {
      // Shift+Enter runs the cell, as in a notebook.
      event.preventDefault();
      runCell(area.closest(".cell"));
    } else if (event.key === "Tab" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      // Tab indents instead of leaving the cell; Escape then Tab moves on.
      event.preventDefault();
      area.setRangeText("    ", area.selectionStart, area.selectionEnd, "end");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (event.key === "Escape") {
      area.blur();
    }
  });

  // ---- Python kernel ------------------------------------------------------
  const restartButton = document.getElementById("kernel-restart");
  if (restartButton) {
    restartButton.addEventListener("click", async () => {
      if (isBusy(restartButton)) return;
      setBusy(restartButton, true);
      try {
        const response = await post("/api/kernel", { lesson, session });
        if (!response.ok) throw new Error(`The server answered ${response.status}.`);
        for (const cell of document.querySelectorAll('.cell[data-kind="python"]')) {
          delete cell.dataset.state;
          cell.querySelector(".cell-status").textContent = "";
          cell.querySelector(".cell-foot").hidden = true;
          const output = cell.querySelector(".cell-output");
          output.textContent = "";
          output.hidden = true;
        }
        restartButton.textContent = "Kernel restarted";
      } catch (error) {
        restartButton.textContent = "Restart failed";
      } finally {
        announce(restartButton.textContent);
        window.setTimeout(() => {
          restartButton.textContent = "Restart kernel";
          setBusy(restartButton, false);
          announce("");
        }, 1500);
      }
    });
  }

  // ---- API key fields -----------------------------------------------------
  const keyForms = [...document.querySelectorAll(".key-form")];

  function showKeyStatus(form, state, text) {
    form.dataset.state = state;
    form.querySelector(".key-status").textContent = text;
  }

  if (keyForms.length) {
    fetch(`/api/keys?session=${encodeURIComponent(session)}`, { headers: API_HEADERS })
      .then((response) => (response.ok ? response.json() : { keys: {} }))
      .then(({ keys }) => {
        for (const form of keyForms) {
          if (keys[form.dataset.keyName]) showKeyStatus(form, "saved", "Saved for this session");
        }
      })
      .catch(() => {});
  }

  for (const form of keyForms) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = form.querySelector(".key-input");
      showKeyStatus(form, "saving", "Saving…");
      try {
        const response = await post("/api/keys", {
          session,
          name: form.dataset.keyName,
          value: input.value,
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok && body.saved) {
          input.value = "";
          showKeyStatus(form, "saved", "Saved for this session");
        } else {
          showKeyStatus(form, "error", body.message || `The server answered ${response.status}.`);
        }
      } catch (error) {
        showKeyStatus(form, "error", `Could not save the key. ${error.message}`);
      }
    });
  }

  // ---- graded checks ------------------------------------------------------
  const STORE_KEY = "nrl-lab:passed";
  // What passed on this page is also kept here, so the progress row still moves in a
  // browser that refuses storage.
  const passedHere = new Set();

  function passedChecks() {
    let stored = [];
    try {
      stored = JSON.parse(window.localStorage.getItem(STORE_KEY) || "[]");
    } catch {
      // Storage is unavailable or holds something unreadable.
    }
    // Anything that is not one of this site's own "lesson/check" strings is ignored.
    const saved = Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];
    return new Set([...saved, ...passedHere]);
  }

  function rememberPass(key) {
    passedHere.add(key);
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify([...passedChecks()]));
    } catch {
      // Progress is a convenience; the page works without storage.
    }
    renderProgress();
  }

  // Forget every pass saved for these lessons, checks and "read to the end" alike. Only
  // this browser's record goes: the model, the vector store and the saved key stay.
  function forgetLessons(slugs) {
    const gone = (key) => slugs.includes(key.split("/")[0]);
    for (const key of [...passedHere]) if (gone(key)) passedHere.delete(key);
    try {
      const kept = [...passedChecks()].filter((key) => !gone(key));
      window.localStorage.setItem(STORE_KEY, JSON.stringify(kept));
    } catch {
      // No storage in this browser: there was nothing saved to clear.
    }
    renderProgress();
  }

  function showResult(section, state, message, output) {
    const result = section.querySelector(".check-result");
    result.hidden = false;
    result.replaceChildren(document.createTextNode(message));
    if (output && output.trim()) {
      const detail = document.createElement("pre");
      detail.textContent = output.trim();
      result.append(detail);
    }
    section.dataset.state = state;
  }

  async function runCheck(section) {
    const button = section.querySelector(".btn-check");
    if (isBusy(button)) return;
    setBusy(button, true);
    showResult(section, "running", "Checking…", "");
    try {
      const response = await post("/api/check", { lesson, id: section.dataset.checkId, session });
      if (!response.ok) throw new Error(await failureText(response));
      const body = await response.json();
      if (body.passed) {
        rememberPass(`${lesson}/${section.dataset.checkId}`);
        showResult(section, "pass", body.message, "");
      } else {
        showResult(section, "fail", body.message, body.output);
      }
    } catch (error) {
      showResult(section, "fail", `Could not run the check. ${error.message}`, "");
    } finally {
      setBusy(button, false);
    }
  }

  const alreadyPassed = passedChecks();
  for (const section of document.querySelectorAll(".check")) {
    if (alreadyPassed.has(`${lesson}/${section.dataset.checkId}`)) {
      showResult(section, "pass", "Passed earlier in this browser.", "");
    }
  }

  // ---- course progress ----------------------------------------------------
  // A lesson is complete when every check on it has passed in this browser. A lesson
  // with no checks is complete once its last line has been on screen. A lesson page
  // opens with a row of circles, one per lesson of its course; the course list shows a
  // percentage bar in every course.
  const READ_MARK = "read";
  const steps = [...document.querySelectorAll(".progress a[data-slug]")];
  const bars = [...document.querySelectorAll(".course-progress")];

  // How far one lesson is: checks passed, whether it is complete, and its share from 0 to 1.
  function lessonProgress(slug, checks, passed) {
    const done = checks.filter((id) => passed.has(`${slug}/${id}`)).length;
    const finished = checks.length ? done === checks.length : passed.has(`${slug}/${READ_MARK}`);
    return { done, finished, share: finished ? 1 : done / (checks.length || 1) };
  }

  function renderProgress() {
    const passed = passedChecks();
    for (const step of steps) {
      const checks = step.dataset.checks.split(" ").filter(Boolean);
      const { done, finished, share } = lessonProgress(step.dataset.slug, checks, passed);

      let state = "";
      if (finished) state = "completed";
      else if (done) state = `${done} of ${checks.length} checks passed`;
      const here = step.getAttribute("aria-current") ? "this lesson" : "";
      const notes = [here, state].filter(Boolean).join(", ");
      const label = notes ? `${step.dataset.label} (${notes})` : step.dataset.label;
      step.title = label;
      step.setAttribute("aria-label", label);
      // The stylesheet draws a tick for "done", and otherwise fills the circle's rim
      // by the share of the checks passed.
      if (finished) step.dataset.state = "done";
      else delete step.dataset.state;
      step.style.setProperty("--done", `${Math.round(share * 100)}%`);
    }

    // Every lesson of a course counts the same, and a lesson that is part done counts
    // by its share. Only a course with every lesson complete shows 100%, and any
    // progress at all shows at least 1%.
    for (const bar of bars) {
      const lessons = JSON.parse(bar.dataset.lessons);
      let total = 0;
      for (const [slug, checks] of lessons) total += lessonProgress(slug, checks, passed).share;
      let percent = lessons.length ? Math.round((total / lessons.length) * 100) : 0;
      if (total > 0) percent = Math.max(1, percent);
      if (total < lessons.length) percent = Math.min(99, percent);
      bar.querySelector(".course-bar").setAttribute("aria-valuenow", String(percent));
      bar.querySelector(".course-bar-fill").style.width = `${percent}%`;
      bar.querySelector(".course-percent").textContent = `${percent}% complete`;
      // With nothing to clear, Reset progress is dimmed and a press does nothing.
      const reset = bar.closest(".course").querySelector(".btn-reset");
      if (reset) setBusy(reset, total === 0);
    }
  }

  // What this page shows as passed, brought back in line with what is saved. Another
  // tab may have passed a check or reset the course since this page was drawn.
  function syncChecks() {
    const passed = passedChecks();
    for (const section of document.querySelectorAll(".check")) {
      const key = `${lesson}/${section.dataset.checkId}`;
      if (passed.has(key)) {
        if (!section.dataset.state) showResult(section, "pass", "Passed earlier in this browser.", "");
      } else if (section.dataset.state === "pass") {
        section.querySelector(".check-result").hidden = true;
        delete section.dataset.state;
      }
    }
  }

  // What is saved has changed without this page: another tab passed a check or reset the
  // course, or the browser kept this page while the course list did. A pass this page
  // remembers on its own is dropped if it is no longer saved.
  function followSaved() {
    let raw;
    try {
      raw = window.localStorage.getItem(STORE_KEY);
    } catch {
      raw = undefined; // No storage in this browser: what this page remembers is all there is.
    }
    if (raw !== undefined) {
      let stored = [];
      try {
        stored = JSON.parse(raw || "[]");
      } catch {
        // Unreadable: treat it as empty, which is what passedChecks() does too.
      }
      const saved = new Set(Array.isArray(stored) ? stored : []);
      for (const key of [...passedHere]) if (!saved.has(key)) passedHere.delete(key);
    }
    syncChecks();
    renderProgress();
  }

  renderProgress();
  // Another tab of the same course passed a check, or reset the course.
  window.addEventListener("storage", (event) => {
    if (event.key === STORE_KEY || event.key === null) followSaved();
  });
  // Back and Forward can show this page again as it was, without running this script.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) followSaved();
  });

  const ownStep = steps.find((step) => step.getAttribute("aria-current"));
  const lessonEnd = document.querySelector(".pager");
  if (ownStep && !ownStep.dataset.checks && lessonEnd && "IntersectionObserver" in window) {
    const readKey = `${lesson}/${READ_MARK}`;
    // Kept watching: after a reset, reaching the end again marks the lesson again.
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (!passedChecks().has(readKey)) rememberPass(readKey);
    });
    watcher.observe(lessonEnd);
  }

  // ---- buttons ------------------------------------------------------------
  // navigator.clipboard exists only on HTTPS and localhost pages. Elsewhere the older
  // copy command still works on text selected in a text box, so one is made for a moment.
  function copyText(text) {
    if (navigator.clipboard) return navigator.clipboard.writeText(text);
    const pressed = document.activeElement;
    const box = document.createElement("textarea");
    box.value = text;
    // Fixed in place and out of sight, so the page does not scroll to it.
    box.style.position = "fixed";
    box.style.top = "0";
    box.style.opacity = "0";
    document.body.append(box);
    box.select();
    const copied = document.execCommand("copy");
    box.remove();
    // Selecting the box took the focus: give it back to the button that was pressed.
    if (pressed && pressed.focus) pressed.focus({ preventScroll: true });
    return copied ? Promise.resolve() : Promise.reject(new Error("The browser did not copy."));
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.classList.contains("btn-cell-run")) {
      runCell(button.closest(".cell"));
    } else if (button.classList.contains("btn-cell-stop")) {
      const cell = button.closest(".cell");
      if (cell.controller) cell.controller.abort();
    } else if (button.classList.contains("btn-cell-reset")) {
      const area = button.closest(".cell").querySelector(".cell-code");
      area.value = area.defaultValue;
      autosize(area);
      // Reset is about to go: if it has the focus, hand that to the code it restored.
      if (document.activeElement === button) area.focus({ preventScroll: true });
      button.hidden = true;
    } else if (button.classList.contains("btn-run") || button.classList.contains("btn-copy")) {
      const holder = button.closest(".codeblock");
      const area = holder.querySelector(".cell-code");
      const code = area ? area.value : holder.querySelector("code").textContent;
      if (button.classList.contains("btn-run")) {
        runInShell(code);
      } else {
        copyText(code).then(
          () => {
            button.textContent = "Copied";
            announce("Copied");
            window.setTimeout(() => {
              button.textContent = "Copy";
              announce("");
            }, 1200);
          },
          // Nothing was copied, and the label still says so.
          () => {},
        );
      }
    } else if (button.closest(".course-reset")) {
      // The course list's Reset progress: one press asks, "Yes, reset" does it.
      const holder = button.closest(".course-reset");
      const reset = holder.querySelector(".btn-reset");
      const ask = holder.querySelector(".course-reset-ask");
      if (button === reset) {
        if (isBusy(reset)) return;
        reset.hidden = true;
        ask.hidden = false;
        holder.querySelector(".btn-reset-no").focus();
        return;
      }
      if (button.classList.contains("btn-reset-yes")) {
        const bar = holder.closest(".course").querySelector(".course-progress");
        forgetLessons(JSON.parse(bar.dataset.lessons).map(([slug]) => slug));
        announce("Progress reset.");
        window.setTimeout(() => announce(""), 1200);
      }
      ask.hidden = true;
      reset.hidden = false;
      reset.focus();
    } else if (button.classList.contains("btn-check")) {
      if (button.closest(".check")) runCheck(button.closest(".check"));
    } else if (button.classList.contains("btn-hint")) {
      const hint = button.closest(".check").querySelector(".check-hint");
      hint.hidden = !hint.hidden;
      button.setAttribute("aria-expanded", String(!hint.hidden));
    }
  });
})();
