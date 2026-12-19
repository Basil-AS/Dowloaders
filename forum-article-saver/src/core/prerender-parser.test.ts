// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {parseLinks} from 'vite-prerender-plugin/parse';

describe('vite prerender HTML parser override',()=>{
  it('keeps the plugin link-discovery contract with the patched parser',()=>{
    expect(parseLinks(`<!doctype html><main>
      <a href="/article">article</a>
      <a href="/settings" target="_self">settings</a>
      <a href="https://example.test/" target="_blank">external target</a>
      <a>missing href</a>
      <script>const text = '<a href="/fake">';</script>
    </main>`)).toEqual(['/article','/settings']);
  });

  it('handles malformed static build HTML without emitting non-self links',()=>{
    expect(parseLinks('<main><a href="/first">First</a><a href="/second" target="_parent">Second')).toEqual(['/first']);
  });
});
