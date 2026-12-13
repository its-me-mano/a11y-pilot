import { describe, expect, it } from 'vitest';
import { renderJsxToStaticHtml } from './jsxRenderer.js';

describe('jsxRenderer sandboxed React rendering', () => {
  it('renders an exported default function component to static HTML', () => {
    const code = `
      import React from 'react';
      export default function Hero() {
        return <section><h1>Hello</h1><img src="banner.png" /></section>;
      }
    `;
    const html = renderJsxToStaticHtml(code);
    expect(html).toBe('<section><h1>Hello</h1><img src="banner.png"/></section>');
  });

  it('renders a named arrow component with TypeScript annotations', () => {
    const code = `
      const SubmitBar: React.FC = () => (
        <form>
          <input type="email" name="email" />
          <button type="submit"></button>
        </form>
      );
    `;
    const html = renderJsxToStaticHtml(code);
    expect(html).toContain('<input type="email" name="email"/>');
    expect(html).toContain('<button type="submit"></button>');
  });

  it('renders a bare JSX snippet without a component wrapper', () => {
    const html = renderJsxToStaticHtml('<a href="/docs"></a>');
    expect(html).toBe('<a href="/docs"></a>');
  });

  it('rejects non-React module imports', () => {
    const code = `
      import fs from 'node:fs';
      export default function Bad() { return <div>{String(fs)}</div>; }
    `;
    expect(() => renderJsxToStaticHtml(code)).toThrowError(/External module imports/);
  });

  it('isolates the sandbox from Node globals like process and require', () => {
    const code = `
      export default function Probe() {
        return <div>{typeof process}-{typeof require}</div>;
      }
    `;
    const html = renderJsxToStaticHtml(code);
    expect(html).toBe('<div>undefined-undefined</div>');
  });

  it('terminates infinite loops via the VM execution timeout', () => {
    const code = `
      export default function Hang() {
        while (true) {}
        return <div />;
      }
      Hang();
    `;
    expect(() => renderJsxToStaticHtml(code)).toThrowError(/timed out/i);
  });

  it('reports JSX syntax errors with a clear 400 error', () => {
    expect(() =>
      renderJsxToStaticHtml('export default function Broken() { return <div>; }'),
    ).toThrowError(/Failed to compile JSX/);
  });
});
