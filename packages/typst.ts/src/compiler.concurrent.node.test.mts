import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createTypstCompiler } from './compiler.mjs';
import { disableDefaultFontAssets } from './options.init.mjs';

it('initializes concurrent compilers without replacing their shared wasm instance', async () => {
  const actual = await import('@myriaddreamin/typst-ts-web-compiler');
  let initializing = false;
  const wrapper = {
    ...actual,
    default: async (module: Parameters<typeof actual.default>[0]) => {
      if (initializing) throw new Error('Concurrent wasm initialization');
      initializing = true;
      try {
        await new Promise(resolve => setTimeout(resolve, 20));
        return await actual.default(module);
      } finally {
        initializing = false;
      }
    },
  };
  const compilers = [createTypstCompiler(), createTypstCompiler()];
  await Promise.all(compilers.map(compiler => compiler.init({
    getWrapper: async () => ({ ...wrapper }),
    getModule: () => readFileSync(new URL('../../compiler/pkg/typst_ts_web_compiler_bg.wasm', import.meta.url)),
    beforeBuild: [disableDefaultFontAssets()],
  })));
  compilers[0].addSource('/first.typ', 'Hello, world!');
  compilers[1].addSource('/second.typ', '= A bit different!');
  const first = await compilers[0].compile({ mainFilePath: '/first.typ' });
  const second = await compilers[1].compile({ mainFilePath: '/second.typ' });
  expect(first.result?.length).toBe(368);
  expect(second.result?.length).toBe(376);
});

it('allows compiler initialization to be retried after failure', async () => {
  const actual = await import('@myriaddreamin/typst-ts-web-compiler');
  let attempts = 0;
  const wrapper = {
    ...actual,
    default: async (module: Parameters<typeof actual.default>[0]) => {
      if (++attempts === 1) throw new Error('Initialization failed');
      return actual.default(module);
    },
  };
  const compiler = createTypstCompiler();
  const options = {
    getWrapper: async () => wrapper,
    getModule: () => readFileSync(new URL('../../compiler/pkg/typst_ts_web_compiler_bg.wasm', import.meta.url)),
    beforeBuild: [disableDefaultFontAssets()],
  };
  await expect(compiler.init(options)).rejects.toThrow('Initialization failed');
  await expect(compiler.init(options)).resolves.toBeUndefined();
  expect(attempts).toBe(2);
});

it('propagates a later compiler module load failure', async () => {
  const actual = await import('@myriaddreamin/typst-ts-web-compiler');
  const wrapper = { ...actual };
  await createTypstCompiler().init({
    getWrapper: async () => wrapper,
    getModule: () => readFileSync(new URL('../../compiler/pkg/typst_ts_web_compiler_bg.wasm', import.meta.url)),
    beforeBuild: [disableDefaultFontAssets()],
  });
  await expect(createTypstCompiler().init({
    getWrapper: async () => wrapper,
    getModule: async () => { throw new Error('Wasm load failed'); },
    beforeBuild: [disableDefaultFontAssets()],
  })).rejects.toThrow('Wasm load failed');
});
