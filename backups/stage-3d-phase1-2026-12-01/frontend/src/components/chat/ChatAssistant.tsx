"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  CHAT_MESSAGE_MAX,
  type ChatComparison,
  type ChatErrorCode,
  type ChatPropertyCard,
  type ChatRequestBody,
  type ChatResponseBody,
  type ChatTurn,
  type ViewingDraft,
} from "@/lib/chat";
import { emptyViewingFields } from "@/lib/leads";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { ChatComparisonTable } from "./ChatComparison";
import { ChatPropertyCards } from "./ChatPropertyCards";
import { ChatReply } from "./ChatReply";
import { ViewingRequest } from "./ViewingRequest";
import { PrivacyLink } from "@/components/ui/PrivacyLink";

type Message = ChatTurn & {
  id: number;
  properties?: ChatPropertyCard[];
  comparison?: ChatComparison | null;
  viewingRequest?: ViewingDraft | null;
  /** The visitor opened the form from a card, so focus moves into it. */
  focusForm?: boolean;
};
type Failure = ChatErrorCode | "network";

const WELCOME =
  "Hello. Tell me what you’re looking for, whether you’re buying or renting, and I’ll search our demonstration listings for homes that match.";

const SUGGESTIONS = [
  "I’m looking for a family home",
  "What should I look for in a neighbourhood?",
  "What should I ask at a first viewing?",
];

const FAILURE_COPY: Record<Failure, string> = {
  unavailable: "The assistant isn’t available at the moment. Please try again shortly.",
  busy: "That’s a lot of messages in a short time. Please wait a minute, then try again.",
  timeout: "That took longer than expected. Please try again.",
  failed: "Something went wrong on our side while writing a reply. Please try again.",
  invalid: "That message couldn’t be sent as it is. Please rephrase it and try again.",
  network: "We couldn’t reach the assistant. Check your connection, then try again.",
};

/** Below this width the panel is full screen and modal. */
const COMPACT_QUERY = "(max-width: 639.98px)";

let nextId = 1;

/**
 * Floating AI property assistant.
 *
 * Small screens: a full-screen modal <dialog> (focus is contained, the page
 * behind is inert, Esc closes).
 * Larger screens: a non-modal panel in the corner, so the visitor can keep
 * browsing while it is open. Esc still closes it and focus returns to the
 * launcher.
 */
