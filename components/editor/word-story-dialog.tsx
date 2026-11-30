"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WordcraftEditor, type WordcraftEditorRef } from "@gamine/wordcraft-react";
import { Check, Loader2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { hubFile } from "@/lib/file-url";
import { buildWordStory, isWordStory, wordStorySource } from "@/lib/word-story";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Save a file to the signed-in person's own folder in the public media bucket. */
async function store(blob: Blob, name: string): Promise<string> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in again to save your story.");
  const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${name}`;
  const { error } = await supabase.storage.from("media").upload(path, blob, { upsert: false, contentType: blob.type || undefined });
  if (error) throw new Error(error.message);
  return supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
}

/**
 * The document's own `html` and `body` rules, pointed at the page wrapper: in the reader's
 * shadow root there is no html or body element for them to match.
 */
function scopeCss(css: string): string {
  return css.replace(/(^|[\s,{}>+~])(html|body)(?=[\s,{.:#[>+~]|$)/gim, "$1.wc-page");
}

/** Turn the editor's HTML export into a stored Word story, uploading pictures it carries inline. */
async function toStory(exported: string, source: string): Promise<string> {
  const doc = new DOMParser().parseFromString(exported, "text/html");
  const styles = Array.from(doc.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
  doc.querySelectorAll("style, script, link, meta, title, base").forEach((n) => n.remove());

  const images = Array.from(doc.body.querySelectorAll("img")).filter((img) => /^(data|blob):/i.test(img.getAttribute("src") ?? ""));
  await Promise.all(images.map(async (img, i) => {
    const blob = await (await fetch(img.getAttribute("src")!)).blob();
    const ext = (blob.type.split("/")[1] ?? "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "") || "png";
    img.setAttribute("src", await store(blob, `story-image-${i + 1}.${ext}`));
  }));

  const bodyStyle = doc.body.getAttribute("style");
  const bodyClass = doc.body.getAttribute("class");
  const html = bodyStyle || bodyClass
    ? `<div${bodyClass ? ` class="${bodyClass.replace(/"/g, "&quot;")}"` : ""}${bodyStyle ? ` style="${bodyStyle.replace(/"/g, "&quot;")}"` : ""}>${doc.body.innerHTML}</div>`
    : doc.body.innerHTML;
  return buildWordStory({ source, styles: scopeCss(styles), html });
}

/**
 * The Word editor, full screen, for a story's body. It opens the story's saved .docx when it
 * has one, or the current rich text otherwise, and on Done hands back a Word story body
 * (see lib/word-story.ts). Nothing is saved to the story itself until the page's own Save.
 */
export default function WordStoryDialog({
  title,
  body,
  authorName,
  onApply,
  onClose,
}: {
  title: string;
  body: string;
  authorName?: string | null;
  onApply: (body: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<WordcraftEditorRef>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [document, setDocument] = useState<{ name: string; data: ArrayBuffer | Uint8Array } | null | undefined>(undefined);

  // Open once: later changes to `body` (after Done) must not reload the editor mid-edit.
  const opening = useRef(body);
  useEffect(() => {
    const start = opening.current;
    let cancelled = false;
    (async () => {
      const source = isWordStory(start) ? wordStorySource(start) : null;
      if (source) {
        try {
          const res = await fetch(hubFile(source));
          if (!res.ok) throw new Error();
          const data = await res.arrayBuffer();
          if (!cancelled) setDocument({ name: "story.docx", data });
          return;
        } catch {
          if (!cancelled) setError("The saved Word file could not be opened, so the story's text was loaded instead.");
        }
      }
      const html = start.trim() ? start : "";
      if (!cancelled) setDocument(html ? { name: "story.html", data: new TextEncoder().encode(`<!doctype html><html><body>${html}</body></html>`) } : null);
    })();
    return () => { cancelled = true; };
  }, []);

  const user = useMemo(() => (authorName ? { name: authorName } : undefined), [authorName]);

  async function apply(close: boolean) {
    const editor = ref.current;
    if (!editor) return;
    setBusy(true);
    setError("");
    try {
      const docx = editor.exportBlob("docx");
      const source = await store(docx.type ? docx : new Blob([docx], { type: DOCX }), "story.docx");
      const next = await toStory(editor.getHTML(), source);
      onApply(next);
      editor.markSaved();
      if (close) onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The story could not be saved from the Word editor.");
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    if (ref.current?.isDirty() && !window.confirm("Discard your changes in the Word editor?")) return;
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-paper" role="dialog" aria-modal="true" aria-label={`Word editor: ${title || "story"}`}>
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-3 sm:px-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Word editor</p>
          <h2 className="truncate text-sm font-bold text-ink">{title || "Untitled story"}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {error && <p role="alert" className="hidden max-w-md truncate text-xs text-rose-600 md:block">{error}</p>}
          <button type="button" onClick={cancel} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-ink hover:bg-purple-050">
            <X className="h-4 w-4" /> Cancel
          </button>
          <button type="button" disabled={busy || document === undefined} onClick={() => void apply(true)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-purple px-4 text-sm font-bold text-white hover:bg-purple-600 disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {busy ? "Saving" : "Done"}
          </button>
        </div>
      </header>
      {error && <p role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 md:hidden">{error}</p>}
      <div className="relative min-h-0 flex-1">
        {document === undefined ? (
          <div className="flex h-full items-center justify-center text-muted"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : (
          <WordcraftEditor
            ref={ref}
            height="100%"
            document={document}
            user={user}
            autoSave={false}
            hiddenTabs={["Mailings", "Zotero"]}
            disabledCommands={["mailings.*"]}
            tools={{ outline: true, wordCount: true, accessibility: true }}
            checks
            mobileOptions={{ title: title || "Story", onBack: cancel }}
            onSave={async () => { await apply(false); }}
            onError={(failure) => setError(failure.message)}
            loading={<p className="p-8 text-center text-sm text-muted">Starting the Word editor. The first time takes a moment.</p>}
            fallback={(failure: Error) => (
              <p className="p-6 text-sm text-rose-600">The Word editor could not start: {failure.message}. It needs a current browser with WebGL2 or WebGPU.</p>
            )}
          />
        )}
      </div>
    </div>
  );
}
