import assert from 'node:assert/strict';
import {
  buildGitPatchBundle,
  buildPatchExportBundle,
  buildUnifiedDiff,
  sanitizeAdminCss,
  sanitizeSiteCodePatch,
  sanitizeSiteFilePath,
  SITE_FILE_MAP,
} from './siteCodeStudio.ts';

// 1. sanitizeAdminCss blocks dangerous tokens
const unsafeCss = '<style>body{color:red}@import url(https://evil.test/x.css);div{width:expression(alert(1))}</style>';
const safeCss = sanitizeAdminCss(unsafeCss);
assert.ok(!safeCss.includes('<style>'), 'strips style tags');
assert.ok(!safeCss.toLowerCase().includes('@import url'), 'blocks @import');
assert.ok(!safeCss.toLowerCase().includes('expression('), 'blocks expression(');

// 2. sanitizeSiteFilePath blocks traversal
assert.equal(sanitizeSiteFilePath('../../etc/passwd'), 'etc/passwd');
assert.equal(sanitizeSiteFilePath('/src\\components/ChatPanel.tsx'), 'src/components/ChatPanel.tsx');

// 3. sanitizeSiteCodePatch validates operation and language
const patch = sanitizeSiteCodePatch({
  filePath: 'src/lib/groupRooms.ts',
  operation: 'add',
  title: 'إضافة مساعدات الغرف',
  code: 'export const x = 1;\nexport const y = 2;',
});
assert.ok(patch);
assert.equal(patch.language, 'ts');
assert.equal(patch.operation, 'add');

// 4. buildUnifiedDiff creates valid diff headers and +/- markers
const diffAdd = buildUnifiedDiff(patch);
assert.ok(diffAdd.includes('--- /dev/null'));
assert.ok(diffAdd.includes('+++ b/src/lib/groupRooms.ts'));
assert.ok(diffAdd.includes('+export const x = 1;'));

const diffRemove = buildUnifiedDiff({ ...patch, operation: 'remove' });
assert.ok(diffRemove.includes('--- a/src/lib/groupRooms.ts'));
assert.ok(diffRemove.includes('+++ /dev/null'));
assert.ok(diffRemove.includes('-export const x = 1;'));

// 5. buildGitPatchBundle & buildPatchExportBundle include entries
const gitBundle = buildGitPatchBundle([patch], 'body { color: #fff; }');
assert.ok(gitBundle.includes('diff --git a/src/lib/groupRooms.ts b/src/lib/groupRooms.ts'));
assert.ok(gitBundle.includes('admin-live-overrides.css'));

const mdBundle = buildPatchExportBundle([patch], 'body { color: #fff; }');
assert.ok(mdBundle.includes('src/lib/groupRooms.ts'));

// 6. SITE_FILE_MAP includes newly added modules
const paths = new Set(SITE_FILE_MAP.map((f) => f.path));
assert.ok(paths.has('src/components/admin/AdminUsersSection.tsx'));
assert.ok(paths.has('src/components/group/GroupRoomsPanel.tsx'));
assert.ok(paths.has('src/lib/groupRooms.ts'));
assert.ok(paths.has('src/lib/accessories.ts'));

console.log('siteCodeStudio tests: ALL 6 PASSED');
