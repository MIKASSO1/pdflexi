// One archive for a run that produced several files, so the browser shows one download
// instead of a burst of them. fflate is loaded on demand: nothing else in the app needs
// it, so it stays out of the initial bundle.

export type ZipEntry = { name: string; bytes: Uint8Array };

// Same name twice would silently overwrite an entry inside the archive, so the second
// one becomes "stem-2.ext", the third "stem-3.ext" and so on.
const uniqueName = (name: string, used: Set<string>): string => {
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const hasExtension = dot > 0;
  const stem = hasExtension ? name.slice(0, dot) : name;
  const extension = hasExtension ? name.slice(dot) : "";
  let suffix = 2;
  let candidate = `${stem}-${suffix}${extension}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${stem}-${suffix}${extension}`;
  }
  return candidate;
};

export async function zipOutputs(files: ZipEntry[]): Promise<Blob> {
  const { zipSync } = await import("fflate");
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const file of files) {
    const name = uniqueName(file.name, used);
    used.add(name);
    entries[name] = new Uint8Array(file.bytes);
  }
  // PDFs and images are already compressed; level 0 stores them as they are, which keeps
  // the archive quick to build and about the size of its contents.
  return new Blob([zipSync(entries, { level: 0 })], {
    type: "application/zip",
  });
}
