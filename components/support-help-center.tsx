"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  HelpCircle,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { usePreferences } from "./preferences";
import {
  SUPPORT_FAQ_CATEGORIES,
  SUPPORT_FAQ_ITEMS,
  SUPPORT_QUICK_PROMPTS,
  matchSupportFaq,
  searchFaq,
  type SupportFaqCategory,
  type SupportFaqItem,
} from "@/lib/support-faq";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  relatedFaqIds?: string[];
  suggestTicket?: boolean;
  sourceQuestion?: string;
};

export function SupportHelpCenter({
  authenticated,
}: {
  authenticated: boolean;
  contactEmail?: string;
  onOpenTicket?: (prefill: { subject: string; description: string }) => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const lang: "fr" | "en" = fr ? "fr" : "en";
  const t = (a: string, b: string) => (fr ? a : b);

  const [faqQuery, setFaqQuery] = useState("");
  const [category, setCategory] = useState<SupportFaqCategory>("all");
  const [openFaqId, setOpenFaqId] = useState<string | null>(SUPPORT_FAQ_ITEMS[0]?.id ?? null);
  const [chatOpen, setChatOpen] = useState(false);

  const greetingMessage = useMemo<ChatMessage>(
    () => ({
      id: "welcome",
      role: "assistant",
      text: fr
        ? "Bonjour ! 👋 Je suis l’assistant Career Studio. Posez-moi une question sur les points, les packs Stripe, les CV/lettres IA, la dictée vocale, les extensions ou vos droits RGPD."
        : "Hi! 👋 I’m the Career Studio assistant. Ask me anything about points, Stripe packs, AI CVs/letters, voice transcription, browser extensions, or your GDPR rights.",
    }),
    [fr],
  );

  const [messages, setMessages] = useState<ChatMessage[]>([greetingMessage]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const latestAssistantRef = useRef<HTMLDivElement | null>(null);
  const latestMessageRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const faqRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  function openChat(trigger?: HTMLElement | null) {
    lastTriggerRef.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setChatOpen(true);
  }

  function closeChat() {
    setChatOpen(false);
    const target =
      lastTriggerRef.current && lastTriggerRef.current.isConnected
        ? lastTriggerRef.current
        : launcherRef.current;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => target?.focus());
    } else {
      target?.focus();
    }
  }

  const displayedMessages = useMemo(
    () => (messages.length === 1 && messages[0]?.id === "welcome" ? [greetingMessage] : messages),
    [messages, greetingMessage],
  );

  useEffect(() => {
    if (!chatOpen) return;
    chatInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeChat();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chatOpen]);

  useEffect(() => {
    if (!chatOpen || messages.length <= 1 || userScrolledUpRef.current) return;
    const container = messagesContainerRef.current;
    if (!container) return;
    const last = messages[messages.length - 1];
    if (last?.role === "assistant" && latestAssistantRef.current) {
      // Align the top of the latest assistant reply cleanly below the chat header.
      const targetTop = Math.max(0, latestAssistantRef.current.offsetTop - 8);
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    } else if (latestMessageRef.current) {
      const targetTop = Math.max(0, latestMessageRef.current.offsetTop - 8);
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }, [messages, chatBusy, chatOpen]);

  const filteredFaq = useMemo(
    () => searchFaq(faqQuery, category, lang),
    [faqQuery, category, lang],
  );

  function jumpToFaq(id: string) {
    setCategory("all");
    setFaqQuery("");
    setOpenFaqId(id);
    if (window.innerWidth < 900) setChatOpen(false);
    window.setTimeout(() => {
      faqRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  async function sendChat(rawQuestion?: string) {
    const question = (rawQuestion ?? chatInput).trim();
    if (!question || chatBusy) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
    };
    const historyPayload = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    userScrolledUpRef.current = false;
    setMessages((prev) => [...prev, userMsg]);
    if (!rawQuestion) setChatInput("");
    setChatBusy(true);

    try {
      if (authenticated) {
        const res = await fetch("/api/support/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: question, locale: lang, history: historyPayload }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            reply?: string;
            relatedFaqIds?: string[];
            suggestTicket?: boolean;
          };
          if (data.reply) {
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${Date.now()}`,
                role: "assistant",
                text: data.reply!,
                relatedFaqIds: data.relatedFaqIds ?? [],
                suggestTicket: Boolean(data.suggestTicket),
                sourceQuestion: question,
              },
            ]);
            return;
          }
        }
      }

      const match = matchSupportFaq(question, lang);
      const replyText =
        match.best && match.confident
          ? match.best.a[lang]
          : match.best
            ? match.best.a[lang]
            : t(
                "Pouvez-vous préciser votre question (ex. points, packs Stripe, CV IA, audio, extension ou RGPD) ? Vous pouvez aussi parcourir les catégories de la FAQ.",
                "Could you share a bit more detail (e.g., points, Stripe packs, AI CVs, voice minutes, extensions, or GDPR)? You can also browse the FAQ categories.",
              );

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: replyText,
          relatedFaqIds: match.related.map((i) => i.id),
          sourceQuestion: question,
        },
      ]);
    } catch {
      const match = matchSupportFaq(question, lang);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text:
            match.best?.a[lang] ??
            t(
              "L’assistant est momentanément indisponible. Vous pouvez consulter les articles de la FAQ juste à côté.",
              "The assistant is temporarily unavailable. You can browse the FAQ articles right next to this window.",
            ),
          relatedFaqIds: match.related.map((i) => i.id),
          sourceQuestion: question,
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  }

  return (
    <div className="help-center">
      {/* Unified compact Help Center header + FAQ search */}
      <section className="help-hero">
        <div className="help-hero-head">
          <h1>{t("Centre d’aide et assistance", "Help Center & Support")}</h1>
          <p>
            {t(
              "Cherchez dans la FAQ, posez une question à l’assistant IA ou envoyez une demande à notre équipe.",
              "Search the FAQ, ask our AI assistant, or send a tracked request to our team.",
            )}
          </p>
        </div>

        <div className="help-search-box">
          <Search size={17} className="help-search-icon" aria-hidden="true" />
          <input
            dir="auto"
            type="search"
            className="help-search-input"
            value={faqQuery}
            onChange={(e) => setFaqQuery(e.target.value)}
            placeholder={t("Rechercher une réponse…", "Search an answer…")}
            aria-label={t("Rechercher dans la FAQ", "Search the FAQ")}
          />
          {faqQuery && (
            <button
              type="button"
              className="help-search-clear"
              onClick={() => setFaqQuery("")}
              aria-label={t("Effacer la recherche", "Clear search")}
            >
              <X size={15} />
            </button>
          )}
        </div>

        <nav className="help-quick-links" aria-label={t("Raccourcis d’aide", "Help shortcuts")}>
          <button
            type="button"
            className="help-quick-pill is-assistant"
            onClick={(event) => openChat(event.currentTarget)}
          >
            <Bot size={15} aria-hidden="true" />
            {t("Ouvrir l’assistant IA", "Ask AI Assistant")}
          </button>
          <Link href="/points" className="help-quick-pill">
            {t("Points & tarifs", "Points & pricing")}
          </Link>
          <Link href="/privacy/rights" className="help-quick-pill">
            {t("Mes données & RGPD", "My data & GDPR")}
          </Link>
          <Link href="/terms" className="help-quick-pill">
            {t("Conditions d’utilisation", "Terms of use")}
          </Link>
        </nav>
      </section>

      {/* Categorized & Searchable FAQ */}
      <section className="panel help-faq-section" aria-label={t("Questions fréquentes", "Frequently Asked Questions")}>
        <div className="help-faq-head">
          <h2>{t("Questions fréquentes (FAQ)", "Frequently Asked Questions (FAQ)")}</h2>
          <span className="help-faq-count">
            {filteredFaq.length}{" "}
            {t(filteredFaq.length > 1 ? "articles" : "article", filteredFaq.length === 1 ? "article" : "articles")}
          </span>
        </div>

        <div className="help-faq-tabs" role="tablist" aria-label={t("Catégories FAQ", "FAQ categories")}>
          {SUPPORT_FAQ_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`help-faq-tab${category === cat.id ? " is-active" : ""}`}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label[lang]}
            </button>
          ))}
        </div>

        {filteredFaq.length === 0 ? (
          <div className="help-faq-empty">
            <p>
              {t(
                "Aucun article ne correspond à votre recherche. Essayez un autre mot-clé ou ouvrez l’assistant IA.",
                "No article matches your search. Try another keyword or open the AI assistant.",
              )}
            </p>
            <div className="settings-actions" style={{ margin: 0 }}>
              <button
                type="button"
                className="button button-primary small-button"
                onClick={(event) => {
                  openChat(event.currentTarget);
                  if (faqQuery.trim().length >= 2) void sendChat(faqQuery.trim());
                }}
              >
                <Bot size={14} aria-hidden="true" />
                {t("Demander à l’assistant IA", "Ask AI Assistant")}
              </button>
            </div>
          </div>
        ) : (
          <div className="help-faq-list">
            {filteredFaq.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    faqRefs.current[item.id] = el;
                  }}
                  className={`help-faq-item${isOpen ? " is-open" : ""}`}
                >
                  <button
                    type="button"
                    className="help-faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                  >
                    <span>{item.q[lang]}</span>
                    <ChevronDown size={17} className="help-faq-chevron" aria-hidden="true" />
                  </button>
                  {isOpen && (
                    <div className="help-faq-answer">
                      <p>{item.a[lang]}</p>
                      {item.action && (
                        <div className="help-faq-answer-links">
                          {item.action.href.startsWith("http") ? (
                            <a
                              href={item.action.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="button button-outline small-button"
                            >
                              {item.action.label[lang]}
                            </a>
                          ) : (
                            <Link href={item.action.href} className="button button-outline small-button">
                              {item.action.label[lang]}
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Floating Bottom-Right Chatbot Drawer + Launcher Button */}
      {chatOpen && (
        <aside
          className="help-chat-drawer"
          role="dialog"
          aria-label={t("Assistant Career Studio", "Career Studio Assistant")}
        >
          <header className="help-chat-header">
            <div className="help-chat-title">
              <span className="help-chat-avatar" aria-hidden="true">
                <Bot size={18} />
              </span>
              <div>
                <strong>{t("Assistant Career Studio", "Career Studio Assistant")}</strong>
                <small>
                  <Sparkles size={12} aria-hidden="true" />{" "}
                  {authenticated
                    ? t("IA instantanée · gratuit (0 pt)", "Instant AI · free (0 pts)")
                    : t("Réponses instantanées FAQ", "Instant FAQ answers")}
                </small>
              </div>
            </div>
            <div className="help-chat-header-actions">
              {displayedMessages.length > 1 && (
                <button
                  type="button"
                  className="button button-quiet small-button"
                  onClick={() => setMessages([greetingMessage])}
                  aria-label={t("Réinitialiser la conversation", "Reset conversation")}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="button button-quiet small-button"
                onClick={closeChat}
                aria-label={t("Fermer l’assistant", "Close assistant")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div
            ref={messagesContainerRef}
            className="help-chat-messages"
            role="log"
            aria-live="polite"
            onScroll={() => {
              const container = messagesContainerRef.current;
              if (!container) return;
              userScrolledUpRef.current =
                container.scrollHeight - container.scrollTop - container.clientHeight > 48;
            }}
          >
            {displayedMessages.map((msg, msgIndex) => {
              const relatedItems = (msg.relatedFaqIds ?? [])
                .map((id) => SUPPORT_FAQ_ITEMS.find((i) => i.id === id))
                .filter((i): i is SupportFaqItem => Boolean(i));
              const isLast = msgIndex === displayedMessages.length - 1;
              const isLatestAssistant = isLast && msg.role === "assistant";

              return (
                <div
                  key={msg.id}
                  ref={isLatestAssistant ? latestAssistantRef : isLast ? latestMessageRef : undefined}
                  className={`help-bubble ${msg.role === "user" ? "help-bubble-user" : "help-bubble-bot"}`}
                >
                  {msg.text.split(/\n+/).filter(Boolean).map((para, idx) => (
                    <p key={idx} dir="auto">{para}</p>
                  ))}

                  {msg.role === "assistant" && relatedItems.length > 0 && (
                    <div className="help-bubble-actions">
                      {relatedItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="help-mini-chip"
                          onClick={() => jumpToFaq(item.id)}
                        >
                          <HelpCircle size={13} aria-hidden="true" />
                          {item.q[lang]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {chatBusy && (
              <div className="help-bubble help-bubble-bot help-typing" aria-label={t("Réponse en cours…", "Typing…")}>
                <span />
                <span />
                <span />
              </div>
            )}

            {displayedMessages.length <= 1 ? (
              <div className="help-starter-chips">
                {SUPPORT_QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.en}
                    type="button"
                    className="help-starter-chip"
                    disabled={chatBusy}
                    onClick={() => void sendChat(prompt[lang])}
                  >
                    {prompt[lang]}
                  </button>
                ))}
              </div>
            ) : (
              <details className="help-starter-details">
                <summary>{t("Questions suggérées", "Suggested questions")}</summary>
                <div className="help-starter-chips">
                  {SUPPORT_QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt.en}
                      type="button"
                      className="help-starter-chip"
                      disabled={chatBusy}
                      onClick={() => void sendChat(prompt[lang])}
                    >
                      {prompt[lang]}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>

          <form
            className="help-chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              void sendChat();
            }}
          >
            <input
              ref={chatInputRef}
              dir="auto"
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={600}
              disabled={chatBusy}
              placeholder={t("Posez votre question…", "Ask your question…")}
              aria-label={t("Votre question pour l’assistant", "Your question for the assistant")}
            />
            <button
              type="submit"
              className="button button-primary"
              disabled={chatBusy || chatInput.trim().length < 2}
              aria-label={t("Envoyer", "Send")}
            >
              <Send size={15} aria-hidden="true" />
            </button>
          </form>
        </aside>
      )}

      {!chatOpen && (
        <button
          ref={launcherRef}
          type="button"
          className="help-chat-fab"
          aria-expanded={false}
          onClick={(event) => openChat(event.currentTarget)}
        >
          <Bot size={19} aria-hidden="true" />
          <span>{t("Assistant IA", "AI Assistant")}</span>
        </button>
      )}
    </div>
  );
}
