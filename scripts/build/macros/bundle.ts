import { join } from "node:path";

const projectRoot = join(import.meta.dir, "../../..");

// Inlines a minified bundle of a project file at build time. Bun forbids nested
// builds inside macros, so the macro reruns this module as a child process and
// inlines what it prints.
export function bundle(entrypoint: string): string {
  const child = Bun.spawnSync(["bun", import.meta.path, entrypoint], {
    cwd: projectRoot,
    stderr: "inherit",
  });
  if (!child.success) throw new Error(`Bundling ${entrypoint} failed.`);
  return child.stdout.toString();
}

if (import.meta.main) {
  // Loading Tailwind only in the child keeps Bun's macro sandbox from initializing the plugin.
  const { default: tailwind } = await import("bun-plugin-tailwind");
  const { outputs } = await Bun.build({
    entrypoints: [join(projectRoot, process.argv[2]!)],
    plugins: [tailwind],
    minify: true,
  });
  process.stdout.write(await outputs[0].text());
}
