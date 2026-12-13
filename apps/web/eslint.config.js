import js from '@eslint/js'
import prettierSkipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'
import { fileURLToPath } from 'node:url'

export default defineConfigWithVueTs(
  // wasm-pack が作るファイル(生成物)は検査しない
  { ignores: ['src/wasm/**', 'dist/**', '.astro/**'] },
  js.configs.recommended,
  pluginVue.configs['flat/essential'],
  {
    files: ['**/*.ts', '**/*.vue'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: fileURLToPath(new URL('.', import.meta.url))
      }
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-explicit-any': 'error'
    }
  },
  vueTsConfigs.recommendedTypeChecked,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node }
    },
    rules: {
      'prefer-promise-reject-errors': 'off',
      'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off'
    }
  },
  {
    // 共通の部品(sim/shared)は、どのシミュレータも読み込まない(依存は「各シミュレータ → 共通」の一方向)。
    // docs/specs/ventilator-screen.md の「生体情報モニタは共通の部品」
    files: ['src/sim/shared/**/*.ts', 'src/sim/shared/**/*.vue'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(pacemaker|cath|ventilator)(/|$)',
              message:
                '共通の部品(sim/shared)からシミュレータ(sim/pacemaker・sim/cath・sim/ventilator)を読み込まない。要るものは呼び出す側から渡すか、shared に移す'
            },
            {
              regex: '^@/(?!sim/shared/)',
              message:
                '共通の部品(sim/shared)は、pixi.js と sim/shared の中だけを読み込む(文言の t などは呼び出す側から渡す)'
            }
          ]
        }
      ]
    }
  },
  prettierSkipFormatting
)
