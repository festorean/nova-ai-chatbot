import type { ReactNode } from "react";

/**
 * Renders an assistant reply written in light Markdown: paragraphs, "-" and
 * numbered lists, **bold**, *italic*, `code`, [links](https://…) and fenced
 * code. Headings become emphasised paragraphs; table rows become plain lines.
 *
 * Safe by construction: every piece is a React element or escaped text, so
 * nothing in the reply is ever interpreted as HTML, and links are only made
 * for http(s) and mailto URLs.
 */
/**
 * Markdown images (![alt](url)) are removed, never shown as a picture, a link
 * or raw text. Photos in the chat come only from the catalogue, through the
 * property cards and the comparison table; an address written by the model
 * can't be trusted. A line left empty is dropped with it.
 */
const MARKDOWN_IMAGE = /!\[[^\]\n]*\]\([^)\n]*\)/g;

export function stripMarkdownImages(text: string): string {
  const kept: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes("![")) {
      kept.push(line);
      continue;
    }
    const stripped = line.replace(MARKDOWN_IMAGE, "");
    if (stripped === line) kept.push(line); // "![" without a full image: leave it
    else if (stripped.trim() !== "") kept.push(stripped.replace(/[ \t]{2,}/g, " "));
    // a line that held only images is dropped
  }
  return kept.join("\n");
}

export function ChatReply({ text }: { text: string }) {
  const blocks = parseBlocks(stripMarkdownImages(text));

  return (
    <div className="flex flex-col gap-3">
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "ul":
            return (
              <ul key={i} className="flex flex-col gap-1.5">
                {b.lines.map((l, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span aria-hidden="true" className="mt-[0.75em] h-px w-2 shrink-0 bg-sand" />
                    <span>{renderInline(l)}</span>
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i} start={b.start} className="flex flex-col gap-1.5">
                {b.lines.map((l, j) => (
                  <li key={j} className="flex gap-2.5">
                    {/* Not aria-hidden: with list-style removed, some screen
                        readers drop list semantics, so the number is the cue. */}
                    <span className="shrink-0 tabular-nums text-muted">
                      {(b.start ?? 1) + j}.
                    </span>
                    <span>{renderInline(l)}</span>
                  </li>
                ))}
              </ol>
            );
          case "heading":
            return (
              <p key={i} className="font-medium">
                {renderInline(b.lines.join(" "))}
              </p>
            );
          case "code":
            return (
              <pre
                key={i}
                className="overflow-x-auto whitespace-pre-wrap break-words bg-stone/40 px-3 py-2 text-[0.8125rem] leading-snug"
              >
                {b.lines.join("\n")}
              </pre>
            );
          default:
            return <p key={i}>{renderInline(b.lines.join(" "))}</p>;
        }
      })}
    </div>
  );
}

type Block = {
  kind: "p" | "ul" | "ol" | "heading" | "code";
  lines: string[];
  /** First number of a numbered list, as the reply wrote it. */
  start?: number;
};

const UL_ITEM = /^[-*•+]\s+/;
const OL_ITEM = /^\d+[.)]\s+/;
const HEADING = /^#{1,6}\s+/;
const FENCE = /^(```|~~~)/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_DIVIDER = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;

function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  let inCode = false;

  const flush = () => {
    if (current && current.lines.length > 0) blocks.push(current);
    current = null;
  };

  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    if (inCode) {
      if (FENCE.test(raw.trim())) {
        inCode = false;
        flush();
      } else {
        current!.lines.push(raw);
      }
      continue;
    }

    let line = raw.trim().replace(/^>\s?/, "");

    if (FENCE.test(line)) {
      flush();
      inCode = true;
      current = { kind: "code", lines: [] };
      continue;
    }
    if (!line || RULE.test(line) || TABLE_DIVIDER.test(line)) {
      flush();
      continue;
    }

    let kind: Block["kind"] = "p";
    let number: number | undefined;
    if (HEADING.test(line)) {
      kind = "heading";
      line = line.replace(HEADING, "").replace(/\s#+$/, "");
    } else if (UL_ITEM.test(line)) {
      kind = "ul";
      line = line.replace(UL_ITEM, "");
    } else if (OL_ITEM.test(line)) {
      kind = "ol";
      number = parseInt(line, 10);
      line = line.replace(OL_ITEM, "");
    } else if (line.startsWith("|")) {
      // A table row: keep its cells as one readable line.
      line = line
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" · ");
    }

    // Lists and paragraphs continue line by line; a heading stands alone, and
    // a list may start directly under a sentence.
    const c = current as Block | null;
    if (c && c.kind === kind && kind !== "heading") {
      c.lines.push(line);
    } else {
      flush();
      current = { kind, lines: [line], start: number };
    }
  }
  flush();
  return blocks;
}

// Inline Markdown, longest/most specific first:
// `code` | **bold** / __bold__ | [text](url) | *italic* / _italic_
const INLINE =
  /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])|(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)/g;

const SAFE_URL = /^(?:https?:\/\/|mailto:)/i;

function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;

  for (const m of text.matchAll(INLINE)) {
    const start = m.index;
    if (start > last) out.push(text.slice(last, start));
    const [whole, code, bold1, bold2, linkText, href, em1, em2] = m;

    if (code !== undefined) {
      out.push(
        <code key={key++} className="bg-stone/40 px-1 text-[0.875em]">
          {code}
        </code>,
      );
    } else if (bold1 !== undefined || bold2 !== undefined) {
      out.push(
        <strong key={key++} className="font-medium">
          {renderInline(bold1 ?? bold2)}
        </strong>,
      );
    } else if (linkText !== undefined) {
      out.push(
        SAFE_URL.test(href) ? (
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="underline underline-offset-4 transition-colors hover:text-forest"
          >
            {renderInline(linkText)}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          linkText
        ),
      );
    } else if (em1 !== undefined || em2 !== undefined) {
      out.push(
        <em key={key++} className="italic">
          {renderInline(em1 ?? em2)}
        </em>,
      );
    } else {
      out.push(whole);
    }
    last = start + whole.length;
  }

  if (last < text.length) out.push(text.slice(last));
  return out;
}
