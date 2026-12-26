/**
 * Writes the documentation as Markdown for coding agents, in two files served by the docs site:
 * `docs/public/llms.txt`, all of it, and `docs/public/llms.json`, the same text cut at every
 * heading, which the hub (mantine-extensions) collects for its own `/llms.txt` and MCP server.
 *
 * Everything comes from what the page already shows (`docs.mdx`, `migrations.mdx`, the demos,
 * `docgen.json`, `styles-api/`), so there is nothing to write twice. Runs with `docs:build`, after
 * `docgen`; by hand it is `yarn docgen && yarn llms`.
 *
 * The file is the same in every component repository: fix it in mantine-base-component and copy it.
 */
import { build, type BuildOptions } from 'esbuild';
import fs from 'fs-extra';
import GithubSlugger from 'github-slugger';
import signale from 'signale';
import path from 'node:path';

const ROOT = process.cwd();
const DOCS = path.join(ROOT, 'docs');
const PACKAGE = fs.readJsonSync(path.join(ROOT, 'package/package.json'));

/** A node of the MDX syntax tree, as far as this script reads it. */
interface MdxNode {
  type: string;
  name?: string | null;
  value?: string;
  url?: string;
  depth?: number;
  children?: MdxNode[];
  attributes?: { type: string; name: string; value?: string | null | { value: string } }[];
  position: { start: { offset: number }; end: { offset: number } };
}

interface Section {
  /** Unique in the file; for a heading of the docs page, its anchor there */
  id: string;
  /** Where it comes from: the docs page, a table of the reference, the upgrade guide */
  kind: 'page' | 'props' | 'styles' | 'upgrade';
  /** The component a table of the reference is about */
  component?: string;
  title: string;
  /** 1 for the package, from 2 for everything else */
  depth: number;
  body: string;
}

interface DemoCodeFile {
  code: string;
  language?: string;
  fileName?: string;
}

const warnings: string[] = [];

/* ------------------------------------------------------------------ */
/*  Small Markdown helpers                                              */
/* ------------------------------------------------------------------ */

/** A run of backticks longer than any in the text, so that the text cannot close its own fence. */
const ticksFor = (text: string, least: number) =>
  '`'.repeat(Math.max(least, ...(text.match(/`+/g) || []).map((run) => run.length + 1)));

function fence(code: string, language: string, fileName?: string) {
  const ticks = ticksFor(code, 3);
  const title = fileName ? `\`${fileName}\`:\n\n` : '';
  return `${title}${ticks}${language}\n${code.trim()}\n${ticks}`;
}

/** Text for one cell of a table: on one line, with the column separator escaped. */
const cell = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<!\\)\|/g, '\\|') || '-';

function table(head: string[], rows: string[][]) {
  const line = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [line(head), `|${head.map(() => ' --- ').join('|')}|`, ...rows.map(line)].join('\n');
}

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};

/** The descriptions of docgen.json are HTML: `<code>`, links and entities. */
const fromHtml = (html: string) =>
  html
    .replace(/<code>([\s\S]*?)<\/code>/g, '`$1`')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, '[$2]($1)')
    .replace(/<\/?(strong|b|em|i|br|p|ul|ol|li|kbd)\s*\/?>/g, ' ')
    .replace(/&(lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity]);

function code(text: string) {
  const ticks = ticksFor(text, 1);
  const space = /^`|`$/.test(text) ? ' ' : '';
  return `${ticks}${space}${text}${space}${ticks}`;
}

/** What remark-slug makes the anchors of the docs page with: one for the file keeps ids unique. */
const slugs = new GithubSlugger();

/* ------------------------------------------------------------------ */
/*  Props and Styles API                                                */
/* ------------------------------------------------------------------ */

/** A default as it is written in code; a function or an element is not one to show in a table. */
function literal(value: unknown) {
  const isPlain = value !== null && typeof value === 'object' && !('$$typeof' in value);
  if (typeof value === 'string') return `'${value}'`;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return isPlain ? JSON.stringify(value) : '';
}

