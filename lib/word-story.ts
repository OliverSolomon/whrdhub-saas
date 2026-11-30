/**
 * Stories written in the Word editor (WordCraft, @gamine/wordcraft-react).
 *
 * A Word story is kept in the same `blogs.body` column as a rich-text story, so every
 * screen that saves or lists stories keeps working. Its body is one wrapper element:
 *
 *   <div data-word-story data-source="/files/media/<user>/<time>-story.docx">
 *     <style>…the document's own styles…</style>
 *     <div class="wc-page">…the document as HTML…</div>
 *   </div>
 *
 * `data-source` is the .docx the editor saved, so the story reopens exactly as it was
 * designed (the HTML alone would lose page layout). Readers are shown the HTML inside a
 * shadow root, where the site's own styles cannot reach it, so the story appears as it
 * was designed. `blogs.body_format` is set to "word" for these stories.
 *
 * Safe to import on the server and in the browser: plain string work only.
 */

const MARK = "data-word-story";

export function isWordStory(body: string | null | undefined): boolean {
  return !!body && body.trimStart().startsWith(`<div ${MARK}`);
}

/** "word" for a Word story, "html" for everything written with the rich-text editor. */
export function bodyFormat(body: string): "word" | "html" {
  return isWordStory(body) ? "word" : "html";
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const unattr = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");

export function buildWordStory({ source, styles, html }: { source: string | null; styles: string; html: string }): string {
  const src = source ? ` data-source="${attr(source)}"` : "";
  const css = styles.trim() ? `<style>${styles.replace(/<\/style/gi, "<\\/style")}</style>` : "";
  return `<div ${MARK}${src}>${css}<div class="wc-page">${html}</div></div>`;
}

/** The saved .docx of a Word story, if it has one. */
export function wordStorySource(body: string): string | null {
  const m = body.match(/^\s*<div data-word-story(?:\s+data-source="([^"]*)")?/);
  return m?.[1] ? unattr(m[1]) : null;
}

/**
 * Remove what must never run on a reader's page. Hub review is the main control, as it is
 * for rich-text stories; this is a second line, because a Word story's HTML is placed in a
 * shadow root where an inline handler would otherwise run.
 */
export function stripActiveContent(html: string): string {
  return html
    .replace(/<(script|iframe|object|embed|noscript)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|iframe|object|embed|link|meta|base)\b[^>]*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src|xlink:href)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2/gi, '$1="#"')
    .replace(/expression\s*\(/gi, "(")
    .replace(/@import[^;]*;?/gi, "");
}

/** The pieces a reader's page needs: the document's styles and its HTML, made safe. */
export function wordStoryParts(body: string): { styles: string; html: string; source: string | null } {
  const source = wordStorySource(body);
  const styles: string[] = [];
  let rest = body
    .replace(/^\s*<div data-word-story[^>]*>/, "")
    .replace(/<\/div>\s*$/, "")
    .replace(/<style[^>]*>([\s\S]*?)<\/style\s*>/gi, (_, css: string) => {
      styles.push(css);
      return "";
    });
  rest = stripActiveContent(rest);
  return { styles: stripActiveContent(styles.join("\n")), html: rest, source };
}

/** Readable text of any story body: styles and scripts are not words. */
export function storyText(body: string | null | undefined): string {
  return (body ?? "")
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A Word story turned into plain rich text, for someone switching back to the simple
 * editor: the words, headings, lists, links and pictures stay; the layout and styling go.
 */
export function wordStoryToRichText(body: string): string {
  const { html } = wordStoryParts(body);
  return html
    .replace(/<\/?(div|span|section|font)\b[^>]*>/gi, "")
    .replace(/\s(style|class|lang|dir|id|width|height)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .trim();
}
