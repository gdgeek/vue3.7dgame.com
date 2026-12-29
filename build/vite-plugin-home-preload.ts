import type { IndexHtmlTransformContext, Plugin } from "vite";

const homeModules = [
  "/src/layout/index.vue",
  "/src/layout/structure/index.vue",
  "/src/views/home/index.vue",
];

// Only hint at the three matched route chunks and their own styles. Vue Router
// still decides when (and whether) to import them after the navigation guards.
function homeHints(html: string, { path, bundle }: IndexHtmlTransformContext) {
  if (path !== "/index.html" || !bundle) return html;
  const files = new Set<string>();
  for (const chunk of Object.values(bundle)) {
    if (chunk.type !== "chunk" || chunk.isEntry) continue;
    if (
      !chunk.moduleIds.some((id) =>
        homeModules.some((suffix) => id.replaceAll("\\", "/").endsWith(suffix))
      )
    )
      continue;
    files.add(chunk.fileName);
    for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
  }
  // Match the project's hashed output paths. An asset name must never turn
  // into an external URL or executable HTML.
  const urls = [...files]
    .filter((file) => /^(?:js\/[\w.-]+\.js|css\/[\w.-]+\.css)$/.test(file))
    .map((file) => "/" + file)
    .filter(
      (url) =>
        !html.includes('href="' + url + '"') &&
        !html.includes('src="' + url + '"')
    );
  if (!urls.length) return html;
  const script = `<script data-home-preload>
if(location.pathname==="/home/index"){
  for(const href of ${JSON.stringify(urls)}){
    const link=document.createElement("link");
    if(href.endsWith(".css")){link.rel="preload";link.as="style"}
    else{link.rel="modulepreload"}
    link.crossOrigin="";
    link.href=href;
    document.head.appendChild(link);
  }
}
</script>`;
  // Use the existing head after its CSP meta, before Vite's module entry.
  return html.replace(/<script\b|<\/head>/i, (tag) => script + "\n" + tag);
}

export function homePreload(): Plugin {
  return {
    name: "home-route-preload",
    apply: "build",
    transformIndexHtml: { order: "post", handler: homeHints },
  };
}
