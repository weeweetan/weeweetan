import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const generator = fileURLToPath(new URL("./generate-profile-cards.mjs", import.meta.url));
const filenames = ["stats-dark.svg", "stats.svg", "top-langs-dark.svg", "top-langs.svg"];
const card = '<svg xmlns="http://www.w3.org/2000/svg"><g data-testid="main-card-body"><text>Fixture</text></g></svg>';
const errorCard = '<svg xmlns="http://www.w3.org/2000/svg"><text data-testid="message">An unknown error occurred</text></svg>';

async function rendererFixture(t, darkLanguageCard = card) {
  const directory = await mkdtemp(path.join(tmpdir(), "profile-cards-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const renderer = path.join(directory, "renderer");
  await mkdir(path.join(renderer, "api"), { recursive: true });
  await mkdir(path.join(renderer, "src", "fetchers"), { recursive: true });

  const statsSource = [
    "/*",
    "stargazers {",
    "        totalCount",
    "      }",
    "node.stargazers.totalCount",
    "curr.stargazers.totalCount",
    "*/",
  ].join("\n");
  await writeFile(path.join(renderer, "package.json"), '{"type":"module"}');
  await writeFile(path.join(renderer, "src", "fetchers", "stats.js"), statsSource);
  await writeFile(path.join(renderer, "api", "index.js"),
    `export default (_, res) => res.send(${JSON.stringify(card)});\n`);
  await writeFile(path.join(renderer, "api", "top-langs.js"),
    `export default ({ query }, res) => {
  res.send(query.bg_color === "08131e" ? ${JSON.stringify(darkLanguageCard)} : ${JSON.stringify(card)});
};\n`);
  return directory;
}

function generate(directory) {
  return spawnSync(process.execPath, [generator, "renderer"], {
    cwd: directory,
    encoding: "utf8",
    env: { GITHUB_REPOSITORY_OWNER: "fixture-owner", PAT_1: "fixture-token" },
  });
}

test("writes all four profile cards when the renderer succeeds", async (t) => {
  const directory = await rendererFixture(t);
  const result = generate(directory);
  assert.equal(result.status, 0, result.stderr);
  const profile = path.join(directory, "profile");
  assert.deepEqual((await readdir(profile)).sort(), filenames);
  for (const name of filenames) {
    assert.equal(await readFile(path.join(profile, name), "utf8"), card);
  }
});

test("keeps the cached cards when the final renderer response is an error SVG", async (t) => {
  const directory = await rendererFixture(t, errorCard);
  const profile = path.join(directory, "profile");
  await mkdir(profile);
  for (const name of filenames) {
    await writeFile(path.join(profile, name), `Cached ${name}`);
  }

  const result = generate(directory);
  const contents = await Promise.all(filenames.map((name) => readFile(path.join(profile, name), "utf8")));
  assert.deepEqual(contents, filenames.map((name) => `Cached ${name}`));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Failed to fetch statistics: profile\/top-langs-dark\.svg/);
});
