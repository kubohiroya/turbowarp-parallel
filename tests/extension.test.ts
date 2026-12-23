import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ParallelExtension} from '../src/extension.js';

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {REPORTER: 'reporter'},
    ArgumentType: {STRING: 'string'},
    Cast: {
      toString: (value: unknown) => String(value)
    },
    translate: (
      message: string | {default: string},
      placeholders: Record<string, string | number> = {}
    ) => {
      const text = typeof message === 'string' ? message : message.default;
      return Object.entries(placeholders).reduce(
        (result, [name, value]) => result.replace(`{${name}}`, String(value)),
        text
      );
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ParallelExtension', () => {
  it('checks availability', () => {
    const extension = new ParallelExtension(Scratch);
    expect(extension.available({NAME: 'main'})).toBe('yes');
  });

  it('uses localizable extension and block text', () => {
    const info = new ParallelExtension(Scratch).getInfo() as {name: string; blocks: Array<{text: string}>};
    expect(info.name).toBe('TurboWarp-Parallel');
    expect(info.blocks[0]?.text).toBe('support for [NAME]');
  });

  it('publishes documentation and a self-contained SVG block icon', () => {
    const info = new ParallelExtension(Scratch).getInfo() as {docsURI: string; blockIconURI: string};
    expect(info.docsURI).toBe('https://kubohiroya.github.io/turbowarp-parallel/');
    expect(info.blockIconURI).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});


it.each([false, true])('registers the minimal extension with GUI available = %s', async available => {
  vi.resetModules();
  const register = vi.fn();
  const gui = Object.defineProperty({}, 'blockEditors', {get() { throw new Error('Template must not access editor registration.'); }});
  vi.stubGlobal('Scratch', {extensions: {unsandboxed: true, register}, ...(available ? {gui} : {})});
  await import('../src/index.js');
  expect(register).toHaveBeenCalledOnce();
  expect(register.mock.calls[0]?.[0]).toBeInstanceOf((await import('../src/extension.js')).ParallelExtension);
});