/** The table of one component of docgen.json, which finds no props for a few of them. */
function propsTable(component: string, { props }: { props: Record<string, any> }) {
  if (!Object.keys(props).length) {
    return `The props of \`${component}\` are not listed here: read its type in \`node_modules/${PACKAGE.name}/dist/types\`.`;
  }
  return table(
    ['Prop', 'Type', 'Default', 'Description'],
    Object.values(props).map((prop) => {
      const written = prop.defaultValue?.value ?? prop.defaultValue;
      const value = written ? String(written) : literal(defaultProps[component]?.[prop.name]);
      return [
        code(prop.name),
        code(prop.type.name),
        prop.required ? 'required' : value ? code(value) : '-',
        fromHtml(prop.description || ''),
      ];
    })
  );
}

function stylesApiTables(component: string, data: any) {
  const parts: string[] = [];
  const selectors = Object.entries<string>(data.selectors || {});
  const vars = Object.entries<Record<string, string>>(data.vars || {}).flatMap(([selector, own]) =>
    Object.entries(own || {}).map(([name, text]) => [selector, code(name), text])
  );
  const modifiers = (data.modifiers || []) as any[];

  if (selectors.length) {
    parts.push(
      `**${component} selectors**`,
      table(
        ['Selector', 'Static selector', 'Description'],
        selectors.map(([name, text]) => [
          name,
          code(`.mantine-${data.name ?? component}-${name}`),
          text,
        ])
      )
    );
  }
  if (vars.length) {
    parts.push(
      `**${component} CSS variables**`,
      table(['Selector', 'Variable', 'Description'], vars)
    );
  }
  if (modifiers.length) {
    parts.push(
      `**${component} data attributes**`,
      table(
        ['Selector', 'Attribute', 'Condition', 'Value'],
        modifiers.map((m) => [
          [m.selector].flat().join(', '),
          code(m.modifier),
          m.condition || '',
          m.value || '',
        ])
      )
    );
  }
  return parts.join('\n\n');
}

/* ------------------------------------------------------------------ */
/*  Demos                                                               */
/* ------------------------------------------------------------------ */

// The page shows a configurator's code with its starting values in place of `{{props}}`: the same
// function writes it here.
const { getCodeArray } = require(
  path.join(path.dirname(require.resolve('@mantinex/demo')), 'ConfiguratorDemo/get-code-array.cjs')
);

function demoCode(name: string, demo: any) {
  if (!demo?.code) {
    warnings.push(`demos.${name} has no code`);
    return '';
  }

  const controls = (demo.controls || []) as any[];
  const files: DemoCodeFile[] = controls.length
    ? getCodeArray({
        code: demo.code,
        controls,
        state: Object.fromEntries(controls.map((control) => [control.prop, control.initialValue])),
      })
    : typeof demo.code === 'string'
      ? [{ code: demo.code }]
      : [demo.code].flat();

  return files
    .map((file) =>
      fence(
        // Left over in the Styles API demos only: the page fills it in while a selector is hovered.
        file.code.replaceAll('{{props}}', ''),
        file.language || 'tsx',
        files.length > 1 ? file.fileName : undefined
      )
    )
    .join('\n\n');
}

/* ------------------------------------------------------------------ */
/*  The MDX pages                                                       */
/* ------------------------------------------------------------------ */

/** The components' default props, by component, as the running package has them. */
const defaultProps: Record<string, Record<string, unknown>> = {};
Object.assign(globalThis, { llmsDefaultProps: defaultProps });

/**
 * Docgen only knows the defaults written in a comment. Every component keeps the real ones in a
 * constant of its module: a line added to each module while it is bundled hands them over.
 */
const collectDefaultProps: NonNullable<BuildOptions['plugins']>[number] = {
  name: 'collect-default-props',
  setup: (bundler) =>
    bundler.onLoad({ filter: /[\\/]package[\\/]src[\\/].*\.tsx$/ }, ({ path: file }) => {
      const source = fs.readFileSync(file, 'utf-8');
      const lines = [
        ...source.matchAll(
          /^(?:export )?const (\w*default\w*Props)\b(?:: Partial<(\w+)Props>)?/gim
        ),
      ].flatMap(([, constant, type]) => {
        const component = type
          ? type.replace(/(Base|Context)$/, '')
          : constant === 'defaultProps' && path.basename(file, '.tsx');
        return component
          ? `globalThis.llmsDefaultProps[${JSON.stringify(component)}] = ${constant};`
          : [];
      });
      return { contents: [source, ...lines].join('\n'), loader: 'tsx' };
    }),
};

