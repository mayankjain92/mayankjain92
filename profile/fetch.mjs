import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'data');
const outPath = path.join(outDir, 'github.json');

const GRAPHQL_URL = 'https://api.github.com/graphql';

async function graphql(query, variables, token) {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'mayankjain92-profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 400)}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

const OVERVIEW_QUERY = `
query ($login: String!) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false) {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

const REPOS_QUERY = `
query ($login: String!, $cursor: String) {
  user(login: $login) {
    repositories(
      first: 100
      after: $cursor
      ownerAffiliations: OWNER
      isFork: false
      privacy: PUBLIC
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
        primaryLanguage { name color }
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let run = { count: 0, start: null, end: null };

  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (run.count === 0) {
        run = { count: 1, start: day.date, end: day.date };
      } else {
        run.count += 1;
        run.end = day.date;
      }
      if (run.count >= longest.count) {
        longest = { ...run };
      }
    } else {
      run = { count: 0, start: null, end: null };
    }
  }

  let current = { count: 0, start: null, end: null };
  let idx = sorted.length - 1;
  // Allow today to be 0 if the user contributed yesterday so an active streak is not prematurely reset.
  if (idx >= 0 && sorted[idx].contributionCount === 0) {
    idx -= 1;
  }
  while (idx >= 0 && sorted[idx].contributionCount > 0) {
    if (current.count === 0) {
      current.end = sorted[idx].date;
    }
    current.start = sorted[idx].date;
    current.count += 1;
    idx -= 1;
  }

  return { longest, current };
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log(
      'GITHUB_TOKEN is not set — skipping GitHub API fetch. Existing profile/data/github.json or sample data will be used.'
    );
    return;
  }

  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  console.log(`Fetching public GitHub data for @${login}...`);
  const overviewData = await graphql(OVERVIEW_QUERY, { login }, token);
  const user = overviewData.user;
  if (!user) {
    throw new Error(`GitHub user "${login}" not found`);
  }

  const allRepos = [];
  let cursor = null;
  let hasNextPage = true;
  while (hasNextPage) {
    const page = await graphql(REPOS_QUERY, { login, cursor }, token);
    const conn = page.user.repositories;
    allRepos.push(...conn.nodes);
    hasNextPage = conn.pageInfo.hasNextPage;
    cursor = conn.pageInfo.endCursor;
  }

  let stars = 0;
  const languageSizes = new Map();
  for (const repo of allRepos) {
    stars += repo.stargazerCount ?? 0;
    for (const edge of repo.languages?.edges ?? []) {
      const langName = edge.node?.name;
      if (!langName) continue;
      const prev = languageSizes.get(langName) ?? 0;
      languageSizes.set(langName, prev + (edge.size ?? 0));
    }
  }

  const totalBytes = [...languageSizes.values()].reduce((acc, v) => acc + v, 0);
  const languages = [...languageSizes.entries()]
    .map(([name, size]) => ({
      name,
      size,
      percent: totalBytes > 0 ? (size / totalBytes) * 100 : 0,
    }))
    .sort((a, b) => b.size - a.size);

  const calendar = user.contributionsCollection.contributionCalendar;
  const flatDays = calendar.weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(flatDays);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    name: user.name ?? user.login,
    followers: user.followers.totalCount,
    stats: {
      commits:
        user.contributionsCollection.totalCommitContributions +
        user.contributionsCollection.restrictedContributionsCount,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    languages,
    calendar: {
      totalContributions: calendar.totalContributions,
      weeks: calendar.weeks,
    },
    streaks,
  };

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(
    `Saved ${path.relative(rootDir, outPath)} (${allRepos.length} repos, ${stars} stars, ${calendar.totalContributions} contributions).`
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
