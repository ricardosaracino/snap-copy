import markdown from '../../../PRIVACY.md' with { loader: 'text' };

function paragraphs(source: string) {

  return source
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replaceAll('\n', ' '));
}

function inlineContent(paragraph: string) {

  // Markdown email autolinks are the only inline formatting in the policy.
  return paragraph.split(/<([^<>\s@]+@[^<>\s@]+)>/).map((text, index) => ({
    text,
    href: index % 2 === 1 ? `mailto:${text}` : null,
  }));
}

export function parsePolicy(source: string) {

  const [header, ...sections] = source.trim().replaceAll('\r\n', '\n').split(/^## /m);

  const [title, updated, ...introduction] = paragraphs(header);

  const date = /^(.+:) (\d{4}-\d{2}-\d{2})$/.exec(updated);

  if (!title.startsWith('# ') || !date || !sections.length) {
    throw new Error('PRIVACY.md requires a title, an update date (YYYY-MM-DD) and sections.');
  }

  const ids = new Set<string>();

  return {
    title: title.slice(2),
    dateLabel: date[1],
    date: date[2],
    introduction,
    sections: sections.map((section) => {

      const [heading, ...lines] = section.trim().split('\n');

      // Existing anchors stay stable when a heading is edited. New headings can omit the comment.
      const anchor = /\s+<!-- #([\w-]+) -->$/.exec(heading);

      const title = anchor ? heading.slice(0, anchor.index) : heading;

      const id =
        anchor?.[1] ??
        title
          .toLowerCase()
          .match(/[a-z0-9]+/g)
          ?.join('-');

      if (!id || ids.has(id) || !lines.length) {
        throw new Error(`Expected a unique ID and body for PRIVACY.md section "${heading}".`);
      }

      ids.add(id);

      return { id, title, paragraphs: paragraphs(lines.join('\n')).map(inlineContent) };
    }),
  };
}

export const policy = parsePolicy(markdown);