/**
 * Runs a page's own imports and exports, so that `data={demos.usage}` can be evaluated. Imports the
 * page only renders are never used here, so esbuild leaves them out.
 */
async function evaluatePage(statements: string): Promise<Record<string, any>> {
  const outfile = path.join(DOCS, 'node_modules/.cache/llms/page.cjs');
  await build({
    stdin: { contents: statements, loader: 'tsx', resolveDir: DOCS },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    packages: 'external',
    // The package from its source: the demos import it, and no build is needed to read their code.
    alias: { [PACKAGE.name]: path.join(ROOT, 'package/src') },
    loader: {
      '.css': 'empty',
      '.svg': 'empty',
      '.png': 'empty',
      '.jpeg': 'empty',
      '.jpg': 'empty',
    },
    plugins: [collectDefaultProps],
    logLevel: 'error',
  });
  delete require.cache[outfile];
  return require(outfile);
}

class PageRenderer {
  constructor(
    private source: string,
    private scope: Record<string, any>,
    private homepage: string
  ) {}

  private evaluate(expression: string) {
    const names = Object.keys(this.scope).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
    // eslint-disable-next-line no-new-func
    return new Function(...names, `return (${expression}\n);`)(
      ...names.map((name) => this.scope[name])
    );
  }

  private attribute(node: MdxNode, name: string): any {
    const attribute = node.attributes?.find((item) => item.name === name);
    const value = attribute?.value;
    if (!attribute || value === undefined) return undefined;
    if (value === null) return true;
    return typeof value === 'string' ? value : this.evaluate(value.value);
  }

  private children = (node: MdxNode) =>
    (node.children || []).map((child) => this.render(child)).join('');

  private blocks = (node: MdxNode) =>
    (node.children || [])
      .map((child) => this.render(child).trim())
      .filter(Boolean)
      .join('\n\n');

  /** The source of a node as it is written, with links made absolute and JSX replaced. */
  private splice(node: MdxNode): string {
    let text = '';
    let from = node.position.start.offset;

    const visit = (current: MdxNode) => {
      const special = current !== node && current.type.startsWith('mdx');
      if (!special) {
        current.children?.forEach(visit);
        if ((current.type === 'link' || current.type === 'definition') && current.url) {
          const end = current.position.end.offset;
          const at = this.source.lastIndexOf(current.url, end);
          if (at >= from && !/^[a-z]+:/i.test(current.url)) {
            text += this.source.slice(from, at) + new URL(current.url, this.homepage).href;
            from = at + current.url.length;
          }
        }
        return;
      }

      const { start, end } = current.position;
      const lineStart = this.source.lastIndexOf('\n', start.offset - 1) + 1;
      const before = this.source.slice(lineStart, start.offset);
      // Inside a list or a quote, every line of what replaces the JSX keeps the block's prefix.
      const prefix = /^[\s>]*$/.test(before) ? before : ' '.repeat(before.search(/\S|$/));
      text +=
        this.source.slice(from, start.offset) +
        this.render(current).trim().replace(/\n/g, `\n${prefix}`);
      from = end.offset;
    };
    visit(node);

    return text + this.source.slice(from, node.position.end.offset);
  }

  private table(node: MdxNode) {
    const rows: { head: boolean; cells: string[] }[] = [];
    const visit = (current: MdxNode, head: boolean) => {
      if (current.name === 'Table.Tr') {
        const cells: string[] = [];
        const collect = (item: MdxNode) => {
          if (item.name === 'Table.Td' || item.name === 'Table.Th') {
            cells.push(this.children(item));
          } else {
            item.children?.forEach(collect);
          }
        };
        current.children?.forEach(collect);
        rows.push({ head, cells });
      } else {
        current.children?.forEach((child) => visit(child, head || current.name === 'Table.Thead'));
      }
    };
    visit(node, false);

    const head = rows.find((row) => row.head)?.cells;
    if (!head) {
      warnings.push('a <Table> has no head');
      return '';
    }
    return table(
      head,
      rows.filter((row) => !row.head).map((row) => row.cells)
    );
  }

