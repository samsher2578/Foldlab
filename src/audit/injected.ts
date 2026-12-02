/**
 * Functions in this file are SERIALISED (Function.prototype.toString) and evaluated inside the page via
 * Runtime.evaluate. They MUST be fully self-contained: no imports, no references to module scope, no
 * TypeScript runtime constructs (enums, decorators). Only DOM reads happen, except the highlight overlay
 * which is a removable, pointer-events:none element and is cleaned up on demand and when the simulation ends.
 */
import type { AuditIssue, AuditOptions, DocumentMetrics, WebflowInfo } from './types';

export interface InjectedAuditResult {
  url: string;
  title: string;
  metrics: DocumentMetrics;
  issues: AuditIssue[];
  webflow: WebflowInfo | null;
  truncated: boolean;
}

export function foldlabAudit(opts: AuditOptions): InjectedAuditResult {
  const STORE = Symbol.for('foldlab.audit');
  const doc = document;
  const root = doc.documentElement;
  const vw = opts.viewport.width;
  const vh = opts.viewport.height;
  // position:fixed boxes are laid out against the LAYOUT viewport (which mobile emulation may expand), not the simulated one.
  const lvh = window.innerHeight;
  const issues: AuditIssue[] = [];
  const els: Element[] = [];
  const reported = new Set<Element>();
  const hingeDone = new Set<Element>(); // hinge findings are independent of other findings on the same element
  let truncated = false;
  const MAX_SCAN = 6000;

  const round = (n: number) => Math.round(n * 10) / 10;
  const textOf = (el: Element) => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);

  const selectorFor = (el: Element): string => {
    const esc = (s: string) =>
      window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
    const parts: string[] = [];
    let cur: Element | null = el;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 5; depth++) {
      if (cur.id) {
        parts.unshift('#' + esc(cur.id));
        break;
      }
      let part = cur.tagName.toLowerCase();
      const cls = (cur.getAttribute('class') || '')
        .split(/\s+/)
        .filter((c) => c && !/^\d/.test(c))
        .slice(0, 2);
      if (cls.length) part += '.' + cls.map(esc).join('.');
      const parent: Element | null = cur.parentElement;
      if (parent) {
        const same = Array.prototype.filter.call(parent.children, (c: Element) => c.tagName === cur!.tagName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      if (cur === doc.body) break;
      cur = parent;
    }
    return parts.join(' > ');
  };

  const isOurs = (el: Element) =>
    !!(el as HTMLElement).closest && !!(el as HTMLElement).closest('[data-foldlab-overlay]');

  const visible = (el: Element, cs: CSSStyleDeclaration, r: DOMRect): boolean => {
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (parseFloat(cs.opacity) < 0.02) return false;
    if (r.width <= 0 || r.height <= 0) return false;
    if (el.hasAttribute('hidden')) return false;
    // visually-hidden helpers (screen-reader-only text)
    if (r.width <= 1 && r.height <= 1) return false;
    if (
      cs.clip &&
      cs.clip !== 'auto' &&
      /rect\(\s*0(px)?[, ]+0(px)?[, ]+0(px)?[, ]+0(px)?\s*\)/.test(cs.clip)
    )
      return false;
    return true;
  };

  /** True if an ancestor clips or scrolls horizontally, so descendants cannot cause page-level overflow. */
  const containedHorizontally = (el: Element): boolean => {
    let p: Element | null = el.parentElement;
    while (p && p !== root) {
      const cs = getComputedStyle(p);
      const ox = cs.overflowX;
      if (ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll') {
        if (p === doc.body) {
          p = p.parentElement;
          continue;
        }
        const pr = p.getBoundingClientRect();
        if (pr.right <= vw + 1 && pr.left >= -1) return true;
      }
      p = p.parentElement;
    }
    return false;
  };

  /** True if an ancestor is a positioned box lying entirely outside the viewport horizontally (off-canvas menu etc.). */
  const inOffCanvasAncestor = (el: Element): boolean => {
    let p: Element | null = el.parentElement;
    for (let depth = 0; p && p !== root && depth < 8; depth++, p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (pcs.position === 'fixed' || pcs.position === 'absolute' || pcs.transform !== 'none') {
        const pr = p.getBoundingClientRect();
        if (pr.width > 0 && (pr.left >= vw - 1 || pr.right <= 1)) return true;
      }
    }
    return false;
  };

  const add = (
    el: Element,
    partial: Omit<AuditIssue, 'id' | 'selector' | 'tag' | 'textSnippet' | 'rect'>,
    r: DOMRect,
  ) => {
    if (issues.length >= opts.maxIssues) {
      truncated = true;
      return;
    }
    const id = issues.length;
    els.push(el);
    if (el !== root) reported.add(el); // the document-level finding must not suppress element findings
    issues.push({
      id,
      selector: selectorFor(el),
      tag: el.tagName.toLowerCase(),
      textSnippet: textOf(el),
      rect: { x: round(r.left), y: round(r.top), width: round(r.width), height: round(r.height) },
      ...partial,
    });
  };

  const hasReportedAncestor = (el: Element): boolean => {
    let p: Element | null = el.parentElement;
    while (p) {
      if (reported.has(p)) return true;
      p = p.parentElement;
    }
    return false;
  };

  const interactiveSel =
    'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="tab"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';
  const mediaSel = 'img,video,canvas,svg,iframe,picture';

  const hinge = opts.hinge;
  const hr = hinge ? hinge.rect : null;
  const overlap = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) => {
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? { w, h } : null;
  };

  const metrics: DocumentMetrics = {
    scrollWidth: root.scrollWidth,
    clientWidth: root.clientWidth,
    scrollHeight: root.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    segments:
      window.matchMedia('(horizontal-viewport-segments: 2)').matches ||
      window.matchMedia('(vertical-viewport-segments: 2)').matches
        ? 2
        : 1,
  };

  // --- Document-level horizontal overflow (measured) ---
  const pageOverflow = metrics.scrollWidth > vw + 1;
  if (pageOverflow) {
    add(
      root,
      {
        kind: 'horizontal-overflow',
        severity: 'error',
        confidence: 'measured',
        title: 'Page scrolls horizontally',
        description: 'The document is wider than the viewport, so users can scroll sideways.',
        measurements: {
          scrollWidth: metrics.scrollWidth,
          simulatedViewportWidth: vw,
          layoutClientWidth: metrics.clientWidth,
          overflowPx: metrics.scrollWidth - vw,
        },
        suggestion:
          'Find the elements listed below that extend past the right edge and constrain them (max-width: 100%, flexible units, wrapping), or contain them in an overflow container.',
      },
      root.getBoundingClientRect(),
    );
  }

  const all = Array.prototype.slice.call(doc.body ? doc.body.querySelectorAll('*') : []) as Element[];
  if (all.length > MAX_SCAN) truncated = true;
  const scan = all.slice(0, MAX_SCAN);
  const skipTags =
    /^(SCRIPT|STYLE|META|LINK|NOSCRIPT|TEMPLATE|HEAD|TITLE|BR|WBR|PATH|G|DEFS|USE|TSPAN|CIRCLE|RECT|LINE|POLYGON|POLYLINE|ELLIPSE|SYMBOL|CLIPPATH|MASK|LINEARGRADIENT|RADIALGRADIENT|STOP|OPTION|SOURCE|TRACK|AREA|COL)$/i;

  let smallInfoCount = 0;
  let fixedTop = 0;
  let fixedBottom = 0;
  const fixedEls: Element[] = [];

  for (const el of scan) {
    try {
      do {
        if (skipTags.test(el.tagName) || isOurs(el)) continue;
        if (el.closest && el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (!visible(el, cs, r)) continue;
        const pos = cs.position;
        const isInteractive = el.matches(interactiveSel);

        const offscreenX = r.left >= vw - 1 || r.right <= 1;
        const offCanvasEarly =
          offscreenX &&
          (pos === 'fixed' || pos === 'absolute' || cs.transform !== 'none' || inOffCanvasAncestor(el));
        // --- Fixed width / min-width ---
        if (!reported.has(el) && !offCanvasEarly) {
          const mw = parseFloat(cs.minWidth);
          const inline = el.getAttribute('style') || '';
          const inlineW = /(^|;)\s*width\s*:\s*(\d+(\.\d+)?)px/i.exec(inline);
          if (!isNaN(mw) && cs.minWidth.endsWith('px') && mw > vw + 1 && !containedHorizontally(el)) {
            add(
              el,
              {
                kind: 'fixed-width',
                severity: 'error',
                confidence: 'measured',
                title: 'min-width larger than the viewport',
                description:
                  'A fixed min-width (' + cs.minWidth + ') exceeds the viewport width and forces overflow.',
                measurements: { minWidth: mw, viewportWidth: vw },
                suggestion:
                  'Replace the fixed min-width with min(100%, <value>) or remove it at narrow breakpoints.',
              },
              r,
            );
          } else if (inlineW && parseFloat(inlineW[2] as string) > vw + 1 && !containedHorizontally(el)) {
            add(
              el,
              {
                kind: 'fixed-width',
                severity: 'warning',
                confidence: 'measured',
                title: 'Inline fixed width larger than the viewport',
                description:
                  'The element has an inline width of ' + inlineW[2] + 'px which is wider than the viewport.',
                measurements: { inlineWidth: parseFloat(inlineW[2] as string), viewportWidth: vw },
                suggestion: 'Use a responsive width (%, max-width: 100%) instead of a fixed pixel width.',
              },
              r,
            );
          }
        }

        // --- Horizontal extents ---
        const beyondRight = r.right - vw;
        const beyondLeft = -r.left;
        const offCanvas = offCanvasEarly;
        // When content overflows, mobile emulation EXPANDS the layout viewport, so ordinary full-width blocks become wider
        // than the simulated viewport. They are a symptom, not a cause: skip elements that merely fill the expanded layout.
        const layoutW = window.innerWidth; // layout viewport (expanded by mobile emulation when content overflows)
        const fillsExpandedLayout = layoutW > vw + 1 && r.left <= 1 && r.right >= layoutW - 1;
        if (
          !offCanvas &&
          !fillsExpandedLayout &&
          el.getAttribute('aria-hidden') !== 'true' &&
          (beyondRight > 1 || beyondLeft > 1) &&
          !reported.has(el) &&
          !containedHorizontally(el) &&
          !hasReportedAncestor(el)
        ) {
          if (beyondRight > 1) {
            add(
              el,
              {
                kind: 'element-outside-viewport',
                severity: pageOverflow ? 'error' : 'warning',
                confidence: 'measured',
                title: 'Element extends past the right edge',
                description:
                  'This element is wider than the available viewport' +
                  (pageOverflow
                    ? ' and contributes to horizontal scrolling.'
                    : ', but the page does not currently scroll horizontally (possibly clipped).'),
                measurements: {
                  elementRight: round(r.right),
                  viewportWidth: vw,
                  overflowPx: round(beyondRight),
                  elementWidth: round(r.width),
                  position: pos,
                },
                suggestion:
                  'Use max-width: 100%, percentage/fr/clamp() sizing, or allow the content to wrap at this viewport width.',
              },
              r,
            );
          } else if (r.right > 1) {
            add(
              el,
              {
                kind: 'element-outside-viewport',
                severity: 'info',
                confidence: 'heuristic',
                title: 'Element extends past the left edge',
                description:
                  'Content positioned to the left of the viewport cannot be scrolled to. It may be intentional (decoration, off-canvas).',
                measurements: { elementLeft: round(r.left), overflowPx: round(beyondLeft), position: pos },
                suggestion:
                  'Confirm this is decorative; otherwise check negative margins/offsets at this width.',
              },
              r,
            );
          }
        }

        // --- Clipped text (heuristic) ---
        if (!reported.has(el) && !offscreenX) {
          const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
          const clipsY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
          if ((clipsX || clipsY) && cs.textOverflow !== 'ellipsis') {
            let ownText = '';
            for (let n = el.firstChild; n; n = n.nextSibling)
              if (n.nodeType === 3) ownText += n.nodeValue || '';
            const he = el as HTMLElement;
            const lineClamp = (cs as unknown as Record<string, string>)['webkitLineClamp'];
            if (ownText.trim().length > 0 && !(lineClamp && lineClamp !== 'none')) {
              const wOver = clipsX && he.scrollWidth > he.clientWidth + 2;
              const hOver = clipsY && he.scrollHeight > he.clientHeight + 2;
              if (wOver || hOver) {
                add(
                  el,
                  {
                    kind: 'clipped-text',
                    severity: 'warning',
                    confidence: 'heuristic',
                    title: 'Text may be clipped',
                    description:
                      'Content is larger than its box while overflow is hidden. This can cut off text, unless the clipping is intentional.',
                    measurements: {
                      scrollWidth: he.scrollWidth,
                      clientWidth: he.clientWidth,
                      scrollHeight: he.scrollHeight,
                      clientHeight: he.clientHeight,
                    },
                    suggestion:
                      'Allow the container to grow (min-height instead of height), enable wrapping, or add text-overflow: ellipsis if truncation is intended.',
                  },
                  r,
                );
              }
            }
          }
        }

        // --- Touch targets ---
        if (isInteractive && !offscreenX && !(el as HTMLInputElement).disabled) {
          const inlineLink =
            el.tagName === 'A' &&
            cs.display === 'inline' &&
            !!el.parentElement &&
            (el.parentElement.textContent || '').trim().length > (el.textContent || '').trim().length + 3;
          const labelled =
            (el as HTMLInputElement).labels &&
            (el as HTMLInputElement).labels!.length > 0 &&
            (() => {
              const lr = (el as HTMLInputElement).labels![0]!.getBoundingClientRect();
              return lr.width >= 24 && lr.height >= 24;
            })();
          if (!inlineLink && !labelled) {
            if (r.width < 24 || r.height < 24) {
              add(
                el,
                {
                  kind: 'small-touch-target',
                  severity: 'warning',
                  confidence: 'measured',
                  title: 'Touch target smaller than 24 x 24 CSS px',
                  description:
                    'Interactive element size is below the WCAG 2.2 minimum target size (SC 2.5.8) unless sufficient spacing exists around it (spacing is not evaluated).',
                  measurements: { width: round(r.width), height: round(r.height) },
                  suggestion:
                    'Increase the clickable area (padding/min-height) to at least 24 x 24 px; 44 x 44 px is recommended on touch devices.',
                },
                r,
              );
            } else if ((r.width < 44 || r.height < 44) && smallInfoCount < 10) {
              smallInfoCount++;
              add(
                el,
                {
                  kind: 'small-touch-target',
                  severity: 'info',
                  confidence: 'heuristic',
                  title: 'Touch target below the recommended 44 CSS px',
                  description:
                    'Meets the WCAG minimum but is smaller than the commonly recommended 44 x 44 px touch size.',
                  measurements: { width: round(r.width), height: round(r.height) },
                  suggestion: 'Consider 44 x 44 px (or 48 dp) for primary actions on touch devices.',
                },
                r,
              );
            }
          }
        }

        // --- Fixed / sticky ---
        if (pos === 'fixed' && !offCanvas) {
          fixedEls.push(el);
          const covers = r.height / lvh;
          if (r.top <= 1 && r.height < lvh * 0.9) fixedTop += r.height;
          if (r.bottom >= lvh - 1 && r.height < lvh * 0.9) fixedBottom += r.height;
          if (covers > 0.4 && r.width > vw * 0.5 && covers < 0.98 && !reported.has(el)) {
            add(
              el,
              {
                kind: 'fixed-position',
                severity: 'warning',
                confidence: 'heuristic',
                title: 'Large fixed element',
                description:
                  'A fixed element covers ' +
                  Math.round(covers * 100) +
                  '% of the viewport height, leaving little room for content, especially in half-folded layouts.',
                measurements: {
                  heightPx: round(r.height),
                  viewportHeight: lvh,
                  coveragePct: Math.round(covers * 100),
                },
                suggestion: 'Reduce the height at this size, make it dismissible, or use position: sticky.',
              },
              r,
            );
          }
        }

        // --- Hinge collisions ---
        if (hr && hinge && !hingeDone.has(el) && !offscreenX) {
          hingeDone.add(el);
          const gap = hinge.physicalGap;
          if (isInteractive) {
            const o = overlap({ x: r.left, y: r.top, width: r.width, height: r.height }, hr);
            if (o) {
              add(
                el,
                {
                  kind: 'hinge-obstructed-control',
                  severity: gap ? 'error' : 'warning',
                  confidence: gap ? 'measured' : 'heuristic',
                  title: gap
                    ? 'Interactive element under the hinge gap'
                    : 'Interactive element crosses the fold line',
                  description: gap
                    ? 'This control overlaps the physical hinge gap, where there is no display or touch input. It may be unreachable. (Position measured at the current scroll offset.)'
                    : 'This control crosses the fold line of a flexible display. It remains usable but can be awkward to tap. (Position measured at the current scroll offset.)',
                  measurements: {
                    overlapWidthPx: round(o.w),
                    overlapHeightPx: round(o.h),
                    hingeX: hr.x,
                    hingeY: hr.y,
                    hingeWidth: hr.width,
                    hingeHeight: hr.height,
                  },
                  suggestion:
                    'Lay content out per viewport segment (env(viewport-segment-*) / horizontal-viewport-segments media query) so controls do not straddle the hinge.',
                },
                r,
              );
              continue;
            }
          } else {
            // text: measure real line boxes
            let hits = 0;
            for (let n = el.firstChild; n; n = n.nextSibling) {
              if (n.nodeType !== 3 || !(n.nodeValue || '').trim()) continue;
              const range = doc.createRange();
              range.selectNodeContents(n);
              const rects = range.getClientRects();
              for (let i = 0; i < rects.length; i++) {
                const lr = rects[i]!;
                if (
                  lr.width > 0 &&
                  overlap({ x: lr.left, y: lr.top, width: lr.width, height: lr.height }, hr)
                )
                  hits++;
              }
            }
            if (hits > 0 && hr.width * hr.height > 0) {
              add(
                el,
                {
                  kind: 'hinge-collision',
                  severity: 'warning',
                  confidence: 'measured',
                  title: 'Text runs under the hinge gap',
                  description:
                    hits +
                    ' text line box(es) overlap the physical hinge gap, so characters may be hidden. (Measured at the current scroll offset.)',
                  measurements: {
                    overlappingLines: hits,
                    hingeX: hr.x,
                    hingeY: hr.y,
                    hingeWidth: hr.width,
                    hingeHeight: hr.height,
                  },
                  suggestion:
                    'Split the layout across the viewport segments or add padding equal to the hinge size.',
                },
                r,
              );
              continue;
            } else if (hits > 0) {
              add(
                el,
                {
                  kind: 'hinge-collision',
                  severity: 'info',
                  confidence: 'heuristic',
                  title: 'Text crosses the fold line',
                  description:
                    'Text lines cross the fold line of a flexible display. Readable, but the crease may distort reading.',
                  measurements: { overlappingLines: hits },
                  suggestion:
                    'Consider placing the content on one side of the fold when the device is half-folded.',
                },
                r,
              );
              continue;
            }
            if (
              hinge.physicalGap &&
              el.matches(mediaSel) &&
              overlap({ x: r.left, y: r.top, width: r.width, height: r.height }, hr)
            ) {
              add(
                el,
                {
                  kind: 'hinge-collision',
                  severity: 'info',
                  confidence: 'heuristic',
                  title: 'Media crosses the hinge gap',
                  description:
                    'An image/video/canvas spans the hinge gap. Part of it will be hidden under the hinge.',
                  measurements: { width: round(r.width), height: round(r.height) },
                  suggestion: 'Keep key media content within a single segment.',
                },
                r,
              );
            }
          }
        }
        // eslint-disable-next-line no-constant-condition
      } while (false); // `continue` above exits this block (acts as a per-element early return)
    } catch {
      // DOM clobbering (e.g. <input name="tagName">) can break property access on one element: skip it, keep auditing.
    }
  }

  // Aggregate fixed bars
  if (fixedTop + fixedBottom > lvh * 0.45 && fixedEls.length > 1) {
    add(
      fixedEls[0]!,
      {
        kind: 'fixed-position',
        severity: 'warning',
        confidence: 'heuristic',
        title: 'Fixed bars use a large share of the viewport',
        description:
          'Fixed top/bottom bars total ' +
          round(fixedTop + fixedBottom) +
          'px of ' +
          vh +
          'px viewport height (' +
          Math.round(((fixedTop + fixedBottom) / vh) * 100) +
          '%).',
        measurements: { fixedTopPx: round(fixedTop), fixedBottomPx: round(fixedBottom), viewportHeight: lvh },
        suggestion: 'Shrink or hide fixed bars at this height (e.g. when the device is half-folded).',
      },
      fixedEls[0]!.getBoundingClientRect(),
    );
  }

  // --- Webflow diagnostics (optional, evidence-based) ---
  let webflow: WebflowInfo | null = null;
  if (opts.webflow) {
    const signals: string[] = [];
    if (root.hasAttribute('data-wf-site')) signals.push('html[data-wf-site]');
    if (root.hasAttribute('data-wf-page')) signals.push('html[data-wf-page]');
    const gen = doc.querySelector('meta[name="generator"]');
    if (gen && /webflow/i.test(gen.getAttribute('content') || '')) signals.push('meta generator: Webflow');
    if (doc.querySelector('.w-nav,.w-container,.w-layout-grid,.w-row')) signals.push('Webflow w-* classes');
    const detected = signals.length > 0;
    const bp =
      vw >= 1920
        ? '1920+ (Webflow optional large breakpoint)'
        : vw >= 1440
          ? '1440+ (optional)'
          : vw >= 1280
            ? '1280+ (optional)'
            : vw >= 992
              ? 'Desktop (>= 992)'
              : vw >= 768
                ? 'Tablet (768-991)'
                : vw >= 480
                  ? 'Mobile landscape (480-767)'
                  : 'Mobile portrait (< 480)';
    const notes: string[] = [];
    if (detected) {
      notes.push(
        'Breakpoint names use Webflow defaults (1280/1440/1920 optional); custom breakpoints in your project may differ.',
      );
      const navs = Array.prototype.slice.call(doc.querySelectorAll('.w-nav')) as HTMLElement[];
      for (const nav of navs) {
        const collapse = nav.getAttribute('data-collapse') || '';
        const limits: Record<string, number> = { all: 99999, medium: 991, small: 767, tiny: 479, none: -1 };
        const limit = limits[collapse];
        const btn = nav.querySelector('.w-nav-button') as HTMLElement | null;
        const menu = nav.querySelector('.w-nav-menu') as HTMLElement | null;
        if (limit !== undefined && btn) {
          const btnVisible = getComputedStyle(btn).display !== 'none';
          const shouldCollapse = vw <= limit;
          if (shouldCollapse && !btnVisible) {
            add(
              nav,
              {
                kind: 'webflow',
                severity: 'warning',
                confidence: 'measured',
                title: 'Navbar expected to collapse but menu button is hidden',
                description:
                  'data-collapse="' +
                  collapse +
                  '" should show the menu button at <= ' +
                  limit +
                  'px, but it is display: none at ' +
                  vw +
                  'px.',
                measurements: { collapse: collapse, viewportWidth: vw, menuButtonDisplay: 'none' },
                suggestion: 'Check the navbar custom CSS and breakpoint settings in Webflow Designer.',
              },
              nav.getBoundingClientRect(),
            );
          } else if (!shouldCollapse && menu && menu.scrollWidth > menu.clientWidth + 2) {
            add(
              nav,
              {
                kind: 'webflow',
                severity: 'warning',
                confidence: 'measured',
                title: 'Expanded navbar menu overflows',
                description:
                  'The navbar is not collapsed at ' +
                  vw +
                  'px (collapse: ' +
                  collapse +
                  ') but its menu is wider than its container.',
                measurements: {
                  menuScrollWidth: menu.scrollWidth,
                  menuClientWidth: menu.clientWidth,
                  collapse: collapse,
                },
                suggestion:
                  'Collapse the navbar at a larger breakpoint (Navbar settings > Menu breakpoint) or reduce link spacing.',
              },
              nav.getBoundingClientRect(),
            );
          }
        }
      }
      const grids = Array.prototype.slice.call(doc.querySelectorAll('.w-layout-grid')) as HTMLElement[];
      for (const g of grids) {
        const gcs = getComputedStyle(g);
        const cols = gcs.gridTemplateColumns
          .split(' ')
          .map(parseFloat)
          .filter((n) => !isNaN(n));
        const sum = cols.reduce((a, b) => a + b, 0);
        const gr = g.getBoundingClientRect();
        if (cols.length > 1 && gr.width > 0 && sum > gr.width + 1 && !reported.has(g)) {
          add(
            g,
            {
              kind: 'webflow',
              severity: 'warning',
              confidence: 'measured',
              title: 'Grid columns wider than their container',
              description:
                'Resolved grid columns total ' +
                round(sum) +
                'px but the grid is ' +
                round(gr.width) +
                'px wide.',
              measurements: {
                columnsTotalPx: round(sum),
                gridWidthPx: round(gr.width),
                columns: cols.length,
              },
              suggestion:
                'Reduce the column count or use fr/minmax() units for this breakpoint in Webflow Designer.',
            },
            gr,
          );
        }
      }
    }
    webflow = { detected, signals, breakpoint: bp, notes };
  }

  // Keep element refs for highlighting (removed by foldlabCleanup).
  (doc as unknown as Record<symbol, unknown>)[STORE] = els;

  return { url: location.href, title: doc.title, metrics, issues, webflow, truncated };
}

