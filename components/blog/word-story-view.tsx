"use client";

import { useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { hubFileHtml } from "@/lib/file-url";
import { isWordStory, wordStoryParts } from "@/lib/word-story";

/*
 * Kept small on purpose: these only stop a document from overflowing a phone screen.
 * Everything else comes from the document itself.
 */
const BASE = `
:host { display: block; }
.wc-page { box-sizing: border-box; max-width: 100% !important; overflow-x: auto; overflow-wrap: break-word; }
.wc-page img, .wc-page svg, .wc-page video { max-width: 100% !important; height: auto; }
.wc-page table { max-width: 100%; }
`;

/**
 * A story written in the Word editor, shown exactly as it was designed. The document's
 * HTML sits in a shadow root so the site's styles cannot change it. The server sends it as
 * a declarative shadow root (readable by search engines and shown before any script runs);
 * after a client-side navigation the same content is attached here.
 */
export function WordStoryView({ body, className }: { body: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useMemo(() => {
    const { styles, html } = wordStoryParts(hubFileHtml(body));
    return `<style>${styles}</style><style>${BASE}</style>${html}`;
  }, [body]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    root.innerHTML = inner;
  }, [inner]);

  return (
    <div
      ref={ref}
      className={cn("word-story", className)}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: `<template shadowrootmode="open">${inner}</template>` }}
    />
  );
}

/** Any story body: a Word story as designed, otherwise the site's own story styling. */
export function StoryBodyView({ body, className, empty }: { body: string; className?: string; empty?: string }) {
  if (isWordStory(body)) return <WordStoryView body={body} className={className} />;
  return (
    <div
      className={cn("blog-content", className)}
      dangerouslySetInnerHTML={{ __html: hubFileHtml(body) || (empty ?? "") }}
    />
  );
}
