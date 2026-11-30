"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { FileText, PenLine, Type } from "lucide-react";
import { RichText } from "@/components/editor/rich-text";
import { WordStoryView } from "@/components/blog/word-story-view";
import { cn } from "@/lib/utils";
import { isWordStory, wordStoryToRichText } from "@/lib/word-story";

// The Word editor is a large download; it loads only when someone opens it.
const WordStoryDialog = dynamic(() => import("./word-story-dialog"), { ssr: false });

/**
 * A story's body, written either with the simple rich-text editor or with the Word editor.
 * What is designed in the Word editor is what readers see. The choice lives in the body
 * itself (see lib/word-story.ts), so the screens around this only keep one string.
 */
export function StoryBody({
  value,
  onChange,
  title,
  authorName,
  placeholder,
}: {
  value: string;
  onChange: (body: string) => void;
  title: string;
  authorName?: string | null;
  placeholder?: string;
}) {
  const word = isWordStory(value);
  const [open, setOpen] = useState(false);

  const useSimple = () => {
    if (!word) return;
    if (!window.confirm("Switch to the simple editor? The words, headings, lists, links and pictures stay; the page layout and styling from the Word editor do not.")) return;
    onChange(wordStoryToRichText(value));
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-1 rounded-xl border border-line bg-paper p-1 w-fit" role="group" aria-label="Editor">
        <button type="button" onClick={useSimple} aria-pressed={!word}
          className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors", !word ? "bg-purple text-white" : "text-ink/70 hover:bg-purple-050")}>
          <Type className="w-3.5 h-3.5" /> Simple editor
        </button>
        <button type="button" onClick={() => setOpen(true)} aria-pressed={word}
          className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors", word ? "bg-purple text-white" : "text-ink/70 hover:bg-purple-050")}>
          <FileText className="w-3.5 h-3.5" /> Word editor
        </button>
      </div>

      {word ? (
        <div className="rounded-xl border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <p className="text-xs text-muted">Designed in the Word editor. Readers see it exactly like this.</p>
            <button type="button" onClick={() => setOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-purple px-3 h-9 text-xs font-bold text-white hover:bg-purple-600">
              <PenLine className="w-3.5 h-3.5" /> Edit in Word
            </button>
          </div>
          <div className="max-h-[520px] overflow-y-auto p-4">
            <WordStoryView body={value} />
          </div>
        </div>
      ) : (
        <>
          <RichText value={value} onChange={onChange} placeholder={placeholder} />
          <p className="text-xs text-muted">Want full page design (fonts, colours, columns, tables)? Choose <span className="font-semibold">Word editor</span>; your text comes with you.</p>
        </>
      )}

      {open && (
        <WordStoryDialog
          title={title}
          body={value}
          authorName={authorName}
          onApply={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
