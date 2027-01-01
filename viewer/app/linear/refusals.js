'use strict';
const isRefusal = kind => ['invalid', 'not-allowed', 'not-found'].includes(kind);
function sentence({ kind, resource, name, type, team, workspace, role, parent, may_exist }) {
  let text;
  if (kind === 'parent-failed') text = `Not created, because ${parent} was not created.`;
  else if (kind === 'workspace-changed') text = `The Linear workspace changed before this finished.${may_exist === false ? '' : ' It may exist in the old workspace.'}`;
  else if (resource === 'link') text = `Linear would not open ${name}. Ask a workspace admin to give you access to it.`;
  else if (kind === 'not-allowed') {
    if (resource === 'team' || resource === 'project') {
      const plural = resource === 'team' ? 'teams' : 'projects';
      text = `Linear won't let you create ${plural}. Ask a workspace admin to create ${name} in ${workspace}, or allow you to create ${plural}.`;
    } else if (resource === 'state' || resource === 'label' && team) {
      const singular = resource === 'state' ? 'workflow state' : 'label';
      const plural = resource === 'state' ? 'workflow states' : 'labels';
      text = `Linear refused the ${singular}. Ask a workspace admin or ${team} team owner to create ${name}${resource === 'state' ? ` as a state of type ${type}` : ''}, or give you permission to create ${plural} for ${team}.`;
    } else text = `Linear refused ${name}. Ask a workspace admin to give you permission to create ${resource === 'issue' ? 'issues' : 'labels'}.`;
    if (resource === 'team' || resource === 'issue') text += ` If ${workspace} is on Linear's free plan, it may also have reached its limit of ${resource === 'team' ? '2 teams' : '250 active issues'}.`;
  } else text = `Linear refused ${name}. If ${workspace} is on Linear's free plan, it may have reached the limit of 250 active issues or 2 teams.`;
  if (role === 'guest' && !['parent-failed', 'workspace-changed'].includes(kind)) text += ' You are a guest in this workspace.';
  return text;
}
module.exports = { sentence, isRefusal };