  private jsx(node: MdxNode): string {
    switch (node.name) {
      case 'InstallScript':
        return fence(
          `npm install ${this.attribute(node, 'dev') ? '--save-dev ' : ''}${this.attribute(node, 'packages')}`,
          'bash'
        );
      case 'Demo': {
        const expression = node.attributes?.find((item) => item.name === 'data')?.value;
        const name = typeof expression === 'object' ? expression?.value : String(expression);
        return demoCode(String(name).replace(/^demos\./, ''), this.attribute(node, 'data'));
      }
      case 'Tutorial':
        return `[${this.attribute(node, 'title')}](https://www.youtube.com/watch?v=${this.attribute(node, 'id')}): ${this.attribute(node, 'summary')}`;
      case 'PropsTable': {
        const component = this.attribute(node, 'component');
        return propsTable(component, this.attribute(node, 'data')[component]);
      }
      case 'Table':
        return this.table(node);
      // The comparison tables' own marks, defined at the top of each page.
      case 'Yes':
        return 'Yes';
      case 'No':
        return 'No';
      case 'Cap': {
        const note = this.attribute(node, 'note');
        return `**${this.attribute(node, 'title')}**${note ? `: ${note}` : ''}`;
      }
      case 'Code':
        return code(this.children(node));
      default: {
        const inner = node.type === 'mdxJsxTextElement' ? this.children(node) : this.blocks(node);
        if (!inner) warnings.push(`<${node.name}> has nothing to show as text`);
        const link = inner && this.attribute(node, 'href');
        return link ? `[${inner}](${new URL(link, this.homepage).href})` : inner;
      }
    }
  }

  render(node: MdxNode): string {
    switch (node.type) {
      case 'mdxjsEsm':
        return '';
      // On its own only inside JSX (a table's cell), where entities such as `&#123;` stand for braces.
      case 'text':
        return node.value!;
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement':
        return this.jsx(node);
      case 'mdxFlowExpression':
      case 'mdxTextExpression': {
        const isComment = /^\s*(\/\*[\s\S]*\*\/\s*)?$/.test(node.value || '');
        const value = isComment ? '' : this.evaluate(node.value!);
        return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
      }
      default:
        return this.splice(node);
    }
  }

  sections(tree: MdxNode, kind: Section['kind']): Section[] {
    const sections: Section[] = [{ id: '', kind, title: '', depth: 0, body: '' }];
    for (const node of tree.children || []) {
      const text = this.render(node).trim();
      if (node.type === 'heading') {
        const title = text.replace(/^#+\s*/, '').replace(/\s*#+$/, '');
        const plain = title.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '');
        sections.push({
          id: slugs.slug(plain),
          kind,
          title: plain,
          depth: Math.max(2, node.depth!),
          body: '',
        });
      } else if (text) {
        const section = sections.at(-1)!;
        section.body += (section.body ? '\n\n' : '') + text;
      }
    }
    return sections.filter((section) => section.title || section.body);
  }
}

const sectionsToMarkdown = (sections: Section[]) =>
  sections
    .map(({ title, depth, body }) =>
      [title && `${'#'.repeat(depth)} ${title}`, body].filter(Boolean).join('\n\n')
    )
    .join('\n\n');

async function readPage(file: string, homepage: string, kind: Section['kind']): Promise<Section[]> {
  const { createProcessor } = await import('@mdx-js/mdx');
  const source = fs.readFileSync(path.join(DOCS, file), 'utf-8');
  const tree = createProcessor({ format: 'mdx' }).parse(source) as unknown as MdxNode;
  const statements = (tree.children || [])
    .filter((node) => node.type === 'mdxjsEsm')
    .map((node) => node.value)
    .join('\n');
  // The page's imports are not exported: `demos` is the one its expressions need.
  const scope = await evaluatePage(
    /\bas demos\b/.test(statements) ? `${statements}\nexport { demos };` : statements
  );
  return new PageRenderer(source, scope, homepage).sections(tree, kind);
}

/* ------------------------------------------------------------------ */
/*  The two files                                                       */
/* ------------------------------------------------------------------ */

/** The component the package is named after: the one the examples import most. */
function mainComponent(packageName: string, markdown: string, components: string[]) {
  const counts = new Map(components.map((name) => [name, 0]));
  for (const [, names] of markdown.matchAll(
    new RegExp(`import \\{([^}]*)\\} from ['"]${packageName}['"]`, 'g')
  )) {
    for (const name of names.split(',').map((item) => item.trim())) {
      if (counts.has(name)) counts.set(name, counts.get(name)! + 1);
    }
  }
  return [...counts].sort(([, a], [, b]) => b - a)[0][0];
}

