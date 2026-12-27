import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { version } from "../package.json"
import { INSTALLABLE_DIRECTORIES, installAssets } from "./install.js"

async function withTempProject<T>(fn: (project: string) => Promise<T>): Promise<T> {
  const project = await mkdtemp(join(tmpdir(), "opencode-dev-team-test-"))
  try {
    return await fn(project)
  } finally {
    await rm(project, { recursive: true, force: true })
  }
}

const sourceFile = (name: string) => join(import.meta.dir, "knowledge", name)

test("INSTALLABLE_DIRECTORIES covers the bundled directories", () => {
  expect(INSTALLABLE_DIRECTORIES).toEqual(["agents", "commands", "knowledge", "references", "skills", "subagents"])
})

test("installAssets copies the directory and writes the version file when none exists", async () => {
  await withTempProject(async (project) => {
    const installed = await installAssets(project, "knowledge")
    expect(installed).toBe(true)

    const versionFile = join(project, ".opencode", "opencode-dev-team.version")
    expect(await readFile(versionFile, "utf8")).toBe(version)

    const target = join(project, ".opencode", "knowledge", "decision-defaults.md")
    expect(await readFile(target, "utf8")).toBe(await readFile(sourceFile("decision-defaults.md"), "utf8"))
  })
})

test("installAssets skips when the recorded version matches", async () => {
  await withTempProject(async (project) => {
    const opencodeDir = join(project, ".opencode", "knowledge")
    await mkdir(opencodeDir, { recursive: true })
    await writeFile(join(project, ".opencode", "opencode-dev-team.version"), version, "utf8")
    const marker = join(opencodeDir, "marker.md")
    await writeFile(marker, "local edits", "utf8")

    const installed = await installAssets(project, "knowledge")
    expect(installed).toBe(false)
    expect(await readFile(marker, "utf8")).toBe("local edits")
  })
})

test("installAssets reinstalls when the recorded version differs", async () => {
  await withTempProject(async (project) => {
    const opencodeDir = join(project, ".opencode", "knowledge")
    await mkdir(opencodeDir, { recursive: true })
    await writeFile(join(project, ".opencode", "opencode-dev-team.version"), "0.0.0-stale", "utf8")
    const file = join(opencodeDir, "decision-defaults.md")
    await writeFile(file, "stale content", "utf8")

    const installed = await installAssets(project, "knowledge")
    expect(installed).toBe(true)
    expect(await readFile(file, "utf8")).toBe(await readFile(sourceFile("decision-defaults.md"), "utf8"))
  })
})
