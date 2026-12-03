// A git diff split into its files and lines, for the setup approval (prototype: the .diff part of inboxCardH).

export type DiffLine = { n: string; sign: '+' | '-' | ' ' | '@'; text: string };
export type DiffFile = { name: string; add: number; del: number; lines: DiffLine[] };

/**
 * Splits `git diff` text into files. A line is numbered as in the new file, a removed line as in the old one.
 * @param diff the diff; the server may end it with a note that it was cut
 * @returns the files in the diff's order; none for an empty diff
 */
export function filesOf(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let inHunk = false, oldN = 0, newN = 0;
  for (const line of diff.split('\n')) {
    const head = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
    if (head) {
      file = { name: head[2], add: 0, del: 0, lines: [] };
      files.push(file);
      inHunk = false;
      continue;
    }
    if (!file) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      [oldN, newN] = [Number(hunk[1]), Number(hunk[2])];
      inHunk = true;
      file.lines.push({ n: '', sign: '@', text: line });
      continue;
    }
    if (!inHunk) continue; // the file's header
    if (line.startsWith('+')) {
      file.add++;
      file.lines.push({ n: String(newN++), sign: '+', text: line.slice(1) });
    } else if (line.startsWith('-')) {
      file.del++;
      file.lines.push({ n: String(oldN++), sign: '-', text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      file.lines.push({ n: String(newN++), sign: ' ', text: line.slice(1) });
      oldN++;
    } else if (line !== '') {
      // "\ No newline at end of file", or the server's note that it cut the diff.
      file.lines.push({ n: '', sign: ' ', text: line });
    }
  }
  return files;
}
