/**
 * Build-time defense against HTML mutation sinks in the bundled vendor libraries.
 * Never rewrite the final minified bundle: patch exact versioned source patterns,
 * and fail the build if a dependency update changes their implementation.
 *
 * The extension never uses Preact's dangerouslySetInnerHTML feature. Disable its
 * runtime path rather than allowing a generic raw-HTML rendering sink.
 */
export function hardenedVendorDom() {
  return {
    name: 'fas-harden-vendor-dom',
    enforce: 'pre',
    transform(code, id) {
      const file = id.replace(/\\/g, '/');
      if (file.includes('/node_modules/@mozilla/readability/Readability.js')) {
        const patches = [
          [
            /page\.innerHTML\s*=\s*pageCacheHtml\s*;/,
            "page.replaceChildren(...new DOMParser().parseFromString(pageCacheHtml, 'text/html').body.childNodes);"
          ],
          [
            /tmp\.innerHTML\s*=\s*noscript\.innerHTML\s*;/,
            "tmp.replaceChildren(...new DOMParser().parseFromString(noscript.innerHTML, 'text/html').body.childNodes);"
          ]
        ];
        for (const [pattern, replacement] of patches) {
          if (!pattern.test(code)) throw new Error('Unsupported Readability version: inspect HTML parsing security changes');
          code = code.replace(pattern, replacement);
        }
        return { code, map: null };
      }
      if (file.includes('/node_modules/preact/dist/preact.module.js')) {
        // This product uses JSX with text nodes only. Raw HTML is not a supported UI prop.
        const pattern = /([A-Za-z_$][\w$]*)\.innerHTML\s*=\s*([A-Za-z_$][\w$]*)\.__html/g;
        const updated = code.replace(pattern, "(function(){throw new Error('Raw HTML rendering is disabled')})()");
        if (updated === code) throw new Error('Unsupported Preact version: inspect dangerouslySetInnerHTML implementation');
        return { code: updated, map: null };
      }
    },
    generateBundle(_output, bundle) {
      // Vite may prebundle Preact, bypassing transform(). The generated bundle
      // still includes its unused raw-HTML branch; remove that branch safely.
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.code.includes('dangerouslySetInnerHTML')) continue;
        const dangerousAssignment = /([A-Za-z_$][\\w$]*)\\.innerHTML\\s*=\\s*([A-Za-z_$][\\w$]*)\\.__html/g;
        const updated = chunk.code.replace(dangerousAssignment, "(function(){throw new Error('Raw HTML rendering is disabled')})()");
        if (updated === chunk.code && chunk.code.includes('.__html')) {
          throw new Error('Unknown Preact raw-HTML assignment in ' + chunk.fileName);
        }
        chunk.code = updated;
      }
    }
  };
}
