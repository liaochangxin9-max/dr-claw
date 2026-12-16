import React, { memo, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import { normalizeLatexDelimiters } from '../../../utils/latexNormalizer';
import type { T3Strings } from './i18n';

interface T3MarkdownProps {
  content: string;
  strings: T3Strings;
  className?: string;
}

const SAFE_URL_PROTOCOLS = /^(https?:|mailto:|tel:|#|\/)/i;

function sanitizeMarkdownUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  // Allow relative paths that don't start with protocol-relative // or control chars
  if (!trimmed.startsWith('//') && SAFE_URL_PROTOCOLS.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface CodeNodeProps {
  className?: string;
  children?: React.ReactNode;
  node?: { position?: { start?: { line?: number }; end?: { line?: number } } };
}

function createMarkdownComponents(strings: T3Strings) {
  return {
    pre({ children }: { children?: React.ReactNode }) {
      return <>{children}</>;
    },
    code({ className, children, node }: CodeNodeProps) {
      const raw = Array.isArray(children) ? children.join('') : String(children ?? '');
      const langMatch = /language-([\w+-]+)/.exec(className || '');
      const hasNewline = /[\r\n]/.test(raw);
      const spansMultipleLines =
        node?.position?.start?.line !== undefined &&
        node?.position?.end?.line !== undefined &&
        node.position.end.line > node.position.start.line;
      const isBlock = Boolean(langMatch) || hasNewline || spansMultipleLines;

      if (!isBlock) {
        return (
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.86em] text-foreground border border-border/70 break-words">
            {children}
          </code>
        );
      }

      return <CodeBlock code={raw.replace(/\n$/, '')} language={langMatch?.[1] || ''} strings={strings} />;
    },
    a({ href, children }: { href?: string; children?: React.ReactNode }) {
      const safeHref = href ? sanitizeMarkdownUrl(href) : '';
      if (!safeHref) {
        return <span className="text-muted-foreground underline decoration-dotted">{children}</span>;
      }
      const isExternal = /^https?:/i.test(safeHref);
      return (
        <a
          href={safeHref}
          target={isExternal ? '_blank' : undefined}
          rel={isExternal ? 'noopener noreferrer' : undefined}
          className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:opacity-80 break-words"
        >
          {children}
        </a>
      );
    },
    img({ alt, src }: { alt?: string; src?: string }) {
      const safeSrc = src ? sanitizeMarkdownUrl(src) : '';
      if (!safeSrc) {
        return <span className="text-xs text-muted-foreground">[{alt || 'image'}]</span>;
      }
      return (
        <img
          src={safeSrc}
          alt={alt || ''}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="my-2 max-w-full rounded-lg border border-border"
        />
      );
    },
    p({ children }: { children?: React.ReactNode }) {
      return <p className="mb-2.5 last:mb-0 leading-relaxed break-words">{children}</p>;
    },
    ul({ children }: { children?: React.ReactNode }) {
      return <ul className="mb-2.5 last:mb-0 list-disc pl-5 space-y-1">{children}</ul>;
    },
    ol({ children }: { children?: React.ReactNode }) {
      return <ol className="mb-2.5 last:mb-0 list-decimal pl-5 space-y-1">{children}</ol>;
    },
    li({ children }: { children?: React.ReactNode }) {
      return <li className="leading-relaxed break-words">{children}</li>;
    },
    h1({ children }: { children?: React.ReactNode }) {
      return <h1 className="mt-4 mb-2 first:mt-0 text-lg font-semibold tracking-tight">{children}</h1>;
    },
    h2({ children }: { children?: React.ReactNode }) {
      return <h2 className="mt-3.5 mb-1.5 first:mt-0 text-base font-semibold tracking-tight">{children}</h2>;
    },
    h3({ children }: { children?: React.ReactNode }) {
      return <h3 className="mt-3 mb-1 first:mt-0 text-sm font-semibold">{children}</h3>;
    },
    blockquote({ children }: { children?: React.ReactNode }) {
      return (
        <blockquote className="my-2.5 border-l-2 border-border pl-3.5 text-muted-foreground italic">
          {children}
        </blockquote>
      );
    },
    hr() {
      return <hr className="my-3 border-border" />;
    },
    table({ children }: { children?: React.ReactNode }) {
      return (
        <div className="my-2.5 max-w-full overflow-x-auto rounded-lg border border-border">
          <table className="min-w-full border-collapse text-xs sm:text-sm">{children}</table>
        </div>
      );
    },
    thead({ children }: { children?: React.ReactNode }) {
      return <thead className="bg-muted/70">{children}</thead>;
    },
    th({ children }: { children?: React.ReactNode }) {
      return (
        <th className="border-b border-border px-3 py-1.5 text-left font-medium text-foreground">
          {children}
        </th>
      );
    },
    td({ children }: { children?: React.ReactNode }) {
      return (
        <td className="border-t border-border/70 px-3 py-1.5 align-top text-foreground/90">
          {children}
        </td>
      );
    },
  };
}

function CodeBlock({
  code,
  language,
  strings,
}: {
  code: string;
  language: string;
  strings: T3Strings;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyTextToClipboard(code).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-border bg-muted/50 dark:bg-zinc-900/90">
      <div className="flex items-center justify-between border-b border-border/70 bg-muted/80 dark:bg-zinc-900 px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          aria-label={copied ? strings.copied : strings.copy}
          title={copied ? strings.copied : strings.copy}
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? strings.copied : strings.copy}</span>
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-3 text-xs sm:text-[13px] leading-relaxed font-mono text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex];

export const T3Markdown = memo(function T3Markdown({
  content,
  strings,
  className = '',
}: T3MarkdownProps) {
  const normalized = useMemo(() => normalizeLatexDelimiters(content || ''), [content]);
  const components = useMemo(() => createMarkdownComponents(strings), [strings]);

  return (
    <div className={`min-w-0 break-words text-sm sm:text-[15px] text-foreground ${className}`}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={sanitizeMarkdownUrl}
        components={components as Record<string, React.ComponentType<never>>}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});

export { copyTextToClipboard };
