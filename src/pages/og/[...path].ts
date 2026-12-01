import { readdir, readFile } from "node:fs/promises";
import { extname, join, normalize, relative } from "node:path";

import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";

// OpenGraph images are served from /og/<same path as in public/>, resized to
// the recommended 1200x630 so social crawlers (which reject large files, e.g.
// Facebook's 8 MB og:image limit) can fetch them.
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

const RASTER_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const PASSTHROUGH_EXTENSIONS = new Set([".gif", ".svg"]);

// Anchored to the project root (cwd during `astro build`); import.meta.url
// points into dist/ when prerendered, so it can't be used here.
const publicDir = join(process.cwd(), "public");

async function collectImagePaths(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const paths: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      paths.push(...(await collectImagePaths(fullPath)));
    } else {
      const ext = extname(entry.name).toLowerCase();
      if (RASTER_EXTENSIONS.has(ext) || PASSTHROUGH_EXTENSIONS.has(ext)) {
        paths.push(relative(publicDir, fullPath));
      }
    }
  }
  return paths;
}

export const getStaticPaths: GetStaticPaths = async () => {
  // Directories holding images referenced by content `image` fields, plus the
  // hardcoded images passed to Layout (festivalkomite page and the default).
  const fromDirs = (
    await Promise.all(
      ["artist", "nyheter"].map((dir) => collectImagePaths(join(publicDir, dir))),
    )
  ).flat();
  const extra = ["festivalkomite/markedssjef.jpg", "profil/banner.png"];

  return [...new Set([...fromDirs, ...extra])].map((path) => ({
    params: { path },
  }));
};

export const GET: APIRoute = async ({ params }) => {
  const rel = normalize(params.path ?? "").replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, rel);
  if (!filePath.startsWith(publicDir)) {
    return new Response("Not found", { status: 404 });
  }

  const ext = extname(rel).toLowerCase();
  const input = await readFile(filePath);

  if (PASSTHROUGH_EXTENSIONS.has(ext)) {
    return new Response(new Uint8Array(input), {
      headers: {
        "Content-Type": ext === ".svg" ? "image/svg+xml" : "image/gif",
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  const resized = sharp(input).resize(OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT, {
    fit: "cover",
  });

  let data: Buffer;
  let contentType: string;
  if (ext === ".png") {
    data = await resized.png({ compressionLevel: 9 }).toBuffer();
    contentType = "image/png";
  } else if (ext === ".webp") {
    data = await resized.webp({ quality: 80 }).toBuffer();
    contentType = "image/webp";
  } else {
    data = await resized.jpeg({ quality: 80, progressive: true }).toBuffer();
    contentType = "image/jpeg";
  }

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400",
    },
  });
};
