'use strict';

// The text one USER_INPUT row recorded. The closing tag is the last one, so input that
// itself contains the tag is never cut short into a match for something shorter.
function userInputText(content) {
  if (typeof content !== 'string') return null;
  if (!content.startsWith('<USER_REQUEST>')) return content;
  const end = content.lastIndexOf('</USER_REQUEST>');
  if (end < 0) return null;
  // Antigravity can append metadata followed by a settings-change block.
  // Refuse an incomplete envelope or an arbitrary suffix as input evidence.
  let suffix = content.slice(end + '</USER_REQUEST>'.length).trim();
  while (suffix) {
    const tag = /^<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>/.exec(suffix);
    if (!tag) return null;
    const closing = '</' + tag[1] + '>';
    const at = suffix.indexOf(closing, tag[0].length);
    if (at < 0) return null;
    suffix = suffix.slice(at + closing.length).trimStart();
  }
  return content.slice('<USER_REQUEST>'.length, end);
}

module.exports = { userInputText };
