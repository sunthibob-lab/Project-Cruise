/**
 * Hand a file to the player. On a normal site that is a download. As a claude.ai artifact the page may not start
 * downloads itself and asks the viewer through the page's `downloads` capability.
 */
const hosted = typeof window !== 'undefined' && window.claude?.use ? window.claude.use('downloads').catch(() => null) : null;

/** Resolves to '' when the file was handed over, else to a sentence about what went wrong. */
export async function saveFile(name, blob) {
  if (hosted) {
    const downloads = await hosted;
    if (!downloads) return 'This page is not allowed to save files here';
    try { await downloads.save({ filename: name, data: blob }); } catch { return 'The clip was not saved. You can try again'; }
    return '';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return '';
}
