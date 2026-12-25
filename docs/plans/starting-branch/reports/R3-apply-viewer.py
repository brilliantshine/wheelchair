# Part of R3-apply.py, which runs this with `replace` defined.
REAL = 'viewer/test/helpers/real-machine.js'
BUILD = """  git('init', '--bare', '--initial-branch=main', origin);
  git('init', '--initial-branch=main', project);
  git('-C', project, 'config', 'user.name', 'Integration test');
  git('-C', project, 'config', 'user.email', 'integration@example.test');
  await fs.writeFile(path.join(project, 'README'), 'test\\n');
  git('-C', project, 'add', 'README');
  git('-C', project, 'commit', '-m', 'initial');
  git('-C', project, 'remote', 'add', 'origin', origin);
  git('-C', project, 'push', '-u', 'origin', 'main');
"""
# The old lines go first, so the template's copy of them is the only one left.
replace(REAL,
        """  await Promise.all([state, hubState, bin, home, project].map(dir => fs.mkdir(dir, { recursive: true })));
  const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });
""" + BUILD,
        """  await Promise.all([state, hubState, bin, home].map(dir => fs.mkdir(dir, { recursive: true })));
  const source = await (template ||= buildTemplate());
  await Promise.all([['project', project], ['origin.git', origin]].map(([name, target]) => fs.cp(path.join(source, name), target, { recursive: true })));
  git('-C', project, 'remote', 'set-url', 'origin', origin);
  // The copied files are new to the index.
  git('-C', project, 'update-index', '--refresh');
""")
replace(REAL,
        """async function setupRealMachine(""",
        """const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });

// The project and its origin, built once per process and copied for each machine.
let template;
async function buildTemplate() {
  const root = await makeDir('real-machine-template-');
  const project = path.join(root, 'project');
  const origin = path.join(root, 'origin.git');
""" + BUILD + """  return root;
}

async function setupRealMachine(""")

replace('viewer/test/app-new-thread.spec.js',
        """  await expect(page.locator('.branch-count')).toHaveText('Showing 5 of 6 branches · Search to find more');
""",
        """  await expect(page.locator('.branch-count')).toHaveText('Showing 5 of 6 branches · Search to find more');
  // Only the selected row has a mark, and other names start where it does.
  await expect(page.locator('.branch-mark')).toHaveCount(1);
  await expect(startFrom(page).locator('svg.branch-chevron')).toHaveCount(1);
  const mark = await branchOptions(page).first().locator('svg.branch-check').boundingBox();
  const other = await branchOptions(page).nth(1).locator('.branch-name').boundingBox();
  expect(other.x).toBeCloseTo(mark.x, 0);
""")

replace('viewer/test/app-repo-law.spec.js',
        """  await open(page, ALPHA);
  await branchField(page).click();
  await createBranch(page, 'hotfix');
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'hotfix' });
  await expect(branchField(page)).toHaveText('hotfix');
  expect(created)""",
        """  await open(page, ALPHA);
  // The repository default line gives way to the create form, and returns with Cancel.
  const fallback = branchRows(page).locator('.base-branch-default');
  await expect(fallback).toBeVisible();
  await branchField(page).click();
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await expect(fallback).toBeHidden();
  await branchRows(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(fallback).toBeVisible();
  await branchField(page).click();
  await createBranch(page, 'hotfix');
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'hotfix' });
  await expect(branchField(page)).toHaveText('hotfix');
  await expect(fallback).toBeVisible();
  expect(created)""")
