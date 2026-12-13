import vm from 'node:vm';
import * as Babel from '@babel/standalone';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppError } from '../utils/errors.js';

const SANDBOX_TIMEOUT_MS = 500;
const MAX_JSX_LENGTH = 200_000;

/**
 * Strips static ES import statements for React/CSS so pasted React component snippets
 * can be transpiled and executed cleanly inside an isolated VM context.
 */
function stripSafeImports(code: string): string {
  return code
    .replace(
      /^\s*import\s+[^;]*?from\s+['"](?:react|react-dom|[^'"]+\.css|[^'"]+\.scss)['"];?\s*$/gm,
      '',
    )
    .replace(/^\s*import\s+['"][^'"]+\.(?:css|scss)['"];?\s*$/gm, '');
}

/**
 * Detects whether the user supplied a bare JSX fragment/element (e.g. `<button></button>`)
 * rather than a full component declaration.
 */
function prepareComponentSource(rawCode: string): string {
  const cleaned = stripSafeImports(rawCode).trim();

  if (!cleaned) {
    throw new AppError(400, 'EMPTY_JSX', 'React (JSX) input cannot be empty.');
  }

  // If the snippet contains a disallowable non-react import, reject explicitly
  if (/^\s*import\s+/m.test(cleaned)) {
    throw new AppError(
      400,
      'UNSUPPORTED_JSX_IMPORT',
      'External module imports are not supported in the JSX sandbox. Remove non-React imports and paste a self-contained component.',
    );
  }

  // Bare JSX expression (starts with `<`)
  if (cleaned.startsWith('<')) {
    return `export default function PreviewComponent() { return (${cleaned}); }`;
  }

  // Already has a default export
  if (/\bexport\s+default\b/.test(cleaned)) {
    return cleaned;
  }

  // Named function component: `export function Foo()` or `function Foo()`
  const fnMatch = /(?:export\s+)?function\s+([A-Z][A-Za-z0-9_]*)\s*\(/.exec(cleaned);
  if (fnMatch) {
    return `${cleaned.replace(/\bexport\s+(?=function\b)/g, '')}\nexport default ${fnMatch[1]};`;
  }

  // Arrow/const component: `const Foo = (...) => ...`
  const constMatch = /(?:export\s+)?(?:const|let)\s+([A-Z][A-Za-z0-9_]*)\s*(?::[^=]+)?=/.exec(
    cleaned,
  );
  if (constMatch) {
    return `${cleaned.replace(/\bexport\s+(?=(?:const|let)\b)/g, '')}\nexport default ${constMatch[1]};`;
  }

  // Anonymous arrow function returning JSX: `() => <div />`
  if (/^\(?[^)]*\)?\s*=>/.test(cleaned)) {
    return `export default (${cleaned});`;
  }

  throw new AppError(
    400,
    'JSX_COMPONENT_NOT_FOUND',
    'Could not find a React component or JSX element. Export a component (e.g. `export default function MyComponent() { ... }`) or paste a JSX element.',
  );
}

export function renderJsxToStaticHtml(rawCode: string): string {
  if (rawCode.length > MAX_JSX_LENGTH) {
    throw new AppError(413, 'JSX_TOO_LARGE', 'JSX input exceeds maximum allowed size.');
  }

  const preparedSource = prepareComponentSource(rawCode);

  let transpiledCode: string;
  try {
    const transformed = Babel.transform(preparedSource, {
      filename: 'Component.tsx',
      presets: [
        [
          'react',
          { runtime: 'classic', pragma: 'React.createElement', pragmaFrag: 'React.Fragment' },
        ],
        'typescript',
      ],
      plugins: ['transform-modules-commonjs'],
      sourceType: 'module',
    });

    if (!transformed.code) {
      throw new Error('Empty transpilation output');
    }
    transpiledCode = transformed.code;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Syntax error in JSX/TSX code';
    throw new AppError(400, 'JSX_TRANSPILE_ERROR', `Failed to compile JSX: ${message}`);
  }

  // Create a strict, isolated VM context with no Node globals, no require, no eval/Function codegen
  const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
  const safeReact = Object.freeze({
    createElement: React.createElement,
    Fragment: React.Fragment,
    useState: React.useState,
    useMemo: React.useMemo,
    useCallback: React.useCallback,
    useRef: React.useRef,
    useId: React.useId,
    useEffect: () => undefined,
    useLayoutEffect: () => undefined,
    forwardRef: React.forwardRef,
    memo: React.memo,
  });

  const sandbox = Object.create(null) as Record<string, unknown>;
  sandbox.React = safeReact;
  sandbox.exports = moduleObj.exports;
  sandbox.module = moduleObj;
  // Provide common hooks directly in scope for convenience
  sandbox.Fragment = safeReact.Fragment;
  sandbox.useState = safeReact.useState;
  sandbox.useMemo = safeReact.useMemo;
  sandbox.useCallback = safeReact.useCallback;
  sandbox.useRef = safeReact.useRef;
  sandbox.useId = safeReact.useId;
  sandbox.useEffect = safeReact.useEffect;

  const context = vm.createContext(sandbox, {
    codeGeneration: {
      strings: false,
      wasm: false,
    },
  });

  try {
    const script = new vm.Script(`"use strict";\n${transpiledCode}`, {
      filename: 'sandbox-component.js',
    });
    script.runInContext(context, { timeout: SANDBOX_TIMEOUT_MS });
  } catch (err) {
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    const message =
      typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : 'Runtime error in JSX sandbox';
    if (errCode === 'ERR_SCRIPT_EXECUTION_TIMEOUT' || /timed out/i.test(message)) {
      throw new AppError(408, 'JSX_EXECUTION_TIMEOUT', 'Component rendering timed out in sandbox.');
    }
    throw new AppError(400, 'JSX_RUNTIME_ERROR', `Failed to execute JSX component: ${message}`);
  }

  const exported = (moduleObj.exports as { default?: unknown }).default ?? moduleObj.exports;
  let element: React.ReactElement;

  if (React.isValidElement(exported)) {
    element = exported;
  } else if (typeof exported === 'function') {
    const Component = exported as React.ComponentType<Record<string, unknown>>;
    element = React.createElement(Component, {});
  } else {
    throw new AppError(
      400,
      'JSX_INVALID_EXPORT',
      'Default export must be a React component function or JSX element.',
    );
  }

  try {
    return renderToStaticMarkup(element);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to render React component';
    throw new AppError(400, 'JSX_RENDER_ERROR', `Failed to render React component: ${message}`);
  }
}