/** Draw temporary outlines over audited elements. Pass null/empty to clear. */
export function foldlabHighlight(
  items: { id: number; sev: string }[] | null,
  colors: Record<string, string>,
): number {
  const STORE = Symbol.for('foldlab.audit');
  const doc = document;
  const prev = doc.querySelector('[data-foldlab-overlay]');
  if (prev) prev.remove();
  if (!items || !items.length) return 0;
  const els = (doc as unknown as Record<symbol, Element[] | undefined>)[STORE] || [];
  const host = doc.createElement('div');
  host.setAttribute('data-foldlab-overlay', '');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:absolute;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });
  let drawn = 0;
  for (const item of items) {
    const id = item.id;
    const el = els[id];
    if (!el || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue;
    const color = colors[item.sev] || '#d97706';
    const box = doc.createElement('div');
    box.style.cssText =
      'position:absolute;box-sizing:border-box;pointer-events:none;border:2px solid ' +
      color +
      ';background:' +
      color +
      '22;' +
      'left:' +
      (r.left + window.scrollX) +
      'px;top:' +
      (r.top + window.scrollY) +
      'px;width:' +
      r.width +
      'px;height:' +
      r.height +
      'px;';
    const tag = doc.createElement('span');
    tag.textContent = String(id + 1);
    tag.style.cssText =
      'position:absolute;top:-1px;left:-1px;font:700 10px/1 system-ui,sans-serif;color:#fff;background:' +
      color +
      ';padding:2px 4px;';
    box.appendChild(tag);
    shadow.appendChild(box);
    drawn++;
  }
  doc.documentElement.appendChild(host);
  return drawn;
}

/** Remove overlay and stored element references. Idempotent. */
export function foldlabCleanup(): boolean {
  const STORE = Symbol.for('foldlab.audit');
  const prev = document.querySelector('[data-foldlab-overlay]');
  if (prev) prev.remove();
  delete (document as unknown as Record<symbol, unknown>)[STORE];
  return true;
}