async function writeLlms() {
  const docgenPath = path.join(DOCS, 'docgen.json');
  if (!fs.existsSync(docgenPath)) {
    throw new Error('docs/docgen.json not found: run `yarn docgen` first.');
  }

  const docgen: Record<string, any> = fs.readJsonSync(docgenPath);
  const slug = PACKAGE.repository.split('/').at(-1).replace('.git', '');
  const docs = `https://gfazioli.github.io/${slug}/`;
  // As next.config.mjs does in the build: some demos write an address with these.
  Object.assign(process.env, { NODE_ENV: 'production', DOCS_HOMEPAGE: docs });
  const { PACKAGE_DATA, STYLES_API_DATA } = await evaluatePage(
    [
      `export { PACKAGE_DATA } from './data';`,
      `export { STYLES_API_DATA } from './styles-api';`,
      // The whole package, for its default props: the pages may use only some of its components.
      `export * as components from '${PACKAGE.name}';`,
    ].join('\n')
  );

  // First: its ids are the anchors of the page, the later ones make way.
  const page = await readPage('docs.mdx', docs, 'page');
  const upgrade = fs.existsSync(path.join(DOCS, 'migrations.mdx'))
    ? await readPage('migrations.mdx', docs, 'upgrade')
    : [];
  const name = mainComponent(PACKAGE.name, sectionsToMarkdown(page), Object.keys(docgen));

  const facts = [
    `- Version: ${PACKAGE.version}`,
    `- Install: \`npm install ${PACKAGE.name}\``,
    `- Import: \`import { ${name} } from '${PACKAGE.name}';\``,
    `- Styles, required once at the root of the application, after \`@mantine/core/styles.css\`: \`import '${PACKAGE.name}/styles.css';\``,
    `- Requires: ${Object.entries(PACKAGE.peerDependencies)
      .map(([peer, range]) => `${peer} ${range}`)
      .join(', ')}`,
    `- Documentation: ${docs}`,
    `- Source: ${PACKAGE_DATA.repositoryUrl}`,
  ].join('\n');
  const introduction = page[0].title ? '' : page.shift()!.body;

  const sections: Section[] = [
    {
      id: slugs.slug(slug),
      kind: 'page',
      title: PACKAGE.name,
      depth: 1,
      body: [`> ${PACKAGE_DATA.packageDescription}`, facts, introduction]
        .filter(Boolean)
        .join('\n\n'),
    },
    ...page,
    { id: slugs.slug('Props reference'), kind: 'props', title: 'Props', depth: 2, body: '' },
    ...Object.entries(docgen).map(([key, data]) => ({
      id: slugs.slug(`Props ${key}`),
      kind: 'props' as const,
      component: key,
      title: `${key} props`,
      depth: 3,
      body: propsTable(key, data),
    })),
    {
      id: slugs.slug('Styles API reference'),
      kind: 'styles',
      title: 'Styles API reference',
      depth: 2,
      body: '',
    },
    ...Object.entries(STYLES_API_DATA).map(([key, data]) => ({
      id: slugs.slug(`Styles API ${key}`),
      kind: 'styles' as const,
      component: key,
      title: `${key} Styles API reference`,
      depth: 3,
      body: stylesApiTables(key, data),
    })),
    ...upgrade,
  ];
  const markdown = sectionsToMarkdown(sections);
  const publicDir = path.join(DOCS, 'public');
  fs.ensureDirSync(publicDir);
  fs.writeFileSync(path.join(publicDir, 'llms.txt'), `${markdown}\n`);
  fs.writeJsonSync(path.join(publicDir, 'llms.json'), {
    slug,
    name,
    package: PACKAGE.name,
    version: PACKAGE.version,
    description: PACKAGE_DATA.packageDescription,
    docs,
    repository: PACKAGE_DATA.repositoryUrl,
    sections,
  });

  warnings.forEach((warning) => signale.warn(`llms: ${warning}`));
  signale.success(
    `llms: ${sections.length} sections, ${Object.keys(docgen).length} components, ${Math.round(markdown.length / 1024)} KB`
  );
}

writeLlms().catch((error) => {
  signale.error('llms failed:', error);
  process.exit(1);
});
