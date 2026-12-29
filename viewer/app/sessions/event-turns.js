'use strict';
// Failed, ready and ended turns
module.exports = { launchDiffers };


function launchDiffers(session, event) {
  return ['session_instance', 'pane_generation'].some(key => session[key] != null && event[key] != null && session[key] !== event[key]);
}
