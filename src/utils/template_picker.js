/**
 * Read-only picker presentation. Metadata is authored text, not a fit score.
 * Never expand variables, fetch context or generate a purpose from a filename.
 */
export function get_template_picker_purpose(item) {
  const metadata = item?.metadata || {};
  for (const [label, value] of [
    ['Purpose', metadata.description],
    ['Purpose', item?.data?.description],
    ['Template instructions', metadata.prompt],
  ]) {
    if (typeof value === 'string' && value.trim()) {
      return { label, text: value.replace(/\s+/g, ' ').trim(), provided: true };
    }
  }
  return { label: '', text: 'No description. View structure to check fit.', provided: false };
}

/**
 * Extract a bounded literal outline, or a literal excerpt for heading-free
 * templates. Fenced examples and YAML are not structure. This is a preview,
 * never the request builder or a Markdown renderer.
 *
 * @param {string|null} markdown
 * @returns {{ text: string, status: string, kind: string }}
 */
export function get_template_picker_structure(markdown) {
  if (typeof markdown !== 'string') {
    return { text: '', status: 'Content unavailable. Restore the source and retry.', kind: 'unavailable' };
  }
  const bounded = markdown.length > 64000;
  const body = markdown.slice(0, 64000).replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
  if (!body.trim()) return { text: '', status: 'This template is empty. Add structure to its source and retry.', kind: 'empty' };
  const headings = [];
  let fence = null;
  let previous = '';
  let in_comment = false;
  for (const raw_line of body.split(/\r?\n/)) {
    // Do not let a commented heading advertise structure that is not visible.
    let line = raw_line;
    if (in_comment) {
      if (!line.includes('-->')) continue;
      line = line.slice(line.indexOf('-->') + 3);
      in_comment = false;
    }
    line = line.replace(/<!--[\s\S]*?-->/g, '');
    if (line.includes('<!--')) { in_comment = true; line = line.slice(0, line.indexOf('<!--')); }
    if (fence) {
      if (new RegExp(`^ {0,3}${fence.character}{${fence.length},}[ \\t]*$`).test(line)) fence = null;
      previous = '';
      continue;
    }
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (opening) {
      fence = { character: opening[1][0], length: opening[1].length };
      previous = '';
      continue;
    }
    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (heading) headings.push(`${heading[1]} ${heading[2]}`);
    else if (previous && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) {
      headings.push(`${line.trim()[0] === '=' ? '#' : '##'} ${previous}`);
    }
    previous = !heading && line.trim() && !/^(?: {4}|\t|\s*[-*+]\s|\s*\d+\.\s|\s*>)/.test(line) ? line.trim() : '';
  }
  if (headings.length) {
    const shown = headings.slice(0, 12).map((heading) => heading.length > 160 ? `${heading.slice(0, 159)}...` : heading);
    const limited = bounded ? ' Scanned the first 64,000 characters only.' : '';
    return {
      text: shown.join('\n'),
      status: `${headings.length} heading${headings.length === 1 ? '' : 's'}${headings.length > shown.length ? `; showing the first ${shown.length}` : ''}.${limited} Outline only; nothing selected by inspecting.`,
      kind: 'outline',
    };
  }
  const lines = body.split(/\r?\n/).slice(0, 12).join('\n');
  const excerpt = lines.slice(0, 900);
  return {
    text: excerpt,
    status: `No headings${bounded ? ' in the first 64,000 characters' : ''}. ${excerpt.length < body.length ? 'Partial literal excerpt' : 'Literal template text'}; nothing selected by inspecting.`,
    kind: 'excerpt',
  };
}
