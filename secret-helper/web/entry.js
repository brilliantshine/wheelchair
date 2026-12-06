'use strict';

(() => {
  const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const MAX_SECRET_BYTES = 8192;

  // Auth token and active review/attempt state live strictly in JS memory.
  let authToken = null;
  let currentReview = null;
  let lastSubmittedCode = '';
  let pendingAttempt = null;
  let lastOverview = null;

  const $ = (id) => document.getElementById(id);

  const trustOriginLabel = $('trust-origin-label');
  const signinPill = $('signin-pill');
  const signoutBtn = $('signout-btn');
  const pageContext = $('page-context');
  const globalBanner = $('global-banner');

  const signinSection = $('signin-section');
  const signinForm = $('signin-form');
  const ownerCredInput = $('owner-credential');
  const toggleOwnerCredBtn = $('toggle-owner-cred');
  const signinError = $('signin-error');

  const workspace = $('workspace');
  const entryStage = $('entry-stage');
  const overviewSignoutBtn = $('overview-signout-btn');
  const codeForm = $('code-form');
  const codeEntryWrap = $('code-entry-wrap');
  const codeLockedWrap = $('code-locked-wrap');
  const codeInput = $('code-input');
  const codeDisplay = $('code-display');
  const codeChangeBtn = $('code-change-btn');
  const requestExpiry = $('request-expiry');
  const reviewError = $('review-error');

  const destDetails = $('dest-details');
  const destTool = $('dest-tool');
  const destOrigin = $('dest-origin');
  const destMachine = $('dest-machine');
  const destKeyName = $('dest-key-name');
  const destOpsLabel = $('dest-ops-label');
  const destOpsList = $('dest-ops-list');
  const lifecycleNote = $('lifecycle-note');

  const secretForm = $('secret-form');
  const secretInput = $('secret-input');
  const secretToggleBtn = $('secret-toggle-btn');
  const secretClearBtn = $('secret-clear-btn');
  const secretCancelBtn = $('secret-cancel-btn');
  const secretError = $('secret-error');

  const receiptCard = $('receipt-card');
  const receiptStatusPill = $('receipt-status-pill');
  const receiptSummary = $('receipt-summary');
  const receiptMeta = $('receipt-meta');
  const receiptRecoveryActions = $('receipt-recovery-actions');
  const checkReceiptBtn = $('check-receipt-btn');

  const mobileActiveStrip = $('mobile-active-strip');
  const mobileActiveTitle = $('mobile-active-title');
  const mobileActiveMeta = $('mobile-active-meta');
  const mobileActiveRemove = $('mobile-active-remove');

  const proposalsPanel = $('proposals-panel');
  const proposalsCount = $('proposals-count');
  const proposalsList = $('proposals-list');
  const toolsList = $('tools-list');
  const receiptsList = $('receipts-list');
  const refreshOverviewBtn = $('refresh-overview-btn');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function show(node) { node.classList.remove('hidden'); }
  function hide(node) { node.classList.add('hidden'); }

  function setBanner(message, kind) {
    if (!message) {
      globalBanner.textContent = '';
      globalBanner.className = 'banner hidden';
      return;
    }
    globalBanner.textContent = String(message);
    globalBanner.className = 'banner' + (kind === 'error' ? ' is-error' : kind === 'good' ? ' is-good' : '');
  }

  function setInlineError(node, message) {
    if (!message) {
      node.textContent = '';
      hide(node);
      return;
    }
    node.textContent = String(message);
    show(node);
  }

  function clearSecretField() {
    secretInput.value = '';
    secretInput.type = 'password';
    secretToggleBtn.textContent = 'Show';
    setInlineError(secretError, '');
  }

  function clearSensitiveInputs() {
    clearSecretField();
    ownerCredInput.value = '';
    ownerCredInput.type = 'password';
    toggleOwnerCredBtn.textContent = 'Show';
  }

  function validateHeaderSafeSecret(raw) {
    if (typeof raw !== 'string' || raw.length === 0) {
      return 'Paste a secret value before submitting.';
    }
    if (new TextEncoder().encode(raw).length > MAX_SECRET_BYTES) {
      return 'Secret value exceeds the maximum allowed size.';
    }
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) {
        return 'Secret value contains unsupported control characters or line breaks.';
      }
    }
    return null;
  }

  function formatOriginHostPort(origin) {
    if (!origin) return 'unknown';
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname;
      const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
      return host ? `${host}:${port}` : String(origin);
    } catch {
      return String(origin);
    }
  }

  function formatCredentialBinding(cred) {
    if (!cred || typeof cred !== 'object') return 'unspecified';
    if (cred.type === 'bearer') return 'Authorization: Bearer';
    if (cred.type === 'header') return cred.name ? String(cred.name) : 'Custom header';
    return String(cred.type || 'unspecified');
  }

  function formatDurationRemaining(expiresAt) {
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return '';
    const diffMs = expiresAt - Date.now();
    if (diffMs <= 0) return 'expired';
    const totalMins = Math.ceil(diffMs / 60000);
    if (totalMins < 60) return `${totalMins}m left`;
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  }

  function formatTimestamp(ts) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return 'unknown';
    try {
      return new Date(ts).toLocaleString();
    } catch {
      return String(ts);
    }
  }

  async function apiPost(endpoint, payload, { requireAuth = true } = {}) {
    const url = new URL(`/api/${endpoint}`, window.location.origin).toString();
    const headers = { 'Content-Type': 'application/json' };
    if (requireAuth) {
      if (!authToken) {
        throw new Error('Owner sign-in required.');
      }
      headers.Authorization = `Bearer ${authToken}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {}),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      throw new Error(`Invalid response from broker (${res.status}).`);
    }

    if (res.status === 401 && requireAuth) {
      handleSessionExpired();
      throw new Error((data && data.error) || 'Owner session expired. Sign in again.');
    }

    if (!res.ok || !data || data.ok === false) {
      const errMsg = (data && data.error) || `Request failed (${res.status}).`;
      const err = new Error(errMsg);
      err.response = data;
      err.status = res.status;
      throw err;
    }

    return data;
  }

  function handleSessionExpired() {
    authToken = null;
    currentReview = null;
    lastSubmittedCode = '';
    pendingAttempt = null;
    lastOverview = null;
    clearSensitiveInputs();
    codeInput.value = '';
    resetReviewView();
    hide(receiptCard);
    hide(mobileActiveStrip);
    entryStage.classList.remove('has-mobile-strip');
    hide(workspace);
    hide(signoutBtn);
    show(signinSection);
    signinPill.textContent = 'Not signed in';
    signinPill.className = 'signin-pill is-signed-out';
    pageContext.textContent = 'Sign in on this origin before entering a request code.';
  }

  function renderOperationsList(container, operations, requestedOpId, { compactSingle = false } = {}) {
    container.textContent = '';
    const ops = Array.isArray(operations) ? operations : [];
    if (ops.length === 0) {
      container.appendChild(el('p', 'empty-note', 'No operations declared.'));
      return;
    }

    const isSingleCompact = compactSingle && ops.length === 1;
    for (const op of ops) {
      const method = String(op.method || 'GET').toUpperCase();
      const isWrite = WRITE_METHODS.has(method);
      const isRequested = Boolean(requestedOpId && op.id === requestedOpId);

      const item = el(
        'div',
        'op-item'
          + (isSingleCompact ? ' is-compact' : '')
          + (isWrite ? ' is-write' : '')
          + (isRequested ? ' is-requested' : ''),
      );
      const head = el('div', 'op-head');
      head.appendChild(el('span', 'op-method' + (isWrite ? ' is-write' : ''), method));
      head.appendChild(el('span', '', `${op.path || '/'} (${op.id || 'unnamed'})`));
      if (isWrite) {
        head.appendChild(el('span', 'op-badge', 'Write'));
      }
      if (isRequested && !isSingleCompact) {
        head.appendChild(el('span', 'op-badge', 'Requested operation'));
      }
      item.appendChild(head);

      const details = document.createElement('details');
      details.className = 'op-details';
      details.appendChild(el('summary', '', 'Operation details'));
      const schemaText = JSON.stringify({
        id: op.id,
        method,
        path: op.path,
        arguments: op.arguments || {},
        response: op.response || [],
      }, null, 2);
      details.appendChild(el('pre', 'op-schema', schemaText));
      item.appendChild(details);

      container.appendChild(item);
    }
  }

  function resetReviewView() {
    currentReview = null;
    lastSubmittedCode = '';
    clearSecretField();
    hide(secretForm);
    hide(destDetails);
    hide(requestExpiry);
    hide(codeLockedWrap);
    show(codeEntryWrap);
    setInlineError(reviewError, '');
  }

  function renderReview(data, typedCode) {
    currentReview = data;
    const req = data.request || {};
    const tool = data.tool || {};
    const ops = Array.isArray(tool.operations) ? tool.operations : [];

    const displayCode = (typedCode || lastSubmittedCode || codeInput.value || '').trim().toUpperCase();
    lastSubmittedCode = displayCode;
    codeDisplay.textContent = displayCode;
    hide(codeEntryWrap);
    show(codeLockedWrap);

    if (typeof req.deadline === 'number' && Number.isFinite(req.deadline)) {
      const rem = formatDurationRemaining(req.deadline);
      requestExpiry.textContent = rem === 'expired'
        ? 'Expired (1h limit)'
        : `${rem} (1h limit)`;
      show(requestExpiry);
    } else {
      hide(requestExpiry);
    }

    if (req.why) {
      pageContext.textContent = `${req.why} · ${data.machine || 'machine'}`;
    }

    destTool.textContent = tool.label || tool.tool_id || 'unknown';
    destOrigin.textContent = formatOriginHostPort(tool.origin);
    destMachine.textContent = data.machine || 'unknown';
    destKeyName.textContent = formatCredentialBinding(tool.credential);
    destOpsLabel.textContent = ops.length === 1 ? 'Allowed operation' : `Allowed operations (${ops.length})`;

    const requestedOpId = req.operation_id || null;
    renderOperationsList(destOpsList, ops, requestedOpId, { compactSingle: true });
    show(destDetails);

    // Validate triggering operation ID against the approved tool revision.
    if (requestedOpId && !ops.some((op) => op && op.id === requestedOpId)) {
      hide(secretForm);
      setInlineError(
        reviewError,
        `Requested operation "${requestedOpId}" is not in the approved tool revision. List definitions again and request a new code.`,
      );
      return;
    }

    setInlineError(reviewError, '');
    lifecycleNote.textContent = '';
    if (data.grant_id) {
      lifecycleNote.className = 'lifecycle-note is-warn';
      lifecycleNote.appendChild(document.createTextNode(
        'Replaces current active key. Key stays for up to ',
      ));
    } else {
      lifecycleNote.className = 'lifecycle-note';
      lifecycleNote.appendChild(document.createTextNode('Supplied key stays available for up to '));
    }
    lifecycleNote.appendChild(el('strong', '', '8 hours'));
    lifecycleNote.appendChild(document.createTextNode(', and clears on '));
    lifecycleNote.appendChild(el('strong', '', 'service restart or removal'));
    lifecycleNote.appendChild(document.createTextNode('. Status only returns to the thread.'));

    clearSecretField();
    hide(receiptCard);
    show(secretForm);

    if (lastOverview) {
      updateMobileActiveStrip(lastOverview);
    }
  }

  function renderReceipt(receipt, { unconfirmed = false } = {}) {
    show(receiptCard);
    receiptMeta.textContent = '';

    if (unconfirmed) {
      receiptStatusPill.textContent = 'Status unconfirmed';
      receiptStatusPill.className = 'signin-pill is-warn';
      receiptSummary.textContent = 'The submission response was lost. Check the broker for the attempt outcome without resending the key.';
      show(receiptRecoveryActions);
    } else {
      hide(receiptRecoveryActions);
      const status = String(receipt.status || 'unknown');
      const isSupplied = status === 'supplied';
      receiptStatusPill.textContent = status;
      receiptStatusPill.className = 'signin-pill' + (isSupplied ? '' : ' is-bad');
      receiptSummary.textContent = isSupplied
        ? 'Key stored in broker memory. Status only returned to the thread.'
        : `Submission ended with status: ${status}.`;

      const fields = [
        ['Tool', receipt.tool_label || receipt.tool_id || 'unknown'],
        ['Request', receipt.why || '—'],
        ['Submitted', formatTimestamp(receipt.submitted_at)],
        [
          'Grant availability',
          receipt.grant_active
            ? `Active (${formatDurationRemaining(receipt.grant_expires_at) || 'active'})`
            : 'Inactive / historical',
        ],
      ];
      for (const [label, value] of fields) {
        const cell = el('div', 'dest-row');
        cell.appendChild(el('span', 'dest-label', label));
        cell.appendChild(el('span', 'dest-val', value));
        receiptMeta.appendChild(cell);
      }
    }
  }

  function updateMobileActiveStrip(data) {
    const tools = Array.isArray(data && data.tools) ? data.tools : [];
    const activeTools = tools.filter((t) => t && t.active_grant && t.active_grant.grant_id);
    if (activeTools.length === 0) {
      hide(mobileActiveStrip);
      entryStage.classList.remove('has-mobile-strip');
      mobileActiveRemove.onclick = null;
      return;
    }

    const reviewedToolId = currentReview && currentReview.tool ? currentReview.tool.tool_id : null;
    const chosen = activeTools.find((t) => t.tool_id === reviewedToolId) || activeTools[0];
    const grant = chosen.active_grant;
    const rem = formatDurationRemaining(grant.expires_at);

    mobileActiveTitle.textContent = `Active key: ${chosen.label || 'tool'}`;
    mobileActiveMeta.textContent = `${formatOriginHostPort(chosen.origin)} · ${rem || 'active'} or on restart`;
    mobileActiveRemove.onclick = () => handleRemoveGrant(chosen.tool_id, grant.grant_id);
    entryStage.classList.add('has-mobile-strip');
    show(mobileActiveStrip);
  }

  function renderOverview(data) {
    lastOverview = data;
    if (data.machine) {
      trustOriginLabel.textContent = `${data.machine} · trusted bookmark`;
    }

    const proposals = Array.isArray(data.proposals) ? data.proposals : [];
    const tools = Array.isArray(data.tools) ? data.tools : [];
    const receipts = Array.isArray(data.receipts) ? data.receipts : [];

    updateMobileActiveStrip(data);

    // Proposals
    proposalsList.textContent = '';
    show(proposalsPanel);
    if (proposals.length === 0) {
      proposalsPanel.classList.remove('warn');
      proposalsCount.textContent = '0 pending';
      proposalsList.appendChild(el('p', 'empty-note', 'No pending tool proposals.'));
    } else {
      proposalsPanel.classList.add('warn');
      proposalsCount.textContent = `${proposals.length} pending`;
      for (const prop of proposals) {
        const card = el('div', 'row-card');
        const top = el('div', 'row-card-top');
        const titleWrap = el('div');
        titleWrap.appendChild(el('div', 'row-title', prop.label || 'Tool proposal'));
        titleWrap.appendChild(el('div', 'row-meta', `${formatOriginHostPort(prop.origin)} · ${formatCredentialBinding(prop.credential)}`));
        top.appendChild(titleWrap);
        top.appendChild(el('span', 'dim-tag', prop.base_revision ? 'Update' : 'New'));
        card.appendChild(top);

        const opsWrap = el('div', 'ops-list');
        renderOperationsList(opsWrap, prop.operations, null);
        card.appendChild(opsWrap);

        const actions = el('div', 'alt-actions');
        const approveBtn = el('button', 'btn primary', 'Approve destination');
        approveBtn.type = 'button';
        approveBtn.addEventListener('click', () => handleProposalAction('approve', prop.proposal_id));
        const rejectBtn = el('button', 'btn', 'Reject');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', () => handleProposalAction('reject', prop.proposal_id));
        actions.appendChild(approveBtn);
        actions.appendChild(rejectBtn);
        card.appendChild(actions);

        proposalsList.appendChild(card);
      }
    }

    // Tools & Active Keys
    toolsList.textContent = '';
    if (tools.length === 0) {
      toolsList.appendChild(el('p', 'empty-note', 'No approved tools or active keys.'));
    } else {
      for (const tool of tools) {
        const card = el('div', 'row-card');
        const top = el('div', 'row-card-top');
        const info = el('div');
        info.appendChild(el('div', 'row-title', tool.label || 'Approved tool'));
        info.appendChild(el('div', 'row-meta', formatOriginHostPort(tool.origin)));

        const activeGrant = tool.active_grant && tool.active_grant.grant_id ? tool.active_grant : null;
        if (activeGrant) {
          const rem = formatDurationRemaining(activeGrant.expires_at);
          info.appendChild(el('div', 'row-sub', `Active key · ${rem || 'active'} or on restart`));
        } else if (tool.enabled) {
          info.appendChild(el('div', 'row-sub', 'Approved · no active key'));
        } else {
          info.appendChild(el('div', 'row-sub', 'Disabled'));
        }
        top.appendChild(info);

        const actions = el('div', 'alt-actions');
        if (activeGrant) {
          const removeBtn = el('button', 'btn danger', 'Remove key');
          removeBtn.type = 'button';
          removeBtn.addEventListener('click', () => handleRemoveGrant(tool.tool_id, activeGrant.grant_id));
          actions.appendChild(removeBtn);
        }
        if (tool.enabled === true) {
          const disableBtn = el('button', 'btn', 'Disable');
          disableBtn.type = 'button';
          disableBtn.addEventListener('click', () => handleDisableTool(tool.tool_id, tool.revision));
          actions.appendChild(disableBtn);
        }
        card.appendChild(top);
        if (actions.childNodes.length > 0) {
          card.appendChild(actions);
        }
        toolsList.appendChild(card);
      }
    }

    // Recent Submissions
    receiptsList.textContent = '';
    if (receipts.length === 0) {
      receiptsList.appendChild(el('p', 'empty-note', 'No recent submissions recorded.'));
    } else {
      for (const rec of receipts) {
        const card = el('div', 'row-card');
        const top = el('div', 'row-card-top');
        const info = el('div');
        info.appendChild(el('div', 'row-title', rec.tool_label || rec.tool_id || 'Tool'));
        info.appendChild(el('div', 'row-sub', rec.why || 'No description'));
        info.appendChild(el('div', 'row-meta', `${formatTimestamp(rec.submitted_at)} · ${rec.status || 'unknown'}`));
        top.appendChild(info);

        const pill = el(
          'span',
          'signin-pill' + (rec.grant_active ? '' : ' is-signed-out'),
          rec.grant_active ? 'Active grant' : 'Historical only',
        );
        top.appendChild(pill);
        card.appendChild(top);
        receiptsList.appendChild(card);
      }
    }
  }

  async function loadOverview() {
    const data = await apiPost('overview', {});
    renderOverview(data);
    return data;
  }

  async function handleProposalAction(action, proposalId) {
    setBanner('', '');
    try {
      const response = await apiPost(action, { proposal_id: proposalId });
      if (action === 'approve' && currentReview && response.tool?.tool_id === currentReview.tool.tool_id) resetReviewView();
      setBanner(action === 'approve' ? 'Tool proposal approved.' : 'Tool proposal rejected.', 'good');
    } catch (err) {
      setBanner(err.message, 'error');
    }
    try {
      await loadOverview();
    } catch {
      // Ignore secondary refresh error if session expired.
    }
  }

  async function handleRemoveGrant(toolId, grantId) {
    setBanner('', '');
    try {
      await apiPost('remove', { tool_id: toolId, grant_id: grantId });
      if (currentReview?.tool?.tool_id === toolId && !secretForm.hidden) resetReviewView();
      setBanner('Active key removed from memory.', 'good');
    } catch (err) {
      setBanner(err.message, 'error');
    }
    try {
      await loadOverview();
    } catch {
      // Ignore secondary refresh error.
    }
  }

  async function handleDisableTool(toolId, revision) {
    setBanner('', '');
    try {
      await apiPost('disable', { tool_id: toolId, revision });
      if (currentReview?.tool?.tool_id === toolId && !secretForm.hidden) resetReviewView();
      setBanner('Tool revision disabled.', 'good');
    } catch (err) {
      setBanner(err.message, 'error');
    }
    try {
      await loadOverview();
    } catch {
      // Ignore secondary refresh error.
    }
  }

  // Event listeners
  toggleOwnerCredBtn.addEventListener('click', () => {
    const showing = ownerCredInput.type === 'text';
    ownerCredInput.type = showing ? 'password' : 'text';
    toggleOwnerCredBtn.textContent = showing ? 'Show' : 'Hide';
  });

  signinForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setInlineError(signinError, '');
    setBanner('', '');
    const credential = ownerCredInput.value;
    ownerCredInput.value = '';
    ownerCredInput.type = 'password';
    toggleOwnerCredBtn.textContent = 'Show';

    if (!credential) {
      setInlineError(signinError, 'Enter the owner credential.');
      return;
    }

    try {
      const res = await apiPost('login', { credential }, { requireAuth: false });
      authToken = res.token;
      hide(signinSection);
      show(workspace);
      show(signoutBtn);
      signinPill.textContent = 'Owner signed in';
      signinPill.className = 'signin-pill';
      pageContext.textContent = 'Enter a request code or review pending tool approvals.';
      await loadOverview();
    } catch (err) {
      setInlineError(signinError, err.message);
    }
  });

  signoutBtn.addEventListener('click', () => {
    setBanner('', '');
    handleSessionExpired();
  });

  overviewSignoutBtn.addEventListener('click', () => {
    setBanner('', '');
    handleSessionExpired();
  });

  codeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setBanner('', '');
    setInlineError(reviewError, '');
    const code = codeInput.value.trim();
    if (!code) {
      setInlineError(reviewError, 'Enter a request code.');
      return;
    }

    try {
      const data = await apiPost('review', { code });
      renderReview(data, code);
    } catch (err) {
      hide(secretForm);
      hide(destDetails);
      hide(requestExpiry);
      setInlineError(reviewError, err.message);
    }
  });

  codeChangeBtn.addEventListener('click', () => {
    resetReviewView();
    codeInput.focus();
  });

  secretToggleBtn.addEventListener('click', () => {
    const showing = secretInput.type === 'text';
    secretInput.type = showing ? 'password' : 'text';
    secretToggleBtn.textContent = showing ? 'Show' : 'Hide';
  });

  secretClearBtn.addEventListener('click', () => {
    clearSecretField();
    secretInput.focus();
  });

  secretCancelBtn.addEventListener('click', () => {
    clearSecretField();
    resetReviewView();
  });

  secretForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setBanner('', '');
    setInlineError(secretError, '');

    if (!currentReview || !currentReview.attempt_id) {
      setInlineError(secretError, 'Review a valid request code before submitting.');
      return;
    }

    const key = secretInput.value;
    const validationError = validateHeaderSafeSecret(key);
    if (validationError) {
      setInlineError(secretError, validationError);
      return;
    }

    // Clear and close the form before sending so this attempt has one paste.
    const attemptId = currentReview.attempt_id;
    pendingAttempt = {
      attempt_id: attemptId,
      tool_label: currentReview.tool ? currentReview.tool.label : '',
      why: currentReview.request ? currentReview.request.why : '',
    };
    clearSecretField();
    hide(secretForm);

    try {
      const res = await apiPost('submit', { attempt_id: attemptId, key });
      const receipt = res.receipt || res;
      renderReceipt(receipt, { unconfirmed: false });
      await loadOverview().catch(() => {});
    } catch (err) {
      if (err.response && err.response.ok === false) {
        // Definitive broker refusal/stale error: do not retry submission.
        setInlineError(reviewError, err.message);
        try {
          await loadOverview();
        } catch {
          // Ignore refresh error.
        }
      } else {
        // Network or lost response: hide paste form and allow status lookup only.
        renderReceipt(pendingAttempt, { unconfirmed: true });
      }
    }
  });

  checkReceiptBtn.addEventListener('click', async () => {
    if (!pendingAttempt || !pendingAttempt.attempt_id) return;
    setBanner('', '');
    try {
      const res = await apiPost('receipt', { attempt_id: pendingAttempt.attempt_id });
      const receipt = res.receipt || res;
      renderReceipt(receipt, { unconfirmed: false });
      await loadOverview().catch(() => {});
    } catch (err) {
      setBanner(err.message, 'error');
    }
  });

  refreshOverviewBtn.addEventListener('click', async () => {
    setBanner('', '');
    try {
      await loadOverview();
    } catch (err) {
      setBanner(err.message, 'error');
    }
  });

  window.addEventListener('pagehide', clearSensitiveInputs);
  window.addEventListener('beforeunload', clearSensitiveInputs);
})();
