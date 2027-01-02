'use strict';
const { LinearError } = require('./client');
const { upload, download } = require('./files');
const { find, list, request } = require('./attachments');

function fileHandle(workspace, projects, project) {
  const { id, client, signin, writes, uploadPlans } = workspace;
  const owner = signin.owner();
  const check = () => Boolean(owner && owner.workspace_id === id && !workspace.closed && !signin.signingOut
    && projects.uses(project, id) && signin.working() && signin.owner()?.person_id === owner.person_id
    && signin.owner()?.workspace_id === owner.workspace_id);
  const verify = () => { if (!check()) throw new LinearError('workspace-changed', { sent: false }); };
  const add = (operation, input) => { verify(); return writes.add(project, request(operation, owner, input)); };
  return {
    upload: input => { verify(); return upload(client, check, input, uploadPlans, { project, owner }); },
    download: input => { verify(); return download(client, check, input); },
    list: input => { verify(); return list(client, check, input); },
    async find({ issueId, assetUrl, attachmentId }) {
      verify();
      const query = (name, document, variables) => client.query(name, document, variables, { check });
      const result = await find(query, issueId, assetUrl, attachmentId);
      verify();
      return result;
    },
    publish: input => add('publishAttachment', input),
    updateReceipt: input => add('updateAttachmentReceipt', input),
    remove: input => add('removeAttachment', input),
    receipt: key => { verify(); return writes.get(project, key); }
  };
}
module.exports = { fileHandle };
