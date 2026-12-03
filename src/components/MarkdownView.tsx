import React from 'react';
import { safeHref } from '../utils/api';

interface MarkdownViewProps {
  content: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  // Match markdown links [label](url), **bold**, *italic*, `code`
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const href = safeHref(m[2]);
        if (href) {
          tokens.push(
            <a
              key={key++}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-teal-700 dark:text-teal-400 underline underline-offset-2 hover:opacity-80"
            >
              {m[1]}
            </a>
          );
        } else {
          tokens.push(m[1]);
        }
      } else {
        tokens.push(token);
      }
    } else if (token.startsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-slate-800 dark:text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*')) {
      tokens.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="font-mono text-[0.88em] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < text.length) {
    tokens.push(text.slice(lastIdx));
  }
  return tokens;
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content, className = '' }) => {
  if (!content) return null;
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = (keyPrefix: number) => {
    if (!listType || listItems.length === 0) return;
    if (listType === 'ul') {
      elements.push(
        <ul key={`list-${keyPrefix}`} className="list-disc pl-5 space-y-1.5 my-2.5 text-[15px] leading-relaxed">
          {listItems.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    } else {
      elements.push(
        <ol key={`list-${keyPrefix}`} className="list-decimal pl-5 space-y-1.5 my-2.5 text-[15px] leading-relaxed">
          {listItems.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ol>
      );
    }
    listItems = [];
    listType = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    if (line.startsWith('### ')) {
      flushList(idx);
      elements.push(
        <h4 key={idx} className="text-base font-semibold text-slate-800 dark:text-slate-100 mt-4 mb-1.5">
          {renderInline(line.slice(4))}
        </h4>
      );
      return;
    }

    if (line.startsWith('## ')) {
      flushList(idx);
      elements.push(
        <h3 key={idx} className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100 mt-5 mb-2">
          {renderInline(line.slice(3))}
        </h3>
      );
      return;
    }

    if (line.startsWith('# ')) {
      flushList(idx);
      elements.push(
        <h2 key={idx} className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100 mt-5 mb-2">
          {renderInline(line.slice(2))}
        </h2>
      );
      return;
    }

    if (line.startsWith('> ')) {
      flushList(idx);
      elements.push(
        <blockquote
          key={idx}
          className="my-3 px-4 py-2.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-300 italic text-[14.5px]"
        >
          {renderInline(line.slice(2))}
        </blockquote>
      );
      return;
    }

    const ulMatch = line.match(/^[-*•]\s+(.*)$/);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList(idx);
      listType = 'ul';
      listItems.push(ulMatch[1]);
      return;
    }

    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (listType && listType !== 'ol') flushList(idx);
      listType = 'ol';
      listItems.push(olMatch[1]);
      return;
    }

    flushList(idx);
    elements.push(
      <p key={idx} className="text-[15px] leading-relaxed text-[#2C2C2A] dark:text-slate-300 my-2">
        {renderInline(line)}
      </p>
    );
  });

  flushList(lines.length + 1);

  return <div className={`space-y-1 ${className}`}>{elements}</div>;
};
