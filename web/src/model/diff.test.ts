import { expect, test } from 'vitest';
import { filesOf } from './diff';

const DIFF = `diff --git a/package.json b/package.json
index 1111111..2222222 100644
--- a/package.json
+++ b/package.json
@@ -6,3 +6,4 @@ scripts
   "scripts": {
-    "test": "node --test",
+    "test": "node --test --coverage",
+    "e2e": "playwright test",
   },
diff --git a/.npmrc b/.npmrc
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/.npmrc
@@ -0,0 +1 @@
+registry=https://example.org
`;

test('a diff splits into its files, with their added and removed counts', () => {
  expect(filesOf(DIFF).map((f) => [f.name, f.add, f.del])).toEqual([['package.json', 2, 1], ['.npmrc', 1, 0]]);
});

test('each line has its number, sign and text; a hunk line has no number', () => {
  expect(filesOf(DIFF)[0].lines).toEqual([
    { n: '', sign: '@', text: '@@ -6,3 +6,4 @@ scripts' },
    { n: '6', sign: ' ', text: '  "scripts": {' },
    { n: '7', sign: '-', text: '    "test": "node --test",' },
    { n: '7', sign: '+', text: '    "test": "node --test --coverage",' },
    { n: '8', sign: '+', text: '    "e2e": "playwright test",' },
    { n: '9', sign: ' ', text: '  },' },
  ]);
});

test('an empty diff has no files', () => {
  expect(filesOf('')).toEqual([]);
});

test('the cut note at the end stays as a line of the last file', () => {
  const files = filesOf(`${DIFF}… diff cut at 200 KB\n`);
  expect(files[1].lines.at(-1)).toEqual({ n: '', sign: ' ', text: '… diff cut at 200 KB' });
});

test('a deleted file keeps its name', () => {
  const files = filesOf('diff --git a/old.txt b/old.txt\ndeleted file mode 100644\n--- a/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n');
  expect(files.map((f) => [f.name, f.add, f.del])).toEqual([['old.txt', 0, 1]]);
});
