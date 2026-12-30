'use strict';
  // key (the address), title, the phone list's line, the line under the title, and the blocks it holds in order.
window.WC_SETTINGS_CATEGORIES = [
    { key: 'you', title: 'You', line: 'Your name, writing style, diagrams and background', lede: 'Your name and preferences for how the app looks and communicates.', note: true, blocks: ['name', 'writing', 'diagrams', 'enter', 'voice', 'theme', 'background', 'help'] },
    { key: 'providers', title: 'AI providers', line: 'Harnesses and accounts', lede: 'The agent programs wheelchair runs and the logins they use.', blocks: ['harnesses', 'accounts'] },
    { key: 'usage', title: 'Usage and balancing', line: 'Usage and reserves', lede: 'What is left this week, and how agents share it.', blocks: ['usage', 'balancing', 'compaction'] },
    { key: 'models', title: 'Models', line: 'Agents, provider ladders, tiers and escalation', lede: 'Who runs what.', note: true, blocks: ['agents', 'ladders', 'tiers', 'escalation', 'assistants'] },
    { key: 'leads', title: 'Assistant and project leads', line: 'Personal assistant and project leads', lede: 'Turn on the assistants you can talk to across your work.', note: true, blocks: ['conversations'] },
    { key: 'threads', title: 'Threads', line: 'Display, merging and folders', lede: 'Display, merging and folders for your threads.', note: true, blocks: ['thread-view', 'lead-names'] },
    { key: 'behavior', title: 'Agent behavior', line: 'Behavior templates and lessons learned', lede: 'How agents work, and what they have learned.', blocks: ['templates'] },
    { key: 'shared-tools', title: 'Shared tools', line: 'The project that holds tools for all your projects', lede: 'Choose the project that holds tools shared across your projects.', blocks: ['shared-tools'] },
    { key: 'linear', title: 'Linear', line: 'Connect your Linear workspace', lede: 'Connect wheelchair to your Linear workspace.', blocks: ['linear'] },
    { key: 'updates', title: 'Updates', line: 'Auto-update, release channel and manual updates', lede: 'Keep wheelchair up to date on the hub machine.', note: true, blocks: ['updates'] },
  ];
  // Old addresses open the category that now holds what they named.
window.WC_SETTINGS_ALIASES = { harnesses: 'providers', accounts: 'providers', writing: 'you', background: 'you', templates: 'behavior' };
