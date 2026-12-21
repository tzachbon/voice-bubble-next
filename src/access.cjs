'use strict';
function canRecord(wc, url, active, source, request) {
  return (
    active === true &&
    source === wc &&
    wc.mainFrame.url === url &&
    request.requestingUrl === url &&
    request.isMainFrame === true &&
    request.permission === 'media' &&
    request.mediaTypes?.length === 1 &&
    request.mediaTypes[0] === 'audio'
  );
}
module.exports = { canRecord };
