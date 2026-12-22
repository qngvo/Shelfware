import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import {
  getTextElementContent,
  serializeSlideForEditor,
  type EditorChatMessage,
  type SlideEditPlan,
} from '@/lib/converter/editorAiUtils';
import type { SlideData } from '@/lib/converter/types';

interface EditorChatPanelProps {
  slide: SlideData;
  selectedElementIds: string[];
  widthIn: number;
  heightIn: number;
  messages: EditorChatMessage[];
  onMessagesChange: (updater: (prev: EditorChatMessage[]) => EditorChatMessage[]) => void;
  onApplyPlan: (plan: SlideEditPlan) => string[];
  onUndo: () => void;
  canUndo: boolean;
}

function newMessage(
  prefix: 'u' | 'a' | 'e',
  message: Omit<EditorChatMessage, 'id' | 'createdAt'>
): EditorChatMessage {
  const createdAt = Date.now();
  return { ...message, id: `${prefix}-${createdAt}-${Math.random().toString(36).slice(2, 6)}`, createdAt };
}

export function EditorChatPanel({
  slide,
  selectedElementIds,
  widthIn,
  heightIn,
  messages,
  onMessagesChange,
  onApplyPlan,
  onUndo,
  canUndo,
}: EditorChatPanelProps) {
  const [input, setInput] = useState('');
  const [autoApply, setAutoApply] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const selectedSet = new Set(selectedElementIds);
  const selectedElements = slide.elements.filter((el) => selectedSet.has(el.id));
  const singleSelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const visibleCount = slide.elements.filter((el) => !el.hidden).length;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  const sendRequest = async (rawPrompt: string) => {
    const text = rawPrompt.trim();
    if (!text || isLoading) return;

    const userMsg = newMessage('u', { role: 'user', text });

    const historyPayload = messages
      .filter((m) => !m.error)
      .slice(-8)
      .map((m) => ({
        role: m.role,
        text: m.text,
      }));

    const slideSnapshot = serializeSlideForEditor(slide, selectedElementIds, widthIn, heightIn);

    setInput('');
    onMessagesChange((prev) => [...prev, userMsg]);
    setIsLoading(true);

    try {
      const response = await fetch('/api/editor/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          slide: slideSnapshot,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as Partial<SlideEditPlan> & {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
      }

      const plan: SlideEditPlan = {
        reply: typeof data.reply === 'string' && data.reply.trim() ? data.reply.trim() : 'Edits ready.',
        ops: Array.isArray(data.ops) ? data.ops : [],
        ...(typeof data.backgroundColor === 'string' ? { backgroundColor: data.backgroundColor } : {}),
      };

      const hasChanges = plan.ops.length > 0 || Boolean(plan.backgroundColor);
      let applied = false;
      let appliedSummary: string[] | undefined;

      if (autoApply && hasChanges) {
        appliedSummary = onApplyPlan(plan);
        applied = appliedSummary.length > 0;
      }

      const assistantMsg = newMessage('a', {
        role: 'assistant',
        text: plan.reply,
        plan: hasChanges ? plan : undefined,
        applied,
        appliedSummary,
      });

      onMessagesChange((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errMsg = newMessage('e', {
        role: 'assistant',
        text: err instanceof Error ? err.message : 'Unable to reach the slide editor assistant.',
        error: true,
      });
      onMessagesChange((prev) => [...prev, errMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualApply = (msgId: string, plan: SlideEditPlan) => {
    const summary = onApplyPlan(plan);
    if (summary.length === 0) return;
    onMessagesChange((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, applied: true, appliedSummary: summary } : m
      )
    );
  };

  let contextLabel: { prefix: string; value: string; accent: boolean };
  if (selectedElements.length >= 2) {
    contextLabel = {
      prefix: 'Selected:',
      value: `${selectedElements.length} elements`,
      accent: true,
    };
  } else if (singleSelected?.kind === 'text') {
    const raw = getTextElementContent(singleSelected).replace(/\s+/g, ' ').trim();
    const preview = raw.slice(0, 34) + (raw.length > 34 ? '…' : '');
    contextLabel = {
      prefix: 'Text:',
      value: `“${preview || 'Empty text'}”`,
      accent: true,
    };
  } else if (singleSelected) {
    contextLabel = {
      prefix: `${singleSelected.kind[0].toUpperCase()}${singleSelected.kind.slice(1)}:`,
      value: singleSelected.label || 'Selected object',
      accent: true,
    };
  } else {
    contextLabel = {
      prefix: `Slide ${slide.index + 1}:`,
      value: `${visibleCount} elements`,
      accent: false,
    };
  }

  const starterPrompts =
    selectedElements.length >= 2
      ? [
          'Align these evenly and match sizes',
          'Style these as matching rounded cards',
          'Make all selected text bold and larger',
        ]
      : singleSelected?.kind === 'text'
        ? [
            'Shorten this to one crisp line',
            'Make it bigger, bold, and high-contrast',
            'Center-align inside its box',
          ]
        : singleSelected?.kind === 'shape'
          ? [
              'Round corners with a clean blue border',
              'Change fill to dark navy',
              'Make it slightly wider',
            ]
          : [
              'Make the headline larger and bolder',
              'Give this slide a clean dark navy theme',
              'Tighten spacing and tidy the layout',
            ];

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant' && m.applied)?.id;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white overflow-hidden">
      {/* Selection context & auto-apply control */}
      <div className="shrink-0 space-y-2 border-b border-slate-100 px-3 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <label className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => setAutoApply(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700 shrink-0"
            />
            <span className="truncate">Auto-apply edits</span>
          </label>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onMessagesChange(() => [])}
              aria-label="Clear chat history"
              title="Clear conversation"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="truncate rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
          <span className={contextLabel.accent ? 'font-semibold text-blue-700' : 'font-semibold text-slate-700'}>
            {contextLabel.prefix}
          </span>{' '}
          <span>{contextLabel.value}</span>
        </div>
      </div>

      {/* Conversation thread */}
      <div className="studio-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="space-y-3 pt-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Wand2 className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                <span>Edit with natural language</span>
              </div>
              <p className="leading-relaxed">
                Select one or more boxes or text elements, then describe the wording, color, size, or layout you want.
              </p>
            </div>
            <div className="space-y-1.5">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendRequest(prompt)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 hover:text-blue-800"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {msg.role === 'user' ? (
                <div className="max-w-[92%] rounded-xl rounded-br-sm bg-blue-700 px-3 py-2 text-xs leading-relaxed text-white break-words">
                  {msg.text}
                </div>
              ) : (
                <div
                  className={`w-full rounded-xl rounded-bl-sm border px-3 py-2.5 space-y-2 ${
                    msg.error
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-xs leading-relaxed text-slate-700 break-words">
                    {msg.text}
                  </p>

                  {msg.plan && (
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      {msg.applied && msg.appliedSummary && msg.appliedSummary.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                            <Check className="h-2.5 w-2.5" />
                            Applied
                          </span>
                          {msg.appliedSummary.map((label) => (
                            <span
                              key={label}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!msg.applied ? (
                          <button
                            type="button"
                            onClick={() => handleManualApply(msg.id, msg.plan!)}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-blue-800"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Apply edits</span>
                          </button>
                        ) : (
                          msg.id === lastAssistantId &&
                          canUndo && (
                            <button
                              type="button"
                              onClick={onUndo}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              <Undo2 className="h-3 w-3" />
                              <span>Undo</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {isLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 shrink-0" />
            <span>Editing slide…</span>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendRequest(input);
        }}
        className="shrink-0 border-t border-slate-200 bg-white p-2.5"
      >
        <div className="flex items-end gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1.5 focus-within:border-blue-600 focus-within:bg-white">
          <label htmlFor="editor-ai-input" className="sr-only">
            Describe the slide edit you want
          </label>
          <textarea
            id="editor-ai-input"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendRequest(input);
              }
            }}
            placeholder={
              selectedElements.length > 0
                ? 'Describe edit for selection…'
                : 'Describe edit for this slide…'
            }
            className="flex-1 min-w-0 resize-none bg-transparent px-1 py-0.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Apply edit request"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-700 text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
}
