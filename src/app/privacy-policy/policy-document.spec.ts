import { parsePolicy } from './policy-document';

describe('Privacy policy Markdown', () => {
  const header = '# Sample policy\n\nLast updated: 2026-01-02\n\nIntroduction.\n\n';

  it('reads wrapped paragraphs, plain headings and stable IDs with Windows line endings', () => {
    const source =
      header + '## First section\n\nTwo\nlines.\n\n## New heading <!-- #original -->\n\nText.';
    const policy = parsePolicy(source.replaceAll('\n', '\r\n'));

    expect(policy.title).toBe('Sample policy');
    expect(policy.date).toBe('2026-01-02');
    expect(policy.introduction).toEqual(['Introduction.']);
    expect(policy.sections.map(({ id, title }) => [id, title])).toEqual([
      ['first-section', 'First section'],
      ['original', 'New heading'],
    ]);
    expect(policy.sections[0].paragraphs[0][0].text).toBe('Two lines.');
  });

  it('only creates links for email autolinks and leaves other markup as text', () => {
    const policy = parsePolicy(header + '## Contact\n\n<b>Write</b> to <help@example.org>.');

    expect(policy.sections[0].paragraphs[0]).toEqual([
      { text: '<b>Write</b> to ', href: null },
      { text: 'help@example.org', href: 'mailto:help@example.org' },
      { text: '.', href: null },
    ]);
  });

  it('rejects a missing update date', () => {
    expect(() => parsePolicy('# Policy\n\n## Contact\n\nText.')).toThrow(/update date/);
  });

  it('rejects duplicate section IDs that would break accessible labels', () => {
    const source = header + '## Files\n\nOne.\n\n## More <!-- #files -->\n\nTwo.';
    expect(() => parsePolicy(source)).toThrow(/unique ID/);
  });
});
