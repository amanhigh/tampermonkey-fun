/**
 * npm install --save-dev
 * npm install --save-dev @typescript-eslint/parser @typescript-eslint/eslint-plugin
 * npx eslint --init
 * npx eslint .
 */
// eslint.config.mjs
import globals from 'globals';
import typescript from '@typescript-eslint/eslint-plugin';
import typescriptParser from '@typescript-eslint/parser';

export default [
  {
    // Generated output is not source: never lint bundles or reports.
    ignores: ['dist/**', 'coverage/**'],
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        project: './tsconfig.json',
        ecmaVersion: 2022,
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
        ...globals.greasemonkey,
        ...globals.jquery,
      },
    },
    plugins: {
      '@typescript-eslint': typescript,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      ...typescript.configs['recommended-type-checked'].rules,

      // Keep only TypeScript-specific rules that add value beyond tsconfig
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-unused-private-class-members': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/no-explicit-any': [
        'error',
        {
          fixToUnknown: true,
        },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-deprecated': 'error',
      '@typescript-eslint/promise-function-async': 'error',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',

      // Added critical missing rules
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'no-eval': 'error',
      'no-async-promise-executor': 'error',
      'no-promise-executor-return': 'error',
      'no-unsafe-finally': 'error',
      'no-fallthrough': 'error',
      'no-debugger': 'error',
      'no-dupe-else-if': 'error',
      'no-constant-binary-expression': 'error',
      'no-unreachable': 'error',
      'no-sparse-arrays': 'error',

      // Correctness rules
      'for-direction': 'error',
      'getter-return': 'error',
      'no-cond-assign': 'error',
      'no-duplicate-case': 'error',
      'no-empty': 'error',
      'no-self-assign': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unexpected-multiline': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unreachable-loop': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-loss-of-precision': 'error',
      'no-return-assign': 'error',
      'no-unsafe-optional-chaining': 'error',
      'no-object-constructor': 'error',
      'no-prototype-builtins': 'error',
      'no-regex-spaces': 'error',
      'no-useless-catch': 'error',
      'no-constant-condition': 'error',
      '@typescript-eslint/no-misused-spread': 'error',
      '@typescript-eslint/no-unnecessary-type-parameters': 'error',
      '@typescript-eslint/no-dynamic-delete': 'error',
      '@typescript-eslint/no-unnecessary-type-conversion': 'error',
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
      '@typescript-eslint/return-await': 'error',

      // Code quality rules
      'max-lines': ['error', { max: 500, skipComments: true, skipBlankLines: true }],
      'max-lines-per-function': ['error', { max: 50, skipComments: true, skipBlankLines: true }],
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'max-nested-callbacks': ['error', 3],
      'max-params': ['error', 6],

      // Formatting (quotes, semicolons, line endings, blank lines) is owned by Prettier (.prettierrc), not ESLint.

      // Runtime behavior rules
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      // "no-console": "warn",
      curly: 'error',
    },
  },
  {
    files: ['src/handler/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/repo/**', '**/client/**'],
              message: 'Handlers must not import repositories or clients directly; go through a manager.',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/manager/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handler/**'],
              message: 'Managers must not import handlers (backward dependency).',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    // Exported free functions bypass interfaces in layered components; models, utilities and entrypoints (core) are unaffected.
    files: ['src/manager/**/*.ts', 'src/handler/**/*.ts', 'src/client/**/*.ts', 'src/repo/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportNamedDeclaration[declaration.type="FunctionDeclaration"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
        {
          selector:
            'ExportNamedDeclaration[declaration.type="VariableDeclaration"] > VariableDeclaration > VariableDeclarator[init.type="ArrowFunctionExpression"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
        {
          selector:
            'ExportNamedDeclaration[declaration.type="VariableDeclaration"] > VariableDeclaration > VariableDeclarator[init.type="FunctionExpression"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
        {
          selector: 'ExportDefaultDeclaration[declaration.type="FunctionDeclaration"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
        {
          selector: 'ExportDefaultDeclaration[declaration.type="ArrowFunctionExpression"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
        {
          selector: 'ExportDefaultDeclaration[declaration.type="FunctionExpression"]',
          message:
            'Exported functions are not allowed in managers/handlers/clients/repos; expose behaviour through an interface and inject the interface.',
        },
      ],
    },
  },
  {
    files: ['src/repo/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handler/**', '**/manager/**'],
              message: 'Repositories must not import handlers or managers (backward dependency).',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/client/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handler/**', '**/manager/**'],
              message: 'Clients must not import handlers or managers (backward dependency).',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/models/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handler/**', '**/manager/**', '**/repo/**', '**/client/**'],
              message: 'Models must not import handler, manager, repository, or client layers.',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/util/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handler/**', '**/manager/**', '**/repo/**', '**/client/**'],
              message: 'Utilities must not import handler, manager, repository, or client layers.',
            },
            {
              group: ['**/core/factory'],
              message: 'Do not use Factory directly outside Core; dependencies are injected via constructors.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        project: './tsconfig.eslint.json',
        ecmaVersion: 2022,
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
        ...globals.greasemonkey,
        ...globals.jquery,
        ...globals.jest,
      },
    },
    plugins: {
      '@typescript-eslint': typescript,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    // Deliberately excludes production-only rules (no-explicit-any, no-unsafe-*, require-await, promise-function-async, curly, size/complexity): test mocks are intentionally untyped and async-double heavy. Census 2026-12: unsafe/any family 500-900 sites each.
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-debugger': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': 'error',
      '@typescript-eslint/restrict-template-expressions': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'error',
      eqeqeq: 'error',
      'no-async-promise-executor': 'error',
      'no-promise-executor-return': 'error',
      'no-fallthrough': 'error',
      'no-dupe-else-if': 'error',
      'no-constant-binary-expression': 'error',
      'no-unreachable': 'error',
      'no-sparse-arrays': 'error',
      'for-direction': 'error',
      'getter-return': 'error',
      'no-cond-assign': 'error',
      'no-duplicate-case': 'error',
      'no-empty': 'error',
      'no-self-assign': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unexpected-multiline': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unreachable-loop': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-loss-of-precision': 'error',
      'no-return-assign': 'error',
      'no-unsafe-optional-chaining': 'error',
      'no-object-constructor': 'error',
      'no-prototype-builtins': 'error',
      'no-regex-spaces': 'error',
      'no-useless-catch': 'error',
      'no-constant-condition': 'error',
      'prefer-const': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name=/^(describe|test|it)$/][property.name='only']",
          message: 'Focused tests are not allowed; remove .only.',
        },
        {
          selector: "MemberExpression[object.name=/^(describe|test|it)$/][property.name='skip']",
          message: 'Skipped tests are not allowed; remove .skip.',
        },
        {
          selector: "CallExpression[callee.name=/^(fit|fdescribe)$/]",
          message: 'Focused tests are not allowed; use test/it/describe.',
        },
        {
          selector: "CallExpression[callee.name=/^(xit|xtest|xdescribe)$/]",
          message: 'Skipped tests are not allowed; remove xit/xtest/xdescribe.',
        },
      ],
    },
  },
];
