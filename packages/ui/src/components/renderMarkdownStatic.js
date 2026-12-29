import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Same Markdown parser as MarkdownViewer; no client configuration or raw HTML.
export function renderMarkdownStatic(content, sourceUrl) {
  return renderToStaticMarkup(
    React.createElement(ReactMarkdown, {
      remarkPlugins: [remarkGfm],
      skipHtml: true,
      components: {
        img: ({ alt }) => React.createElement("span", null, alt || ""),
        a: ({ href, children }) => {
          // Historical application paths are not current application routes.
          let url;
          try {
            url = new URL(href || "", sourceUrl);
          } catch {
            return React.createElement("span", null, children);
          }
          if (url.protocol !== "https:" && url.protocol !== "mailto:") {
            return React.createElement("span", null, children);
          }
          return React.createElement("a", { href: url.href, rel: "noreferrer" }, children);
        },
      },
      children: content,
    })
  );
}
