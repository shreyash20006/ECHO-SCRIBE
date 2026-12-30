import { Fragment, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

/**
 * Renders inline Markdown safely into React elements (zero dangerouslySetInnerHTML).
 * Supports **bold**, *italic*, ~~strike~~, `code`, and [label](url).
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(\[[^\]]+\]\([^)\s]+\)|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (m && isSafeHref(m[2])) {
        const external = /^https?:\/\//i.test(m[2]);
        nodes.push(
          <a
            key={key}
            href={m[2]}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer noopener' : undefined}
            className="text-[#B6F20D] underline underline-offset-2 hover:text-[#D7FF81]"
          >
            {renderInline(m[1], key)}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded-[6px] bg-[#242824] border border-[#343834] font-mono-code text-[12px] text-[#D7FF81]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#FFFFFF]">
          {renderInline(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith('~~')) {
      nodes.push(
        <del key={key} className="text-[#92978F] line-through">
          {renderInline(token.slice(2, -2), key)}
        </del>,
      );
    } else if (token.startsWith('*') || token.startsWith('_')) {
      nodes.push(
        <em key={key} className="italic text-[#C8CDC4]">
          {renderInline(token.slice(1, -1), key)}
        </em>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="my-2.5 rounded-[12px] overflow-hidden border border-[#343834] bg-[#0B0C0B]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#191C19] border-b border-[#2B2F2B]">
        <span className="text-[11px] font-mono-code uppercase tracking-wider text-[#92978F]">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 !min-h-[26px] !px-2.5 !py-0.5 rounded-full bg-[#242824] border border-[#343834] hover:border-[#B6F20D]/60 text-[11px] font-medium text-[#E6E9E1] cursor-pointer"
        >
          {copied ? <Check size={12} className="text-[#B6F20D]" /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="m-0 p-3 overflow-x-auto text-[12px] leading-relaxed font-mono-code text-[#E6E9E1]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim());
}

type Block =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; lines: string[] };

function parseBlocks(raw: string): Block[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const lines = normalized.split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // ATX heading
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({ type: 'heading', level: headingMatch[1].length, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Stand-alone bold heading line like "**Aaj ka Revenue & Orders Status**"
    if (
      /^\*\*[^*\n]+\*\*$/.test(trimmed) &&
      (i + 1 >= lines.length || !lines[i + 1].trim() || /^[-*•]\s+/.test(lines[i + 1].trim()) || /^\d+\.\s+/.test(lines[i + 1].trim()))
    ) {
      blocks.push({ type: 'heading', level: 3, text: trimmed.slice(2, -2).trim() });
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: qLines });
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      pLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', lines: pLines });
  }

  return blocks;
}

export function AiMarkdown({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  return (
    <div className="flex flex-col gap-2.5 text-[13.5px] leading-[1.62] text-[#E6E9E1] break-words min-w-0">
      {blocks.map((block, bIdx) => {
        const key = `b-${bIdx}`;

        if (block.type === 'code') {
          return <CodeBlock key={key} language={block.lang} code={block.code} />;
        }

        if (block.type === 'hr') {
          return <hr key={key} className="my-1 border-0 border-t border-[#2D312D]" />;
        }

        if (block.type === 'heading') {
          const cls =
            block.level === 1
              ? 'font-headline text-[17px] font-bold text-[#F5F5F0] m-0 mt-1 tracking-tight'
              : block.level === 2
                ? 'font-headline text-[15.5px] font-bold text-[#F5F5F0] m-0 mt-1'
                : 'text-[14px] font-bold text-[#F5F5F0] m-0 mt-0.5 flex items-center gap-2';
          return (
            <h4 key={key} className={cls}>
              {block.level >= 3 && <span className="w-1.5 h-1.5 rounded-full bg-[#B6F20D] shrink-0" />}
              <span>{renderInline(block.text, key)}</span>
            </h4>
          );
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={key}
              className="m-0 pl-3 py-1 border-l-2 border-[#B6F20D]/80 bg-[#1B1F19] rounded-r-[8px] text-[#C8CDC4] text-[13px]"
            >
              {block.lines.map((l, li) => (
                <p key={`${key}-q-${li}`} className="m-0">
                  {renderInline(l, `${key}-q-${li}`)}
                </p>
              ))}
            </blockquote>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={key} className="m-0 p-0 list-none flex flex-col gap-1.5">
              {block.items.map((item, ii) => (
                <li key={`${key}-li-${ii}`} className="flex items-start gap-2.5 min-w-0">
                  <span className="mt-[8px] w-1.5 h-1.5 rounded-full bg-[#B6F20D] shrink-0" />
                  <span className="min-w-0 flex-1">{renderInline(item, `${key}-li-${ii}`)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={key} className="m-0 p-0 list-none flex flex-col gap-2">
              {block.items.map((item, ii) => (
                <li key={`${key}-oi-${ii}`} className="flex items-start gap-2.5 min-w-0">
                  <span className="mt-[2px] w-5 h-5 rounded-full bg-[#263500] border border-[#B6F20D]/35 text-[#D7FF81] text-[11px] font-bold flex items-center justify-center shrink-0">
                    {ii + 1}
                  </span>
                  <span className="min-w-0 flex-1">{renderInline(item, `${key}-oi-${ii}`)}</span>
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'table') {
          return (
            <div key={key} className="my-1 overflow-x-auto rounded-[11px] border border-[#343834] bg-[#121412]">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#1C1F1C] border-b border-[#343834]">
                    {block.headers.map((h, hi) => (
                      <th
                        key={`${key}-th-${hi}`}
                        className="px-3 py-2 text-left font-semibold text-[#D7FF81] whitespace-nowrap"
                      >
                        {renderInline(h, `${key}-th-${hi}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr
                      key={`${key}-tr-${ri}`}
                      className={ri % 2 === 1 ? 'bg-[#171917] border-t border-[#262A26]' : 'border-t border-[#262A26]'}
                    >
                      {block.headers.map((_, ci) => (
                        <td key={`${key}-td-${ri}-${ci}`} className="px-3 py-2 text-[#E6E9E1] align-top">
                          {renderInline(row[ci] ?? '', `${key}-td-${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={key} className="m-0">
            {block.lines.map((line, li) => (
              <Fragment key={`${key}-p-${li}`}>
                {li > 0 && <br />}
                {renderInline(line, `${key}-p-${li}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