export function ChatAssistant() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  // Issued by the backend with the first reply; the backend keeps the history.
  const conversationIdRef = useRef<string | null>(null);

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ kind: Failure; text: string } | null>(null);

  // With cacheComponents, pages stay mounted but hidden (<Activity>) after
  // navigation: close the panel and cancel any request when hidden.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      requestRef.current?.abort();
      dialog?.close();
      setOpen(false);
    };
  }, []);

  // Keep the conversation in view. A new reply is shown from its first line,
  // so a long answer isn't read starting halfway down.
  useEffect(() => {
    if (!open) return;
    const last = messages.at(-1);
    if (last?.role === "assistant" && !pending && !failure) {
      document.getElementById(`nova-msg-${last.id}`)?.scrollIntoView({ block: "start" });
    } else {
      logEndRef.current?.scrollIntoView({ block: "end" });
    }
  }, [open, messages, pending, failure]);

  const show = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    if (window.matchMedia(COMPACT_QUERY).matches) dialog.showModal();
    else dialog.show();
    setOpen(true);
    // Non-modal dialogs don't move focus on their own.
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const close = () => dialogRef.current?.close();

  const onClose = () => {
    setOpen(false);
    launcherRef.current?.focus();
  };

  const startOver = () => {
    requestRef.current?.abort();
    conversationIdRef.current = null; // the next message starts a new conversation
    setMessages([]);
    setFailure(null);
    setPending(false);
    setDraft("");
    inputRef.current?.focus();
  };

  const send = async (text: string) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setPending(true);
    setFailure(null);

    const body: ChatRequestBody = { message: text };
    if (conversationIdRef.current) body.conversationId = conversationIdRef.current;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as ChatResponseBody | null;
      if (controller.signal.aborted) return;
      if (res.ok && data && "reply" in data) {
        conversationIdRef.current = data.conversationId;
        setMessages((prev) => [
          ...prev,
          {
            id: nextId++,
            role: "assistant",
            text: data.reply,
            properties: data.properties ?? [],
            comparison: data.comparison ?? null,
            viewingRequest: data.viewingRequest ?? null,
          },
        ]);
      } else {
        const kind: Failure = data && "error" in data ? data.error : "failed";
        setFailure({ kind, text });
      }
    } catch {
      if (controller.signal.aborted) return;
      setFailure({ kind: "network", text });
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setPending(false);
      }
    }
  };

  const submit = (raw: string) => {
    const text = raw.trim();
    if (!text || pending) {
      inputRef.current?.focus();
      return;
    }
    setMessages((prev) => [...prev, { id: nextId++, role: "user", text }]);
    setDraft("");
    void send(text);
  };

  // "Request a viewing" on a card: a form for that listing, straight away,
  // without asking the AI. Nothing is sent until the visitor submits it.
  const requestViewing = (card: ChatPropertyCard) => {
    setMessages((prev) => [
      ...prev,
      {
        id: nextId++,
        role: "assistant",
        text: `Here’s a viewing request for ${card.title}. Add your details, check them, and submit when you’re ready.`,
        viewingRequest: { property: card, fields: { ...emptyViewingFields } },
        focusForm: true,
      },
    ]);
  };

  const retry = () => {
    if (!failure || pending) return;
    // The failed message is already shown as the latest visitor message, and
    // the backend only stores exchanges that succeeded, so it isn't duplicated.
    void send(failure.text);
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submit(draft);
  };

  // Enter sends; Shift+Enter adds a new line. Ignore Enter while an IME is
  // composing text.
  const onInputKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit(draft);
    }
  };

  // Modal dialogs close on Esc natively; the non-modal panel needs this.
  const onDialogKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault();
      close();
    }
  };

  const remaining = CHAT_MESSAGE_MAX - draft.length;
  const hasConversation = messages.length > 0;

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="nova-assistant"
        className={`group fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-40 inline-flex items-center gap-3 bg-forest py-3.5 pl-4 pr-5 text-[0.875rem] text-ivory shadow-[0_18px_40px_-18px_rgba(27,49,40,0.7)] transition-[background-color,opacity,translate] duration-500 ease-editorial hover:bg-forest-deep sm:bottom-8 sm:right-8 ${
          open ? "pointer-events-none translate-y-2 opacity-0" : ""
        }`}
      >
        <ChatGlyph className="size-[1.125rem]" />
        Ask Nova
        <span className="sr-only">, our AI property assistant</span>
      </button>

      <dialog
        id="nova-assistant"
        ref={dialogRef}
        aria-labelledby="nova-assistant-title"
        aria-describedby="nova-assistant-note"
        onClose={onClose}
        onKeyDown={onDialogKeyDown}
        className="fixed inset-0 z-50 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-ivory p-0 text-ink opacity-100 transition-[opacity,translate,display,overlay] transition-discrete duration-500 ease-editorial backdrop:bg-transparent starting:translate-y-3 starting:opacity-0 sm:inset-auto sm:bottom-8 sm:right-8 sm:h-[min(42rem,calc(100dvh-4rem))] sm:w-[26rem] sm:border sm:border-rule sm:shadow-[0_32px_80px_-32px_rgba(37,41,35,0.45)] [&:not([open])]:translate-y-3 [&:not([open])]:opacity-0"
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-rule px-6 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-6 sm:pt-5">
            <div>
              <h2
                id="nova-assistant-title"
                className="font-display text-[1.75rem] font-medium leading-none text-forest"
              >
                Ask Nova
              </h2>
              <p className="eyebrow mt-2 text-[0.5625rem] text-muted">AI property assistant</p>
            </div>
            <div className="-mr-3 flex items-center">
              {hasConversation && (
                <button
                  type="button"
                  onClick={startOver}
                  className="px-3 py-3 text-[0.8125rem] text-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
                >
                  Start over
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="inline-flex size-12 items-center justify-center"
              >
                <span className="sr-only">Close assistant</span>
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="size-5 stroke-forest"
                  fill="none"
                  strokeWidth="1.25"
                >
                  <path d="M5 5l14 14M19 5 5 19" />
                </svg>
              </button>
            </div>
          </div>

          <p
            id="nova-assistant-note"
            className="border-b border-rule bg-stone/40 px-6 py-2.5 text-[0.75rem] leading-snug text-muted"
          >
            Replies are written by AI and may be inaccurate. All homes and prices
            on this site are fictional.{" "}
            <PrivacyLink />
          </p>

          {/* Conversation */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-6">
            <div role="log" aria-label="Conversation" className="flex flex-col gap-6">
              <AssistantMessage text={WELCOME} />

              {messages.map((m) =>
                m.role === "user" ? (
                  <UserMessage key={m.id} text={m.text} />
                ) : (
                  <AssistantMessage key={m.id} id={`nova-msg-${m.id}`} text={m.text}>
                    {m.comparison && <ChatComparisonTable comparison={m.comparison} messageId={m.id} />}
                    {m.properties && (
                      <ChatPropertyCards cards={m.properties} messageId={m.id} onRequestViewing={requestViewing} />
                    )}
                    {m.viewingRequest && <ViewingRequest draft={m.viewingRequest} focusOnOpen={m.focusForm} />}
                  </AssistantMessage>
                ),
              )}

              {pending && (
                <div className="border-l border-sand pl-4">
                  <span className="sr-only">Nova is writing a reply…</span>
                  <span aria-hidden="true" className="flex h-6 items-center gap-1.5">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="size-1.5 rounded-full bg-forest/60 motion-safe:animate-[nova-typing_1.2s_ease-in-out_infinite]"
                        style={{ animationDelay: `${i * 160}ms` }}
                      />
                    ))}
                  </span>
                </div>
              )}

              {failure && !pending && (
                <div role="alert" className="border-l border-error pl-4">
                  <p className="text-[0.875rem] leading-relaxed text-error">
                    {FAILURE_COPY[failure.kind]}
                  </p>
                  <button
                    type="button"
                    onClick={retry}
                    className="group mt-3 inline-flex items-center gap-2 border-b border-forest pb-1 text-[0.8125rem] text-ink"
                  >
                    Try again
                    <ArrowIcon direction="right" className="size-3 transition-transform duration-500 ease-editorial group-hover:translate-x-0.5" />
                  </button>
                </div>
              )}
            </div>

            {!hasConversation && !pending && (
              <div className="mt-8">
                <p id="nova-suggestions" className="eyebrow text-[0.5625rem] text-muted">
                  You could ask
                </p>
                <ul aria-labelledby="nova-suggestions" className="mt-3 border-b border-rule">
                  {SUGGESTIONS.map((s) => (
                    <li key={s} className="border-t border-rule">
                      <button
                        type="button"
                        onClick={() => submit(s)}
                        className="group flex w-full items-center justify-between gap-4 py-3.5 text-left text-[0.875rem] text-ink transition-colors hover:text-forest"
                      >
                        {s}
                        <ArrowIcon direction="right" className="size-3 shrink-0 text-muted transition-[color,translate] duration-500 ease-editorial group-hover:translate-x-0.5 group-hover:text-forest" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div ref={logEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={onSubmit}
            className="border-t border-rule px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4"
          >
            <label htmlFor="nova-input" className="sr-only">
              Message Nova
            </label>
            <div className="flex items-end gap-3">
              <textarea
                ref={inputRef}
                id="nova-input"
                rows={1}
                value={draft}
                maxLength={CHAT_MESSAGE_MAX}
                onChange={(e) => setDraft(e.currentTarget.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Tell me what you’re looking for"
                aria-describedby={remaining <= 200 ? "nova-input-count" : undefined}
                className="field-sizing-content max-h-36 min-h-[2.75rem] flex-1 resize-none border-0 border-b border-rule bg-transparent px-0 py-2.5 text-[0.9375rem] leading-snug text-ink placeholder:text-muted/80 transition-colors duration-300 hover:border-muted focus:border-forest focus:outline-none focus-visible:outline-none"
              />
              <button
                type="submit"
                aria-disabled={pending || !draft.trim() || undefined}
                className="inline-flex size-11 shrink-0 items-center justify-center bg-forest text-ivory transition-colors duration-300 hover:bg-forest-deep aria-disabled:bg-forest/45 aria-disabled:hover:bg-forest/45"
              >
                <span className="sr-only">Send message</span>
                <ArrowIcon direction="right" className="size-4" />
              </button>
            </div>
            <div className="mt-2 flex min-h-[1rem] justify-between gap-4 text-[0.6875rem] text-muted">
              <span className="hidden sm:inline">Enter to send · Shift + Enter for a new line</span>
              {remaining <= 200 && (
                <span id="nova-input-count" aria-live="polite">
                  {remaining} characters left
                </span>
              )}
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}

function AssistantMessage({ text, id, children }: { text: string; id?: string; children?: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-2 border-l border-sand pl-4 text-[0.9375rem] leading-relaxed text-ink">
      <span className="sr-only">Nova said: </span>
      <ChatReply text={text} />
      {children}
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="ml-auto max-w-[85%] whitespace-pre-wrap break-words bg-forest px-4 py-3 text-[0.9375rem] leading-relaxed text-ivory">
      <span className="sr-only">You said: </span>
      {text}
    </div>
  );
}

function ChatGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M3.5 4.5h13v9h-7l-3.5 3v-3H3.5z" strokeLinejoin="round" />
      <path d="M7 9h6" strokeLinecap="round" />
    </svg>
  );
}
