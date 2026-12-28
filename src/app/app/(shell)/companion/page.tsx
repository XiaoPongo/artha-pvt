"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil, Send, Sparkles, Trash2, X } from "lucide-react";
import type { Transaction } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { getSettings } from "@/lib/db/settings";
import { useLedger } from "@/lib/db/queries";
import { useLedgerView } from "@/lib/app/selectors";
import { useAppStore } from "@/lib/app/store";
import { parseWithRules } from "@/lib/transactions/interpreter/rules";
import { mergeExtractions } from "@/lib/ai/extraction/llm";
import { refineWithModel } from "@/lib/ai/runtime/refine";
import { useAiStore } from "@/lib/ai/runtime/store";
import { modelById } from "@/lib/ai/runtime/models";
import { draftFromExtraction, draftToInput, draftIssues, withType, type EntryDraft } from "@/lib/app/entry";
import { createTransaction } from "@/lib/transactions/service";
import { interpretQuery, SUGGESTED_QUESTIONS, type CompanionAnswer } from "@/lib/ai/companion/queries";
import { buildReflection, type Reflection } from "@/lib/ai/companion/reflection";
import { formatMoney } from "@/lib/finance/money";
import { categoryText, amountText, TYPE_META, categoryIconFor } from "@/components/ui/finance";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button, IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/feedback";
import { Sheet } from "@/components/ui/sheet";
import { TransactionForm } from "@/components/transactions/transaction-form";

type Proposal = { draft: EntryDraft; refined: boolean; question: string | null };

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  kind: "text" | "proposal" | "answer" | "reflection" | "clarification";
  text: string;
  payload?: unknown;
  createdAt: number;
}

let counter = 0;
const localId = () => `m${Date.now()}-${counter++}`;

