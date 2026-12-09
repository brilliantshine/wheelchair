'use strict';

// The planning-result limits and notice marker, shared by the agent-side card validator,
// the hub and the public projections. No imports, so any of them may require it.
const REPORT_MAX = 24 * 1024;
const SUMMARY_MAX = 300;
const NOTICE_TAG = '[planning-notice]';
const NOTICE = /^\[wc:from [^\]\r\n]+\] \[planning-notice\]/;

const isPlanningNotice = (entry) => Boolean(entry && entry.source === 'result' && (entry.planning || NOTICE.test(entry.text || '')));

module.exports = { REPORT_MAX, SUMMARY_MAX, NOTICE_TAG, isPlanningNotice };
