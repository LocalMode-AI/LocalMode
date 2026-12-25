/**
 * @file rich-text.tsx
 * @description Renders the coursework catalog's restricted markup: paragraphs,
 * `- ` bullets, `1. ` numbered lines, inline `code`, **bold**, *italic* and
 * [links](href). Builds React elements only (no HTML injection), so catalog
 * text can never inject markup.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)\s]+\))/g;

/** Renders one line of inline markup. */
export function RichInline({ text }: { text: string }) {
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
          return (
            <code key={i} className="break-words rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground">
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return <em key={i}>{part.slice(1, -1)}</em>;
        }
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (link) {
          const [, label, href] = link;
          if (href.startsWith('/')) {
            return (
              <Link key={i} href={href} className="font-medium text-primary underline underline-offset-4">
                {label}
              </Link>
            );
          }
          if (/^https?:\/\//.test(href)) {
            return (
              <a
                key={i}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                {label}
              </a>
            );
          }
          return <span key={i}>{label}</span>;
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

type Block = { type: 'p'; lines: string[] } | { type: 'ul'; items: string[] } | { type: 'ol'; items: string[] };

function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of text.split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
    let current: Block | undefined;
    for (const line of lines) {
      const bullet = /^\s*-\s+(.*)$/.exec(line);
      const numbered = /^\s*\d+\.\s+(.*)$/.exec(line);
      if (bullet) {
        if (current?.type !== 'ul') blocks.push((current = { type: 'ul', items: [] }));
        current.items.push(bullet[1]);
      } else if (numbered) {
        if (current?.type !== 'ol') blocks.push((current = { type: 'ol', items: [] }));
        current.items.push(numbered[1]);
      } else if (current && current.type !== 'p' && /^\s{2,}\S/.test(line)) {
        current.items[current.items.length - 1] += ` ${line.trim()}`;
      } else {
        if (current?.type !== 'p') blocks.push((current = { type: 'p', lines: [] }));
        current.lines.push(line.trim());
      }
    }
  }
  return blocks;
}

/** Renders a rich-text field as paragraphs and lists. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  const nodes: ReactNode[] = blocks.map((block, i) => {
    if (block.type === 'p') {
      return (
        <p key={i} className="leading-relaxed">
          <RichInline text={block.lines.join(' ')} />
        </p>
      );
    }
    const ListTag = block.type === 'ul' ? 'ul' : 'ol';
    return (
      <ListTag
        key={i}
        className={cn('flex flex-col gap-1.5 pl-5', block.type === 'ul' ? 'list-disc' : 'list-decimal')}
      >
        {block.items.map((item, j) => (
          <li key={j} className="leading-relaxed">
            <RichInline text={item} />
          </li>
        ))}
      </ListTag>
    );
  });
  return <div className={cn('flex flex-col gap-3 text-muted-foreground', className)}>{nodes}</div>;
}