export default function CompanionPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const ai = useAiStore();
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [editing, setEditing] = useState<EntryDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  const conversationId = useRef<string | null>(null);
  const today = todayKey();

  const activeAccounts = useMemo(() => data.accounts.filter((account) => !account.archived), [data.accounts]);
  const accountNames = useMemo(() => activeAccounts.map((account) => ({ name: account.name, type: account.type })), [activeAccounts]);
  const memoryEnabled = getSettingsCached();

  // Load the latest conversation when the page opens.
  useEffect(() => {
    void (async () => {
      const settings = await getSettings();
      if (!settings.memoryEnabled) return;
      const db = getDb();
      const conversation = await db.conversations.orderBy("updatedAt").last();
      if (!conversation) return;
      conversationId.current = conversation.id;
      const rows = await db.messages.where("conversationId").equals(conversation.id).sortBy("createdAt");
      setChat(rows.map((row) => ({ id: row.id, role: row.role, kind: row.kind as ChatMessage["kind"], text: row.text, payload: row.payload, createdAt: row.createdAt })));
    })();
  }, []);

  useEffect(() => {
    listEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat]);

  const persist = useCallback(async (message: ChatMessage) => {
    const settings = await getSettings();
    if (!settings.memoryEnabled) return;
    const db = getDb();
    if (!conversationId.current) {
      const id = `c-${Date.now()}`;
      await db.conversations.add({ id, title: "Conversation", createdAt: Date.now(), updatedAt: Date.now() });
      conversationId.current = id;
    }
    await db.messages.add({ id: message.id, conversationId: conversationId.current, role: message.role, kind: message.kind, text: message.text, payload: message.payload ?? null, createdAt: message.createdAt });
    await db.conversations.update(conversationId.current, { updatedAt: Date.now() });
  }, []);

  const add = useCallback((message: Omit<ChatMessage, "id" | "createdAt">) => {
    const full: ChatMessage = { ...message, id: localId(), createdAt: Date.now() };
    setChat((current) => [...current, full]);
    void persist(full);
    return full;
  }, [persist]);

  const update = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setChat((current) => current.map((message) => (message.id === id ? { ...message, ...patch } : message)));
    void (async () => {
      const settings = await getSettings();
      if (settings.memoryEnabled && conversationId.current) {
        const db = getDb();
        const existing = await db.messages.get(id);
        if (existing) await db.messages.put({ ...existing, ...patch });
      }
    })();
  }, []);

  async function clearChat() {
    const settings = await getSettings();
    const db = getDb();
    if (settings.memoryEnabled) {
      if (conversationId.current) {
        await db.messages.where("conversationId").equals(conversationId.current).delete();
        await db.conversations.delete(conversationId.current);
      }
      conversationId.current = null;
    }
    setChat([]);
  }

  async function send(raw?: string) {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    add({ role: "user", kind: "text", text });

    if (!ready || !view) {
      add({ role: "assistant", kind: "text", text: "One moment — I am still reading your ledger." });
      setBusy(false);
      return;
    }

    // 1. Does it read as an entry? The deterministic parser answers first.
    const rules = parseWithRules(text, { today, accounts: accountNames, baseCurrency: "INR" });
    const looksLikeEntry = rules.type !== "unclear" && rules.amountMinor !== null;

    if (looksLikeEntry || rules.ambiguous) {
      const draft = draftFromExtraction(rules, { accounts: data.accounts, today, defaultAccountId: activeAccounts[0]?.id ?? "", baseCurrency: "INR", originalText: text });
      if (rules.ambiguous) {
        add({ role: "assistant", kind: "clarification", text: rules.question ?? "I want to get this right before writing anything." });
      } else {
        const message = add({ role: "assistant", kind: "proposal", text: "", payload: { draft, refined: false, question: null } as Proposal });
        // The model, when installed, refines what the rules already found.
        if (ai.status === "ready") {
          try {
            const refined = await refineWithModel(text, { today, accounts: activeAccounts.map((account) => account.name) });
            if (refined) {
              const merged = mergeExtractions(rules, refined);
              const draft = draftFromExtraction(merged, { accounts: data.accounts, today, defaultAccountId: activeAccounts[0]?.id ?? "", baseCurrency: "INR", originalText: text });
              update(message.id, { payload: { draft, refined: true, question: null } satisfies Proposal });
            }
          } catch {
            // The rules reading stands.
          }
        }
      }
      setBusy(false);
      return;
    }

    // 2. A question about money?
    const answer = interpretQuery(text, view, today);
    if (answer) {
      add({ role: "assistant", kind: "answer", text: answer.text, payload: answer });
      setBusy(false);
      return;
    }

    // 3. Reflection?
    if (/(reflect|how was my day|review my day|end of (the )?day|today.s spending)/.test(text.toLowerCase())) {
      const reflection = buildReflection(view, today, new Date().getHours());
      add({ role: "assistant", kind: "reflection", text: reflection.text, payload: reflection });
      setBusy(false);
      return;
    }

    // 4. Nothing matched.
    add({
      role: "assistant",
      kind: "text",
      text: "I did not catch that. I can record what you type — “spent 450 on dinner” — or answer questions about your money. Nothing is written until you confirm it."
    });
    setBusy(false);
  }

  async function confirmProposal(message: ChatMessage) {
    const proposal = message.payload as Proposal;
    const issues = draftIssues(proposal.draft);
    if (issues.length) {
      update(message.id, { text: `${issues[0]} Tap Edit to fill in the rest.` });
      return;
    }
    const result = await createTransaction(draftToInput(proposal.draft, "companion"));
    if (result.ok) {
      navigator.vibrate?.(10);
      update(message.id, {
        kind: "text",
        text: `Added — ${amountText(proposal.draft.amountMinor ?? 0, proposal.draft.currency, proposal.draft.type, proposal.draft.direction)} for ${proposal.draft.description || categoryText(proposal.draft.categoryId, proposal.draft.subcategoryId)}.`,
        payload: null
      });
    } else if (result.duplicates.length > 0) {
      update(message.id, { text: "This looks like an entry you already have. Check the list, or tell me again if you really spent twice." });
    } else {
      update(message.id, { text: result.issues[0] ?? result.error });
    }
  }

  const hour = new Date().getHours();
  const showReflectionOpener = chat.length === 0 && hour >= 18;

  return (
    <div className="flex min-h-[70dvh] flex-col gap-4">
      <h1 className="sr-only">Companion</h1>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Companion</h2>
          <p className="mt-1 text-sm text-fg-3">{ai.status === "ready" ? `On-device model loaded · ${modelById(ai.loadedId)?.label}` : "Answers come from your ledger with fixed rules"}. Nothing you type leaves this device.</p>
        </div>
        {chat.length ? (
          <IconButton label="Clear this conversation" className="text-fg-3 hover:text-negative" onClick={() => void clearChat()}>
            <Trash2 className="h-5 w-5" aria-hidden />
          </IconButton>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3">
        {chat.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-line-strong px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-lime-line bg-lime/10 text-lime">
              <Sparkles className="h-6 w-6" aria-hidden />
            </span>
            <p className="max-w-sm text-sm leading-relaxed text-fg-2">
              Type money the way you say it — <span className="text-fg">“Kal 450 ka petrol liya”</span> or <span className="text-fg">“got 500 back from my friend”</span> — or ask a question about your money. Nothing is written to your ledger until you confirm it.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_QUESTIONS.slice(0, 4).map((question) => (
                <button key={question} type="button" onClick={() => void send(question)} className="cursor-pointer rounded-full border border-line bg-bg-2 px-3 py-1.5 text-xs text-fg-2 transition-colors hover:border-lime-line hover:text-fg">
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {showReflectionOpener ? (
          <button type="button" onClick={() => void send("Reflect on my day")} className="cursor-pointer rounded-2xl border border-lime-line bg-lime/5 px-4 py-3 text-left text-sm text-fg-2 transition-colors hover:bg-lime/10">
            It is evening. Want a short look at today, without judgement? Tap to reflect.
          </button>
        ) : null}

        {chat.map((message: ChatMessage) => (
          <div key={message.id} className={cn("flex flex-col", message.role === "user" ? "items-end" : "items-start")}>
            {message.kind === "proposal" && message.payload ? (
              <ProposalCard
                proposal={message.payload as Proposal}
                onConfirm={() => void confirmProposal(message)}
                onCancel={() => update(message.id, { kind: "text", text: "Noted — nothing was added.", payload: null })}
                onEdit={() => setEditing((message.payload as Proposal).draft)}
              />
            ) : message.kind === "answer" && message.payload ? (
              <AnswerCard answer={message.payload as CompanionAnswer} />
            ) : message.kind === "reflection" && message.payload ? (
              <ReflectionCard reflection={message.payload as Reflection} />
            ) : (
              <p
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                  message.role === "user" ? "bg-lime text-ink" : message.kind === "clarification" ? "border border-lime-line bg-surface text-fg" : "border border-line bg-surface text-fg-2"
                )}
              >
                {message.text}
              </p>
            )}
          </div>
        ))}
        {busy ? (
          <p className="max-w-[85%] rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-fg-3">Reading your ledger…</p>
        ) : null}
        <div ref={listEnd} />
      </div>

      <form
        className="sticky bottom-20 z-10 flex gap-2 rounded-2xl border border-line bg-bg-2 p-2 lg:bottom-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask, or type what you spent"
          aria-label="Message the companion"
          className="h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] text-fg placeholder:text-fg-3 focus:outline-none"
        />
        <Button type="submit" variant="primary" size="icon" disabled={!input.trim() || busy} aria-label="Send">
          <Send className="h-4 w-4" aria-hidden />
        </Button>
      </form>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title="Edit the entry" size="lg">
        {editing ? (
          <TransactionForm
            accounts={data.accounts}
            goals={data.goals}
            initial={editing}
            source="companion"
            submitLabel="Add entry"
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              toastAdded(editing);
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

function toastAdded(draft: EntryDraft) {
  void import("@/components/ui/feedback").then(({ toast }) =>
    toast("Added to your ledger", { body: `${amountText(draft.amountMinor ?? 0, draft.currency, draft.type, draft.direction)} · ${draft.description || categoryText(draft.categoryId, draft.subcategoryId)}`, tone: "info" })
  );
}

function getSettingsCached(): boolean {
  // Cheap synchronous hint for the render path; the source of truth is read in effects.
  return false;
}

function ProposalCard({ proposal, onConfirm, onCancel, onEdit }: { proposal: Proposal; onConfirm: () => void; onCancel: () => void; onEdit: () => void }) {
  const { draft } = proposal;
  const issues = draftIssues(draft);
  return (
    <Card className={cn("max-w-[92%] sm:max-w-md", issues.length === 0 ? "border-lime-line" : "border-warning/40")}>
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-bg-2 text-fg-2">{categoryIconFor(draft.categoryId)}</span>
        <div className="min-w-0 flex-1">
          <p className="tnum text-lg font-semibold text-fg">{formatMoney(draft.amountMinor ?? 0, draft.currency, { hideDecimals: true })}</p>
          <p className="truncate text-xs text-fg-3">{TYPE_META[draft.type].label}{proposal.refined ? " · refined on device" : ""}</p>
        </div>
      </div>
      <p className="mt-3 truncate text-sm text-fg">{draft.description || categoryText(draft.categoryId, draft.subcategoryId)}</p>
      {issues.length ? (
        <p className="mt-2 text-xs text-warning">{issues[0]}</p>
      ) : (
        <p className="mt-1 text-xs text-fg-3">
          {categoryText(draft.categoryId, draft.subcategoryId)} · {draft.date === todayKey() ? "today" : draft.date}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" aria-hidden />} onClick={onCancel}>
          Drop it
        </Button>
        <Button size="sm" onClick={() => onEdit()} icon={<Pencil className="h-3.5 w-3.5" aria-hidden />}>
          Edit
        </Button>
        <Button size="sm" variant="primary" className="ml-auto" icon={<Check className="h-4 w-4" aria-hidden />} onClick={onConfirm} disabled={issues.length > 0}>
          Add this
        </Button>
      </div>
    </Card>
  );
}

function AnswerCard({ answer }: { answer: CompanionAnswer }) {
  return (
    <div className="max-w-[92%] rounded-2xl border border-line bg-surface px-4 py-3 sm:max-w-md">
      <p className="text-sm leading-relaxed text-fg">{answer.text}</p>
      {answer.facts.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {answer.facts.map((fact) => (
            <Pill key={fact.label}>
              {fact.label}: <span className="tnum text-fg">{fact.value}</span>
            </Pill>
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-fg-3">{answer.source}</p>
    </div>
  );
}

function ReflectionCard({ reflection }: { reflection: Reflection }) {
  return (
    <div className="max-w-[92%] rounded-2xl border border-lime-line bg-surface px-4 py-3 sm:max-w-md">
      <p className="text-sm leading-relaxed text-fg">{reflection.text}</p>
      {reflection.entries.length ? (
        <ul className="mt-3 flex flex-col gap-1.5">
          {reflection.entries.slice(0, 4).map((entry, index) => (
            <li key={index} className="flex items-center justify-between gap-3 text-xs text-fg-2">
              <span className="flex min-w-0 items-center gap-1.5">{categoryIconFor(entry.categoryId)}<span className="truncate">{entry.description}</span></span>
              <span className="tnum shrink-0">{formatMoney(entry.amountMinor, "INR", { hideDecimals: true })}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {reflection.note ? <p className="mt-2 text-[11px] text-fg-3">Also noticed: {reflection.note}</p> : null}
    </div>
  );
}
