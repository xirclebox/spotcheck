(function () {
  var runBtn = document.getElementById("demo-run");
  var clearBtn = document.getElementById("demo-clear");
  var resultsEl = document.getElementById("demo-results");
  var stage = document.getElementById("demo-stage");

  var COLORS = {
    green: "#1a7d4f",
    gold: "#8b6800",
    red: "#be412a",
  };

  var OUTLINES = {
    green: "5px solid",
    gold: "6px dotted",
    red: "5px dashed",
  };

  var OUTLINE_OFFSET = "3px";

  var LEVELS = {
    ok: "green",
    conflict: "gold",
    short: "gold",
    generic: "red",
    missing: "red",
  };

  var BADGES = {
    ok: "Link text",
    conflict: "Link text",
    short: "Very short link text, confirm it is descriptive",
    generic: "Generic text out of context",
    missing: "No accessible name",
  };

  var CONFLICTS = {
    name: "Same name goes to a different destination",
    destination: "Same destination has a different name",
  };

  var QUOTED_KINDS = ["ok", "conflict", "generic"];

  var GENERIC_NAMES = [
    "click here",
    "here",
    "read more",
    "more",
    "link",
    "more info",
    "learn more",
    "this link",
  ];

  var MIN_NAME_LENGTH = 4;
  var MAX_LISTED = 2;
  var MAX_LISTED_LENGTH = 48;
  var HIDDEN_SELECTOR = '[aria-hidden="true"]';
  var UNEXPOSED_SELECTOR = '[aria-hidden="true"], [inert]';
  var PLACEHOLDER_HREF = /^(#[0!]?|javascript:.*)$/i;
  var WEB_PROTOCOL = /^https?:$/;
  var TEXT_NODE = 3;
  var ELEMENT_NODE = 1;
  var SLOT_TAG = "SLOT";

  var records = [];

  function normalize(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }

  function flatChildren(node) {
    if (node.tagName === SLOT_TAG && node.assignedElements) {
      var assigned = node.assignedElements({ flatten: true });
      if (assigned.length) {
        return assigned;
      }
    }
    return Array.prototype.slice.call(node.children);
  }

  function deepQuery(selector, root) {
    var found = [];
    var seen = new WeakSet();

    function walk(node) {
      flatChildren(node).forEach(function (el) {
        if (seen.has(el)) {
          return;
        }
        seen.add(el);
        if (el.matches(selector)) {
          found.push(el);
        }
        if (el.shadowRoot) {
          walk(el.shadowRoot);
          return;
        }
        walk(el);
      });
    }

    walk(root);
    return found;
  }

  function byId(el, id) {
    var root = el.getRootNode();
    var found = root.getElementById ? root.getElementById(id) : null;
    return found || document.getElementById(id);
  }

  function textFrom(el) {
    return el ? normalize(el.textContent) : "";
  }

  function referencedText(el) {
    var ids = normalize(el.getAttribute("aria-labelledby"));
    if (!ids) {
      return "";
    }
    return normalize(
      ids
        .split(" ")
        .map(function (id) {
          return textFrom(byId(el, id));
        })
        .join(" "),
    );
  }

  function flatChildNodes(node) {
    if (node.tagName === SLOT_TAG && node.assignedNodes) {
      var assigned = node.assignedNodes({ flatten: true });
      if (assigned.length) {
        return assigned;
      }
    }
    return Array.prototype.slice.call(node.childNodes);
  }

  function visibleText(el) {
    var parts = [];

    function walk(node) {
      flatChildNodes(node).forEach(function (child) {
        if (child.nodeType === TEXT_NODE) {
          parts.push(child.nodeValue);
          return;
        }
        if (child.nodeType !== ELEMENT_NODE) {
          return;
        }
        if (child.matches(HIDDEN_SELECTOR)) {
          return;
        }
        if (child.shadowRoot) {
          walk(child.shadowRoot);
          return;
        }
        walk(child);
      });
    }

    walk(el.shadowRoot || el);
    return normalize(parts.join(" "));
  }

  function imageText(el) {
    var img = deepQuery("img[alt]", el)[0];
    return img ? normalize(img.getAttribute("alt")) : "";
  }

  function accessibleName(el) {
    return (
      referencedText(el) ||
      normalize(el.getAttribute("aria-label")) ||
      visibleText(el) ||
      imageText(el) ||
      normalize(el.getAttribute("title"))
    );
  }

  function isExposed(el) {
    return (
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === "visible" &&
      !el.closest(UNEXPOSED_SELECTOR)
    );
  }

  function destinationOf(el) {
    var href = normalize(
      el.getAttribute("href") || el.getAttribute("xlink:href"),
    );
    if (!href || PLACEHOLDER_HREF.test(href)) {
      return "";
    }
    try {
      var url = new URL(href, document.baseURI);
      if (WEB_PROTOCOL.test(url.protocol)) {
        url.pathname = url.pathname.replace(/\/+$/, "");
      }
      return url.href;
    } catch (error) {
      return href;
    }
  }

  function describe(el) {
    var name = accessibleName(el);
    return {
      el: el,
      name: name,
      nameKey: name.toLowerCase(),
      destination: isExposed(el) ? destinationOf(el) : "",
    };
  }

  function isComparable(link) {
    return Boolean(link.nameKey && link.destination);
  }

  function shorten(value) {
    if (value.length <= MAX_LISTED_LENGTH) {
      return value;
    }
    return value.slice(0, MAX_LISTED_LENGTH) + "…";
  }

  function unique(values) {
    return values.filter(function (value, index) {
      return values.indexOf(value) === index;
    });
  }

  function summarize(values) {
    var distinct = unique(values);
    var listed = distinct.slice(0, MAX_LISTED).map(shorten).join(", ");
    var extra = distinct.length - MAX_LISTED;
    return extra > 0 ? listed + ", and " + extra + " more" : listed;
  }

  function quotedName(link) {
    return '"' + shorten(link.name) + '"';
  }

  function shortDestination(link) {
    var page = window.location.origin + window.location.pathname;
    var origin = window.location.origin + "/";
    if (link.destination.indexOf(page + "#") === 0) {
      return link.destination.slice(page.length);
    }
    return link.destination.indexOf(origin) === 0
      ? link.destination.slice(origin.length - 1)
      : link.destination;
  }

  function findConflicts(link, links) {
    var notes = [];

    if (!isComparable(link)) {
      return notes;
    }

    var sameName = links.filter(function (other) {
      return (
        other.nameKey === link.nameKey && other.destination !== link.destination
      );
    });
    var sameDestination = links.filter(function (other) {
      return (
        other.destination === link.destination && other.nameKey !== link.nameKey
      );
    });

    if (sameName.length) {
      notes.push(
        CONFLICTS.name + ": " + summarize(sameName.map(shortDestination)),
      );
    }
    if (sameDestination.length) {
      notes.push(
        CONFLICTS.destination + ": " + summarize(sameDestination.map(quotedName)),
      );
    }
    return notes;
  }

  function classify(name, conflicts) {
    if (!name) {
      return "missing";
    }
    if (GENERIC_NAMES.indexOf(name.toLowerCase()) !== -1) {
      return "generic";
    }
    if (name.length < MIN_NAME_LENGTH) {
      return "short";
    }
    if (conflicts.length) {
      return "conflict";
    }
    return "ok";
  }

  function labelFor(kind, name, conflicts) {
    var label = BADGES[kind];
    if (QUOTED_KINDS.indexOf(kind) !== -1) {
      label += ': "' + name + '"';
    }
    return [label].concat(conflicts).join(". ");
  }

  function makeBadge(kind, label) {
    var badge = document.createElement("span");

    badge.setAttribute("aria-hidden", "true");
    badge.textContent = label;
    badge.style.cssText = [
      "position:absolute",
      "top:0",
      "left:0",
      "transform:translateY(-100%)",
      "width:max-content",
      "max-width:min(calc(100vw - 8rem), 44rem)",
      "padding:4px 8px",
      "border-radius:4px",
      "background:" + COLORS[LEVELS[kind]],
      "color:#fff",
      'font:500 16px/1.2 Arial, Helvetica, "Helvetica Neue", sans-serif',
      "z-index:10",
      "pointer-events:none",
      "white-space:normal",
      "overflow-wrap:anywhere",
    ].join(";");
    return badge;
  }

  function makeResultLine(label) {
    var line = document.createElement("p");
    line.className = "demo__results-line";
    line.textContent = label;
    return line;
  }

  function mark(link, conflicts) {
    var el = link.el;
    var kind = classify(link.name, conflicts);
    var label = labelFor(kind, link.name, conflicts);
    var color = LEVELS[kind];
    var record = {
      el: el,
      outline: el.style.outline,
      offset: el.style.outlineOffset,
      position: el.style.position,
      badge: makeBadge(kind, label),
    };

    el.style.outline = OUTLINES[color] + " " + COLORS[color];
    el.style.outlineOffset = OUTLINE_OFFSET;
    if (getComputedStyle(el).position === "static") {
      el.style.position = "relative";
    }
    el.insertBefore(record.badge, el.firstChild);
    records.push(record);
    resultsEl.appendChild(makeResultLine(label));
  }

  function clear() {
    records.forEach(function (record) {
      record.el.style.outline = record.outline;
      record.el.style.outlineOffset = record.offset;
      record.el.style.position = record.position;
      if (!normalize(record.el.getAttribute("style"))) {
        record.el.removeAttribute("style");
      }
      if (record.badge.parentNode) {
        record.badge.parentNode.removeChild(record.badge);
      }
    });
    records = [];
    if (resultsEl) {
      resultsEl.textContent = "";
    }
  }

  function run() {
    clear();
    var links = deepQuery("a", stage).map(describe);
    var comparable = links.filter(isComparable);

    links.forEach(function (link) {
      mark(link, findConflicts(link, comparable));
    });
  }

  function defineDemoComponent(name, markup) {
    if (!window.customElements || customElements.get(name)) {
      return;
    }
    customElements.define(
      name,
      class extends HTMLElement {
        connectedCallback() {
          if (this.shadowRoot) {
            return;
          }
          this.attachShadow({ mode: "open" }).innerHTML = markup;
        }
      },
    );
  }

  var SHADOW_STYLE = [
    "<style>",
    ":host{display:block;padding:0.75rem;",
    "border:1px dashed var(--color-hairline,#d8dbdd);",
    "border-radius:var(--border-radius,0.25rem)}",
    "*{font:inherit;color:inherit}",
    "</style>",
  ].join("");

  defineDemoComponent(
    "demo-widget",
    SHADOW_STYLE +
      [
        '<a href="#">Shadow link with text</a>',
        '<a href="#"><img src="" alt="Shadow image link"></a>',
        "<slot></slot>",
      ].join(""),
  );

  if (runBtn && stage && resultsEl) {
    runBtn.addEventListener("click", run);
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", clear);
  }
})();
